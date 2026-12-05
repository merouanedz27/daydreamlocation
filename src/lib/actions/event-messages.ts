"use server";

import { revalidatePath } from "next/cache";
import { getProfile, isOwner } from "@/lib/auth";
import { renderEventMessage } from "@/lib/event-message";
import { dailyCap, getMessageChannel } from "@/lib/messaging";
import type { SendOutcome } from "@/lib/messaging/types";
import { getEventCounts, type EventCounts } from "@/lib/queries/event-messages";
import { createClient } from "@/lib/supabase/server";
import {
  campaignIdSchema,
  campaignIdsSchema,
  optOutSchema,
  startEventSchema,
  testEventSchema,
} from "@/lib/validation/event-messages";

export type EventResult = { ok: true } | { ok: false; error: string; field?: string };

export type DispatchResult =
  | {
      ok: true;
      /**
       * `waiting` : rien à prendre POUR L'INSTANT — des messages d'un lot coupé
       * restent « sending » 5 minutes avant de repartir. Pas la limite du jour.
       */
      state: "more" | "done" | "paused" | "waiting" | "gateway";
      counts: EventCounts;
    }
  | { ok: true; state: "capped"; counts: EventCounts; used: number; cap: number }
  | { ok: false; error: string };

const BATCH = 20;
const PARALLEL = 5;

/** Minuit à Alger (UTC+1, sans heure d'été) — le même jour que `claim_event_batch`. */
function algiersMidnight(now = new Date()): Date {
  const hour = 60 * 60 * 1000;
  const local = new Date(now.getTime() + hour);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - hour,
  );
}

function invalid(issue: { message: string; path: PropertyKey[] }): EventResult {
  return { ok: false, error: issue.message, field: String(issue.path[0] ?? "") };
}

/** Le rôle est revérifié ICI : une Server Action est un point d'entrée réseau. */
async function owner() {
  const profile = await getProfile();
  return isOwner(profile) ? profile : null;
}

export async function startEventCampaign(input: {
  id: string;
  title: string;
  body: string;
  phones: string[];
}): Promise<EventResult> {
  if (!(await owner())) return { ok: false, error: "errors.forbidden" };
  if (!getMessageChannel()) return { ok: false, error: "events.errorNotConfigured" };
  const parsed = startEventSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.issues[0]);

  const { id, title, body, phones } = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("start_event_campaign", {
    p_id: id,
    p_title: title,
    p_body: body,
    p_phones: phones,
  });
  if (error) {
    return {
      ok: false,
      error: error.message === "no_recipients" ? "events.errorNoRecipients" : "errors.generic",
    };
  }
  revalidatePath("/[locale]/evenements", "page");
  return { ok: true };
}

/** Remet UN lot au canal. L'écran rappelle tant qu'il en reste. */
export async function dispatchEventBatch(campaignId: string): Promise<DispatchResult> {
  if (!(await owner())) return { ok: false, error: "errors.forbidden" };
  const id = campaignIdSchema.safeParse(campaignId);
  if (!id.success) return { ok: false, error: "errors.generic" };
  const channel = getMessageChannel();
  if (!channel) return { ok: false, error: "events.errorNotConfigured" };

  const supabase = await createClient();
  const { data: batch, error } = await supabase.rpc("claim_event_batch", {
    p_campaign: id.data,
    p_limit: BATCH,
    p_daily_cap: dailyCap(),
  });
  if (error) return { ok: false, error: "errors.generic" };

  const results: { message_id: string; outcome: SendOutcome }[] = [];
  for (let i = 0; i < batch.length; i += PARALLEL) {
    const outcomes = await Promise.all(
      batch.slice(i, i + PARALLEL).map(async (m) => ({
        message_id: m.message_id,
        outcome: await channel.send({ id: m.message_id, phone: m.phone, text: m.body }),
      })),
    );
    results.push(...outcomes);
  }

  // Appelé même sur un lot vide : c'est lui qui clôt l'envoi.
  const { error: recordError } = await supabase.rpc("record_event_sends", {
    p_campaign: id.data,
    p_results: results.map(({ message_id, outcome }) => ({
      message_id,
      status:
        outcome.kind === "accepted" ? "queued" : outcome.kind === "failed" ? "failed" : "pending",
      error: outcome.kind === "accepted" ? null : outcome.error,
    })),
  });
  if (recordError) return { ok: false, error: "errors.generic" };

  const [counts, { data: campaign }] = await Promise.all([
    getEventCounts(id.data),
    supabase.from("event_campaigns").select("status").eq("id", id.data).maybeSingle(),
  ]);
  if (!campaign || campaign.status === "done") return { ok: true, state: "done", counts };
  if (campaign.status === "paused") return { ok: true, state: "paused", counts };
  if (results.some((r) => r.outcome.kind === "retryable")) {
    return { ok: true, state: "gateway", counts };
  }
  if (batch.length > 0) return { ok: true, state: "more", counts };

  // Lot vide alors que l'envoi n'est pas fini : la limite du jour, OU des
  // messages encore réservés par un lot interrompu. Seule la base le dit.
  const cap = dailyCap();
  const { count: used, error: usedError } = await supabase
    .from("event_campaign_recipients")
    .select("id", { count: "exact", head: true })
    .gte("claimed_at", algiersMidnight().toISOString());
  if (usedError) return { ok: false, error: "errors.generic" };
  return counts.pending > 0 && (used ?? 0) >= cap
    ? { ok: true, state: "capped", counts, used: used ?? 0, cap }
    : { ok: true, state: "waiting", counts };
}

export async function setEventPaused(campaignId: string, paused: boolean): Promise<EventResult> {
  if (!(await owner())) return { ok: false, error: "errors.forbidden" };
  const id = campaignIdSchema.safeParse(campaignId);
  if (!id.success) return { ok: false, error: "errors.generic" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_event_campaign_paused", {
    p_campaign: id.data,
    p_paused: Boolean(paused),
  });
  return error ? { ok: false, error: "errors.generic" } : { ok: true };
}

export async function retryEventFailures(campaignId: string): Promise<EventResult> {
  if (!(await owner())) return { ok: false, error: "errors.forbidden" };
  const id = campaignIdSchema.safeParse(campaignId);
  if (!id.success) return { ok: false, error: "errors.generic" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("retry_event_failures", { p_campaign: id.data });
  return error ? { ok: false, error: "errors.generic" } : { ok: true };
}

/** Retire de l'historique, et annule ce qui n'est pas encore parti. */
export async function deleteEventCampaigns(ids: string[]): Promise<EventResult> {
  if (!(await owner())) return { ok: false, error: "errors.forbidden" };
  const parsed = campaignIdsSchema.safeParse(ids);
  if (!parsed.success) return { ok: false, error: "errors.generic" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_event_campaigns", { p_ids: parsed.data });
  if (error) return { ok: false, error: "errors.generic" };
  revalidatePath("/[locale]/evenements", "page");
  return { ok: true };
}

export async function setMessageOptOut(phone: string, out: boolean): Promise<EventResult> {
  if (!(await owner())) return { ok: false, error: "errors.forbidden" };
  const parsed = optOutSchema.safeParse({ phone, out });
  if (!parsed.success) return { ok: false, error: "errors.generic" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_message_opt_out", {
    p_phone: parsed.data.phone,
    p_out: parsed.data.out,
  });
  return error ? { ok: false, error: "errors.generic" } : { ok: true };
}

/** Un essai sur le numéro du propriétaire : rien n'est enregistré. */
export async function sendEventTest(input: { body: string; phone: string }): Promise<EventResult> {
  const profile = await owner();
  if (!profile) return { ok: false, error: "errors.forbidden" };
  const channel = getMessageChannel();
  if (!channel) return { ok: false, error: "events.errorNotConfigured" };
  const parsed = testEventSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.issues[0]);
  const outcome = await channel.send({
    id: crypto.randomUUID(),
    phone: parsed.data.phone,
    text: renderEventMessage(parsed.data.body, profile.full_name),
  });
  return outcome.kind === "accepted" ? { ok: true } : { ok: false, error: "events.errorGateway" };
}
