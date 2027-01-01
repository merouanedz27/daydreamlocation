"use server";

import { createClient as createSupabaseClient, type Session } from "@supabase/supabase-js";
import { z } from "zod";
import { getProfile } from "@/lib/auth";
import {
  deleteDeviceAccount,
  readDeviceAccount,
  writeDeviceAccount,
} from "@/lib/device-accounts";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";
import { signInSchema } from "@/lib/validation/auth";

/**
 * Changer de compte sur le téléphone de la boutique, sans se déconnecter.
 *
 * Ordre imposé, le même pour les deux entrées (`switchAccount`, `addAccount`) :
 * la NOUVELLE session est obtenue et vérifiée d'abord, sur un client jetable ;
 * l'ancienne n'est mise de côté qu'ensuite. Un échec laisse donc l'employé
 * exactement où il était.
 */
export type SwitchResult =
  | { ok: true; name: string; home: "/commandes" | "/atelier" }
  | {
      ok: false;
      error: string;
      field?: "email" | "password";
      /** Session gardée expirée ou refusée : demander le mot de passe. */
      needsPassword?: boolean;
    };

const idSchema = z.string().uuid();

/** Un client sans cookies : rien de ce qu'il fait ne touche la session du téléphone. */
function throwawayClient() {
  return createSupabaseClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
  );
}

type Throwaway = ReturnType<typeof throwawayClient>;

/** Le profil du compte où l'on entre, lu sous SA propre identité (RLS). */
async function readTarget(client: Throwaway, id: string) {
  return client
    .from("profiles")
    .select("id, full_name, email, role, is_active")
    .eq("id", id)
    .maybeSingle();
}

/** Met de côté la session en cours, puis ouvre la nouvelle. */
async function enter(
  client: Throwaway,
  session: Session,
  target: { id: string; full_name: string; role: string },
): Promise<SwitchResult> {
  const supabase = await createClient();
  const previous = await getProfile();
  // Lu AVANT `setSession`, qui remplace les cookies. Simple transport de
  // jetons : l'identité, elle, vient de `getProfile()` (jeton vérifié).
  const { data: old } = await supabase.auth.getSession();

  const { error } = await supabase.auth.setSession({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
  });
  if (error) {
    await client.auth.signOut({ scope: "local" });
    return { ok: false, error: "errors.generic" };
  }

  if (previous && old.session) {
    const keepsToken = previous.role !== "owner" && previous.id !== target.id;
    if (previous.id !== target.id) {
      await writeDeviceAccount(previous.id, {
        name: previous.full_name,
        email: old.session.user.email ?? previous.email ?? "",
        role: previous.role as "owner" | "moderator" | "staff" | "tailleur",
        token: keepsToken ? old.session.refresh_token : undefined,
      });
    }
    if (!keepsToken) {
      // Administrateur (ou même compte reconnecté) : la session quittée est
      // fermée pour de bon, elle ne doit pas survivre sur ce téléphone.
      const closing = throwawayClient();
      await closing.auth
        .setSession({
          access_token: old.session.access_token,
          refresh_token: old.session.refresh_token,
        })
        .then(() => closing.auth.signOut({ scope: "local" }))
        .catch(() => undefined);
    }
  }

  // Le compte actif ne reste pas dans la liste : son jeton y serait périmé.
  await deleteDeviceAccount(target.id);

  return {
    ok: true,
    name: target.full_name,
    home: target.role === "tailleur" ? "/atelier" : "/commandes",
  };
}

/** Passe à un compte déjà connu de ce téléphone, sans mot de passe. */
export async function switchAccount(targetId: string): Promise<SwitchResult> {
  const id = idSchema.safeParse(targetId);
  // On change de compte depuis un compte ouvert ; sinon, c'est une connexion.
  if (!id.success || !(await getProfile())) return { ok: false, error: "errors.forbidden" };

  const stored = await readDeviceAccount(id.data);
  if (!stored) return { ok: false, error: "errors.generic" };
  if (!stored.token) return { ok: false, error: "errors.passwordRequired", needsPassword: true };

  const client = throwawayClient();
  const { data, error } = await client.auth.refreshSession({ refresh_token: stored.token });

  if (error || !data.session || !data.user) {
    if (error?.code === "user_banned") {
      await deleteDeviceAccount(id.data);
      return { ok: false, error: "errors.accountDisabled" };
    }
    // Réseau ou serveur d'auth indisponible : le jeton reste bon, on le garde.
    if (!error?.status || error.status >= 500 || error.status === 429) {
      return { ok: false, error: "errors.generic" };
    }
    // Jeton refusé (mot de passe changé, session fermée ailleurs).
    await writeDeviceAccount(id.data, { ...stored, token: undefined });
    return { ok: false, error: "errors.accountSessionExpired", needsPassword: true };
  }

  const { data: target, error: readError } = await readTarget(client, data.user.id);
  if (readError || data.user.id !== id.data) {
    // Le jeton vient de tourner : garder le NOUVEAU, l'ancien ne vaut plus rien.
    if (data.user.id === id.data) {
      await writeDeviceAccount(id.data, { ...stored, token: data.session.refresh_token });
    }
    return { ok: false, error: "errors.generic" };
  }

  if (!target?.is_active) {
    await client.auth.signOut({ scope: "local" });
    await deleteDeviceAccount(id.data);
    return { ok: false, error: "errors.accountDisabled" };
  }

  // Devenu administrateur depuis : la règle du mot de passe s'applique.
  if (target.role === "owner") {
    await client.auth.signOut({ scope: "local" });
    await writeDeviceAccount(id.data, { ...stored, role: "owner", token: undefined });
    return { ok: false, error: "errors.passwordRequired", needsPassword: true };
  }

  return enter(client, data.session, target);
}

/** Ouvre un compte par e-mail et mot de passe, en gardant l'actuel de côté. */
export async function addAccount(formData: FormData): Promise<SwitchResult> {
  if (!(await getProfile())) return { ok: false, error: "errors.forbidden" };

  const parsed = signInSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, error: issue.message, field: issue.path[0] as "email" | "password" };
  }

  const client = throwawayClient();
  const { data, error } = await client.auth.signInWithPassword(parsed.data);
  if (error || !data.session) {
    // Même réponse qu'à la connexion : jamais « cet e-mail n'existe pas ».
    return { ok: false, error: "errors.invalidCredentials" };
  }

  const { data: target, error: readError } = await readTarget(client, data.user.id);
  if (readError || !target?.is_active) {
    await client.auth.signOut({ scope: "local" });
    return { ok: false, error: readError ? "errors.generic" : "errors.accountDisabled" };
  }

  return enter(client, data.session, target);
}

/** Retire un compte de ce téléphone, et ferme la session qui y était gardée. */
export async function forgetAccount(targetId: string): Promise<{ ok: boolean }> {
  const id = idSchema.safeParse(targetId);
  if (!id.success || !(await getProfile())) return { ok: false };

  const stored = await readDeviceAccount(id.data);
  await deleteDeviceAccount(id.data);

  if (stored?.token) {
    const client = throwawayClient();
    const { data } = await client.auth.refreshSession({ refresh_token: stored.token });
    if (data.session) await client.auth.signOut({ scope: "local" });
  }
  return { ok: true };
}
