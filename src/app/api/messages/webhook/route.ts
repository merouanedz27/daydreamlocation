import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Accusés du téléphone Android : envoyé / remis / échec. Signé par l'appareil
 * (HMAC-SHA256 du corps BRUT suivi de l'horodatage). Sans secret : fermé.
 */
export const dynamic = "force-dynamic";

const MAX_AGE_SECONDS = 5 * 60;

const eventSchema = z.object({
  event: z.string(),
  payload: z.object({ messageId: z.string().uuid(), reason: z.string().optional() }),
});

const STATUS: Record<string, "sent" | "delivered" | "failed"> = {
  "sms:sent": "sent",
  "sms:delivered": "delivered",
  "sms:failed": "failed",
  "sms:cancelled": "failed",
};

function isSigned(body: string, request: Request): boolean {
  const secret = process.env.SMS_GATE_WEBHOOK_SECRET;
  const timestamp = request.headers.get("x-timestamp") ?? "";
  if (!secret || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > MAX_AGE_SECONDS) return false;
  const expected = Buffer.from(
    createHmac("sha256", secret)
      .update(body + timestamp)
      .digest("hex"),
  );
  const given = Buffer.from((request.headers.get("x-signature") ?? "").toLowerCase());
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function POST(request: Request) {
  const raw = await request.text();
  if (!isSigned(raw, request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
  const parsed = eventSchema.safeParse(json);
  const status = parsed.success ? STATUS[parsed.data.event] : undefined;
  // Autre événement, ou message qui n'est pas de nous : 200, sinon il se répète deux jours.
  if (!parsed.success || !status) return NextResponse.json({ ok: true });

  // Réservée à la clé secrète : absente des types générés (rôle `authenticated`).
  const { error } = await createAdminClient().rpc("apply_message_event" as never, {
    p_message_id: parsed.data.payload.messageId,
    p_status: status,
    p_error: parsed.data.payload.reason,
  } as never);
  if (error) return NextResponse.json({ error: "failed" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
