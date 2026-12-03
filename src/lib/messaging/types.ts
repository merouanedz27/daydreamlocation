/**
 * Un CANAL d'envoi (SMS aujourd'hui, WhatsApp demain). Rien d'autre dans
 * l'application ne sait comment un message part.
 */
export type OutgoingMessage = { id: string; phone: string; text: string };

export type SendOutcome =
  /** Pris en charge par le canal — y compris « déjà reçu » pour un même id. */
  | { kind: "accepted" }
  /** Réseau, saturation, identifiants : à reprendre avec le MÊME id. */
  | { kind: "retryable"; error: string }
  /** Refusé pour de bon (numéro invalide…). */
  | { kind: "failed"; error: string };

export interface MessageChannel {
  send(message: OutgoingMessage): Promise<SendOutcome>;
}
