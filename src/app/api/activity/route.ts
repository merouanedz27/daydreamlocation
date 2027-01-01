import { createClient } from "@/lib/supabase/server";

/**
 * « Cette personne utilise l'application » — appelé au fil des gestes
 * (`lib/use-presence.ts`), au plus toutes les 5 minutes.
 *
 * Un Route Handler et non une Server Action : Next exécute les actions une par
 * une, celle-ci ferait attendre la navigation de l'employé.
 *
 * Ni personne ni heure dans la requête : la base prend celles de la session et
 * du serveur, et refuse un compte désactivé.
 */
export async function POST() {
  const supabase = await createClient();
  const { error } = await supabase.rpc("touch_activity");
  return new Response(null, { status: error ? 403 : 204 });
}
