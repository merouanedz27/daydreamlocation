import { createClient } from "@/lib/supabase/server";
import type { Role } from "@/lib/auth";
import { todayIso } from "@/lib/rental-range";
import { asPayType, type PayType } from "@/lib/pointage";

export type Member = {
  id: string;
  full_name: string;
  email: string | null;
  role: Role;
  /** Permanent ou remplaçant : la paie, pas les droits. */
  pay_type: PayType;
  is_active: boolean;
  created_at: string;
};

/**
 * L'équipe, actifs d'abord puis par nom.
 *
 * Aucun contrôle de rôle ici : `profiles_read` ne laisse voir toutes les lignes
 * qu'à un administrateur — un membre qui atteindrait cette requête ne
 * récupérerait que la sienne. La page ajoute `requireOwner` par-dessus, pour
 * répondre par une redirection plutôt que par une liste d'une seule ligne.
 */
export async function getTeam(): Promise<Member[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, email, role, pay_type, is_active, created_at")
    // Supprimé : sa ligne ne sert plus qu'à l'historique.
    .is("removed_at", null)
    .order("is_active", { ascending: false })
    .order("full_name");

  if (error) throw error;

  return (data ?? []).map((row) => ({ ...row, role: row.role as Role, pay_type: asPayType(row.pay_type) }));
}

export type DayActivity = { first: string; last: string };

/**
 * Premier et dernier geste de chacun AUJOURD'HUI (heure d'Alger), par membre.
 * Un simple confort : une erreur ne doit pas faire tomber l'écran Équipe.
 */
export async function getTodayActivity(): Promise<Record<string, DayActivity>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("app_activity")
    .select("user_id, first_seen, last_seen")
    .eq("day", todayIso());
  if (error) console.error("[equipe] activité du jour", error);
  return Object.fromEntries(
    (data ?? []).map((row) => [row.user_id, { first: row.first_seen, last: row.last_seen }]),
  );
}

export type NotificationMember = {
  id: string;
  full_name: string;
  email: string | null;
  role: Role;
  is_active: boolean;
  notify_new_order: boolean;
  notify_daily: boolean;
  notify_alteration: boolean;
  email_locale: "fr" | "ar";
};

/**
 * Les administrateurs et l'équipe ACTIFS, avec leurs préférences d'e-mail, pour
 * Paramètres → E-mails. Modérateurs et `staff` ne peuvent recevoir que « Retouche
 * terminée » (`getRecipients`) ; le tailleur n'y figure pas. Même garde que `getTeam` : `profiles_read` ne
 * montre tout qu'à un administrateur, la page ajoute `requireOwner`.
 */
export async function getNotificationTeam(): Promise<NotificationMember[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, email, role, is_active, notify_new_order, notify_daily, notify_alteration, email_locale")
    .eq("is_active", true)
    .in("role", ["owner", "moderator", "staff"])
    .order("full_name");

  if (error) throw error;

  const members: NotificationMember[] = (data ?? []).map((row) => ({
    ...row,
    role: row.role as Role,
    email_locale: row.email_locale === "ar" ? "ar" : "fr",
  }));
  // Les administrateurs en tête ; le tri par nom est conservé dans chaque groupe.
  return members.sort((a, b) => Number(b.role === "owner") - Number(a.role === "owner"));
}
