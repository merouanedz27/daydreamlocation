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

export type EventCounts = Record<
  "pending" | "sending" | "queued" | "sent" | "delivered" | "failed" | "cancelled",
  number
>;

export type EventState =
  | "paused"
  | "sending"
  | "cancelled"
  | "failed"
  | "queued"
  | "partial"
  | "delivered"
  | "sent";

/**
 * Ce qu'il est VRAIMENT advenu d'un envoi. `done` en base veut seulement dire
 * « tout est remis au téléphone » : « Envoyé » attend les accusés.
 */
export function eventState(status: string, counts: EventCounts): EventState {
  if (status === "paused") return "paused";
  if (status === "sending") return "sending";
  const gone = counts.queued + counts.sent + counts.delivered;
  if (gone + counts.failed === 0) return "cancelled";
  if (gone === 0) return "failed";
  if (counts.queued > 0) return "queued";
  if (counts.failed > 0) return "partial";
  return counts.sent === 0 ? "delivered" : "sent";
}
