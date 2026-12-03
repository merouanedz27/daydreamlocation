import "server-only";
import { fakeChannel } from "./fake";
import { smsGateChannel } from "./sms-gate";
import type { MessageChannel } from "./types";

/**
 * Le canal configuré, ou `null`. Le faux canal n'existe pas en production :
 * une configuration oubliée ne doit jamais ressembler à un envoi réussi.
 */
export function getMessageChannel(): MessageChannel | null {
  if (process.env.MESSAGE_PROVIDER === "sms-gate") {
    const user = process.env.SMS_GATE_USER;
    const password = process.env.SMS_GATE_PASSWORD;
    if (!user || !password) return null;
    const url = process.env.SMS_GATE_URL || "https://api.sms-gate.app/3rdparty/v1";
    return smsGateChannel({ url, user, password });
  }
  return process.env.NODE_ENV === "production" ? null : fakeChannel;
}

/** Messages remis au canal par jour, au plus. */
export function dailyCap(): number {
  const value = Number(process.env.SMS_DAILY_CAP);
  return Number.isInteger(value) && value > 0 ? value : 200;
}
