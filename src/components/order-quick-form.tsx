"use client";

import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { flushSync } from "react-dom";
import { unstable_rethrow, useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  AlertCircle,
  AlertTriangle,
  CalendarRange,
  CircleCheck,
  Eraser,
  Package,
  PauseCircle,
  Plane,
  Plus,
  Scissors,
  X,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Spinner } from "@/components/ui/spinner";
import { DatePicker, toCalendarDate } from "@/components/date-picker";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ParkedDiscardDialog, ParkedDraftsBar } from "@/components/parked-drafts-bar";
import {
  FlagToggle,
  MoneyStepper,
  RequiredMark,
  Section,
} from "@/components/order-form-parts";
import { BalanceBox, PaymentPart } from "@/components/order-payment-parts";
import {
  SuggestInput,
  focusNextField,
  normalizeSearch,
  type SuggestOption,
} from "@/components/suggest-input";
import {
  ListPicker,
  NEW_KEY,
  PickerField,
  SizePicker,
  type PickerOption,
} from "@/components/list-picker";
import {
  checkAvailability,
  createOrder,
  updateOrder,
} from "@/lib/actions/orders";
import {
  resolveUnitPrice,
  spreadOutfitPrice,
  toPayload,
  unitIdsIn,
  type DraftLine,
} from "@/lib/order-draft";
import { getOutbox, isNetworkError, localAvailability, queueOp } from "@/lib/offline/outbox";
import { fieldErrorsOf, orderSchema } from "@/lib/validation/orders";
import { defaultWindow } from "@/lib/rental-range";
import { createMemoryStore } from "@/lib/device-setting";
import {
  getParked,
  openParked,
  park,
  parkedHolds,
  settle,
  syncParked,
  useParked,
  type ParkedDraft,
} from "@/lib/parked-drafts";
import {
  ACCESSORIES_SLOT,
  EMPTY_DRAFT,
  EMPTY_SLOT,
  FIXED_SLOTS,
  JABADOR_SLOT,
  PART_SLOTS,
  SHOES_SLOT,
  SHIRT_SLOT,
  catalogSlotOf,
  partOfSlot,
  sanitizeQuickDraft,
  type QuickDraft,
  type SaleItem,
  type Slot,
} from "@/lib/quick-draft";
import { formatDate, formatMoney, formatNumber } from "@/lib/format";
import { Link, useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import {
  ORDER_SHIRT_SIZES,
  SUIT_SIZES,
  labelHasSize,
  sizeInLabel,
  sizeSeries,
  sortSizes,
} from "@/lib/sizes";
import { HighlightText } from "@/components/highlight";
import { SaleItemsSection, useSaleCatalog } from "@/components/sale-items-section";
import type {
  CustomerSuggestion,
  ItemSuggestion,
  PickerModel,
  Settings,
  Unavailability,
} from "@/lib/queries/orders";
import type { Locale } from "@/i18n/routing";
import { isRealAlterationNote } from "@/lib/alteration-note";

/* --------------------------------------------------------------------------
 * Le brouillon — une LIGNE DU TABLEUR.
 *
 * Sept cases fixes (veste, gilet, pantalon, chemise, jabador, chaussures, accessoires),
 * les colonnes de son AppSheet, puis des pièces en plus si besoin. Chaque case est du texte
 * libre ; une suggestion du stock la RATTACHE à une pièce réelle, qui seule
 * bloque des dates.
 *
 * Types et règles du brouillon : `src/lib/quick-draft.ts`.
 *
 * Gardé dans le téléphone (`localStorage`) à chaque frappe : un appel client
 * au milieu de la saisie ne fait rien perdre. En MODIFICATION, le brouillon
 * vit en mémoire et part de la commande en base (voir `edit`).
 * ------------------------------------------------------------------------ */

/**
 * Store local au formulaire: son premier snapshot est toujours EMPTY_DRAFT.
 * Ainsi un brouillon mémoire/HMR v3 ne peut pas participer à l'hydratation.
 */
function createQuickDraftStore() {
  let current = EMPTY_DRAFT;
  let hydrated = false;
  const listeners = new Set<() => void>();

  function hydrate() {
    if (hydrated) return;
    hydrated = true;
    try {
      current =
        sanitizeQuickDraft(
          JSON.parse(localStorage.getItem("dd.quickOrder") ?? "null"),
        ) ?? EMPTY_DRAFT;
    } catch {
      current = EMPTY_DRAFT;
    }
    for (const listener of listeners) listener();
  }

  function subscribe(onChange: () => void) {
    listeners.add(onChange);
    const onStorage = (event: StorageEvent) => {
      if (event.key !== "dd.quickOrder") return;
      hydrated = false;
      hydrate();
      onChange();
    };
    window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(onChange);
      window.removeEventListener("storage", onStorage);
    };
  }

  return {
    get: () => (hydrated ? current : EMPTY_DRAFT),
    hydrate,
    set(next: QuickDraft) {
      current = next;
      hydrated = true;
      try {
        localStorage.setItem("dd.quickOrder", JSON.stringify(next));
      } catch {
        /* le brouillon vaut pour la session, faute de mieux. */
      }
      for (const listener of listeners) listener();
    },
    useValue() {
      return useSyncExternalStore(
        subscribe,
        () => (hydrated ? current : EMPTY_DRAFT),
        () => EMPTY_DRAFT,
      );
    },
  };
}

/**
 * Tant que le prix n'est pas tapé à la main, il vaut la somme des pièces du
 * stock — la location et la vente chacune de son côté.
 */
function withAutoPrice(d: QuickDraft): QuickDraft {
  let next = d;
  if (!d.priceTouched) {
    const sum = d.slots.reduce(
      (s, slot) => s + (slot.unitId ? (slot.stockPrice ?? 0) : 0),
      0,
    );
    next = { ...next, price: sum > 0 ? String(sum) : "" };
  }
  if (!d.salePriceTouched) {
    const sum = d.sales.reduce((s, item) => s + (item.stockPrice ?? 0), 0);
    next = { ...next, salePrice: sum > 0 ? String(sum) : "" };
  }
  return next;
}

function isDirty(d: QuickDraft): boolean {
  return (
    Boolean(
      d.customerName || d.customerPhone || d.eventDate || d.price,
    ) ||
    Boolean(d.paid || d.salePaid || d.caution || d.notes) ||
    d.pickedUp ||
    d.returned ||
    d.slots.some((s) => s.name || s.size || s.alteration?.note) ||
    d.sales.length > 0
  );
}

type FieldIssue = {
  key: string;
  values?: Record<string, string>;
  /** Développement seulement : l'erreur brute, sous le message. */
  detail?: string;
};
type Issues = Partial<Record<string, FieldIssue>>;

/**
 * La case du PANTALON — la seule pièce qui se retouche. Elle a son bloc à
 * elle, juste sous la date : le patron commence sa saisie par la retouche.
 */
const PANTS_SLOT = PART_SLOTS.indexOf("pantalon");

/** Ordre À L'ÉCRAN : on ramène l'employé sur le premier champ fautif. */
const FIELD_TARGETS = [
  [`alt_${PANTS_SLOT}`, `q-alt-${PANTS_SLOT}`],
  ["customer_name", "q-name"],
  ["customer_phone", "q-phone"],
  ["event_date", "q-date"],
  ["pickup_date", "q-pickup"],
  ["return_due_date", "q-return"],
  ["part_0", "q-slot-0"],
  ["part_1", "q-slot-1"],
  ["part_2", "q-slot-2"],
  ["part_3", "q-slot-3"],
  ["part_4", "q-slot-4"],
  ["lines", "q-slot-0"],
  ["sales", "q-sale-scan"],
  ["amount_paid", "q-paid"],
  ["price", "q-price"],
  ["sale_amount_paid", "q-sale-paid"],
  ["sale_price", "q-sale-price"],
  ["caution_amount", "q-caution"],
  ["notes", "q-notes"],
] as const;

const EMPTY_BUSY = new Map<number, Unavailability>();
const NO_PARKED: ParkedDraft[] = [];

/**
 * Catégories du stock montrées d'office dans chaque case (numérotée comme
 * `slot` des suggestions : 2 chemise, 3 jabador, 4 chaussures, 5 accessoires). Les
 * parties du costume ont leurs propres cases, qui ne montrent que la leur.
 */
const SLOT_CATEGORIES: Record<number, string[]> = {
  2: ["chemise"],
  3: ["jabador"],
  4: ["chaussures", "bligha"],
  5: ["noeud", "accessoire", "barnous"],
};

/**
 * Cases qui ne proposent QUE leurs pièces du stock — ni les vêtements déjà
 * saisis à la main, ni un nouveau tapé dans la recherche (demande du client
 * pour les chaussures).
 */
const STOCK_ONLY_SLOTS = new Set([4]);

const MAX_SUGGESTIONS = 6;

/**
 * Saisie rapide d'une commande — l'écran pensé contre AppSheet.
 *
 * Le client trouvait l'ancien formulaire plus lent que son tableur : il fallait
 * choisir chaque pièce dans le stock (encore vide), et saisir téléphone,
 * versement et caution même à zéro. Ici une commande se tape comme une ligne
 * du tableur — nom, date, costume, chemise, chaussures, un prix — avec en plus
 * ce que le tableur ne sait pas faire : retrouver un client déjà venu, proposer
 * les vêtements déjà tapés, et enchaîner les commandes sans quitter l'écran.
 */
export function OrderQuickForm({
  models,
  items,
  customers,
  settings,
  edit,
}: {
  models: PickerModel[];
  items: ItemSuggestion[];
  customers: CustomerSuggestion[];
  settings: Settings;
  /**
   * MODIFICATION d'une commande existante : même écran, mêmes gestes que la
   * saisie — c'est ce que fait son AppSheet en rouvrant une ligne.
   *
   * `version` : celle de la commande au chargement (`orders.version`). La
   * base refuse l'enregistrement si un collègue l'a changée entre-temps — en
   * ligne comme hors ligne — au lieu d'écraser son ✈ ou son encaissement.
   */
  edit?: { orderId: number; orderNo: string; initial: QuickDraft; version: number };
}) {
  const t = useTranslations();
  const { locale } = useParams<{ locale: Locale }>();
  const router = useRouter();
  const partLabel = (part: string | null) =>
    part ? t(`stock.parts.${part}`) : "";
  const slotLabel = (index: number) =>
    partOfSlot(index)
      ? partLabel(partOfSlot(index))
      : index === SHIRT_SLOT
        ? t("orders.quick.shirt")
        : index === JABADOR_SLOT
          ? t("orders.quick.jabador")
          : index === SHOES_SLOT
            ? t("orders.quick.shoes")
            : index === ACCESSORIES_SLOT
              ? t("orders.quick.accessories")
              : t("orders.quick.other");

  /**
   * Veste, gilet, pantalon, chemise, jabador, chaussures : la TAILLE d'abord, puis la
   * pièce du stock dans cette taille — une liste courte, pas tout le stock.
   */
  // Chemise et Jabador utilisent eux aussi le geste « taille puis pièce du stock ».
  const sizedSlot = (index: number) => index < ACCESSORIES_SLOT;
  const [isPending, startTransition] = useTransition();
  // En modification, un brouillon EN MÉMOIRE parti de la commande : le
  // brouillon de nouvelle commande gardé dans le téléphone n'est pas touché.
  const [store] = useState(() =>
    edit ? createMemoryStore(edit.initial) : createQuickDraftStore(),
  );
  const [localReady, setLocalReady] = useState(Boolean(edit));
  useEffect(() => {
    if (edit) return;
    if ("hydrate" in store && typeof store.hydrate === "function") {
      store.hydrate();
    }
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) setLocalReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [edit, store]);
  // Pendant l'envoi d'une nouvelle commande, la saisie affichée est figée
  // (voir `onSubmit`) : le brouillon stocké est déjà vidé.
  const [frozen, setFrozen] = useState<QuickDraft | null>(null);

  // Modification REPRISE : refusée à l'envoi hors ligne, l'employé l'a rouverte
  // depuis la liste des gestes. Sa saisie revient sur la dernière version —
  // sauf l'argent versé et ✈ / ✓, qui restent ceux de la base : ils ont pu
  // bouger entre-temps, et c'est souvent la raison du refus.
  const [resumed, setResumed] = useState(false);
  useEffect(() => {
    if (!edit) return;
    const key = `dd.editDraft.${edit.orderId}`;
    let saved: QuickDraft | null = null;
    try {
      saved = sanitizeQuickDraft(JSON.parse(sessionStorage.getItem(key) ?? "null"));
      sessionStorage.removeItem(key);
    } catch {
      saved = null;
    }
    if (!saved) return;
    store.set({
      ...saved,
      paid: edit.initial.paid,
      salePaid: edit.initial.salePaid,
      pickedUp: edit.initial.pickedUp,
      returned: edit.initial.returned,
    });
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) setResumed(true);
    });
    return () => {
      cancelled = true;
    };
  }, [edit, store]);
  const live = store.useValue();
  const draft = frozen ?? (localReady ? live : EMPTY_DRAFT);

  function updateDraft(patch: Partial<QuickDraft>) {
    store.set(withAutoPrice({ ...store.get(), ...patch, parkedEdited: true }));
  }

  const [showDates, setShowDates] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [serverIssue, setServerIssue] = useState<FieldIssue | null>(null);
  const [generalError, setGeneralError] = useState<FieldIssue | null>(null);
  const [clearOpen, setClearOpen] = useState(false);
  /** Incrémenté pour relire la disponibilité après un conflit à l'envoi. */
  const [recheck, setRecheck] = useState(0);
  const [availability, setAvailability] = useState<{
    key: string;
    busy: Map<number, Unavailability>;
  }>({ key: "", busy: EMPTY_BUSY });

  const { pickup, returnDue } = draft;
  const windowValid = Boolean(pickup && returnDue && returnDue >= pickup);
  const windowKey = windowValid ? `${pickup}|${returnDue}|${recheck}` : "";
  const hasStock = useMemo(
    () => models.some((m) => m.units.length > 0),
    [models],
  );

  // Disponibilité du stock sur la fenêtre — pour GRISER, pas pour décider :
  // la contrainte `EXCLUDE` tranche à l'écriture. Sans stock, rien à demander.
  useEffect(() => {
    if (!hasStock || !windowKey) return;
    let cancelled = false;
    const [from, to] = windowKey.split("|"); // le 3e morceau est `recheck`
    // En modification, les pièces de CETTE commande ne sont pas « prises ».
    // Sans réseau : ce que sait le téléphone (dernières réservations connues +
    // commandes provisoires en file) — un avertissement, la base tranchera.
    const lookup = navigator.onLine
      ? checkAvailability(from, to, edit?.orderId).catch(() =>
          localAvailability(from, to, edit?.orderId),
        )
      : localAvailability(from, to, edit?.orderId);
    lookup.then((busy) => {
      if (!cancelled) {
        setAvailability({
          key: windowKey,
          busy: new Map(busy.map((b) => [b.unitId, b])),
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [hasStock, windowKey, edit?.orderId]);

  const busy = availability.key === windowKey ? availability.busy : EMPTY_BUSY;

  // Clients EN ATTENTE sur ce téléphone : leurs pièces ne sont pas réservées
  // en base, mais deux clients de la boutique ne prennent pas la même veste.
  // Saisie d'une nouvelle commande seulement.
  const parkedAll = useParked();
  // Celui qui est OUVERT ici reste dans la file, mais ses pièces ne sont pas
  // prises par un autre, et sa puce n'aurait rien à rouvrir.
  const openId = draft.parkedId;
  const parked = useMemo(
    () => (edit ? NO_PARKED : parkedAll.filter((p) => p.id !== openId)),
    [edit, parkedAll, openId],
  );
  const [discarding, setDiscarding] = useState<ParkedDraft | null>(null);
  const cleaningBuffer = settings.cleaning_buffer_days;
  const holds = useMemo(
    () => parkedHolds(parked, pickup, returnDue, cleaningBuffer),
    [parked, pickup, returnDue, cleaningBuffer],
  );
  const isChecking =
    hasStock && Boolean(windowKey) && availability.key !== windowKey;

  /** Prix catalogue de chaque pièce du stock : la clé de répartition du prix. */
  const listPrice = useMemo(() => {
    const map = new Map<number, number>();
    for (const model of models) {
      for (const unit of model.units)
        map.set(unit.id, resolveUnitPrice(model, unit));
    }
    return map;
  }, [models]);

  /**
   * Le stock de VENTE : son bloc à lui, sous la tenue — scanné ou pris dans la
   * liste. Les cases de la tenue, elles, ne proposent que la location.
   */
  const saleCatalog = useSaleCatalog(models, { ownOrderId: edit?.orderId, holds });
  /** Les articles déjà vendus par la commande qu'on modifie : jamais « à retirer ». */
  const initialSaleIds = useMemo(
    () => new Set((edit?.initial.sales ?? []).map((item) => item.unitId)),
    [edit?.initial],
  );
  const saleBlockReason = (id: number) =>
    initialSaleIds.has(id) ? null : saleCatalog.blockReason(id);

  // VENTE SEULE : rien de loué, seulement des articles vendus. Rien à
  // rendre, donc une seule date — celle de la vente — envoyée comme retrait et
  // retour. La base, elle, en déduit `has_rental` toute seule.
  const filledSlots = draft.slots.filter((s) => s.name.trim());
  const saleOnly = filledSlots.length === 0 && draft.sales.length > 0;
  const sendPickup = saleOnly && draft.eventDate ? draft.eventDate : pickup;
  const sendReturn = saleOnly && draft.eventDate ? draft.eventDate : returnDue;

  // --- lignes envoyées -------------------------------------------------------
  const lines: DraftLine[] = useMemo(() => {
    const filled = draft.slots
      .map((slot, index) => ({ slot, index }))
      .filter(({ slot }) => slot.name.trim());

    // La note de ligne ne porte plus la colonne « Tailleur » : chaque pièce a
    // sa RETOUCHE, avec son étiquette QR (`line_alterations`).
    const note = null;

    const raw: DraftLine[] = filled.map(({ slot }) => {
      // « 00 cm » : le pantalon va déjà, rien ne part chez le tailleur.
      const alteration =
        slot.alteration && isRealAlterationNote(slot.alteration.note)
          ? { id: slot.alteration.id, note: slot.alteration.note }
          : null;
      if (slot.external) {
        return {
          kind: "external",
          source: slot.external.source,
          label: slot.name.trim(),
          cost: slot.external.cost,
          unitPrice: 0,
          note,
          alteration,
        };
      }
      return slot.unitId
        ? {
            kind: "unit",
            unitId: slot.unitId,
            unitPrice: 0,
            note,
            modelName: slot.name,
            refCode: slot.ref ?? "",
            size: slot.size || null,
            alteration,
          }
        : {
            kind: "named",
            name: slot.name.trim(),
            size: slot.size.trim() || null,
            unitPrice: 0,
            note,
            alteration,
          };
    });
    // Le prix de la tenue se répartit au prorata du prix de chaque pièce.
    const weights = filled.map(({ slot }) =>
      slot.unitId && !slot.external ? (listPrice.get(slot.unitId) ?? 0) : 0,
    );
    const rental = spreadOutfitPrice(raw, Number(draft.price) || 0, weights);

    // La VENTE, à part : son prix à elle, réparti sur ses articles. Chaque
    // ligne vendue porte ainsi sa vraie recette (tableau de bord).
    const sold: DraftLine[] = draft.sales.map((item) => ({
      kind: "unit",
      unitId: item.unitId,
      unitPrice: 0,
      note: null,
      modelName: item.name,
      refCode: item.ref ?? "",
      size: item.size || null,
    }));
    const saleWeights = draft.sales.map((item) => listPrice.get(item.unitId) ?? 0);
    return [
      ...rental,
      ...spreadOutfitPrice(sold, Number(draft.salePrice) || 0, saleWeights),
    ];
  }, [draft.slots, draft.price, draft.sales, draft.salePrice, listPrice]);

  // Le prix FINAL : la location plus la vente.
  const total = (Number(draft.price) || 0) + (Number(draft.salePrice) || 0);
  // `amount_paid` en base : le versement TOTAL, location et vente ensemble.
  const totalPaid = (Number(draft.paid) || 0) + (Number(draft.salePaid) || 0);
  const balance = total - totalPaid;
  const showRental = !saleOnly || Boolean(draft.price || draft.paid);
  const showSale =
    draft.sales.length > 0 || Boolean(draft.salePrice || draft.salePaid);
  const splitPayment = showRental && showSale;

  const takenSlots = draft.slots.filter(
    (s) => s.unitId && (busy.has(s.unitId) || holds.has(s.unitId)),
  );

  function collectIssues(): Issues {
    const parsed = orderSchema.safeParse({
      customer_name: draft.customerName,
      customer_phone: draft.customerPhone,
      event_date: draft.eventDate,
      pickup_date: sendPickup,
      return_due_date: sendReturn,
      discount: 0,
      amount_paid: draft.paid,
      caution_amount: draft.caution,
      notes: draft.notes,
      lines: toPayload(lines),
    });

    const issues: Issues = {};
    if (!parsed.success) {
      for (const [field, key] of Object.entries(fieldErrorsOf(parsed.error))) {
        issues[field] = { key };
      }
    }
    // Une date oubliée ne fait pas trois erreurs.
    if (issues.event_date) {
      delete issues.pickup_date;
      delete issues.return_due_date;
    }
    // Une taille choisie sans pièce : la case attend sa pièce du stock.
    draft.slots.forEach((slot, index) => {
      if (
        sizedSlot(index) &&
        slot.size.trim() &&
        !slot.unitId &&
        !slot.name.trim()
      ) {
        issues[`part_${index}`] = {
          key: "errors.partNeedsStock",
          values: { part: slotLabel(index), size: slot.size.trim() },
        };
      }
    });
    // « Retouche » cochée sans rien dire au tailleur.
    draft.slots.forEach((slot, index) => {
      if (slot.name.trim() && slot.alteration && !slot.alteration.note.trim()) {
        issues[`alt_${index}`] = { key: "alterations.errors.noteRequired" };
      }
    });
    // Retouche tapée en premier, pantalon jamais choisi : elle serait perdue
    // (seules les cases nommées partent en lignes).
    const pants = draft.slots[PANTS_SLOT];
    // L'erreur va sous la case Pantalon, dans la tenue : c'est là qu'on agit.
    if (
      pants &&
      !pants.name.trim() &&
      isRealAlterationNote(pants.alteration?.note) &&
      !issues[`part_${PANTS_SLOT}`]
    ) {
      issues[`part_${PANTS_SLOT}`] = { key: "alterations.errors.pantsRequired" };
    }
    if (draft.price.trim() && !(Number(draft.price) >= 0)) {
      issues.price = { key: "errors.numberInvalid" };
    }
    if (draft.salePrice.trim() && !(Number(draft.salePrice) >= 0)) {
      issues.sale_price = { key: "errors.numberInvalid" };
    }
    if (draft.salePaid.trim() && !(Number(draft.salePaid) >= 0)) {
      issues.sale_amount_paid = { key: "errors.numberInvalid" };
    }
    // Un article vendu entre-temps (ou plus en état) : à retirer.
    if (draft.sales.some((item) => saleBlockReason(item.unitId))) {
      issues.sales = { key: "orders.sale.removeBlocked" };
    }
    if (!issues.lines && takenSlots.length > 0) {
      issues.lines = {
        key: "errors.linesTaken",
        values: { count: formatNumber(takenSlots.length, locale) },
      };
    }
    return issues;
  }

  const issues: Issues = attempted ? collectIssues() : {};
  if (serverIssue && !issues.lines) issues.lines = serverIssue;
  const issueCount = Object.keys(issues).length;
  const issueText = (field: string) => {
    const issue = issues[field];
    return issue ? t(issue.key, issue.values) : null;
  };

  // --- gestes ---------------------------------------------------------------
  function onEventDateChange(value: string) {
    setServerIssue(null);
    if (!value || draft.datesTouched) {
      updateDraft({ eventDate: value });
      return;
    }
    const w = defaultWindow(
      value,
      settings.days_before_event,
      settings.days_after_event,
    );
    updateDraft({ eventDate: value, pickup: w.pickup, returnDue: w.returnDue });
  }

  function setSlot(index: number, patch: Partial<Slot>) {
    setServerIssue(null);
    const slots = store.get().slots.map((s, i) => {
      if (i !== index) return s;
      const next = { ...s, ...patch };
      // Une AUTRE pièce du stock dans la case : l'étiquette déjà imprimée
      // nommait l'ancienne. La retouche repart neuve, note gardée.
      if (
        "unitId" in patch &&
        patch.unitId !== s.unitId &&
        s.alteration?.id &&
        !("alteration" in patch)
      ) {
        next.alteration = { id: null, note: s.alteration.note, done: false };
      }
      return next;
    });
    updateDraft({ slots });
  }

  function toggleAlteration(index: number) {
    const slot = store.get().slots[index];
    setSlot(index, {
      alteration: slot.alteration ? null : { id: null, note: "", done: false },
    });
    if (!slot.alteration) {
      // Le champ apparaît : le curseur y va, le clavier s'ouvre.
      requestAnimationFrame(() => document.getElementById(`q-alt-${index}`)?.focus());
    }
  }

  /**
   * La note de retouche du pantalon, toujours ouverte : la taper CRÉE la
   * retouche, la vider la retire (le « décocher » d'avant).
   */
  function setPantsNote(note: string) {
    const prev = store.get().slots[PANTS_SLOT]?.alteration ?? null;
    setSlot(PANTS_SLOT, {
      alteration: note.trim()
        ? { id: prev?.id ?? null, note, done: prev?.done ?? false }
        : null,
    });
  }

  function removeSlot(index: number) {
    updateDraft({ slots: store.get().slots.filter((_, i) => i !== index) });
  }

  /** Un article VENDU scanné ou choisi dans la liste. Lu dans le store : la liste en ajoute plusieurs d'un coup. */
  function addSale(id: number) {
    setServerIssue(null);
    const current = store.get();
    const found = saleCatalog.saleUnits.get(id);
    if (!found || current.sales.some((item) => item.unitId === id)) return;
    const item: SaleItem = {
      unitId: id,
      name: found.name,
      size: found.unit.size ?? "",
      ref: found.unit.ref_code,
      stockPrice: found.price,
    };
    updateDraft({ sales: [...current.sales, item] });
  }

  function removeSale(id: number) {
    setServerIssue(null);
    updateDraft({ sales: store.get().sales.filter((item) => item.unitId !== id) });
  }

  function reset(keepDate: boolean) {
    const d = store.get();
    store.set(
      keepDate
        ? {
            ...EMPTY_DRAFT,
            eventDate: d.eventDate,
            pickup: d.pickup,
            returnDue: d.returnDue,
            datesTouched: d.datesTouched,
          }
        : EMPTY_DRAFT,
    );
    setAttempted(false);
    setServerIssue(null);
    setGeneralError(null);
  }

  /**
   * « En attente » : le client en cours est mis de côté, le formulaire se vide
   * pour le suivant. Il faut son nom — c'est ce que dit sa puce.
   */
  function parkCurrent() {
    const current = store.get();
    const name = current.customerName.trim();
    if (!name) {
      // Le nom seul : les autres champs manquants n'empêchent pas d'attendre.
      toast(t("orders.parked.needName"));
      const el = document.getElementById("q-name");
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      el?.focus({ preventScroll: true });
      return;
    }
    park(current);
    reset(false);
    setShowDates(false);
    toast(t("orders.parked.parkedToast", { name }));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /**
   * Le raccourci du message « Commande enregistrée » quand la saisie continue :
   * son bon, à imprimer. Vente seule : pas de bon, on ouvre la fiche. Affiché
   * plus longtemps qu'un message ordinaire : il faut le temps de le toucher.
   */
  function savedToastOptions(orderId: number | undefined) {
    if (!orderId) return undefined;
    const href = saleOnly ? `/commandes/${orderId}` : `/imprimer/commande/${orderId}`;
    return {
      duration: 10_000,
      action: {
        label: t(saleOnly ? "orders.quick.view" : "print.print"),
        onClick: () => router.push(href),
      },
    };
  }

  /**
   * Ouvre un client en attente — il reste dans la file ; celui en cours, s'il y
   * en a un, y retourne. `savedName` : la commande qu'on vient d'enregistrer,
   * pour le dire.
   */
  async function resumeParked(id: string, savedName?: string, savedId?: number) {
    const savedOptions = savedToastOptions(savedId);
    const opened = await openParked(id);
    if (!opened.ok) {
      if (savedName) {
        toast.success(t("orders.quick.savedToast", { name: savedName }), savedOptions);
      }
      toast.error(t("orders.parked.takenError"));
      return;
    }
    const next = opened.draft;
    // Lu APRÈS l'ouverture : ce qu'on a tapé pendant l'attente n'est pas perdu.
    const current = store.get();
    // Déjà ouvert ici, et personne ne l'a changé ailleurs : la saisie en cours
    // est la bonne, avec ce qui n'a pas encore été remis en attente.
    const same = current.parkedId === id && current.parkedRev === next.parkedRev;
    if (!same) {
      // Une saisie sans nom n'est pas perdue : sa puce dira « ? ».
      if (isDirty(current)) {
        park(current.customerName.trim() ? current : { ...current, customerName: "?" });
      }
      store.set(next);
    }
    setAttempted(false);
    setServerIssue(null);
    setGeneralError(null);
    setShowDates(false);
    const nextName = next.customerName.trim();
    if (savedName) {
      toast.success(
        t("orders.parked.savedResumeToast", { name: savedName, next: nextName }),
        savedOptions,
      );
    } else {
      toast(t("orders.parked.resumedToast", { name: nextName }));
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /**
   * « Enregistrer » alors que des clients ATTENDENT : on n'ouvre pas le bon
   * (le message propose de l'imprimer). Un seul client → la saisie le reprend
   * aussitôt ; plusieurs → la page « En attente », pour choisir lequel. Rend
   * `false` si personne n'attend.
   *
   * Seuls comptent les clients que CETTE personne a mis en attente : ceux
   * d'un collègue restent à lui, on ne les lui prend pas en enregistrant. Ni
   * ceux dont la commande attend le réseau : ils sont servis.
   */
  async function continueWithWaiting(
    savedName: string,
    { savedId, fullNavigation = false }: { savedId?: number; fullNavigation?: boolean } = {},
  ): Promise<boolean> {
    const queued = new Set(
      (await getOutbox()).flatMap(({ op }) => (op.kind === "order" ? [op.opId] : [])),
    );
    const waiting = getParked().filter((p) => p.mine && !queued.has(p.id));
    if (waiting.length === 0) return false;
    reset(false);
    setShowDates(false);
    if (waiting.length === 1) {
      void resumeParked(waiting[0].id, savedName, savedId);
      return true;
    }
    toast.success(
      t("orders.quick.savedToast", { name: savedName }),
      savedToastOptions(savedId),
    );
    if (fullNavigation) {
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- navigation COMPLÈTE voulue : sans réseau, seul le service worker peut servir la page.
      window.location.assign(`/${locale}/commandes/en-attente`);
    } else {
      router.push("/commandes/en-attente");
    }
    return true;
  }

  // Arrivée depuis la page « En attente » (`?attente=<id>`) : ce client-là
  // revient dans la saisie. L'adresse est nettoyée, un rechargement ne le
  // reprend pas deux fois.
  useEffect(() => {
    if (edit || !localReady) return;
    const id = new URLSearchParams(window.location.search).get("attente");
    if (!id) return;
    // `history.replaceState`, pas `router.replace` : une navigation
    // interromprait la reprise en cours (Server Action), et le client serait
    // effacé de la file sans revenir dans la saisie.
    window.history.replaceState(null, "", `/${locale}/commandes/nouvelle`);
    queueMicrotask(() => void resumeParked(id));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une seule fois, une fois le brouillon du téléphone relu.
  }, [edit, localReady]);

  // --- listes à cocher -------------------------------------------------------
  // `n` change à chaque ouverture : la liste est remontée et repart de la case.
  const [picker, setPicker] = useState<{
    index: number;
    n: number;
    open: boolean;
    /** « + Article à vendre » : la liste ne montre que le stock de VENTE. */
  } | null>(null);
  const [sizePicker, setSizePicker] = useState<{
    index: number;
    n: number;
    open: boolean;
  } | null>(null);

  // Les noms des clients, normalisés une fois — pas à chaque lettre tapée.
  const customerIndex = useMemo(
    () => customers.map((c) => ({ c, n: normalizeSearch(c.name) })),
    [customers],
  );

  const pickedUnits = new Set(draft.slots.map((s) => s.unitId).filter(Boolean));

  /** Pièces du stock par id, avec leur nom affiché et leur prix. */
  const unitIndex = useMemo(() => {
    const map = new Map<
      number,
      {
        model: PickerModel;
        unit: PickerModel["units"][number];
        name: string;
        price: number;
      }
    >();
    for (const model of models) {
      const name =
        (locale === "ar" ? model.name_ar : model.name_fr) || model.name_fr;
      for (const unit of model.units) {
        // Le stock de VENTE a son propre bloc (`SaleItemsSection`) : les
        // cases de la tenue ne proposent que la location.
        if (model.purpose === "vente") continue;
        // Une paire vendue par UNE AUTRE commande a quitté la boutique : elle
        // n'est plus proposée nulle part. Celle de la commande qu'on modifie
        // reste, sinon elle disparaîtrait de sa propre case.
        if (unit.sold_order_id && unit.sold_order_id !== edit?.orderId) continue;
        map.set(unit.id, {
          model,
          unit,
          name,
          price: resolveUnitPrice(model, unit),
        });
      }
    }
    return map;
  }, [models, locale, edit?.orderId]);

  /** Pourquoi une pièce ne peut pas être prise, pour la case `index`. */
  function unitState(id: number, index: number) {
    const { unit } = unitIndex.get(id)!;
    const own = draft.slots[index] as Slot | undefined;
    const blocked = busy.get(id);
    const heldBy = holds.get(id);
    const material = unit.status !== "disponible";
    const elsewhere = pickedUnits.has(id) && own?.unitId !== id;

    let reason: string | null = null;
    if (!windowValid) reason = t("orders.quick.dateFirst");
    else if (material)
      reason = t(
        unit.status === "nettoyage" ? "stock.cleaning" : "stock.repair",
      );
    else if (blocked?.late)
      reason = t("orders.unitLate", { no: blocked.orderNo ?? "?" });
    else if (blocked)
      reason = blocked.freeFrom
        ? t("orders.freeFrom", { date: formatDate(blocked.freeFrom, locale) })
        : t("orders.takenOnDates");
    else if (heldBy !== undefined)
      reason = t("orders.parked.heldBy", { name: heldBy });

    // `taken` : la pièce n'est pas libre sur ces dates (ou pas en état), ou
    // un client en attente la tient.
    return {
      reason,
      taken: material || Boolean(blocked) || heldBy !== undefined,
      elsewhere,
    };
  }

  /** Cette pièce du stock va-t-elle dans la case `index` ? */
  function unitFitsSlot(
    index: number,
    model: PickerModel,
    unit: PickerModel["units"][number],
  ): boolean {
    const part = partOfSlot(index);
    if (part) return (unit.part ?? model.category_slug) === part;
    const slotNo = catalogSlotOf(index);
    return Boolean(
      slotNo && SLOT_CATEGORIES[slotNo]?.includes(model.category_slug ?? ""),
    );
  }

  /** Les tailles proposées : la série habituelle, plus celles du stock (M, L…). */
  function slotSizes(index: number): string[] {
    const series = partOfSlot(index)
      ? SUIT_SIZES
      : index === SHIRT_SLOT || index === JABADOR_SLOT
        ? ORDER_SHIRT_SIZES
        : index === SHOES_SLOT
          ? sizeSeries("chaussures")
          : [];
    const stock: string[] = [];
    for (const { model, unit } of unitIndex.values()) {
      if (unitFitsSlot(index, model, unit) && unit.size) stock.push(unit.size);
    }
    return sortSizes([...series, ...stock]);
  }

  /** La photo d'une pièce du stock choisie ; `undefined` hors stock (pas de vignette). */
  function slotPhoto(unitId: number | null | undefined): string | null | undefined {
    if (!unitId) return undefined;
    const entry = unitIndex.get(unitId);
    return entry ? entry.model.photo_path : undefined;
  }

  function pickerOptions(index: number): PickerOption[] {
    const slotNo = catalogSlotOf(index);
    // Une pièce EN PLUS peut être n'importe quoi : tout est proposé.
    const extra = slotNo === null;
    const options: PickerOption[] = [];

    const unitOption = (id: number, featured: boolean): PickerOption => {
      const { model, unit, name, price } = unitIndex.get(id)!;
      const { reason, taken, elsewhere } = unitState(id, index);
      // Le NOM seulement, à la demande du client : la référence encombrait la
      // ligne. Elle reste trouvable par la recherche.
      const label = unit.part ? `${name} · ${partLabel(unit.part)}` : name;
      return {
        key: `u:${id}`,
        label,
        search: `${label} ${unit.ref_code}`,
        secondary: (
          <>
            <Package
              className="text-gold-strong me-1 inline size-3"
              aria-hidden
            />
            {unit.size && `${t("stock.size")} ${unit.size}`}
            {reason && (
              <span className="text-warning-foreground"> · {reason}</span>
            )}
          </>
        ),
        trailing: <span className="tabular">{formatMoney(price, locale)}</span>,
        // Le vêtement en vignette : l'équipe le reconnaît sans lire la référence.
        photo: model.photo_path,
        disabled: !windowValid || elsewhere || taken,
        featured,
      };
    };

    // Veste, gilet, pantalon, chemise, jabador et chaussures : les pièces du stock de
    // CETTE case, dans la taille choisie.
    // L'équipe FAIT DÉFILER plutôt que de chercher : les pièces libres
    // d'abord, rangées par taille puis par référence.
    const size = sizedSlot(index)
      ? (draft.slots[index]?.size.trim() ?? "")
      : "";
    const stockOnly =
      Boolean(partOfSlot(index)) ||
      (slotNo !== null && STOCK_ONLY_SLOTS.has(slotNo));
    if (stockOnly || size) {
      const rows: { option: PickerOption; size: string; ref: string }[] = [];
      for (const [id, { model, unit }] of unitIndex) {
        if (!unitFitsSlot(index, model, unit)) continue;
        if (size && (unit.size ?? "").trim() !== size) continue;
        rows.push({
          option: unitOption(id, true),
          size: unit.size ?? "",
          ref: unit.ref_code ?? "",
        });
      }
      rows.sort(
        (a, b) =>
          Number(Boolean(a.option.disabled)) -
            Number(Boolean(b.option.disabled)) ||
          a.size.localeCompare(b.size, undefined, { numeric: true }) ||
          a.ref.localeCompare(b.ref, undefined, { numeric: true }),
      );
      options.push(...rows.map((r) => r.option));
      // Chemise et Jabador : après les pièces du stock, les noms de SA liste
      // dans cette taille — le geste marche même stock vide. Une taille
      // absente de sa liste (Jabador XXL) montre toute la liste plutôt que rien.
      if (!stockOnly) {
        const own = items.filter((item) => item.slot === slotNo);
        const sized = own.filter((item) => labelHasSize(item.label, size));
        for (const item of sized.length ? sized : own) {
          options.push({
            key: `h:${item.label}`,
            label: item.label,
            featured: true,
          });
        }
      }
      return options;
    }

    // 1. Le stock d'abord : c'est la seule pièce dont on garantit les dates.
    for (const [id, { model }] of unitIndex) {
      const featured =
        extra ||
        Boolean(
          slotNo &&
          SLOT_CATEGORIES[slotNo]?.includes(model.category_slug ?? ""),
        );
      options.push(unitOption(id, featured));
    }

    // 2. Ses vêtements déjà saisis — ceux de CETTE case montrés d'office.
    // Dans l'ordre de SES listes (`item-catalog`), pas l'ordre alphabétique.
    for (const item of items) {
      options.push({
        key: `h:${item.label}`,
        label: item.label,
        featured: extra || item.slot === slotNo,
      });
    }
    return options;
  }

  /** La valeur actuelle d'une case, sous forme de clé de la liste. */
  function selectedKeys(index: number): string[] {
    const slot = draft.slots[index] as Slot | undefined;
    if (!slot) return [];
    if (slot.unitId) return [`u:${slot.unitId}`];
    const name = slot.name.trim();
    if (!name) return [];
    const known = items.find(
      (i) => normalizeSearch(i.label) === normalizeSearch(name),
    );
    return [known ? `h:${known.label}` : NEW_KEY + name];
  }

  /** Une pièce du stock, prête à remplir une case. */
  function unitSlot(id: number): Partial<Slot> | null {
    const found = unitIndex.get(id);
    if (!found) return null;
    return {
      name: found.unit.part
        ? `${found.name} · ${partLabel(found.unit.part)}`
        : found.name,
      size: found.unit.size ?? "",
      unitId: found.unit.id,
      ref: found.unit.ref_code,
      stockPrice: found.price,
      external: null,
    };
  }

  /** Une clé cochée → de quoi remplir une case. */
  function slotFromKey(key: string): Partial<Slot> | null {
    if (key.startsWith(NEW_KEY)) {
      return {
        name: key.slice(NEW_KEY.length),
        unitId: null,
        ref: null,
        stockPrice: null,
        external: null,
      };
    }
    if (key.startsWith("h:")) {
      return {
        name: key.slice(2),
        unitId: null,
        ref: null,
        stockPrice: null,
        external: null,
      };
    }
    return unitSlot(Number(key.slice(2)));
  }

  /**
   * Applique la liste cochée à une case. Comme dans AppSheet on peut en cocher
   * PLUSIEURS : la première remplit la case, les suivantes deviennent des
   * pièces en plus — deux cravates, une ceinture. Les cases fixes, elles, se
   * remplissent d'un seul toucher (`instant`) : une pièce à la fois.
   */
  function applyPicked(index: number, keys: string[]) {
    setServerIssue(null);
    const picks = keys
      .map(slotFromKey)
      .filter((pick): pick is Partial<Slot> => pick !== null);
    const slots = [...store.get().slots];
    const base = slots[index];
    // La taille venait de la pièce du stock : elle part avec elle.
    const keptSize = base.unitId ? "" : base.size;

    if (!picks.length) {
      slots[index] = {
        ...base,
        name: "",
        unitId: null,
        ref: null,
        stockPrice: null,
        external: null,
        size: keptSize,
      };
    } else {
      const [first, ...rest] = picks;
      // Chemise, Jabador : « Jabador M - Vert » choisi sans taille donne M.
      const named =
        !first.unitId &&
        !keptSize &&
        (index === SHIRT_SLOT || index === JABADOR_SLOT)
          ? (sizeInLabel(first.name ?? "", slotSizes(index)) ?? "")
          : "";
      slots[index] = {
        ...base,
        ...first,
        size: first.unitId ? (first.size ?? "") : keptSize || named,
      };
      for (const more of rest) slots.push({ ...EMPTY_SLOT, ...more });
    }
    updateDraft({ slots });
    setPicker((p) => (p ? { ...p, open: false } : p));
  }

  /**
   * UN SEUL tiroir à la fois. Taille choisie, le tiroir des tailles est encore
   * en train de se refermer quand l'employé touche la pièce : deux tiroirs
   * Radix se croisaient alors, et la liste des pièces ne répondait plus au
   * toucher (le bug « taille d'abord → impossible de choisir la pièce »).
   * Ouvrir l'un retire donc l'autre aussitôt, sans attendre son animation.
   */
  function openPicker(index: number) {
    setSizePicker(null);
    setPicker((p) => ({ index, n: (p?.n ?? 0) + 1, open: true }));
  }

  function openSizePicker(index: number) {
    setPicker(null);
    setSizePicker((p) => ({ index, n: (p?.n ?? 0) + 1, open: true }));
  }

  function closePicker() {
    if (!picker) return;
    // « + Autre pièce » refermé sans rien choisir : pas de case vide qui traîne.
    const slot = store.get().slots[picker.index];
    if (picker.index >= FIXED_SLOTS && slot && !slot.name.trim())
      removeSlot(picker.index);
    setPicker({ ...picker, open: false });
  }

  /**
   * « + Autre pièce » : une case en plus, et sa liste
   * ouverte d'emblée.
   *
   * Une case en plus restée VIDE est reprise au lieu d'en ajouter une autre :
   * un double toucher — ou le « clic fantôme » du téléphone pendant que la
   * liste s'ouvre — ajoutait sinon deux cases.
   */
  function addSlotAndPick() {
    const slots = store.get().slots;
    let index = slots.findIndex((s, i) => i >= FIXED_SLOTS && !s.name.trim());
    if (index === -1) {
      index = slots.length;
      updateDraft({ slots: [...slots, EMPTY_SLOT] });
    }
    setSizePicker(null);
    setPicker((p) => ({ index, n: (p?.n ?? 0) + 1, open: true }));
  }

  /**
   * La taille d'une partie du costume — choisie AVANT la pièce, elle filtre sa
   * liste. Une pièce déjà choisie d'une autre taille s'en va : la case garde
   * la taille, et attend la bonne pièce.
   */
  function pickSize(index: number, value: string) {
    const slot = store.get().slots[index];
    const stale =
      slot.unitId &&
      (unitIndex.get(slot.unitId)?.unit.size ?? "").trim() !== value;
    setSlot(
      index,
      stale
        ? {
            size: value,
            name: "",
            unitId: null,
            ref: null,
            stockPrice: null,
            external: null,
          }
        : { size: value },
    );
    setSizePicker((p) => (p ? { ...p, open: false } : p));
  }

  /** « Veste · Taille 50 » — le titre de la liste d'une case à taille. */
  const sizedTitle = (index: number) => {
    const size = draft.slots[index]?.size.trim();
    const label = slotLabel(index);
    return size ? `${label} · ${t("stock.size")} ${size}` : label;
  };

  const customerOptions: SuggestOption[] = (() => {
    const q = normalizeSearch(draft.customerName);
    if (q.length < 2) return [];
    return customerIndex
      .filter(
        ({ c, n }) =>
          n.includes(q) && !(n === q && (c.phone ?? "") === draft.customerPhone),
      )
      .slice(0, MAX_SUGGESTIONS)
      .map(({ c }) => ({
        key: `${c.name}|${c.phone ?? ""}`,
        primary: <HighlightText text={c.name} q={draft.customerName} />,
        secondary: c.phone ? <bdi dir="ltr">{c.phone}</bdi> : undefined,
        onPick: () =>
          updateDraft({ customerName: c.name, customerPhone: c.phone ?? "" }),
      }));
  })();

  // --- envoi ----------------------------------------------------------------
  function revealFirst(found: Issues) {
    flushSync(() => {
      setAttempted(true);
      if (found.pickup_date || found.return_due_date) setShowDates(true);
    });
    const target = FIELD_TARGETS.find(([field]) => found[field]);
    const el = target ? document.getElementById(target[1]) : null;
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.focus({ preventScroll: true });
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const another = submitter?.getAttribute("value") === "another";

    const found = collectIssues();
    if (Object.keys(found).length > 0) {
      revealFirst(found);
      return;
    }

    setServerIssue(null);
    setGeneralError(null);
    // La saisie telle quelle, avant tout gel : c'est elle qu'on garde si la
    // commande part en file.
    const typed = store.get();
    // Identifiant tiré UNE fois : en ligne comme en file. Si la réponse se
    // perd après que la base a créé la commande, le renvoi ne la recrée pas.
    // Un client EN ATTENTE a déjà le sien : une seule commande par client.
    const parkedId = edit ? null : typed.parkedId;
    const opId = parkedId ?? crypto.randomUUID();
    const formData = new FormData();
    formData.set("locale", locale);
    // « Enregistrer » d'une NOUVELLE commande : l'action redirige elle-même
    // vers le bon à imprimer (un seul aller-retour). Les autres cas restent sur place
    // ou choisissent leur page : ils veulent le résultat.
    // Des clients attendent : la saisie choisit elle-même où aller (voir
    // `continueWithWaiting`), l'action ne redirige donc pas.
    // Un client en attente enregistré doit aussi quitter la file du téléphone.
    const redirects =
      !edit && !another && !parkedId && !getParked().some((p) => p.mine);
    if (!redirects) formData.set("return_id", "1");
    if (edit) formData.set("id", String(edit.orderId));
    formData.set("customer_name", draft.customerName);
    formData.set("customer_phone", draft.customerPhone);
    formData.set("event_date", draft.eventDate);
    formData.set("pickup_date", sendPickup);
    formData.set("return_due_date", sendReturn);
    formData.set("discount", "0");
    formData.set("amount_paid", String(totalPaid));
    formData.set("sale_amount_paid", draft.salePaid);
    formData.set("caution_amount", draft.caution);
    formData.set("notes", draft.notes);
    formData.set("picked_up", draft.pickedUp ? "1" : "0");
    formData.set("returned", draft.returned ? "1" : "0");
    formData.set("lines", JSON.stringify(toPayload(lines)));
    if (edit) formData.set("expected_version", String(edit.version));
    else formData.set("client_op_id", opId);
    if (parkedId) {
      formData.set("parked_id", parkedId);
      formData.set("parked_rev", typed.parkedRev ?? "");
    }
    const name = draft.customerName.trim();

    /**
     * Pas de réseau : la commande devient PROVISOIRE. Elle attend dans la file
     * et la base la confirmera — ou la refusera, pièce déjà louée — au retour
     * du réseau. L'écran le dit sans détour : on ne promet pas la tenue.
     */
    const queueProvisional = async () => {
      const fields: Record<string, string> = {};
      for (const [key, value] of formData.entries()) {
        if (typeof value === "string" && !["locale", "return_id", "id", "client_op_id", "expected_version"].includes(key)) {
          fields[key] = value;
        }
      }
      const summary = {
        customerName: name,
        eventDate: draft.eventDate,
        pickup: sendPickup,
        returnDue: sendReturn,
        unitIds: [...unitIdsIn(lines)],
      };
      if (edit) {
        await queueOp(
          {
            kind: "orderEdit",
            orderId: edit.orderId,
            orderNo: edit.orderNo,
            expectedVersion: edit.version,
            fields,
            draft: typed,
            summary,
          },
          t("offline.orderEditTitle", { no: edit.orderNo, name }),
        );
        toast(t("offline.queuedToast"));
        // Navigation complète : sans réseau, le service worker sert la fiche
        // hors ligne.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- navigation COMPLÈTE voulue : sans réseau, seul le service worker peut servir la page hors ligne.
        window.location.assign(`/${locale}/commandes/${edit.orderId}`);
        return;
      }
      await queueOp(
        { kind: "order", opId, fields, draft: typed, summary },
        t("offline.orderTitle", { name, date: formatDate(draft.eventDate, locale) }),
      );
      setFrozen(null);
      if (!another && (await continueWithWaiting(name, { fullNavigation: true }))) {
        toast(t("offline.queuedToast"));
        return;
      }
      reset(another);
      toast(t("offline.queuedToast"));
      window.scrollTo({ top: 0, behavior: "smooth" });
    };

    if (!navigator.onLine) {
      startTransition(queueProvisional);
      return;
    }

    // Le brouillon du téléphone est vidé TOUT DE SUITE : la redirection
    // démonte le formulaire, il n'y aurait plus de « après » pour le faire.
    // L'écran, lui, garde la saisie figée pendant l'envoi, et tout revient
    // si le serveur refuse.
    const saved = redirects ? store.get() : null;
    if (saved) {
      setFrozen(saved);
      store.set(EMPTY_DRAFT);
    }

    startTransition(async () => {
      const restore = () => {
        if (!saved) return;
        store.set(saved);
        setFrozen(null);
      };
      let result: Awaited<ReturnType<typeof createOrder>>;
      try {
        // Sa dernière modification d'abord : la base compare les versions.
        if (parkedId) await syncParked(parkedId);
        result = await (edit ? updateOrder(formData) : createOrder(formData));
      } catch (error) {
        // La redirection de l'action passe par ici sous forme d'erreur
        // spéciale de Next : on la laisse filer, le bon s'affiche.
        unstable_rethrow(error);
        restore();
        // Réseau coupé en route : la commande part en file, provisoire.
        if (isNetworkError(error)) {
          await queueProvisional();
          return;
        }
        // L'action a planté côté serveur (exception, page de redirection en
        // erreur…) : la trace complète va dans la console du navigateur.
        console.error("[commande] l'action a échoué :", error);
        setGeneralError({
          key: "errors.generic",
          detail:
            process.env.NODE_ENV === "development"
              ? error instanceof Error
                ? `${error.name}: ${error.message}`
                : String(error)
              : undefined,
        });
        return;
      }
      // Redirigé : le bon s'affiche, rien d'autre à faire ici.
      if (!result) return;
      if (!result.ok) restore();

      if (result.ok && edit) {
        toast.success(t("orders.edit.savedToast", { name }));
        router.push(`/commandes/${edit.orderId}`);
        return;
      }
      // Les pièces qu'on vient de réserver ne sont plus libres : le client suivant,
      // souvent aux mêmes dates, ne doit pas se les voir proposer.
      if (result.ok) setRecheck((n) => n + 1);
      if (result.ok && parkedId) settle(parkedId);
      if (result.ok && !another && (await continueWithWaiting(name, { savedId: result.id }))) return;
      if (result.ok && !another && result.id) {
        // Plus personne n'attend : le bon à imprimer, comme la redirection de
        // `createOrder`.
        reset(false);
        router.push(
          saleOnly
            ? `/commandes/${result.id}`
            : `/imprimer/commande/${result.id}?nouvelle=1`,
        );
        return;
      }
      if (result.ok) {
        // « Enregistrer » seul est redirigé par l'action : ici, c'est
        // « + Autre » — même mariage, client suivant : on garde la date.
        reset(true);
        toast.success(
          t("orders.quick.savedToast", { name }),
          savedToastOptions(result.id),
        );
        window.scrollTo({ top: 0, behavior: "smooth" });
        // Le client suivant commence, lui aussi, par la retouche.
        document
          .getElementById(`q-alt-${PANTS_SLOT}`)
          ?.focus({ preventScroll: true });
        return;
      }

      if (result.error.startsWith("errors.unitUnavailable")) {
        // Un collègue a pris la pièce entre-temps : on relit la disponibilité,
        // et le catalogue (un article vendu entre-temps disparaît de la vente).
        setRecheck((n) => n + 1);
        router.refresh();
        setServerIssue({ key: result.error, values: result.values });
        revealFirst({ lines: { key: result.error } });
        return;
      }
      if (result.fieldErrors && Object.keys(result.fieldErrors).length > 0) {
        const fromServer: Issues = {};
        for (const [field, key] of Object.entries(result.fieldErrors)) {
          fromServer[field] = { key };
        }
        revealFirst(fromServer);
        return;
      }
      if (result.error === "errors.generic") {
        console.error("[commande] refusée par le serveur :", result);
      }
      setGeneralError({ key: result.error, values: result.values, detail: result.detail });
    });
  }

  /** Entrée = champ suivant, comme dans un tableur — jamais un envoi accidentel. */
  function onKeyDown(event: React.KeyboardEvent<HTMLFormElement>) {
    if (event.key !== "Enter" || event.defaultPrevented) return;
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    // Les tiroirs (taille, liste) sont rendus en portail : React fait remonter
    // leur « Entrée » jusqu'ici. On ne touche qu'aux champs du formulaire même,
    // sinon le focus partait derrière le tiroir ouvert.
    if (!event.currentTarget.contains(target)) return;
    event.preventDefault();
    focusNextField(target);
  }

  /** La saisie d'une case : texte libre, taille puis pièce, ou liste. */
  function slotField(index: number) {
    const slot = draft.slots[index];
    const part = partOfSlot(index);
    const partIssue = issueText(`part_${index}`);
    return (
      <>
        {/* Accessoires : TEXTE LIBRE. Le patron ne les met pas en
            stock — « Ceinture + cravate rouge » se tape, ne se choisit
            pas. Une ancienne commande dont l'accessoire est une pièce
            du stock garde sa liste, pour ne pas perdre la pièce. */}
        {index === ACCESSORIES_SLOT && !slot.unitId ? (
          <Input
            id={`q-slot-${index}`}
            value={slot.name}
            placeholder={t("orders.quick.accessoryPlaceholder")}
            autoComplete="off"
            enterKeyHint="next"
            onChange={(e) =>
              setSlot(index, {
                name: e.target.value,
                unitId: null,
                ref: null,
                stockPrice: null,
                external: null,
              })
            }
            className="h-12 text-base"
          />
        ) : sizedSlot(index) ? (
          // La TAILLE d'abord, puis la pièce du stock dans cette taille.
          <div className="flex gap-2">
            <button
              type="button"
              id={`q-size-${index}`}
              aria-label={`${t("stock.size")} · ${slotLabel(index)}`}
              onClick={() => openSizePicker(index)}
              data-invalid={partIssue ? true : undefined}
              className="border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 data-[invalid=true]:border-destructive flex h-12 w-20 shrink-0 flex-col items-center justify-center rounded-md border outline-none focus-visible:ring-[3px]"
            >
              <span className="text-muted-foreground text-xs leading-none">
                {t("stock.size")}
              </span>
              {slot.size ? (
                <span className="tabular mt-0.5 max-w-full truncate px-1 text-base font-medium">
                  {slot.size}
                </span>
              ) : (
                <Plus
                  className="text-muted-foreground mt-0.5 size-4"
                  aria-hidden
                />
              )}
            </button>
            <PickerField
              id={`q-slot-${index}`}
              className="min-w-0 flex-1"
              value={slot.name}
              placeholder={t(
                part || index === SHOES_SLOT
                  ? "orders.quick.pickPart"
                  : "orders.quick.pickPlaceholder",
              )}
              onOpen={() => openPicker(index)}
              onClear={() => applyPicked(index, [])}
              photo={slotPhoto(slot.unitId)}
              invalid={
                Boolean(partIssue) || (!!issues.lines && index === 0)
              }
            />
          </div>
        ) : (
          <PickerField
            id={`q-slot-${index}`}
            value={slot.name}
            placeholder={t("orders.quick.pickPlaceholder")}
            onOpen={() => openPicker(index)}
            onClear={() => applyPicked(index, [])}
            photo={slotPhoto(slot.unitId)}
            // Une ancienne saisie avec sa taille à part (avant les
            // listes) : on la montre plutôt que de la perdre de vue.
            secondary={
              !slot.unitId && slot.size ? (
                <span className="text-muted-foreground">
                  {t("orders.quick.size")} {slot.size}
                </span>
              ) : undefined
            }
          />
        )}
      </>
    );
  }

  /** Sous une case : son erreur, et d'où vient la pièce (stock, prise…). */
  function slotStatus(index: number) {
    const slot = draft.slots[index];
    const partIssue = issueText(`part_${index}`);
    const taken = slot.unitId ? busy.get(slot.unitId) : undefined;
    const heldBy = slot.unitId ? holds.get(slot.unitId) : undefined;
    const warn = Boolean(taken) || heldBy !== undefined;
    return (
      <>
        {partIssue && (
          <p role="alert" className="text-destructive mt-1.5 text-sm">
            {partIssue}
          </p>
        )}

        {slot.unitId && (
          <p
            className={cn(
              "mt-1.5 flex items-center gap-1.5 text-xs",
              warn
                ? "text-warning-foreground font-medium"
                : "text-success",
            )}
          >
            {warn ? (
              <AlertTriangle
                className="size-3.5 shrink-0"
                aria-hidden
              />
            ) : (
              <Package className="size-3.5 shrink-0" aria-hidden />
            )}
            {t("orders.quick.fromStock")} <bdi>{slot.ref}</bdi>
            {slot.size && ` · ${t("stock.size")} ${slot.size}`}
            {taken &&
              ` · ${
                taken.freeFrom
                  ? t("orders.freeFrom", {
                      date: formatDate(taken.freeFrom, locale),
                    })
                  : t("orders.takenOnDates")
              }`}
            {!taken &&
              heldBy !== undefined &&
              ` · ${t("orders.parked.heldBy", { name: heldBy })}`}
          </p>
        )}
      </>
    );
  }

  const windowLabel = windowValid
    ? t("orders.window", {
        pickup: formatDate(pickup, locale),
        returnDue: formatDate(returnDue, locale),
      })
    : "";

  return (
    <form onSubmit={onSubmit} onKeyDown={onKeyDown} noValidate>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="font-heading text-xl font-medium">
          {edit
            ? t("orders.edit.title", { no: edit.orderNo })
            : t("orders.newTitle")}
        </h1>
        {!edit && isDirty(draft) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setClearOpen(true)}
            className="text-muted-foreground min-h-11"
          >
            <Eraser className="size-4" aria-hidden />
            {t("orders.quick.clear")}
          </Button>
        )}
      </div>

      {!edit && (
        <ParkedDraftsBar
          parked={parked}
          onResume={(id) => void resumeParked(id)}
          onDiscard={setDiscarding}
        />
      )}

      {resumed && (
        <Alert className="mb-4">
          <AlertCircle />
          <AlertDescription>{t("offline.resumedEdit")}</AlertDescription>
        </Alert>
      )}

      {/* --- Retouche pantalon -----------------------------------------------
          EN TOUT PREMIER : le patron commence par elle (sa colonne
          « Tailleur »). Une simple note, sans date ni pièce : le pantalon,
          lui, se choisit à sa place dans la tenue, sous la veste. */}
      {(!saleOnly || draft.slots[PANTS_SLOT]?.alteration) &&
        (() => {
          const pants = draft.slots[PANTS_SLOT];
          const altIssue = issueText(`alt_${PANTS_SLOT}`);
          return (
            <Section
              id="q-retouche"
              tone="gold"
              title={
                <span className="flex items-center gap-2">
                  <Scissors className="text-gold-strong size-5" aria-hidden />
                  {t("alterations.pantsTitle")}
                </span>
              }
              invalid={!!altIssue}
            >
              <p className="text-muted-foreground -mt-2 mb-4 text-sm">
                {t("alterations.pantsHint")}
              </p>
              <div className="space-y-3">
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label
                      htmlFor={`q-alt-${PANTS_SLOT}`}
                      className="text-sm font-medium"
                    >
                      {t("alterations.noteLabel")}
                    </label>
                    {pants.alteration?.done && (
                      <span className="bg-success-soft text-success-foreground inline-flex items-center gap-1 rounded-full px-2 text-[11px] leading-5">
                        <CircleCheck className="size-3" aria-hidden />
                        {t("alterations.status.taillee")}
                      </span>
                    )}
                  </div>
                  <Input
                    id={`q-alt-${PANTS_SLOT}`}
                    data-field
                    value={pants.alteration?.note ?? ""}
                    maxLength={200}
                    onChange={(e) => setPantsNote(e.target.value)}
                    placeholder={t("alterations.notePlaceholder")}
                    aria-invalid={altIssue ? true : undefined}
                    enterKeyHint="next"
                    autoComplete="off"
                    className="h-12 text-base"
                  />
                  {altIssue && (
                    <p role="alert" className="text-destructive mt-1.5 text-sm">
                      {altIssue}
                    </p>
                  )}
                </div>
              </div>
            </Section>
          );
        })()}

      {/* --- Client ---------------------------------------------------------- */}
      <Section id="q-client" tone="client" title={t("orders.customer")}>
        <FieldGroup>
          <Field data-invalid={!!issues.customer_name || undefined}>
            <FieldLabel htmlFor="q-name">
              {t("orders.customerName")}
              <RequiredMark />
            </FieldLabel>
            <SuggestInput
              id="q-name"
              value={draft.customerName}
              onValueChange={(v) => updateDraft({ customerName: v })}
              options={customerOptions}
              invalid={!!issues.customer_name}
              enterKeyHint="next"
              autoCapitalize="words"
              aria-required
            />
            {issues.customer_name && (
              <FieldError>{issueText("customer_name")}</FieldError>
            )}
          </Field>

          <Field data-invalid={!!issues.customer_phone || undefined}>
            <FieldLabel htmlFor="q-phone">
              {t("orders.quick.phoneOptional")}
            </FieldLabel>
            <Input
              id="q-phone"
              data-field
              type="tel"
              inputMode="tel"
              dir="ltr"
              value={draft.customerPhone}
              onChange={(e) => updateDraft({ customerPhone: e.target.value })}
              enterKeyHint="next"
              autoComplete="off"
              className="h-12 text-base"
              aria-invalid={!!issues.customer_phone || undefined}
            />
            {issues.customer_phone && (
              <FieldError>{issueText("customer_phone")}</FieldError>
            )}
          </Field>

          <Field data-invalid={!!issues.event_date || undefined}>
            <FieldLabel htmlFor="q-date">
              {saleOnly ? t("orders.saleDate") : t("orders.eventDate")}
              <RequiredMark />
            </FieldLabel>
            <DatePicker
              id="q-date"
              value={draft.eventDate}
              onChange={onEventDateChange}
              placeholder={t("common.pickDate")}
              invalid={!!issues.event_date}
              // Tant qu'elle manque, la date bloque toutes les pièces : on la
              // signale en or (pas en rouge, réservé aux erreurs).
              className={
                !draft.eventDate && !issues.event_date
                  ? "border-gold-strong bg-gold-soft hover:bg-gold-soft ring-gold-strong/30 ring-2 [&_svg]:text-gold-strong"
                  : undefined
              }
            />
            {issues.event_date ? (
              <FieldError>{issueText("event_date")}</FieldError>
            ) : (
              !draft.eventDate && (
                <p className="text-gold-strong flex items-center gap-1.5 text-sm font-medium">
                  <CalendarRange className="size-4 shrink-0" aria-hidden />
                  {t("orders.quick.dateFirstHint")}
                </p>
              )
            )}

            {saleOnly ? (
              <p className="text-muted-foreground flex items-center gap-1.5 text-sm">
                <Package className="text-gold-strong size-4 shrink-0" aria-hidden />
                {t("orders.saleOnlyHint")}
              </p>
            ) : windowLabel && (
              <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 text-sm">
                <span className="flex items-center gap-1.5">
                  <CalendarRange
                    className="text-gold-strong size-4 shrink-0"
                    aria-hidden
                  />
                  <span className="tabular">{windowLabel}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowDates((v) => !v)}
                  aria-expanded={showDates}
                  className="text-gold-strong min-h-11 underline underline-offset-4"
                >
                  {t("common.edit")}
                </button>
              </div>
            )}
          </Field>

          {draft.eventDate && showDates && !saleOnly && (
            <div className="grid grid-cols-2 gap-3">
              <Field data-invalid={!!issues.pickup_date || undefined}>
                <FieldLabel htmlFor="q-pickup">
                  {t("orders.pickupDate")}
                </FieldLabel>
                <DatePicker
                  id="q-pickup"
                  value={pickup}
                  onChange={(v) =>
                    updateDraft({ pickup: v, datesTouched: true })
                  }
                  invalid={!!issues.pickup_date}
                  disabledDays={
                    returnDue ? { after: toCalendarDate(returnDue) } : undefined
                  }
                />
                {issues.pickup_date && (
                  <FieldError>{issueText("pickup_date")}</FieldError>
                )}
              </Field>
              <Field data-invalid={!!issues.return_due_date || undefined}>
                <FieldLabel htmlFor="q-return">
                  {t("orders.returnDate")}
                </FieldLabel>
                <DatePicker
                  id="q-return"
                  value={returnDue}
                  onChange={(v) =>
                    updateDraft({ returnDue: v, datesTouched: true })
                  }
                  invalid={!!issues.return_due_date}
                  disabledDays={
                    pickup ? { before: toCalendarDate(pickup) } : undefined
                  }
                />
                {issues.return_due_date && (
                  <FieldError>{issueText("return_due_date")}</FieldError>
                )}
              </Field>
            </div>
          )}

          {/* « Allez valide » / « Retour valide » : les deux cases ✗/✓ de son
              formulaire. Le plus souvent laissées à ✗ — on les coche sur la
              fiche le jour J — mais un client qui réserve et emporte sa tenue
              dans la foulée se valide ici, sans rouvrir la commande. */}
          {/* Vente seule : rien ne revient. La base coche le retour avec la
              sortie ; la case « Retour » n'a rien à faire à l'écran. */}
          <div className={cn("grid gap-3", saleOnly ? "grid-cols-1" : "grid-cols-2")}>
            <FlagToggle
              icon={<Plane className="size-4 rtl:-scale-x-100" aria-hidden />}
              label={t("orders.pickedUp")}
              checked={draft.pickedUp}
              // Décocher la sortie décoche aussi le retour : une tenue ne
              // revient pas sans être partie.
              onChange={(v) =>
                updateDraft({ pickedUp: v, returned: v && draft.returned })
              }
            />
            {!saleOnly && (
              <FlagToggle
                icon={<CircleCheck className="size-4" aria-hidden />}
                label={t("orders.returned")}
                checked={draft.returned}
                onChange={(v) =>
                  updateDraft({ returned: v, pickedUp: v || draft.pickedUp })
                }
              />
            )}
          </div>
        </FieldGroup>
      </Section>

      {/* --- Tenue -----------------------------------------------------------
          Les cases de son AppSheet : on TOUCHE une case, on coche dans la
          liste, « Valider ». Plus rien à taper pour un vêtement déjà connu. */}
      <Section
        id="q-outfit"
        tone="outfit"
        title={
          <>
            {t("orders.quick.outfit")}
            <RequiredMark />
          </>
        }
        invalid={!!issues.lines}
        aside={
          isChecking ? <Spinner className="text-muted-foreground" /> : null
        }
      >
        <p className="text-muted-foreground -mt-2 mb-4 text-sm">
          {t("orders.quick.outfitHint")}
        </p>

        <div className="space-y-4">
          {draft.slots.map((slot, index) => {
            // La retouche du pantalon se tape dans son bloc, tout en haut.
            const isPants = index === PANTS_SLOT;
            return (
              <div key={index}>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label
                    htmlFor={`q-slot-${index}`}
                    className="text-sm font-medium"
                  >
                    {slotLabel(index)}
                  </label>
                  <div className="-my-2 flex items-center">
                  {/* Seul le PANTALON se retouche (son bloc, plus haut). Une
                      retouche déjà posée sur une autre pièce reste visible,
                      pour pouvoir la décocher — mais on n'en crée plus. */}
                  {!isPants && slot.name.trim() && slot.alteration && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-pressed={Boolean(slot.alteration)}
                      onClick={() => toggleAlteration(index)}
                      className={cn(
                        "h-11 gap-1.5 px-2 text-xs",
                        slot.alteration
                          ? "text-gold-strong font-medium"
                          : "text-muted-foreground",
                      )}
                    >
                      <Scissors className="size-4" aria-hidden />
                      {t("alterations.toggle")}
                    </Button>
                  )}
                  {index >= FIXED_SLOTS && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => removeSlot(index)}
                      className="text-muted-foreground hover:text-destructive -my-2 size-11"
                    >
                      <X className="size-4" aria-hidden />
                      <span className="sr-only">{t("orders.removeLine")}</span>
                    </Button>
                  )}
                  </div>
                </div>

                {slotField(index)}
                {slotStatus(index)}

                {/* RETOUCHE de la pièce : ce que le tailleur lira sur
                    l'étiquette QR collée sur le vêtement. */}
                {/* Pantalon : un rappel de la note tapée en haut. */}
                {isPants && slot.alteration?.note.trim() && (
                  <p className="text-gold-strong mt-1.5 flex items-center gap-1.5 text-xs font-medium">
                    <Scissors className="size-3.5 shrink-0" aria-hidden />
                    <span className="min-w-0 truncate">
                      {slot.alteration.note.trim()}
                    </span>
                  </p>
                )}

                {!isPants && slot.name.trim() && slot.alteration && (
                  <div className="border-gold-strong/30 bg-gold-soft mt-2 rounded-md border p-2">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label
                        htmlFor={`q-alt-${index}`}
                        className="text-muted-foreground text-xs"
                      >
                        {t("alterations.noteLabel")}
                      </label>
                      {slot.alteration.done && (
                        <span className="bg-success-soft text-success-foreground inline-flex items-center gap-1 rounded-full px-2 text-[11px] leading-5">
                          <CircleCheck className="size-3" aria-hidden />
                          {t("alterations.status.taillee")}
                        </span>
                      )}
                    </div>
                    <Input
                      id={`q-alt-${index}`}
                      data-field
                      value={slot.alteration.note}
                      maxLength={200}
                      onChange={(e) =>
                        setSlot(index, {
                          alteration: { ...slot.alteration!, note: e.target.value },
                        })
                      }
                      placeholder={t("alterations.notePlaceholder")}
                      aria-invalid={issues[`alt_${index}`] ? true : undefined}
                      enterKeyHint="next"
                      autoComplete="off"
                      className="h-12 text-base"
                    />
                    {issues[`alt_${index}`] && (
                      <p role="alert" className="text-destructive mt-1 text-sm">
                        {issueText(`alt_${index}`)}
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {issues.lines && (
          <p role="alert" className="text-destructive mt-3 text-sm">
            {issueText("lines")}
          </p>
        )}

        {/* Pas de vente ici : elle a son propre écran (`/commandes/vente`). */}
        <Button
          type="button"
          variant="outline"
          onClick={() => addSlotAndPick()}
          className="mt-4 h-11 w-full text-base"
        >
          <Plus className="size-4" aria-hidden />
          {t("orders.quick.addOther")}
        </Button>
      </Section>

      {/* --- Vente -----------------------------------------------------------
          Les articles ACHETÉS par le client (stock de vente seulement), sur la
          même commande que sa location : un seul ticket. Teinte à part, pour
          ne pas les confondre avec la tenue louée. */}
      <Section
        id="q-sale"
        tone="sale"
        title={t("orders.quick.saleSection")}
        invalid={!!issues.sales}
      >
        <p className="text-muted-foreground -mt-2 mb-4 text-sm">
          {t("orders.quick.saleHint")}
        </p>
        <SaleItemsSection
          catalog={{ ...saleCatalog, blockReason: saleBlockReason }}
          unitIds={draft.sales.map((item) => item.unitId)}
          fallback={(id) => {
            const item = draft.sales.find((s) => s.unitId === id);
            return item ? { name: item.name, ref: item.ref, size: item.size || null } : null;
          }}
          onAdd={addSale}
          onRemove={removeSale}
          error={issueText("sales")}
          scanId="q-sale-scan"
        />
      </Section>

      {/* --- Paiement --------------------------------------------------------
          L'ordre de son AppSheet : VERS, PRIX, puis REST calculé. Tout
          l'argent est ici, celui de la vente aussi. */}
      <Section id="q-payment" tone="payment" title={t("orders.quick.payment")}>
        <FieldGroup>
          {/* Location et vente dans la même commande : chacune son versement,
              son prix, son reste. Une partie retirée mais encore chiffrée reste
              visible, pour pouvoir l'effacer. */}
          {showRental && (
            <PaymentPart
              part="rental"
              split={splitPayment}
              paid={draft.paid}
              price={draft.price}
              onPaid={(v) => updateDraft({ paid: v })}
              onPrice={(v) => updateDraft({ price: v, priceTouched: true })}
              paidError={issueText("amount_paid") ?? null}
              priceError={issueText("price") ?? null}
              locale={locale}
            />
          )}
          {showSale && (
            <PaymentPart
              part="sale"
              split={splitPayment}
              paid={draft.salePaid}
              price={draft.salePrice}
              onPaid={(v) => updateDraft({ salePaid: v })}
              onPrice={(v) => updateDraft({ salePrice: v, salePriceTouched: true })}
              paidError={issueText("sale_amount_paid") ?? null}
              priceError={issueText("sale_price") ?? null}
              locale={locale}
            />
          )}

          {total > 0 &&
            ((Number(draft.paid) || 0) !== (Number(draft.price) || 0) ||
              (Number(draft.salePaid) || 0) !== (Number(draft.salePrice) || 0)) && (
            <Button
              type="button"
              variant="outline"
              onClick={() => updateDraft({ paid: draft.price, salePaid: draft.salePrice })}
              className="h-11 w-full text-base"
            >
              {t("orders.quick.paidAll", {
                amount: formatMoney(total, locale),
              })}
            </Button>
          )}

          {splitPayment && (
            <dl className="space-y-2 text-sm">
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-muted-foreground">{t("orders.total")}</dt>
                <dd className="tabular">{formatMoney(total, locale)}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-muted-foreground">{t("orders.totalPaid")}</dt>
                <dd className="tabular">{formatMoney(totalPaid, locale)}</dd>
              </div>
            </dl>
          )}
          <BalanceBox
            label={t(splitPayment ? "orders.totalBalance" : "orders.balance")}
            value={balance}
            locale={locale}
          />

          {/* Pas de caution sur une vente seule : rien ne revient. Une caution
              déjà saisie reste visible, pour pouvoir l'effacer. */}
          {(!saleOnly || draft.caution) && (
            <Field data-invalid={!!issues.caution_amount || undefined}>
              <FieldLabel htmlFor="q-caution">{t("orders.caution")}</FieldLabel>
              <MoneyStepper
                id="q-caution"
                value={draft.caution}
                onChange={(v) => updateDraft({ caution: v })}
                invalid={!!issues.caution_amount}
              />
              {issues.caution_amount && (
                <FieldError>{issueText("caution_amount")}</FieldError>
              )}
            </Field>
          )}

          <Field data-invalid={!!issues.notes || undefined}>
            <FieldLabel htmlFor="q-notes">{t("orders.notesTitle")}</FieldLabel>
            <Textarea
              id="q-notes"
              data-field
              rows={2}
              value={draft.notes}
              onChange={(e) => updateDraft({ notes: e.target.value })}
              className="text-base"
            />
            {issues.notes && <FieldError>{issueText("notes")}</FieldError>}
          </Field>
        </FieldGroup>
      </Section>

      {generalError && (
        <Alert variant="destructive" className="mt-6">
          <AlertCircle />
          <AlertDescription>
            {t(generalError.key, generalError.values)}
            {generalError.detail && (
              <code dir="ltr" className="mt-1 block text-xs break-all whitespace-pre-wrap">
                {generalError.detail}
              </code>
            )}
          </AlertDescription>
        </Alert>
      )}

      {/* Barre collante : le reste bouge pendant la frappe, et les deux façons
          d'enregistrer sont toujours sous le pouce. */}
      <div className="bg-background border-border bottom-above-nav sticky z-30 mt-6 border-t py-3 md:bottom-0">
        <div className="mb-3 flex items-baseline justify-between gap-4 text-sm">
          <span className="text-muted-foreground">
            {t("orders.total")}{" "}
            <span className="tabular text-foreground text-base font-medium">
              {formatMoney(total, locale)}
            </span>
          </span>
          <span className="text-muted-foreground">
            {t("orders.balance")}{" "}
            <span
              className={cn(
                "tabular font-medium",
                balance > 0 ? "text-warning-foreground" : "text-foreground",
              )}
            >
              {formatMoney(balance, locale)}
            </span>
          </span>
        </div>

        {issueCount > 0 && (
          <p
            className="text-destructive mb-2 flex items-center gap-2 text-sm"
            role="status"
          >
            <AlertCircle className="size-4 shrink-0" aria-hidden />
            {t("orders.fieldsToFix", {
              count: formatNumber(issueCount, locale),
            })}
          </p>
        )}

        {edit ? (
          // Modification : enregistrer, ou revenir à la fiche sans rien changer.
          <div className="grid grid-cols-[1fr_auto] gap-2">
            <Button
              type="submit"
              value="save"
              disabled={isPending}
              className="h-12 text-base"
            >
              {isPending && <Spinner />}
              {t("orders.edit.save")}
            </Button>
            <Button asChild variant="outline" className="h-12 px-4 text-base">
              <Link href={`/commandes/${edit.orderId}`}>
                {t("common.cancel")}
              </Link>
            </Button>
          </div>
        ) : (
          // Sous 360 px (zoom, grand texte de l'iPhone), les trois boutons ne
          // tiennent pas sur une ligne : « Enregistrer » prend toute la
          // largeur, les deux autres se partagent la ligne du dessous.
          <div className="grid grid-cols-2 gap-2 min-[360px]:grid-cols-[minmax(0,1fr)_auto_auto]">
            <Button
              type="submit"
              value="save"
              disabled={isPending}
              className="col-span-2 h-12 text-base min-[360px]:col-span-1"
            >
              {isPending && <Spinner />}
              {t("orders.quick.save")}
            </Button>
            <Button
              type="submit"
              value="another"
              variant="outline"
              disabled={isPending}
              className="h-12 px-3 text-base"
            >
              <Plus className="size-4" aria-hidden />
              {t("orders.quick.saveAnother")}
            </Button>
            {/* À côté de « Suivante » : les deux gestes qui enchaînent les
                clients — l'un enregistre, l'autre met de côté sans rien envoyer. */}
            <Button
              type="button"
              variant="outline"
              onClick={parkCurrent}
              disabled={isPending}
              aria-label={
                draft.customerName.trim()
                  ? t("orders.parked.parkLabel", { name: draft.customerName.trim() })
                  : undefined
              }
              className="h-12 px-3 text-base"
            >
              <PauseCircle className="size-4" aria-hidden />
              {t("orders.parked.park")}
            </Button>
          </div>
        )}
      </div>

      {picker && (
        <ListPicker
          // Préfixé : la liste et le tiroir des tailles comptent tous deux à
          // partir de 1 — deux clés « 1 » côte à côte faisaient confondre les
          // deux tiroirs à React (doublon ou tiroir perdu à l'écran).
          key={`list-${picker.n}`}
          open={picker.open}
          onOpenChange={(open) => (open ? null : closePicker())}
          // Fermée pour de bon : démontée. Sinon toute la liste du stock était
          // recalculée à chaque lettre tapée dans le formulaire.
          onClosed={() => setPicker((p) => (p && !p.open ? null : p))}
          title={
            sizedSlot(picker.index)
              ? sizedTitle(picker.index)
              : slotLabel(picker.index)
          }
          options={pickerOptions(picker.index)}
          selected={selectedKeys(picker.index)}
          onDone={(keys) => applyPicked(picker.index, keys)}
          // Veste, gilet, pantalon : du stock seulement.
          allowNew={
            !partOfSlot(picker.index) &&
            !STOCK_ONLY_SLOTS.has(catalogSlotOf(picker.index) ?? 0)
          }
          // Les cases fixes : un toucher choisit et referme.
          // « + Autre pièce » garde ses cases à cocher et « Valider »
          // (cravate + ceinture…).
          instant={picker.index < FIXED_SLOTS}
          emptyText={
            sizedSlot(picker.index)
              ? draft.slots[picker.index]?.size.trim()
                ? t("orders.quick.noPartInSize", {
                    part: slotLabel(picker.index),
                    size: draft.slots[picker.index].size.trim(),
                  })
                : t("orders.quick.noPart", { part: slotLabel(picker.index) })
              : undefined
          }
        />
      )}

      {sizePicker && (
        <SizePicker
          key={`size-${sizePicker.n}`}
          open={sizePicker.open}
          onOpenChange={(open) =>
            open ? null : setSizePicker({ ...sizePicker, open: false })
          }
          title={`${t("stock.size")} · ${slotLabel(sizePicker.index)}`}
          sizes={slotSizes(sizePicker.index)}
          value={draft.slots[sizePicker.index]?.size ?? ""}
          onPick={(value) => pickSize(sizePicker.index, value)}
          onClosed={() => setSizePicker((p) => (p && !p.open ? null : p))}
        />
      )}

      <ConfirmDialog
        open={clearOpen}
        onOpenChange={setClearOpen}
        icon={<Eraser className="size-4" />}
        title={t("orders.quick.clearTitle")}
        description={t("orders.quick.clearBody")}
        confirmLabel={t("orders.quick.clear")}
        onConfirm={async () => {
          reset(false);
          setShowDates(false);
        }}
      />

      <ParkedDiscardDialog item={discarding} onClose={() => setDiscarding(null)} />
    </form>
  );
}
