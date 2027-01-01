"use client";

import { useId, useState, useTransition } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { AlertCircle, Banknote, Check, Undo2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "sonner";
import { setCautionReturned } from "@/lib/actions/orders";
import { sendOrQueue } from "@/lib/offline/outbox";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PaymentSplit } from "@/lib/orders-query";
import type { Locale } from "@/i18n/routing";

/**
 * Encaisser un versement — le geste du retour.
 *
 * « Le client rend le costume et donne le reste. » C'est ce moment-là qui
 * n'existait nulle part : `amount_paid` ne s'écrivait qu'à la création, donc
 * le reste dû affiché était figé au jour de la réservation et les impayés du
 * tableau de bord comptaient de l'argent déjà rentré.
 *
 * ON SAISIT CE QUE LE CLIENT TEND, PAS UN NOUVEAU TOTAL. Le champ est
 * pré-rempli avec le reste dû, parce que « il paie tout le reste » est le cas
 * de loin le plus fréquent — un seul appui suffit alors. L'addition, elle, est
 * faite par la base : deux téléphones qui encaissent au même instant
 * s'additionnent au lieu de s'écraser.
 *
 * LA CORRECTION EST DANS LE MÊME TIROIR, et c'est délibéré. Un champ d'argent
 * sans marche arrière est un piège : « 50000 » tapé pour « 5000 » resterait
 * faux pour toujours, et fausserait le reste dû jusqu'au tableau de bord.
 */
export function OrderPaymentDrawer({
  orderId,
  name,
  balance,
  amountPaid,
  split = null,
}: {
  orderId: number;
  /** Le client : nomme le geste s'il attend dans la file hors ligne. */
  name: string;
  /** Reste dû. Négatif = trop-perçu, à rendre au client. */
  balance: number;
  amountPaid: number;
  /** Location ET vente : deux montants dans le tiroir. */
  split?: PaymentSplit | null;
}) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const [direction, setDirection] = useState<"payment" | "refund">("payment");

  const due = Math.max(balance, 0);

  function openWith(mode: "payment" | "refund") {
    setDirection(mode);
    setOpen(true);
  }

  return (
    <>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          type="button"
          onClick={() => openWith("payment")}
          className={cn("h-11", due > 0 ? "flex-1" : "flex-1 sm:flex-none")}
          variant={due > 0 ? "default" : "outline"}
        >
          <Banknote className="size-4" aria-hidden />
          {due > 0 ? t("orders.collectBalance") : t("orders.addPayment")}
        </Button>

        {/* La correction n'apparaît que s'il y a quelque chose à corriger :
            sur une commande jamais encaissée, elle n'aurait aucun sens. */}
        {amountPaid > 0 && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => openWith("refund")}
            className="text-muted-foreground h-11"
          >
            <Undo2 className="size-4 rtl:-scale-x-100" aria-hidden />
            {t("orders.correctPayment")}
          </Button>
        )}
      </div>

      <PaymentDrawer
        open={open}
        onOpenChange={setOpen}
        direction={direction}
        orderId={orderId}
        name={name}
        balance={balance}
        amountPaid={amountPaid}
        split={split}
      />
    </>
  );
}

/**
 * Le tiroir d'encaissement lui-même, piloté de l'extérieur : la fiche l'ouvre
 * par ses deux boutons, la liste « Pas rentrés » par le $ de chaque ligne.
 */
export function PaymentDrawer({
  open,
  onOpenChange,
  direction,
  orderId,
  name,
  balance,
  amountPaid,
  split = null,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  direction: "payment" | "refund";
  orderId: number;
  name: string;
  balance: number;
  amountPaid: number;
  /** Location ET vente : un montant pour chacune. `null` : un seul montant. */
  split?: PaymentSplit | null;
  /** Après un encaissement réussi — envoyé ou mis en file hors ligne. */
  onSuccess?: (queued: boolean) => void;
}) {
  const t = useTranslations();
  const { locale } = useParams<{ locale: Locale }>();
  const inputId = useId();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const refund = direction === "refund";
  /** Le montant — ou, commande mixte, celui de la location. */
  const [amount, setAmount] = useState("");
  const [saleAmount, setSaleAmount] = useState("");

  // À chaque ouverture, on repart d'un champ propre. Pré-remplissage du seul
  // cas évident : il solde. Une correction, elle, ne se devine pas — le champ
  // reste vide pour forcer à la taper.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      const due = Math.max(balance, 0);
      setError(null);
      // Jamais plus que le reste TOTAL : si une partie a un trop-perçu, il
      // couvre déjà une part de l'autre.
      const fill = (partDue: number) => {
        const value = Math.min(partDue, due);
        return direction === "payment" && value > 0 ? String(value) : "";
      };
      setAmount(fill(split ? split.rental.due : due));
      setSaleAmount(split ? fill(split.sale.due) : "");
    }
  }

  /**
   * Sans réseau, l'encaissement attend dans la file. Son identifiant
   * (`opId`) est tiré ICI, une fois : si la requête part mais que la réponse
   * se perd, le renvoi porte le même et la base ne compte pas deux fois.
   */
  function onSubmit() {
    setError(null);
    const value = typed;
    const title = `${direction === "refund" ? t("orders.correctPayment") : t("orders.collect")} ${formatMoney(value, locale)} — ${name}`;
    startTransition(async () => {
      const result = await sendOrQueue(
        {
          kind: "payment",
          orderId,
          amount: value,
          ...(split ? { saleAmount: typedSale } : {}),
          direction,
          opId: crypto.randomUUID(),
        },
        title,
      );
      if (result.ok) {
        onOpenChange(false);
        setAmount("");
        setSaleAmount("");
        if (result.queued) toast(t("offline.queuedToast"));
        onSuccess?.(Boolean(result.queued));
        return;
      }
      setError(result.error);
    });
  }

  // Aperçu du résultat AVANT d'appuyer. C'est la seule protection contre le
  // zéro de trop sur un champ d'argent : le nouveau reste dû saute aux yeux.
  const typedFirst = Number(amount);
  const typedSale = split ? Number(saleAmount) : 0;
  const typed = typedFirst + typedSale;
  const valid = Number.isFinite(typed) && typedFirst >= 0 && typedSale >= 0 && typed > 0;
  const delta = valid ? (direction === "refund" ? -typed : typed) : 0;
  const nextBalance = balance - delta;
  const nextPaid = amountPaid + delta;
  const sign = refund ? -1 : 1;
  const nextParts = split && [
    { key: "rental" as const, due: split.rental.due - (valid ? sign * typedFirst : 0) },
    { key: "sale" as const, due: split.sale.due - (valid ? sign * typedSale : 0) },
  ];

  return (
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent className="max-h-[92svh]">
          <DrawerHeader className="text-start">
            <DrawerTitle>
              {direction === "refund"
                ? t("orders.correctPayment")
                : t("orders.addPayment")}
            </DrawerTitle>
            <DrawerDescription>
              {direction === "refund"
                ? t("orders.correctPaymentHint")
                : t("orders.addPaymentHint")}
            </DrawerDescription>
          </DrawerHeader>

          <form action={onSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="id" value={orderId} />
            <input type="hidden" name="direction" value={direction} />

            <div className="flex-1 overflow-y-auto px-4">
              {/* Commande mixte : ce qui va à la location, ce qui va à la vente. */}
              <div className="space-y-4">
                <AmountField
                  id={inputId}
                  label={
                    split
                      ? t(`orders.parts.rental.${refund ? "remove" : "receive"}`)
                      : t(refund ? "orders.amountToRemove" : "orders.amountReceived")
                  }
                  value={amount}
                  onChange={setAmount}
                  disabled={isPending}
                  autoFocus
                />
                {split && (
                  <AmountField
                    id={`${inputId}-sale`}
                    label={t(`orders.parts.sale.${refund ? "remove" : "receive"}`)}
                    value={saleAmount}
                    onChange={setSaleAmount}
                    disabled={isPending}
                  />
                )}
              </div>

              {/* Ce que la commande vaudra APRÈS. Deux lignes, pas un tableau :
                  le versement cumulé et le reste sont exactement les deux
                  chiffres que l'employé va relire au client. */}
              <dl className="border-border bg-muted/40 mt-4 space-y-2 rounded-lg border p-3 text-sm">
                {nextParts?.map((part) => (
                  <div key={part.key} className="flex items-baseline justify-between gap-4">
                    <dt className="text-muted-foreground">
                      {t(`orders.parts.${part.key}.balance`)}
                    </dt>
                    <dd className="tabular">{formatMoney(part.due, locale)}</dd>
                  </div>
                ))}
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted-foreground">
                    {t(split ? "orders.totalPaid" : "orders.paid")}
                  </dt>
                  <dd className="tabular">{formatMoney(nextPaid, locale)}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="text-muted-foreground">
                    {nextBalance < 0
                      ? t("orders.toRefund")
                      : t(split ? "orders.totalBalance" : "orders.balance")}
                  </dt>
                  <dd
                    className={cn(
                      "tabular font-medium",
                      nextBalance > 0 && "text-warning-foreground",
                      nextBalance === 0 && "text-success",
                    )}
                  >
                    {nextBalance === 0
                      ? t("orders.settled")
                      : formatMoney(Math.abs(nextBalance), locale)}
                  </dd>
                </div>
              </dl>

              {error && (
                <Alert variant="destructive" className="mt-4">
                  <AlertCircle />
                  <AlertDescription>{t(error)}</AlertDescription>
                </Alert>
              )}
            </div>

            <DrawerFooter>
              <Button
                type="submit"
                disabled={isPending || !valid}
                className="h-12 w-full text-base"
                variant={direction === "refund" ? "secondary" : "default"}
              >
                {isPending && <Spinner />}
                {direction === "refund" ? t("orders.correctPayment") : t("orders.collect")}
              </Button>
              <DrawerClose asChild>
                <Button type="button" variant="ghost" className="h-12 w-full text-base">
                  {t("common.cancel")}
                </Button>
              </DrawerClose>
            </DrawerFooter>
          </form>
        </DrawerContent>
      </Drawer>
  );
}

function AmountField({
  id,
  label,
  value,
  onChange,
  disabled,
  autoFocus,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  autoFocus?: boolean;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={0}
        step={100}
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className="tabular h-14 text-lg"
      />
    </Field>
  );
}

/**
 * Caution rendue — le second geste du retour.
 *
 * La ligne « Caution rendue » s'affichait depuis le premier jour sans que rien
 * ne puisse l'écrire : une information en lecture seule que personne ne
 * pouvait rendre vraie. Un seul appui, pas de confirmation — le geste se
 * défait d'un second appui.
 */
export function CautionToggle({
  orderId,
  returned,
}: {
  orderId: number;
  returned: boolean;
}) {
  const t = useTranslations();
  const { locale } = useParams<{ locale: Locale }>();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function toggle() {
    setError(null);
    const data = new FormData();
    data.set("id", String(orderId));
    data.set("locale", locale);
    data.set("value", returned ? "0" : "1");
    startTransition(async () => {
      const result = await setCautionReturned(data);
      if (!result.ok) setError(result.error);
    });
  }

  return (
    <div className="mt-3">
      <Button
        type="button"
        variant={returned ? "ghost" : "outline"}
        disabled={isPending}
        onClick={toggle}
        className={cn("h-11 w-full justify-start", returned && "text-muted-foreground")}
      >
        {isPending ? (
          <Spinner />
        ) : (
          <Check className={cn("size-4", returned ? "text-success" : "text-muted-foreground")} aria-hidden />
        )}
        {returned ? t("orders.cautionTakeBack") : t("orders.cautionGiveBack")}
      </Button>

      {error && (
        <Alert variant="destructive" className="mt-2">
          <AlertCircle />
          <AlertDescription>{t(error)}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}
