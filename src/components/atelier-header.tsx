"use client";

import { useState } from "react";
import Image from "next/image";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { LogOut } from "lucide-react";
import { AccountSwitcher } from "@/components/account-switcher";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { LocaleSwitcher } from "@/components/locale-switcher";
import { UserAvatar } from "@/components/user-avatar";
import type { DeviceAccount } from "@/lib/device-accounts";
import { Link } from "@/i18n/navigation";
import { signOut } from "@/lib/actions/auth";
import type { Locale } from "@/i18n/routing";
import logo from "../../public/logo-white.png";

/**
 * L'en-tête de l'ATELIER : le logo, le nom, la langue, la déconnexion — rien
 * d'autre. Le tailleur n'a ni commandes, ni stock, ni frais à rejoindre ; un
 * membre du magasin venu scanner retourne aux commandes par le logo.
 *
 * Toucher le nom ouvre « Qui travaille ? » : sans tiroir ici, c'est la seule
 * sortie vers le compte d'un collègue sur le téléphone de la boutique.
 */
export function AtelierHeader({
  userId,
  accounts,
  fullName,
  roleLabel,
  homeHref,
}: {
  userId: string;
  /** Les autres comptes gardés sur ce téléphone. */
  accounts: DeviceAccount[];
  fullName: string;
  roleLabel: string;
  homeHref: string;
}) {
  const t = useTranslations();
  const { locale } = useParams<{ locale: Locale }>();
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);

  return (
    <header className="border-nav-border bg-nav text-nav-foreground sticky top-0 z-40 border-b">
      <div className="mx-auto flex h-14 max-w-3xl items-center gap-3 px-4">
        <Link href={homeHref} className="flex shrink-0 items-center">
          <Image
            src={logo}
            alt={t("app.name")}
            priority
            sizes="145px"
            className="h-7 w-auto"
          />
        </Link>
        <button
          type="button"
          onClick={() => setSwitchOpen(true)}
          className="hover:bg-nav-foreground/8 flex min-h-11 min-w-0 flex-1 items-center justify-end gap-2 rounded-lg"
        >
          <span className="min-w-0 text-end">
            <span className="block truncate text-sm font-medium">{fullName}</span>
            <span className="text-nav-muted block truncate text-xs">{roleLabel}</span>
          </span>
          <UserAvatar id={userId} name={fullName} className="size-8 text-xs" />
          <span className="sr-only">{t("accounts.switch")}</span>
        </button>
        <LocaleSwitcher className="border-nav-border bg-nav-foreground/10 text-nav-foreground hover:bg-nav-foreground/20" />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => setSignOutOpen(true)}
          className="text-nav-muted hover:bg-nav-foreground/8 hover:text-nav-foreground size-11"
        >
          <LogOut className="size-5 rtl:-scale-x-100" aria-hidden />
          <span className="sr-only">{t("auth.signOut")}</span>
        </Button>
      </div>

      <AccountSwitcher
        open={switchOpen}
        onOpenChange={setSwitchOpen}
        current={{ id: userId, name: fullName }}
        accounts={accounts}
      />

      <ConfirmDialog
        open={signOutOpen}
        onOpenChange={setSignOutOpen}
        tone="default"
        icon={<LogOut className="size-4" />}
        title={t("auth.signOutConfirmTitle")}
        description={t("auth.signOutConfirmBody", { name: fullName })}
        confirmLabel={t("auth.signOut")}
        cancelLabel={t("auth.stayConnected")}
        onConfirm={async () => {
          const data = new FormData();
          data.set("locale", locale);
          await signOut(data);
        }}
      />
    </header>
  );
}
