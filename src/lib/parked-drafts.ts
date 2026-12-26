"use client";

import { useSyncExternalStore } from "react";
import {
  discardParked,
  listParked,
  parkOrders,
  takeParked,
  type SharedParked,
} from "@/lib/actions/parked";
import { createClient } from "@/lib/supabase/client";
import { sanitizeQuickDraft, type QuickDraft } from "@/lib/quick-draft";
import { rangesOverlap, rentalRange } from "@/lib/rental-range";

/**
 * Commandes EN ATTENTE — plusieurs clients servis en même temps, par TOUTE
 * l'équipe.
 *
 * Le client A cherche encore sa chemise, le client B a fini : l'employé met A
 * en attente, termine B ; A peut être repris sur N'IMPORTE QUEL téléphone de
 * l'équipe (demande du client). La file vit en base (`parked_orders`) et se
 * met à jour en temps réel. Rien n'y est réservé : ce n'est pas une commande.
 *
 * Sans réseau, une saisie mise en attente reste dans CE téléphone
 * (`localStorage`, marquée `local`) et part toute seule au retour du réseau.
 * Les saisies mises en attente avant le partage (même clé) partent de la même
 * façon : aucune n'est perdue.
 *
 * La saisie active, elle, reste à sa place (`dd.quickOrder`) : seules les
 * saisies mises de côté vivent ici.
 */

export type ParkedDraft = {
  id: string;
  /** ISO — l'ordre d'arrivée des clients. */
  parkedAt: string;
  draft: QuickDraft;
  /** Prénom de celui qui l'a mis en attente ; vide = inconnu. */
  parkedByName: string;
  /** Mis en attente par la personne connectée (ou sur ce téléphone). */
  mine: boolean;
  /** Pas encore partagé : seulement dans ce téléphone, faute de réseau. */
  local: boolean;
};

/** Saisies pas encore envoyées — la clé d'avant le partage, gardée exprès. */
const PENDING_KEY = "dd.quickOrders.parked";
/** Dernière file reçue de la base, pour l'afficher sans réseau. */
const SHARED_KEY = "dd.quickOrders.shared";
/** Reprises EN COURS : effacées en base, pas encore arrivées au formulaire. */
const TAKING_KEY = "dd.quickOrders.taking";

const EMPTY: ParkedDraft[] = [];

type Stored = { id: string; parkedAt: string; draft: QuickDraft; parkedByName?: string; mine?: boolean };

function parseList(raw: string | null): Stored[] {
  const list: Stored[] = [];
  try {
    const parsed: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(parsed)) return list;
    for (const item of parsed as Partial<Stored>[]) {
      const draft = sanitizeQuickDraft(item?.draft);
      if (!draft || typeof item.id !== "string") continue;
      list.push({
        id: item.id,
        parkedAt: String(item.parkedAt ?? ""),
        draft,
        parkedByName: typeof item.parkedByName === "string" ? item.parkedByName : "",
        mine: item.mine !== false,
      });
    }
  } catch {
    /* illisible : liste vide */
  }
  return list;
}

function load(key: string): Stored[] {
  try {
    return parseList(localStorage.getItem(key));
  } catch {
    return [];
  }
}

function save(key: string, list: Stored[]) {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* le téléphone refuse : la liste vaut pour la session, faute de mieux. */
  }
}

// --- état du module ----------------------------------------------------------
let pending: Stored[] | null = null;
let shared: Stored[] | null = null;
/** Repris ou retirés ici : cachés tout de suite, sans attendre la base. */
const gone = new Set<string>();
let snapshot: ParkedDraft[] = EMPTY;
const listeners = new Set<() => void>();

function ensureLoaded() {
  if (pending === null) pending = load(PENDING_KEY);
  if (shared === null) {
    shared = load(SHARED_KEY);
    rebuild();
  }
}

function rebuild() {
  const p = pending ?? [];
  const s = shared ?? [];
  const sharedIds = new Set(s.map((x) => x.id));
  const list: ParkedDraft[] = [
    ...s.map((x) => ({
      id: x.id,
      parkedAt: x.parkedAt,
      draft: x.draft,
      parkedByName: x.parkedByName ?? "",
      mine: x.mine !== false,
      local: false,
    })),
    ...p
      .filter((x) => !sharedIds.has(x.id))
      .map((x) => ({
        id: x.id,
        parkedAt: x.parkedAt,
        draft: x.draft,
        parkedByName: "",
        mine: true,
        local: true,
      })),
  ]
    .filter((x) => !gone.has(x.id))
    .sort((a, b) => a.parkedAt.localeCompare(b.parkedAt));
  snapshot = list.length ? list : EMPTY;
}

function emit() {
  rebuild();
  for (const listener of listeners) listener();
}

function setPending(list: Stored[]) {
  pending = list;
  save(PENDING_KEY, list);
}

function setShared(list: Stored[]) {
  shared = list;
  save(SHARED_KEY, list);
}

function fromServer(rows: SharedParked[]): Stored[] {
  const list: Stored[] = [];
  for (const row of rows) {
    const draft = sanitizeQuickDraft(row.draft);
    if (!draft) continue;
    list.push({
      id: row.id,
      parkedAt: row.parkedAt,
      draft,
      parkedByName: row.parkedByName,
      mine: row.mine,
    });
  }
  return list;
}

// --- synchronisation avec la base --------------------------------------------
let refreshing: Promise<void> | null = null;
let refreshAgain = false;

/** Relit la file partagée. Une seule lecture à la fois ; une demande pendant
 * la lecture en relance une à la fin. */
function refresh(): Promise<void> {
  if (refreshing) {
    refreshAgain = true;
    return refreshing;
  }
  refreshing = (async () => {
    try {
      do {
        refreshAgain = false;
        const rows = await listParked();
        ensureLoaded();
        setShared(rows ? fromServer(rows) : []);
        emit();
      } while (refreshAgain);
    } catch {
      /* hors ligne : la dernière file reçue reste affichée */
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

/**
 * Une reprise tient ce verrou jusqu'à sa réponse. Le navigateur le rend de
 * lui-même quand la page meurt : libre, la reprise a donc été coupée. Sans
 * l'API (vieux téléphone), seules les reprises de cette page sont reconnues.
 */
const taking = new Set<string>();
const lockName = (id: string) => `dd.take.${id}`;

async function withTakeLock<T>(id: string, run: () => Promise<T>): Promise<T> {
  taking.add(id);
  try {
    return navigator.locks ? await navigator.locks.request(lockName(id), run) : await run();
  } finally {
    taking.delete(id);
  }
}

function forgetTaking(id: string) {
  save(TAKING_KEY, load(TAKING_KEY).filter((x) => x.id !== id));
}

/** Remet en attente un client dont la reprise a été coupée (page fermée,
 * téléphone verrouillé) : la base l'a peut-être déjà effacé. Même `id` : sans
 * effet s'il y est encore. */
async function recoverTaking(): Promise<void> {
  ensureLoaded();
  for (const { id } of load(TAKING_KEY)) {
    if (taking.has(id)) continue;
    const recover = () => {
      // Relu sous le verrou : la reprise a pu finir entre-temps.
      const item = load(TAKING_KEY).find((x) => x.id === id);
      if (!item) return;
      if (!pending?.some((x) => x.id === id)) setPending([...(pending ?? []), item]);
      forgetTaking(id);
      gone.delete(id);
      emit();
    };
    if (navigator.locks) {
      await navigator.locks.request(lockName(id), { ifAvailable: true }, async (lock) => {
        if (lock) recover();
      });
    } else recover();
  }
}

let flushing = false;

/** Envoie les saisies mises en attente sans réseau. */
async function flush(): Promise<void> {
  ensureLoaded();
  if (flushing || !pending?.length) return;
  flushing = true;
  try {
    const sent = new Set(await parkOrders(pending));
    // Repris ou retiré PENDANT l'envoi : l'effacement est peut-être arrivé
    // avant l'insertion. On efface encore, maintenant qu'elle est en base.
    for (const id of sent) {
      if (gone.has(id)) void discardParked(id).catch(() => {});
    }
    if (sent.size) {
      // Relire d'abord : la saisie ne doit pas disparaître entre les deux.
      await refresh();
      setPending((pending ?? []).filter((x) => !sent.has(x.id)));
      emit();
    }
  } catch {
    /* toujours hors ligne : on réessaiera au retour du réseau */
  } finally {
    flushing = false;
  }
}

let stop: (() => void) | null = null;

/** Temps réel + reprise au retour du réseau, tant que quelqu'un écoute. */
function start() {
  const supabase = createClient();
  let timer: number | undefined;
  const schedule = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void refresh(), 250);
  };
  const channel = supabase
    .channel("parked_orders")
    .on("postgres_changes", { event: "*", schema: "public", table: "parked_orders" }, schedule)
    .subscribe();
  const onOnline = () => {
    void recoverTaking().then(flush).then(schedule);
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") onOnline();
  };
  // Un autre onglet du même téléphone met un client en attente.
  const onStorage = (event: StorageEvent) => {
    if (event.key === PENDING_KEY) pending = load(PENDING_KEY);
    else if (event.key === SHARED_KEY) shared = load(SHARED_KEY);
    else return;
    emit();
  };
  window.addEventListener("online", onOnline);
  window.addEventListener("storage", onStorage);
  document.addEventListener("visibilitychange", onVisible);
  void recoverTaking()
    .then(flush)
    .then(() => refresh());
  stop = () => {
    window.clearTimeout(timer);
    window.removeEventListener("online", onOnline);
    window.removeEventListener("storage", onStorage);
    document.removeEventListener("visibilitychange", onVisible);
    void supabase.removeChannel(channel);
  };
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  if (listeners.size === 1) start();
  return () => {
    listeners.delete(onChange);
    if (listeners.size === 0) {
      stop?.();
      stop = null;
    }
  };
}

function read(): ParkedDraft[] {
  ensureLoaded();
  return snapshot;
}

// --- API -----------------------------------------------------------------------

/** Les clients en attente de toute l'équipe, du plus ancien au plus récent. */
export function useParked(): ParkedDraft[] {
  return useSyncExternalStore(subscribe, read, () => EMPTY);
}

export function getParked(): ParkedDraft[] {
  return read();
}

/** Met une saisie en attente : visible ici tout de suite, partagée dès que possible. */
export function park(draft: QuickDraft): void {
  ensureLoaded();
  setPending([
    ...(pending ?? []),
    { id: crypto.randomUUID(), parkedAt: new Date().toISOString(), draft, mine: true },
  ]);
  emit();
  void flush();
}

export type TakeResult =
  | { ok: true; draft: QuickDraft }
  | { ok: false; error: "taken" | "offline" };

/**
 * Reprend un client : il quitte la file (pour tout le monde) et revient au
 * formulaire. Deux téléphones au même instant : un seul l'obtient.
 */
export async function take(id: string): Promise<TakeResult> {
  ensureLoaded();
  const own = pending?.find((x) => x.id === id);
  if (own) {
    // Jamais parti : il ne quitte que ce téléphone. Il est peut-être en train
    // de partir — on l'efface aussi en base, au cas où.
    gone.add(id);
    setPending((pending ?? []).filter((x) => x.id !== id));
    emit();
    void discardParked(id).catch(() => {});
    return { ok: true, draft: own.draft };
  }
  const copy = shared?.find((x) => x.id === id);
  gone.add(id);
  emit();
  return withTakeLock(id, () => takeShared(id, copy));
}

async function takeShared(id: string, copy: Stored | undefined): Promise<TakeResult> {
  // Gardé dans le téléphone AVANT l'effacement en base : si la page meurt
  // avant la réponse, `recoverTaking` le remet en attente.
  if (copy) save(TAKING_KEY, [...load(TAKING_KEY).filter((x) => x.id !== id), copy]);
  try {
    const result = await takeParked(id);
    if (result.ok) {
      const draft = sanitizeQuickDraft(result.draft);
      if (draft) return { ok: true, draft };
    }
    void refresh();
    return { ok: false, error: "taken" };
  } catch {
    // Réponse perdue (réseau, requête interrompue) : la base l'a peut-être
    // déjà effacé. Il repart en attente sous le MÊME id — sans effet s'il y
    // est encore, recréé sinon. Un client n'est jamais perdu.
    gone.delete(id);
    if (copy && !pending?.some((x) => x.id === id)) {
      setPending([...(pending ?? []), copy]);
    }
    emit();
    void flush();
    return { ok: false, error: "offline" };
  } finally {
    forgetTaking(id);
  }
}

/** Retire un client de l'attente. `false` : pas de réseau, rien n'a changé. */
export async function discard(id: string): Promise<boolean> {
  ensureLoaded();
  gone.add(id);
  if (pending?.some((x) => x.id === id)) {
    setPending((pending ?? []).filter((x) => x.id !== id));
    emit();
    void discardParked(id).catch(() => {});
    return true;
  }
  emit();
  try {
    await discardParked(id);
    return true;
  } catch {
    gone.delete(id);
    emit();
    return false;
  }
}

/**
 * Pièces du stock tenues par un client EN ATTENTE sur des dates qui
 * chevauchent la fenêtre — même règle que la base (`rentalRange`, battement
 * de nettoyage compris). Pièce → prénom du client qui la tient.
 *
 * Rien n'est réservé en base : c'est la file partagée qui empêche deux
 * clients présents dans la boutique de prendre la même veste. La garantie
 * reste la contrainte `EXCLUDE`, à l'enregistrement.
 */
export function parkedHolds(
  parked: ParkedDraft[],
  pickup: string,
  returnDue: string,
  cleaningBufferDays: number,
): Map<number, string> {
  const holds = new Map<number, string>();
  // Un article VENDU est tenu quelles que soient les dates : une vente n'a
  // pas de fin.
  for (const { draft } of parked) {
    for (const sale of draft.sales ?? []) {
      if (!holds.has(sale.unitId)) holds.set(sale.unitId, draft.customerName.trim());
    }
  }
  if (!pickup || !returnDue || returnDue < pickup) return holds;
  const candidate = rentalRange(pickup, returnDue, cleaningBufferDays);
  for (const { draft } of parked) {
    if (!draft.pickup || !draft.returnDue || draft.returnDue < draft.pickup) continue;
    const range = rentalRange(draft.pickup, draft.returnDue, cleaningBufferDays);
    if (!rangesOverlap(range, candidate)) continue;
    for (const slot of draft.slots) {
      if (slot.unitId && slot.name.trim() && !holds.has(slot.unitId)) {
        holds.set(slot.unitId, draft.customerName.trim());
      }
    }
  }
  return holds;
}

/** Les pièces saisies d'un client en attente — le compte affiché sur sa puce. */
export function filledCount(draft: QuickDraft): number {
  return draft.slots.filter((s) => s.name.trim()).length + (draft.sales?.length ?? 0);
}
