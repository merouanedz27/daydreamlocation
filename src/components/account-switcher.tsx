"use client";

import { useEffect, useState, useTransition } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { AlertCircle, Check, LockKeyhole, UserPlus, X } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { UserAvatar } from "@/components/user-avatar";
import {
  addAccount,
  forgetAccount,
  switchAccount,
  type SwitchResult,
} from "@/lib/actions/accounts";
import type { DeviceAccount } from "@/lib/device-accounts";
import { movePush } from "@/lib/notifications/browser";
import { forgetAccountData, readyToSwitch } from "@/lib/offline/outbox";
import { scrollFocusedIntoView } from "@/lib/scroll-focused";
import { usePresence } from "@/lib/use-presence";
import type { Locale } from "@/i18n/routing";

/** Le nom du compte ouvert, dit APRÈS le rechargement de la page. */
const SWITCHED_KEY = "dd.switchedTo";

export type CurrentAccount = { id: string; name: string };

/**
 * La liste et le mot de passe n'ont pas la même hauteur : sans ceci, « Retour »
 * faisait SAUTER le tiroir d'un coup. Il glisse de l'ancienne hauteur à la
 * nouvelle. `ResizeObserver` répond avant l'affichage : aucun saut visible.
 * (Le vide sous un tiroir soulevé est peint par vaul, `::after`.)
 */
function smoothHeight(node: HTMLElement | null) {
  if (!node) return;
  let previous = 0;
  const observer = new ResizeObserver(() => {
    const height = node.offsetHeight;
    const delta = height - previous;
    const moving = node.getAnimations().some((a) => a instanceof CSSAnimation);
    if (
      previous &&
      delta &&
      !moving &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      node.animate([{ transform: `translateY(${delta}px)` }, { transform: "translateY(0)" }], {
        duration: 280,
        easing: "cubic-bezier(0.32, 0.72, 0, 1)",
      });
    }
    previous = height;
  });
  observer.observe(node);
  return () => observer.disconnect();
}

/** `null` : la liste. Sinon le mot de passe, pour un compte connu ou nouveau. */
type PasswordFor = { account: DeviceAccount | null } | null;

/**
 * « Qui travaille ? » — changer de compte sur le téléphone de la boutique sans
 * passer par la déconnexion.
 *
 * S'ouvre par un appui long sur l'avatar, par « Changer de compte » dans le
 * menu, et TOUTE SEULE après 30 minutes sans geste quand le téléphone connaît
 * plusieurs comptes (`usePresence`) : c'est l'oubli, pas le mot de passe, qui
 * met les commandes au mauvais nom.
 */
export function AccountSwitcher({
  open,
  onOpenChange,
  current,
  accounts,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  current: CurrentAccount;
  /** Les AUTRES comptes de ce téléphone. */
  accounts: DeviceAccount[];
}) {
  const t = useTranslations();
  const { locale } = useParams<{ locale: Locale }>();
  const [isPending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [passwordFor, setPasswordFor] = useState<PasswordFor>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<"email" | "password" | null>(null);

  usePresence({
    askAfterIdle: accounts.length > 0,
    asking: open,
    onIdle: () => onOpenChange(true),
  });

  useEffect(() => {
    try {
      const name = sessionStorage.getItem(SWITCHED_KEY);
      if (!name) return;
      sessionStorage.removeItem(SWITCHED_KEY);
      // SOUS la barre (56 px) : posé dessus, il cacherait l'avatar à celui qui
      // s'est trompé de nom et veut recommencer tout de suite.
      toast.success(t("accounts.switched", { name }), { style: { top: "3.5rem" } });
    } catch {
      /* stockage bloqué : l'avatar suffit à dire qui est là */
    }
  }, [t]);

  // Une réouverture repart de la liste, sans l'erreur d'avant. Pendant le
  // rendu et non dans un effet : même motif que `ConfirmDialog`.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) showList();
  }

  function showList() {
    setPasswordFor(null);
    setRemoving(null);
    setError(null);
    setFieldError(null);
  }

  function askPassword(account: DeviceAccount | null, reason: string | null = null) {
    setPasswordFor({ account });
    setRemoving(null);
    setError(reason);
    setFieldError(null);
  }

  /** Commun aux deux entrées : vérifier la file, changer, tout recharger. */
  async function go(change: () => Promise<SwitchResult>, account: DeviceAccount | null) {
    setError(null);
    setFieldError(null);
    try {
      const blocked = await readyToSwitch(current.id, locale);
      if (blocked) {
        setError(blocked);
        return;
      }
      const result = await change();
      if (!result.ok) {
        // Le mot de passe d'un administrateur n'est pas une erreur : pas d'alerte.
        if (result.needsPassword) {
          askPassword(account, result.error === "errors.passwordRequired" ? null : result.error);
          return;
        }
        setError(result.error);
        setFieldError(result.field ?? null);
        return;
      }
      // Les écrans gardés sont ceux de l'autre compte ; ses alertes aussi.
      await Promise.all([forgetAccountData(), movePush(locale)]);
      try {
        sessionStorage.setItem(SWITCHED_KEY, result.name);
      } catch {
        /* pas de message, le changement est fait */
      }
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- rechargement COMPLET voulu : rien de l'ancien compte ne doit rester en mémoire.
      window.location.assign(`/${locale}${result.home}`);
      // L'attente reste affichée jusqu'au départ de la page.
      await new Promise(() => {});
    } catch {
      setError(navigator.onLine ? "errors.generic" : "accounts.offline");
    }
  }

  function choose(account: DeviceAccount) {
    if (account.needsPassword) {
      askPassword(account);
      return;
    }
    setBusyId(account.id);
    startTransition(() => go(() => switchAccount(account.id), account));
  }

  function submitPassword(event: React.FormEvent<HTMLFormElement>) {
    // `onSubmit` et non `action` : React viderait l'e-mail à chaque refus.
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => go(() => addAccount(data), passwordFor?.account ?? null));
  }

  function remove(account: DeviceAccount) {
    setBusyId(account.id);
    startTransition(async () => {
      try {
        const { ok } = await forgetAccount(account.id);
        setRemoving(null);
        if (!ok) setError("errors.generic");
      } catch {
        setError(navigator.onLine ? "errors.generic" : "accounts.offline");
      }
    });
  }

  const known = passwordFor?.account ?? null;

  return (
    <Drawer
      open={open}
      dismissible={!isPending}
      repositionInputs={false}
      onOpenChange={(next) => {
        if (isPending && !next) return;
        onOpenChange(next);
      }}
    >
      <DrawerContent
        ref={smoothHeight}
        className="max-h-[92svh]"
        onEscapeKeyDown={(e) => {
          if (isPending) e.preventDefault();
        }}
      >
        <DrawerHeader className="text-start">
          <DrawerTitle>
            {passwordFor ? (known?.name ?? t("accounts.add")) : t("accounts.title")}
          </DrawerTitle>
          <DrawerDescription>
            {passwordFor
              ? t(known ? "accounts.passwordHint" : "accounts.addHint")
              : t("accounts.hint")}
          </DrawerDescription>
        </DrawerHeader>

        {error && !fieldError && (
          <div className="px-4 pb-3">
            <Alert variant="destructive" aria-live="polite">
              <AlertCircle />
              <AlertDescription>{t(error)}</AlertDescription>
            </Alert>
          </div>
        )}

        {passwordFor ? (
          <form
            // Une autre personne = d'autres champs, jamais ceux d'avant.
            key={known?.id ?? "new"}
            onSubmit={submitPassword}
            noValidate
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="flex-1 overflow-y-auto px-4" onFocus={scrollFocusedIntoView}>
              <FieldGroup>
                <Field data-invalid={fieldError === "email" || undefined}>
                  <FieldLabel htmlFor="switch-email">{t("auth.email")}</FieldLabel>
                  <Input
                    id="switch-email"
                    name="email"
                    type="email"
                    inputMode="email"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    dir="ltr"
                    defaultValue={known?.email}
                    readOnly={Boolean(known?.email) || isPending}
                    aria-invalid={fieldError === "email" || undefined}
                    className="h-12 text-base"
                  />
                  {fieldError === "email" && error && <FieldError>{t(error)}</FieldError>}
                </Field>
                <Field data-invalid={fieldError === "password" || undefined}>
                  <FieldLabel htmlFor="switch-password">{t("auth.password")}</FieldLabel>
                  <Input
                    id="switch-password"
                    name="password"
                    type="password"
                    autoComplete="current-password"
                    dir="ltr"
                    readOnly={isPending}
                    aria-invalid={fieldError === "password" || undefined}
                    className="h-12 text-base"
                  />
                  {fieldError === "password" && error && <FieldError>{t(error)}</FieldError>}
                </Field>
              </FieldGroup>
            </div>
            <DrawerFooter>
              <Button type="submit" disabled={isPending} className="h-12 w-full text-base">
                {isPending && <Spinner />}
                {t(isPending ? "auth.signingIn" : "auth.signIn")}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={isPending}
                onClick={showList}
                className="h-12 w-full text-base"
              >
                {t("common.back")}
              </Button>
            </DrawerFooter>
          </form>
        ) : (
          <>
            <ul className="min-h-0 flex-1 space-y-1 overflow-y-auto px-4">
              {/* Le compte ouvert en tête : le toucher, c'est « toujours moi ». */}
              <li>
                <button
                  type="button"
                  aria-current="true"
                  disabled={isPending}
                  onClick={() => onOpenChange(false)}
                  className="bg-gold-soft text-foreground flex min-h-14 w-full items-center gap-3 rounded-lg px-3 text-start"
                >
                  <UserAvatar id={current.id} name={current.name} className="size-10" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{current.name}</span>
                    <span className="block truncate text-xs">{t("accounts.current")}</span>
                  </span>
                  <Check className="text-gold-strong size-5 shrink-0" aria-hidden />
                </button>
              </li>

              {accounts.map((account) =>
                removing === account.id ? (
                  <li
                    key={account.id}
                    className="bg-muted flex min-h-14 items-center gap-2 rounded-lg ps-3 pe-1"
                  >
                    <span className="min-w-0 flex-1 truncate text-sm">
                      {t("accounts.removeAsk", { name: account.name })}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-11"
                      disabled={isPending}
                      onClick={() => setRemoving(null)}
                    >
                      {t("common.cancel")}
                    </Button>
                    <Button
                      type="button"
                      variant="destructive"
                      className="h-11"
                      disabled={isPending}
                      onClick={() => remove(account)}
                    >
                      {isPending && busyId === account.id && <Spinner />}
                      {t("accounts.remove")}
                    </Button>
                  </li>
                ) : (
                  <li key={account.id} className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => choose(account)}
                      className="hover:bg-muted flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-lg px-3 text-start transition-colors disabled:opacity-60"
                    >
                      <UserAvatar id={account.id} name={account.name} className="size-10" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{account.name}</span>
                        <span className="text-muted-foreground block truncate text-xs">
                          {t(`roles.${account.role}`)}
                        </span>
                      </span>
                      {isPending && busyId === account.id ? (
                        <Spinner className="size-5" />
                      ) : account.needsPassword ? (
                        <>
                          <LockKeyhole className="text-muted-foreground size-4 shrink-0" aria-hidden />
                          <span className="sr-only">{t("accounts.needsPassword")}</span>
                        </>
                      ) : null}
                    </button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="text-muted-foreground size-11 shrink-0"
                      disabled={isPending}
                      onClick={() => setRemoving(account.id)}
                    >
                      <X className="size-4" aria-hidden />
                      <span className="sr-only">
                        {t("accounts.removeFor", { name: account.name })}
                      </span>
                    </Button>
                  </li>
                ),
              )}
            </ul>
            <DrawerFooter>
              <Button
                type="button"
                variant="outline"
                disabled={isPending}
                onClick={() => askPassword(null)}
                className="h-12 w-full text-base"
              >
                <UserPlus className="size-5" aria-hidden />
                {t("accounts.add")}
              </Button>
            </DrawerFooter>
          </>
        )}
      </DrawerContent>
    </Drawer>
  );
}
