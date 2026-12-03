import "server-only";
import { internationalPhone } from "@/lib/phone";
import type { MessageChannel, SendOutcome } from "./types";

/** Une offre qui attend plus d'un jour sur un téléphone éteint n'a plus de sens. */
const TTL_SECONDS = 24 * 60 * 60;

/**
 * Le téléphone Android de la boutique, par « SMS Gateway for Android »
 * (docs.sms-gate.app). L'API refuse (409) un id déjà reçu : une reprise après
 * une coupure ne peut pas envoyer deux fois.
 */
export function smsGateChannel(config: {
  url: string;
  user: string;
  password: string;
}): MessageChannel {
  const authorization = `Basic ${Buffer.from(`${config.user}:${config.password}`).toString("base64")}`;
  const endpoint = `${config.url.replace(/\/$/, "")}/messages`;

  return {
    async send({ id, phone, text }): Promise<SendOutcome> {
      let response: Response;
      try {
        response = await fetch(endpoint, {
          method: "POST",
          headers: { authorization, "content-type": "application/json" },
          body: JSON.stringify({
            id,
            textMessage: { text },
            phoneNumbers: [`+${internationalPhone(phone)}`],
            withDeliveryReport: true,
            ttl: TTL_SECONDS,
          }),
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        });
      } catch {
        // Coupure ou délai : on ignore si le message est arrivé. Même id.
        return { kind: "retryable", error: "network" };
      }
      if (response.ok || response.status === 409) return { kind: "accepted" };
      const error = `HTTP ${response.status}`;
      // Seul un message refusé pour son contenu est définitif.
      return response.status === 400 || response.status === 422
        ? { kind: "failed", error }
        : { kind: "retryable", error };
    },
  };
}
