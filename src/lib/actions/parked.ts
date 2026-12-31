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
  /** Version de la saisie (voir `putParked`). */
  revision: string;
  draft: unknown;
};

/**
 * Le sort d'une saisie envoyée :
 *   - `ok` : elle est dans la file ;
 *   - `conflict` : un collègue l'a modifiée depuis qu'on l'a lue ;
 *   - `gone` : retirée de la file, ou déjà devenue une commande.
 * Jamais écrasée en silence : le téléphone garde alors la sienne à part.
 */
export type PutStatus = "ok" | "conflict" | "gone";

const idSchema = z.uuid();

const parkSchema = z.object({
  id: z.uuid(),
  revision: z.uuid(),
  /** Les versions que cette saisie a le droit de remplacer. */
  bases: z.array(z.uuid()).max(100),
  isNew: z.boolean(),
  draft: z
    .object({ customerName: z.string() })
    .loose()
    .refine((d) => d.customerName.trim().length > 0 && d.customerName.trim().length <= 120),
});

const UNIQUE_VIOLATION = "23505";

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
    .select("id, draft, revision, parked_at, parked_by, parked_by_name")
    .order("parked_at", { ascending: true })
    .limit(200);
  if (error) throw new Error(error.message);
  return data.map((row) => ({
    id: row.id,
    parkedAt: row.parked_at,
    parkedByName: row.parked_by_name,
    mine: row.parked_by === profile.id,
    revision: row.revision,
    draft: row.draft,
  }));
}

/**
 * Écrit dans la file les saisies d'un téléphone, nouvelles ou modifiées. Un
 * renvoi après coupure est sans effet (même `id`, même `revision`). Rend le
 * sort de chacune ; une saisie illisible n'y figure pas et reste au téléphone.
 */
export async function putParked(items: unknown[]): Promise<Record<string, PutStatus>> {
  const result: Record<string, PutStatus> = {};
  if (!(await staff())) return result;
  const supabase = await createClient();

  for (const raw of items.slice(0, 50)) {
    const parsed = parkSchema.safeParse(raw);
    if (!parsed.success) continue;
    const { id, revision, bases, isNew } = parsed.data;
    const content = {
      // Passé par JSON (Server Action) : déjà sérialisable.
      draft: parsed.data.draft as Json,
      customer_name: parsed.data.draft.customerName.trim(),
      revision,
    };

    if (isNew) {
      // Un premier envoi arrivé APRÈS l'enregistrement de la commande (hors
      // ligne, les deux partent ensemble) ne remet pas le client en attente.
      const { data: order, error: orderError } = await supabase
        .from("orders")
        .select("id")
        .eq("client_op_id", id)
        .maybeSingle();
      if (orderError) throw new Error(orderError.message);
      if (order) {
        result[id] = "gone";
        continue;
      }
      const { error } = await supabase.from("parked_orders").insert({ id, ...content });
      if (!error) {
        result[id] = "ok";
        continue;
      }
      if (error.code !== UNIQUE_VIOLATION) throw new Error(error.message);
      // Déjà là, et rien de plus récent à écrire : c'est un simple renvoi.
      if (bases.length === 0) {
        result[id] = "ok";
        continue;
      }
    }

    const { data: updated, error } = await supabase
      .from("parked_orders")
      .update(content)
      .eq("id", id)
      .in("revision", [...bases, revision])
      .select("id");
    if (error) throw new Error(error.message);
    if (updated.length > 0) {
      result[id] = "ok";
      continue;
    }
    const { data: current, error: readError } = await supabase
      .from("parked_orders")
      .select("id")
      .eq("id", id)
      .maybeSingle();
    if (readError) throw new Error(readError.message);
    result[id] = current ? "conflict" : "gone";
  }
  return result;
}

/** La dernière version d'un client en attente, SANS le retirer. `null` : parti. */
export async function readParked(
  id: string,
): Promise<{ draft: unknown; revision: string } | null> {
  if (!(await staff())) return null;
  if (!idSchema.safeParse(id).success) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("parked_orders")
    .select("draft, revision")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

/** Retire un client de l'attente : supprimé à la main, ou commande enregistrée. */
export async function discardParked(id: string): Promise<boolean> {
  const profile = await staff();
  if (!profile) return false;
  if (!idSchema.safeParse(id).success) return false;
  const supabase = await createClient();
  const { error } = await supabase.from("parked_orders").delete().eq("id", id);
  if (error) throw new Error(error.message);
  return true;
}
