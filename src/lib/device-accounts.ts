import "server-only";
import { cookies } from "next/headers";
import { z } from "zod";
import type { Role } from "@/lib/auth";

/**
 * Les comptes gardés sur CE téléphone — le téléphone partagé de la boutique.
 *
 * Un cookie par compte (`dd-acc-<id>`), `httpOnly` : aucun script de la page ne
 * le lit. Il contient le JETON DE RAFRAÎCHISSEMENT de la session mise de côté,
 * jamais un mot de passe.
 *
 * Le compte d'un ADMINISTRATEUR y figure sans jeton : son nom est proposé, mais
 * y revenir demande toujours le mot de passe (finances, équipe).
 *
 * Le compte ACTIF n'est pas ici : sa session vit dans les cookies de Supabase.
 * Il n'y entre qu'au moment où on le quitte.
 */
const PREFIX = "dd-acc-";

const storedSchema = z.object({
  name: z.string().max(200),
  email: z.string().max(320),
  role: z.enum(["owner", "moderator", "staff", "tailleur"]),
  /** Absent : il faudra le mot de passe. */
  token: z.string().min(1).optional(),
});

export type StoredAccount = z.infer<typeof storedSchema>;

/** Ce que l'écran a le droit de savoir : jamais le jeton. */
export type DeviceAccount = {
  id: string;
  name: string;
  email: string;
  role: Role;
  needsPassword: boolean;
};

const options = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
  // La même durée que les cookies de session de Supabase.
  maxAge: 400 * 24 * 60 * 60,
} as const;

function parse(value: string | undefined): StoredAccount | null {
  if (!value) return null;
  try {
    return storedSchema.parse(JSON.parse(value));
  } catch {
    return null;
  }
}

export async function readDeviceAccount(id: string): Promise<StoredAccount | null> {
  return parse((await cookies()).get(PREFIX + id)?.value);
}

/** Les AUTRES comptes de ce téléphone, par nom. */
export async function listDeviceAccounts(currentId: string): Promise<DeviceAccount[]> {
  const accounts: DeviceAccount[] = [];
  for (const { name, value } of (await cookies()).getAll()) {
    if (!name.startsWith(PREFIX)) continue;
    const id = name.slice(PREFIX.length);
    const stored = parse(value);
    if (!stored || id === currentId) continue;
    accounts.push({
      id,
      name: stored.name,
      email: stored.email,
      role: stored.role,
      needsPassword: !stored.token,
    });
  }
  return accounts.sort((a, b) => a.name.localeCompare(b.name));
}

export async function writeDeviceAccount(id: string, account: StoredAccount): Promise<void> {
  (await cookies()).set(PREFIX + id, JSON.stringify(account), options);
}

export async function deleteDeviceAccount(id: string): Promise<void> {
  (await cookies()).delete(PREFIX + id);
}
