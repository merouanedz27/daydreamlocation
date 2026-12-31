"use client";

import { useSyncExternalStore } from "react";
import {
  discardParked,
  listParked,
  putParked,
  readParked,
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
 * en attente, termine B ; A peut être rouvert sur N'IMPORTE QUEL téléphone de
 * l'équipe (demande du client). La file vit en base (`parked_orders`) et se
 * met à jour en temps réel. Rien n'y est réservé : ce n'est pas une commande.
 *
 * OUVRIR un client ne le retire PAS : la saisie en reçoit une copie, marquée
 * `parkedId`. Il quitte la file dans deux cas seulement — sa commande est
 * enregistrée (`settle`), ou quelqu'un le retire (`discard`).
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
  /** La version affichée. */
  revision: string;
};

/** Saisies pas encore envoyées — la clé d'avant le partage, gardée exprès. */
const PENDING_KEY = "dd.quickOrders.parked";
/** Dernière file reçue de la base, pour l'afficher sans réseau. */
const SHARED_KEY = "dd.quickOrders.shared";
/** Reprises coupées de l'ANCIENNE version, qui effaçait en ouvrant : à récupérer. */
const TAKING_KEY = "dd.quickOrders.taking";

const EMPTY: ParkedDraft[] = [];

/**
 * Une saisie envoyée mais modifiée depuis : son nom d'événement, avec le nom du
 * client dans `detail`. `OfflineSync` le dit à l'écran.
 */
export const PARKED_CONFLICT_EVENT = "dd:parked-conflict";

type Stored = {
  id: string;
  parkedAt: string;
  draft: QuickDraft;
  parkedByName?: string;
  mine?: boolean;
  revision: string;
  /** À envoyer : les versions que celle-ci peut remplacer. */
  bases: string[];
  /** À envoyer : pas encore dans la file (création, et non modification). */
  isNew: boolean;
};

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
        // Saisie d'avant les révisions : son `id` en tient lieu, stable d'un
        // chargement à l'autre.
        revision: typeof item.revision === "string" ? item.revision : item.id,
        bases: Array.isArray(item.bases) ? item.bases.filter((b) => typeof b === "string") : [],
        isNew: item.isNew !== false,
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
  const waiting = new Map(p.map((x) => [x.id, x]));
  const sharedIds = new Set(s.map((x) => x.id));
  const list: ParkedDraft[] = [
    ...s.map((x) => {
      // Modifié ici, pas encore envoyé : on montre la saisie de ce téléphone.
      const newer = waiting.get(x.id);
      return {
        id: x.id,
        parkedAt: x.parkedAt,
        draft: (newer ?? x).draft,
        parkedByName: x.parkedByName ?? "",
        mine: x.mine !== false,
        local: Boolean(newer),
        revision: (newer ?? x).revision,
      };
    }),
    ...p
      .filter((x) => !sharedIds.has(x.id))
      .map((x) => ({
        id: x.id,
        parkedAt: x.parkedAt,
        draft: x.draft,
        parkedByName: x.parkedByName ?? "",
        mine: x.mine !== false,
        local: true,
        revision: x.revision,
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
      revision: row.revision,
      bases: [],
      isNew: false,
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

/** L'ancienne version effaçait un client en l'ouvrant : une ouverture coupée
 * pendant la mise à jour le remet en attente, sous le même `id`. */
function recoverTaking() {
  ensureLoaded();
  const left = load(TAKING_KEY);
  if (!left.length) return;
  const known = new Set((pending ?? []).map((x) => x.id));
  setPending([
    ...(pending ?? []),
    ...left
      .filter((x) => !known.has(x.id))
      .map((x) => ({ ...x, revision: x.id, bases: [], isNew: true })),
  ]);
  save(TAKING_KEY, []);
  emit();
}

let flushing: Promise<void> | null = null;
let flushAgain = false;

/** Envoie les saisies de ce téléphone. Une seule fois à la fois ; ce qui est mis
 * en attente PENDANT l'envoi repart juste après. */
function flush(): Promise<void> {
  if (flushing) {
    flushAgain = true;
    return flushing;
  }
  flushing = (async () => {
    try {
      do {
        flushAgain = false;
        await sendPending();
      } while (flushAgain);
    } catch {
      /* hors ligne : on réessaiera au retour du réseau */
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

async function sendPending(): Promise<void> {
  ensureLoaded();
  const batch = pending ?? [];
  if (!batch.length) return;
  const statuses = await putParked(
    batch.map(({ id, draft, revision, bases, isNew }) => ({ id, draft, revision, bases, isNew })),
  );
  const answered = batch.filter((x) => statuses[x.id]);
  if (!answered.length) return;
  // Relire d'abord : la saisie ne doit pas disparaître entre les deux.
  await refresh();

  const next: Stored[] = [];
  for (const item of pending ?? []) {
    const sent = answered.find((x) => x.id === item.id);
    if (!sent) {
      next.push(item);
      continue;
    }
    const status = statuses[item.id];
    // Retiré ici entre-temps : c'est voulu, on ne le recrée pas.
    if (gone.has(item.id)) continue;
    if (status === "ok") {
      // Remise en attente pendant l'envoi : la version plus récente reste à
      // envoyer, et remplacera celle qui vient d'arriver.
      if (item.revision !== sent.revision) next.push({ ...item, isNew: false });
      continue;
    }
    // Modifié, retiré ou enregistré par un collègue entre-temps : ni l'un ni
    // l'autre n'est perdu, cette saisie devient un client à part.
    next.push({
      ...item,
      id: crypto.randomUUID(),
      revision: crypto.randomUUID(),
      bases: [],
      isNew: true,
      mine: true,
    });
    flushAgain = true;
    window.dispatchEvent(
      new CustomEvent(PARKED_CONFLICT_EVENT, { detail: item.draft.customerName.trim() }),
    );
  }
  setPending(next);
  emit();
  // Retiré PENDANT l'envoi : l'effacement est peut-être arrivé avant
  // l'écriture. On efface encore, maintenant qu'elle est en base.
  for (const { id } of answered) {
    if (gone.has(id)) void discardParked(id).catch(() => {});
  }
}

/**
 * Attend que les modifications d'un client soient arrivées dans la file. Avant
 * d'enregistrer sa commande : la base compare la version de la saisie à celle
 * de la file.
 */
export async function syncParked(id: string): Promise<void> {
  ensureLoaded();
  if (pending?.some((x) => x.id === id)) await flush();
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
  // La session D'ABORD : un canal ouvert sans elle est anonyme, et la RLS lui
  // cache en silence les clients ajoutés ou modifiés par les collègues.
  let channel: ReturnType<typeof supabase.channel> | null = null;
  let stopped = false;
  void supabase.realtime
    .setAuth()
    .catch(() => {
      /* hors ligne : le client renvoie la session dès qu'il la rafraîchit */
    })
    .then(() => {
      if (stopped) return;
      channel = supabase
        .channel("parked_orders")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "parked_orders" },
          schedule,
        )
        .subscribe((status) => {
          // (Re)connecté : rattrape ce qui a changé entre-temps.
          if (status === "SUBSCRIBED") schedule();
        });
    });
  const onOnline = () => {
    void flush().then(schedule);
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
  recoverTaking();
  void flush().then(() => refresh());
  stop = () => {
    stopped = true;
    window.clearTimeout(timer);
    window.removeEventListener("online", onOnline);
    window.removeEventListener("storage", onStorage);
    document.removeEventListener("visibilitychange", onVisible);
    if (channel) void supabase.removeChannel(channel);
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

/**
 * Met une saisie en attente : visible ici tout de suite, partagée dès que
 * possible. Un client OUVERT depuis la file y est mis à jour à sa place — et
 * rien n'est réécrit si la saisie n'a pas été touchée.
 */
export function park(draft: QuickDraft): void {
  ensureLoaded();
  const { parkedId, parkedRev } = draft;
  if (parkedId && !draft.parkedEdited) return;
  // Le lien avec la file n'a de sens que dans la saisie ouverte.
  const content: QuickDraft = { ...draft, parkedId: null, parkedRev: null, parkedEdited: false };
  const revision = crypto.randomUUID();
  const list = pending ?? [];

  if (!parkedId) {
    setPending([
      ...list,
      {
        id: crypto.randomUUID(),
        parkedAt: new Date().toISOString(),
        draft: content,
        mine: true,
        revision,
        bases: [],
        isNew: true,
      },
    ]);
  } else {
    const unsent = list.find((x) => x.id === parkedId);
    const known = shared?.find((x) => x.id === parkedId);
    const bases = new Set(unsent?.bases);
    // L'envoi précédent est peut-être en route : l'une ou l'autre version.
    if (unsent && unsent.revision === parkedRev) bases.add(unsent.revision);
    else if (parkedRev) bases.add(parkedRev);
    setPending([
      ...list.filter((x) => x.id !== parkedId),
      {
        id: parkedId,
        parkedAt: (unsent ?? known)?.parkedAt ?? new Date().toISOString(),
        draft: content,
        parkedByName: (unsent ?? known)?.parkedByName,
        mine: (unsent ?? known)?.mine ?? true,
        revision,
        bases: [...bases],
        isNew: unsent?.isNew ?? false,
      },
    ]);
  }
  emit();
  void flush();
}

export type OpenResult = { ok: true; draft: QuickDraft } | { ok: false; error: "gone" };

/**
 * Ouvre un client dans la saisie. Il RESTE dans la file. Sans réseau, la
 * dernière version connue du téléphone ; un conflit éventuel se règle à l'envoi.
 */
export async function openParked(id: string): Promise<OpenResult> {
  ensureLoaded();
  const opened = (draft: QuickDraft, revision: string): OpenResult => ({
    ok: true,
    draft: { ...draft, parkedId: id, parkedRev: revision, parkedEdited: false },
  });
  // Modifié ici et pas encore envoyé : c'est la version la plus récente.
  const own = pending?.find((x) => x.id === id);
  if (own) return opened(own.draft, own.revision);
  try {
    const row = await readParked(id);
    const draft = row && sanitizeQuickDraft(row.draft);
    if (draft) return opened(draft, row.revision);
    void refresh();
  } catch {
    const known = shared?.find((x) => x.id === id);
    if (known && !gone.has(id)) return opened(known.draft, known.revision);
  }
  return { ok: false, error: "gone" };
}

/** La commande de ce client est enregistrée : il quitte la file. */
export function settle(id: string): void {
  ensureLoaded();
  gone.add(id);
  setPending((pending ?? []).filter((x) => x.id !== id));
  emit();
  // `createOrder` l'a déjà retiré ; ceci rattrape un échec de sa part.
  void discardParked(id).catch(() => {});
}

/** Retiré à la main alors qu'il est ouvert dans la saisie : elle se vide. */
function forgetOpenDraft(id: string) {
  try {
    const draft = sanitizeQuickDraft(JSON.parse(localStorage.getItem("dd.quickOrder") ?? "null"));
    if (draft?.parkedId === id) localStorage.removeItem("dd.quickOrder");
  } catch {
    /* illisible : rien à vider */
  }
}

/** Retire un client de l'attente. `false` : pas de réseau, rien n'a changé. */
export async function discard(id: string): Promise<boolean> {
  ensureLoaded();
  gone.add(id);
  emit();
  // Jamais arrivé en base : il ne quitte que ce téléphone, réseau ou pas.
  const onlyHere = Boolean(pending?.find((x) => x.id === id)?.isNew);
  try {
    await discardParked(id);
  } catch {
    if (!onlyHere) {
      gone.delete(id);
      emit();
      return false;
    }
  }
  setPending((pending ?? []).filter((x) => x.id !== id));
  forgetOpenDraft(id);
  emit();
  return true;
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
