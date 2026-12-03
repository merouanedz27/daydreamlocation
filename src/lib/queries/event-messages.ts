import type { EventCounts } from "@/lib/event-message";
import { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/lib/supabase/database.types";

export type EventRecipient = {
  phone: string;
  name: string;
  last_event: string | null;
  opted_out: boolean;
};

const RECIPIENT_STATUSES = [
  "pending",
  "sending",
  "queued",
  "sent",
  "delivered",
  "failed",
  "cancelled",
] as const;
export type { EventCounts };
export type EventCampaign = Tables<"event_campaigns"> & { counts: EventCounts };

export async function getEventRecipients(): Promise<{
  recipients: EventRecipient[];
  withoutPhone: number;
}> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("event_recipients");
  if (error) throw error;
  const result = data as unknown as { recipients: EventRecipient[]; without_phone: number };
  return { recipients: result.recipients, withoutPhone: result.without_phone };
}

/** Les comptes par statut viennent avec, en une seule requête. */
export async function getEventCampaigns(): Promise<EventCampaign[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("event_campaigns")
    .select(
      `*,
       pending:event_campaign_recipients(count),
       sending:event_campaign_recipients(count),
       queued:event_campaign_recipients(count),
       sent:event_campaign_recipients(count),
       delivered:event_campaign_recipients(count),
       failed:event_campaign_recipients(count),
       cancelled:event_campaign_recipients(count)`,
    )
    .eq("pending.status", "pending")
    .eq("sending.status", "sending")
    .eq("queued.status", "queued")
    .eq("sent.status", "sent")
    .eq("delivered.status", "delivered")
    .eq("failed.status", "failed")
    .eq("cancelled.status", "cancelled")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  return data.map(
    ({ pending, sending, queued, sent, delivered, failed, cancelled, ...campaign }) => ({
      ...campaign,
      counts: {
        pending: pending[0]?.count ?? 0,
        sending: sending[0]?.count ?? 0,
        queued: queued[0]?.count ?? 0,
        sent: sent[0]?.count ?? 0,
        delivered: delivered[0]?.count ?? 0,
        failed: failed[0]?.count ?? 0,
        cancelled: cancelled[0]?.count ?? 0,
      },
    }),
  );
}

/** Comptés par la base : une lecture de lignes plafonnerait à 1000. */
export async function getEventCounts(campaignId: string): Promise<EventCounts> {
  const supabase = await createClient();
  const entries = await Promise.all(
    RECIPIENT_STATUSES.map(async (status) => {
      const { count, error } = await supabase
        .from("event_campaign_recipients")
        .select("id", { count: "exact", head: true })
        .eq("campaign_id", campaignId)
        .eq("status", status);
      if (error) throw error;
      return [status, count ?? 0] as const;
    }),
  );
  return Object.fromEntries(entries) as EventCounts;
}

export async function getEventCampaign(id: string) {
  const supabase = await createClient();
  const [campaign, counts, failed] = await Promise.all([
    supabase.from("event_campaigns").select("*").eq("id", id).maybeSingle(),
    getEventCounts(id),
    supabase
      .from("event_campaign_recipients")
      .select("id, name, phone, error")
      .eq("campaign_id", id)
      .eq("status", "failed")
      .order("id")
      .limit(100),
  ]);
  if (campaign.error) throw campaign.error;
  if (failed.error) throw failed.error;
  return campaign.data ? { campaign: campaign.data, counts, failed: failed.data } : null;
}
