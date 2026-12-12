/**
 * Une note de retouche qui ne contient que des ZÉROS (« 0 », « 00 cm ») veut
 * dire « le pantalon va déjà » : ce n'est pas une retouche. Elle ne part pas
 * chez le tailleur. « 0,5 cm » (un 5) en est une, « Ourlet » (aucun chiffre)
 * aussi.
 *
 * Même règle que `private.is_empty_alteration()` côté Postgres — qui a le
 * dernier mot : `sync_line_alterations` ignore ces notes quoi qu'envoie le
 * client.
 */
export function isEmptyAlterationNote(note: string): boolean {
  return /[0-9]/.test(note) && !/[1-9]/.test(note);
}

/** Une note qui demande un vrai travail au tailleur. */
export function isRealAlterationNote(note: string | null | undefined): boolean {
  const trimmed = (note ?? "").trim();
  return trimmed !== "" && !isEmptyAlterationNote(trimmed);
}
