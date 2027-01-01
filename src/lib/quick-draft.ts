/**
 * Le brouillon de la saisie rapide — module PUR, partagé par le formulaire
 * (navigateur) et la page de modification (serveur), qui en fabrique un à
 * partir d'une commande existante.
 *
 * Une commande se saisit comme une LIGNE de son AppSheet : sept cases fixes
 * (veste, gilet, pantalon, chemise, jabador, chaussures, accessoires), puis des pièces
 * en plus si besoin. Chaque case est un vêtement nommé, ou une pièce du STOCK —
 * la seule qui bloque des dates.
 *
 * Le costume se saisit PARTIE PAR PARTIE : une case par pièce, chacune avec sa
 * taille et sa pièce du stock — la veste d'un costume, le pantalon d'un autre.
 */

export type Slot = {
  name: string;
  size: string;
  /** Renseigné = pièce du STOCK choisie dans la liste. */
  unitId: number | null;
  ref: string | null;
  stockPrice: number | null;
  /**
   * Pièce SOUS-LOUÉE chez un confrère, reprise d'une commande existante. La
   * saisie rapide n'en crée pas, mais une modification ne doit pas la
   * transformer en vêtement ordinaire et perdre ce qu'elle a coûté.
   */
  external?: { source: string | null; cost: number | null } | null;
  /**
   * RETOUCHE de cette pièce, chez le tailleur. `id` : celle déjà en base (son
   * étiquette est peut-être collée) — renvoyé au serveur pour qu'une
   * modification de la commande la garde au lieu d'en créer une autre.
   */
  alteration?: SlotAlteration | null;
};

export type SlotAlteration = {
  id: string | null;
  note: string;
  /** Déjà taillée — l'affichage seulement ; le serveur relit le statut. */
  done: boolean;
};

/**
 * Un article VENDU dans la commande (stock de vente). Il a son bloc à lui dans
 * la saisie, sous la tenue : une commande peut louer un costume ET vendre des
 * chaussures — une seule commande, un seul ticket (demande du client).
 */
export type SaleItem = {
  unitId: number;
  name: string;
  size: string;
  ref: string | null;
  stockPrice: number | null;
};

export type QuickDraft = {
  v: 4;
  customerName: string;
  customerPhone: string;
  eventDate: string;
  pickup: string;
  returnDue: string;
  datesTouched: boolean;
  /**
  * 0 veste, 1 gilet, 2 pantalon, 3 chemise, 4 jabador, 5 chaussures, 6 accessoires, puis
   * les pièces en plus.
   */
  slots: Slot[];
  /** « Allez valide » / « Retour valide » de son formulaire AppSheet. */
  pickedUp: boolean;
  returned: boolean;
  price: string;
  /** Prix tapé à la main : on ne le recalcule plus depuis le stock. */
  priceTouched: boolean;
  /** Les articles VENDUS — à part des cases de la location. */
  sales: SaleItem[];
  /** Prix des articles vendus, à part du prix de la location. Total = les deux. */
  salePrice: string;
  salePriceTouched: boolean;
  /** Versement de la LOCATION. */
  paid: string;
  /** Versement de la VENTE. Le versement de la commande est la somme des deux. */
  salePaid: string;
  caution: string;
  notes: string;
  /**
   * Le client EN ATTENTE ouvert dans cette saisie, ou `null`. Il reste dans la
   * file : l'enregistrement de la commande l'en retire (`parked-drafts.ts`).
   */
  parkedId: string | null;
  /** La version lue dans la file : on ne remplace que celle-là. */
  parkedRev: string | null;
  /** Touché depuis l'ouverture : sinon, rien à réécrire dans la file. */
  parkedEdited: boolean;
};

export const EMPTY_SLOT: Slot = {
  name: "",
  size: "",
  unitId: null,
  ref: null,
  stockPrice: null,
  external: null,
  alteration: null,
};
export const FIXED_SLOTS = 7;
export const SHIRT_SLOT = 3;
export const JABADOR_SLOT = 4;
export const SHOES_SLOT = 5;
export const ACCESSORIES_SLOT = 6;

/** Les cases du costume : une par partie, la veste d'abord. */
export const PART_SLOTS = ["veste", "gilet", "pantalon"] as const;
export type SlotPart = (typeof PART_SLOTS)[number];

/** La partie de costume d'une case (0 veste, 1 gilet, 2 pantalon), sinon `null`. */
export function partOfSlot(index: number): SlotPart | null {
  return PART_SLOTS[index] ?? null;
}

/**
 * Case de la saisie → colonne de son AppSheet, numérotée comme `slot` des
 * suggestions (1 tenue, 2 chemise, 3 jabador, 4 chaussures, 5 accessoires). Les trois
 * parties du costume sont la colonne « tenue ». Une pièce en plus : `null`.
 */
export function catalogSlotOf(index: number): number | null {
  if (index < PART_SLOTS.length) return 1;
  return index < FIXED_SLOTS ? index - PART_SLOTS.length + 2 : null;
}

/** L'inverse : colonne de son AppSheet (1…5) → case de la saisie. */
function slotOfCatalog(column: number): number {
  return column <= 1 ? 0 : Math.min(column, 5) + PART_SLOTS.length - 2;
}

export const EMPTY_DRAFT: QuickDraft = {
  v: 4,
  customerName: "",
  customerPhone: "",
  eventDate: "",
  pickup: "",
  returnDue: "",
  datesTouched: false,
  slots: Array.from({ length: FIXED_SLOTS }, () => EMPTY_SLOT),
  pickedUp: false,
  returned: false,
  price: "",
  priceTouched: false,
  sales: [],
  salePrice: "",
  salePriceTouched: false,
  paid: "",
  salePaid: "",
  caution: "",
  notes: "",
  parkedId: null,
  parkedRev: null,
  parkedEdited: false,
};

/**
 * Un brouillon relu du téléphone (`localStorage`), ou `null` s'il est
 * illisible. Les brouillons d'anciennes versions sont remis à jour plutôt que
 * jetés : une saisie en cours ne se perd pas à une mise à jour de l'app.
 */
export function sanitizeQuickDraft(value: unknown): QuickDraft | null {
  if (!value || typeof value !== "object") return null;
  const d = value as Omit<Partial<QuickDraft>, "v"> & { v?: number };
  if (!Array.isArray(d.slots)) return null;
  let slots = d.slots.map((s) => ({ ...EMPTY_SLOT, ...s }));
  if (d.v === 1) {
    // Brouillon d'avant la case « Accessoires » : trois cases fixes, puis
    // les pièces en plus. On insère la nouvelle case à sa place plutôt que
    // de jeter une saisie en cours.
    if (slots.length < 3) return null;
    slots = [...slots.slice(0, 3), EMPTY_SLOT, ...slots.slice(3)];
  } else if (d.v !== 2 && d.v !== 3 && d.v !== 4) {
    return null;
  }
  // v1 et v2 SEULEMENT. Écrit `d.v !== 3`, ce bloc s'appliquait aussi aux
  // brouillons v4 : chaque rechargement insérait deux cases vides après la
  // veste, et chaussures / accessoires glissaient en « Autre pièce » — des
  // champs en double, un de plus à chaque visite.
  if (d.v === 1 || d.v === 2) {
    // Brouillon d'avant les cases par partie : une seule case « Costume »,
    // ses tailles gilet / pantalon à part. Un costume nommé les reprend
    // dans sa taille (« 50 · G 48 · P 52 ») ; gilet et pantalon arrivent vides.
    if (slots.length < 4) return null;
    const old = d as { vestSize?: string; pantsSize?: string };
    const [jacket, ...rest] = slots;
    const size =
      jacket.name && !jacket.unitId
        ? (costumeSize(jacket.size, old.vestSize ?? "", old.pantsSize ?? "") ??
          "")
        : jacket.size;
    slots = [{ ...jacket, size }, EMPTY_SLOT, EMPTY_SLOT, ...rest];
  }
  // v3 avait six cases fixes. Le Jabador devient la nouvelle case 4 :
  // les chaussures et accessoires sont donc conservés mais décalés.
  if (d.v !== 4) {
    if (slots.length < 6) return null;
    slots = [
      ...slots.slice(0, JABADOR_SLOT),
      EMPTY_SLOT,
      ...slots.slice(JABADOR_SLOT),
    ];
  }
  if (slots.length < FIXED_SLOTS) return null;
  // Les pièces en plus restées vides n'ont rien à garder — et cela nettoie
  // les brouillons déjà gonflés par le bug ci-dessus.
  slots = slots.filter((s, i) => i < FIXED_SLOTS || s.name.trim());
  // Brouillon d'avant les retouches par pièce : la note « Tailleur » unique
  // va sur la première pièce saisie, comme la saisie l'enregistrait.
  const { tailor: legacyTailor, ...rest } = d as typeof d & { tailor?: unknown };
  if (typeof legacyTailor === "string" && legacyTailor.trim()) {
    const first = slots.findIndex((s) => s.name.trim());
    if (first >= 0 && !slots[first].alteration) {
      slots[first] = {
        ...slots[first],
        alteration: { id: null, note: legacyTailor.trim(), done: false },
      };
    }
  }
  // Brouillon d'avant le bloc « Vente » : aucun article vendu.
  const sales = Array.isArray(d.sales)
    ? d.sales.filter(
        (s): s is SaleItem =>
          Boolean(s) && typeof s === "object" && typeof s.unitId === "number",
      )
    : [];
  return {
    ...EMPTY_DRAFT,
    ...rest,
    v: 4,
    slots,
    sales,
    salePrice: typeof d.salePrice === "string" ? d.salePrice : "",
    salePriceTouched: d.salePriceTouched === true,
    ...draftPayments(d, sales.length > 0 && slots.every((s) => !s.name.trim())),
    parkedId: typeof d.parkedId === "string" ? d.parkedId : null,
    parkedRev: typeof d.parkedRev === "string" ? d.parkedRev : null,
    parkedEdited: d.parkedEdited === true,
  };
}

/**
 * Les deux versements d'un brouillon. Celui d'avant leur séparation n'en a
 * qu'un : il va à la vente si le client n'a rien loué, sinon à la location.
 */
function draftPayments(
  d: { paid?: unknown; salePaid?: unknown },
  saleOnly: boolean,
): { paid: string; salePaid: string } {
  const paid = typeof d.paid === "string" ? d.paid : "";
  if (typeof d.salePaid === "string") return { paid, salePaid: d.salePaid };
  return saleOnly ? { paid: "", salePaid: paid } : { paid, salePaid: "" };
}

/**
 * « 50 · G 48 · P 52 » — veste, gilet, pantalon dans la seule colonne taille
 * de la ligne du costume. Le pantalon n'est écrit que s'il DIFFÈRE de la
 * veste : « 50 » seul veut dire veste et pantalon en 50, comme sur son tableur.
 */
export function costumeSize(jacket: string, vest: string, pants: string): string | null {
  const j = jacket.trim();
  const parts = [j];
  if (vest.trim()) parts.push(`G ${vest.trim()}`);
  if (pants.trim() && pants.trim() !== j) parts.push(`P ${pants.trim()}`);
  return parts.filter(Boolean).join(" · ") || null;
}

/** L'inverse de `costumeSize` : « 50 · G 48 · P 52 » → 50 / 48 / 52. */
export function splitCostumeSize(size: string | null): {
  jacket: string;
  vest: string;
  pants: string;
} {
  const out = { jacket: "", vest: "", pants: "" };
  for (const part of (size ?? "").split("·").map((p) => p.trim()).filter(Boolean)) {
    if (/^G\s/.test(part)) out.vest = part.slice(2).trim();
    else if (/^P\s/.test(part)) out.pants = part.slice(2).trim();
    else out.jacket = out.jacket ? `${out.jacket} · ${part}` : part;
  }
  return out;
}

/**
 * Catégories du stock (ou partie d'un costume) → case de la saisie. Un
 * costume d'avant le partage en pièces va sur la veste.
 */
const CATEGORY_SLOT: Record<string, number> = {
  costume: 0,
  veste: 0,
  gilet: 1,
  pantalon: 2,
  chemise: SHIRT_SLOT,
  jabador: JABADOR_SLOT,
  chaussures: SHOES_SLOT,
  bligha: SHOES_SLOT,
  noeud: ACCESSORIES_SLOT,
  accessoire: ACCESSORIES_SLOT,
  barnous: ACCESSORIES_SLOT,
};

export type EditableOrder = {
  customer_name: string;
  customer_phone: string | null;
  event_date: string;
  pickup_date: string;
  return_due_date: string;
  picked_up: boolean;
  returned: boolean;
  total_price: number;
  amount_paid: number;
  /** La part de la vente dans `amount_paid`. */
  sale_amount_paid?: number;
  caution_amount: number;
  notes: string | null;
  order_lines: {
    unit_id: number | null;
    /** `vente` : la ligne va dans le bloc Vente, pas dans une case. */
    line_kind?: string | null;
    unit_price?: number | null;
    model_name_snapshot: string | null;
    size_snapshot: string | null;
    line_note: string | null;
    /** Une seule par ligne (`order_line_id` unique) : PostgREST rend l'objet. */
    line_alterations?: {
      id: string;
      note: string;
      status: string;
      done_at: string | null;
    } | null;
    external_label: string | null;
    external_source: string | null;
    external_cost: number | null;
    article_units: { ref_code: string } | null;
  }[];
};

/**
 * Une commande existante, remise dans les cases du formulaire.
 *
 * Une commande ne retient PAS dans quelle case chaque pièce avait été saisie :
 * on la retrouve. Pièce du stock → par sa catégorie ; vêtement nommé → par la
 * case où ce libellé est d'habitude saisi (`slotOf`) ; sinon, dans l'ordre,
 * la case libre suivante — la saisie rapide enregistre les cases dans l'ordre.
 * Ce qui ne trouve pas de case devient une pièce en plus : rien n'est perdu.
 */
export function draftFromOrder(
  order: EditableOrder,
  {
    slotOf,
    categoryOfUnit,
    defaultWindow,
  }: {
    /** Case habituelle d'un libellé (1 tenue … 4 accessoires), si connue. */
    slotOf: (label: string) => number | null;
    /** Slug de catégorie d'une pièce du stock, si connue. */
    categoryOfUnit: (unitId: number) => string | null;
    /** La fenêtre que l'application aurait déduite de la date de l'événement. */
    defaultWindow: { pickup: string; returnDue: string };
  },
): QuickDraft {
  const slots: Slot[] = EMPTY_DRAFT.slots.map((s) => ({ ...s }));
  const extra: Slot[] = [];
  const sales: SaleItem[] = [];
  let saleTotal = 0;
  let cursor = 0;

  for (const line of order.order_lines) {
    const name = (line.model_name_snapshot ?? line.external_label ?? "").trim();
    if (!name) continue;

    // Un article VENDU : son bloc à lui, jamais une case de la location (une
    // paire vendue n'irait pas dans « Chaussures » louées).
    if (line.line_kind === "vente" && line.unit_id) {
      sales.push({
        unitId: line.unit_id,
        name,
        size: line.size_snapshot ?? "",
        ref: line.article_units?.ref_code ?? null,
        stockPrice: null,
      });
      saleTotal += Number(line.unit_price) || 0;
      continue;
    }

    let preferred: number | null = null;
    if (line.unit_id) {
      const slug = categoryOfUnit(line.unit_id);
      preferred = slug ? (CATEGORY_SLOT[slug] ?? null) : null;
    } else if (!line.external_label) {
      const hint = slotOf(name);
      preferred = hint ? slotOfCatalog(hint) : null;
    }

    let index: number | null = null;
    if (preferred !== null && !slots[preferred].name) index = preferred;
    else if (preferred === null) {
      for (let i = cursor; i < slots.length; i++) {
        // Gilet et pantalon ne prennent qu'une pièce du STOCK.
        if (i > 0 && partOfSlot(i)) continue;
        if (!slots[i].name) {
          index = i;
          break;
        }
      }
    }

    const slot: Slot = {
      name,
      size: line.size_snapshot ?? "",
      unitId: line.unit_id,
      ref: line.article_units?.ref_code ?? null,
      // Le prix d'une pièce du stock n'est utile qu'au calcul automatique,
      // éteint ici : le prix de la commande est repris tel quel.
      stockPrice: null,
      external: line.external_label
        ? { source: line.external_source, cost: line.external_cost }
        : null,
    };

    // La retouche de la pièce. Une ancienne note « Tailleur » sans retouche
    // (reprise ratée) en devient une plutôt que de se perdre.
    const alt = line.line_alterations;
    if (alt) {
      slot.alteration = { id: alt.id, note: alt.note, done: alt.status === "taillee" };
    } else if (line.line_note?.trim()) {
      slot.alteration = { id: null, note: line.line_note.trim(), done: false };
    }

    if (index === null) {
      extra.push(slot);
      continue;
    }
    // Un costume NOMMÉ (hors stock, d'avant les cases par partie) reste sur la
    // veste avec sa taille entière, « 50 · G 48 · P 52 », telle quelle.
    slots[index] = slot;
    cursor = Math.max(cursor, index + 1);
  }

  const salePaid = sales.length ? Number(order.sale_amount_paid ?? 0) : 0;
  const rentalPaid = Number(order.amount_paid) - salePaid;

  return {
    ...EMPTY_DRAFT,
    customerName: order.customer_name,
    customerPhone: order.customer_phone ?? "",
    eventDate: order.event_date,
    pickup: order.pickup_date,
    returnDue: order.return_due_date,
    // Fenêtre retouchée à la main : un changement de date de l'événement ne
    // doit pas l'écraser en silence.
    datesTouched:
      order.pickup_date !== defaultWindow.pickup ||
      order.return_due_date !== defaultWindow.returnDue,
    slots: [...slots, ...extra],
    pickedUp: order.picked_up,
    returned: order.returned,
    // Le prix de la commande, partagé entre location et vente. Une vente seule
    // garde un prix de location vide.
    price:
      sales.length && slots.concat(extra).every((s) => !s.name)
        ? ""
        : String(Math.max(Number(order.total_price) - saleTotal, 0)),
    priceTouched: true,
    sales,
    salePrice: sales.length ? String(saleTotal) : "",
    salePriceTouched: true,
    paid: rentalPaid ? String(rentalPaid) : "",
    salePaid: salePaid ? String(salePaid) : "",
    caution: order.caution_amount ? String(order.caution_amount) : "",
    notes: order.notes ?? "",
  };
}

/**
 * La colonne « Tailleur » de son tableur, recalculée depuis les retouches de
 * chaque pièce : « Gio-079 : manches −2 cm · Pantalon : ourlet ✓ ». ✓ = taillée.
 */
export function tailorSummary(slots: Slot[]): string {
  return slots
    .filter((s) => s.name.trim() && s.alteration?.note.trim())
    .map((s) => `${s.name.trim()} : ${s.alteration!.note.trim()}${s.alteration!.done ? " ✓" : ""}`)
    .join(" · ");
}
