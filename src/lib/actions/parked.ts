"use server";

import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getProfile, isTailor } from "@/lib/auth";
import type { Json } from "@/lib/supabase/database.types";

/**
 * Clients EN ATTENTE, partagés par toute l'équipe (`parked_orders`).
 *
 * Le brouillon voyage tel quel (le JSON du formulaire) : le téléphone le
 * relit avec `sanitizeQuickDraft`. Rien n'est réservé en base — la garantie
 * reste la contrainte `EXCLUDE`, à l'enregistrement de la commande.
 */

export type SharedParked = {
  id: string;
  parkedAt: string;
  parkedByName: string;
  /** Mis en attente par la personne connectée. */
  mine: boolean;
  draft: unknown;
};

const idSchema = z.uuid();

const parkSchema = z.object({
  id: z.uuid(),
  parkedAt: z.string().max(40).optional(),
  draft: z
    .object({ customerName: z.string() })
    .loose()
    .refine((d) => d.customerName.trim().length > 0 && d.customerName.trim().length <= 120),
});

async function staff() {
  const profile = await getProfile();
  if (!profile || isTailor(profile)) return null;
  return profile;
}

/** Toute la file, du plus ancien au plus récent. `null` : pas le droit. */
export async function listParked(): Promise<SharedParked[] | null> {
  const profile = await staff();
  if (!profile) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("parked_orders")
    .select("id, draft, parked_at, parked_by, parked_by_name")
    .order("parked_at", { ascending: true })
    .limit(200);
  if (error) throw new Error(error.message);
  return data.map((row) => ({
    id: row.id,
    parkedAt: row.parked_at,
    parkedByName: row.parked_by_name,
    mine: row.parked_by === profile.id,
    draft: row.draft,
  }));
}

/**
 * Envoie des saisies mises en attente sur ce téléphone. Idempotent : un
 * renvoi après coupure (même `id`) ne crée pas de doublon. Rend les ids
 * acceptés.
 */
export async function parkOrders(items: unknown[]): Promise<string[]> {
  const profile = await staff();
  if (!profile) return [];
  const rows = items
    .slice(0, 50)
    .map((item) => parkSchema.safeParse(item))
    .filter((r) => r.success)
    .map(({ data }) => ({
      id: data.id,
      // Passé par JSON (Server Action) : déjà sérialisable.
      draft: data.draft as Json,
      customer_name: data.draft.customerName.trim(),
    }));
  if (!rows.length) return [];
  const supabase = await createClient();
  const { error } = await supabase
    .from("parked_orders")
    .upsert(rows, { onConflict: "id", ignoreDuplicates: true });
  if (error) throw new Error(error.message);
  return rows.map((r) => r.id);
}

/**
 * Reprend un client : la ligne est SUPPRIMÉE et son brouillon rendu. Deux
 * téléphones au même instant : un seul reçoit la ligne, l'autre `taken`.
 */
export async function takeParked(
  id: string,
): Promise<{ ok: true; draft: unknown } | { ok: false; error: "taken" | "forbidden" }> {
  const profile = await staff();
  if (!profile) return { ok: false, error: "forbidden" };
  if (!idSchema.safeParse(id).success) return { ok: false, error: "taken" };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("parked_orders")
    .delete()
    .eq("id", id)
    .select("draft");
  if (error) throw new Error(error.message);
  const row = data[0];
  return row ? { ok: true, draft: row.draft } : { ok: false, error: "taken" };
}

/** Retire un client de l'attente, sans le reprendre. */
export async function discardParked(id: string): Promise<boolean> {
  const profile = await staff();
  if (!profile) return false;
  if (!idSchema.safeParse(id).success) return false;
  const supabase = await createClient();
  const { error } = await supabase.from("parked_orders").delete().eq("id", id);
  if (error) throw new Error(error.message);
  return true;
}
