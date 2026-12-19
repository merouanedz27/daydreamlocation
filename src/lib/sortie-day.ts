import { addDays, type IsoDate } from "@/lib/rental-range";

/**
 * Les onglets de l'écran Sortie. Dans l'URL (`?jour=`), ils restent RELATIFS :
 * un téléphone laissé ouvert sur « Demain » passe de lui-même au jour suivant.
 * Toute autre journée s'écrit en date, `?jour=2026-12-25`.
 */
export const SORTIE_TABS = [
  { key: "today", slug: null, offset: 0 },
  { key: "tomorrow", slug: "demain", offset: 1 },
  { key: "afterTomorrow", slug: "apres-demain", offset: 2 },
] as const;

export type SortieTab = (typeof SORTIE_TABS)[number]["key"];

/** `?jour=` → la journée demandée. Absent ou invalide : aujourd'hui. */
export function parseSortieDay(raw: string | undefined, today: IsoDate): IsoDate {
  const tab = SORTIE_TABS.find((s) => s.slug !== null && s.slug === raw);
  if (tab) return addDays(today, tab.offset);
  // L'aller-retour par `addDays` refuse les dates impossibles (« 2026-02-31 »).
  if (raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) && addDays(raw, 0) === raw) return raw;
  return today;
}

/** L'adresse d'une journée : l'onglet quand il y en a un, sinon la date. */
export function sortieHref(day: IsoDate, today: IsoDate, q?: string): string {
  const tab = SORTIE_TABS.find((s) => addDays(today, s.offset) === day);
  const params = new URLSearchParams();
  const slug = tab ? tab.slug : day;
  if (slug) params.set("jour", slug);
  if (q) params.set("q", q);
  const qs = params.toString();
  return qs ? `/commandes/demain?${qs}` : "/commandes/demain";
}
