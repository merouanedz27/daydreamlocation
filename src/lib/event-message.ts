/** Message d'événement — module PUR, importé des deux côtés. */

export const NAME_FIELD = "{nom}";

/** Même remplacement que `start_event_campaign` : l'aperçu ne ment pas. */
export function renderEventMessage(body: string, name: string): string {
  return body.trim().replaceAll(NAME_FIELD, () => name);
}

const GSM =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM_EXTENDED = "^{}\\[~]|€";

/**
 * Nombre de SMS facturés : 160 caractères en latin simple, 70 dès qu'un seul
 * caractère sort de l'alphabet GSM (arabe, mais aussi « ê » ou « ç »).
 */
export function smsParts(text: string): number {
  if (!text) return 0;
  let length = 0;
  for (const char of text) {
    if (GSM.includes(char)) length += 1;
    else if (GSM_EXTENDED.includes(char)) length += 2;
    else return text.length <= 70 ? 1 : Math.ceil(text.length / 67);
  }
  return length <= 160 ? 1 : Math.ceil(length / 153);
}
