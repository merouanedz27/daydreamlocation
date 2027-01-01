"use client";

import { useOptimistic, useState, useTransition } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { CircleCheck, DollarSign, Phone, Plane, ShieldCheck } from "lucide-react";
import { MessageButton } from "@/components/customer-message";
import { PaymentDrawer } from "@/components/order-payment";
import { Highlight } from "@/components/highlight";
import { ModelThumb } from "@/components/model-thumb";

import { Spinner } from "@/components/ui/spinner";
import { Link } from "@/i18n/navigation";
import { sendOrQueue } from "@/lib/offline/outbox";
import { useOutbox } from "@/components/offline-sync";
import type { CheckField, OutboxItem } from "@/lib/offline/types";
import { formatDate, formatNumber } from "@/lib/format";
import {
  DONE_NAME_CLASS,
  isOrderDone,
  paymentSplit,
  type OrderRow as Order,
  type PaymentSplit,
} from "@/lib/orders-query";
import { daysBetween, todayIso } from "@/lib/rental-range";
import { cn } from "@/lib/utils";
import type { Locale } from "@/i18n/routing";

/** Vignettes montrées par ligne ; au-delà, « +2 ». */
const MAX_THUMBS = 4;

/**
 * Une commande sur UNE ligne, comme dans son AppSheet (deux lignes serrées
 * quand `action` ajoute ses boutons) :
 *
 *   ✈ ✓  Nom du client                     📞  💬   03/10/2026
 *
 * - ✈ : la tenue est sortie (« Allez validé ») ;
 * - ✓ : elle est revenue (« Retour validé »). Les DEUX cochées, la commande
 *   est terminée et son nom est BARRÉ (`isOrderDone`) — c'est ainsi que
 *   l'équipe repère d'un coup d'œil ce qui n'appelle plus rien ;
 * - 📞 et 💬 appellent le client ou lui ouvrent Messages (SMS), le message type de
 *   la boutique déjà rempli, sans ouvrir la fiche : c'est le geste le plus
 *   fréquent de « Demain » et de « Pas rentrés ».
 *
 * `action` ajoute un bouton de validation en un toucher (✈ sur « Demain »,
 * ✓ sur « Pas rentrés ») : l'employé coche depuis la liste, sans passer par
 * la fiche. Même action serveur que les cases de la fiche.
 *
 * `verify` (écran Sortie) ajoute « Vérifié » : l'employé qui a contrôlé la
 * commande le touche, et toute la LIGNE passe en rouge — sur tous les
 * téléphones, la case vit en base (`orders.verified`).
 */
export function OrderListRow({
  order,
  date = "event",
  action,
  collect,
  verify,
}: {
  order: Order;
  /** Date affichée en bout de ligne : l'événement, ou le retour prévu. */
  date?: "event" | "return";
  action?: "picked_up" | "returned";
  /** Bouton $ « encaisser le reste » sur les lignes qui doivent encore. */
  collect?: boolean;
  /** Bouton « Vérifié », et la ligne en rouge une fois vérifiée. */
  verify?: boolean;
}) {
  const t = useTranslations();
  const { locale } = useParams<{ locale: Locale }>();
  // Tenu ICI et non dans le bouton : la couleur de la ligne suit le doigt.
  const verified = useCheck(order.id, "verified", order.verified ?? false, order.customer_name);
  const isVerified = verify && verified.shown;

  const late =
    order.picked_up && !order.returned && daysBetween(todayIso(), order.return_due_date) < 0;
  const shownDate = date === "return" ? order.return_due_date : order.event_date;
  const collects = collect && (order.balance ?? 0) > 0;
  const dateText = late
    ? t("orders.lateBy", {
        count: formatNumber(-daysBetween(todayIso(), order.return_due_date), locale),
      })
    : formatDate(shownDate, locale);
  const dateClass = late ? "text-warning-foreground font-medium" : "text-muted-foreground";

  const buttons = (
    <>
      {order.customer_phone && (
        <>
          <a
            href={`tel:${order.customer_phone}`}
            aria-label={t("orders.callNamed", { name: order.customer_name })}
            className="press text-muted-foreground hover:text-foreground hover:bg-muted active:bg-muted flex size-11 shrink-0 items-center justify-center rounded-full"
          >
            <Phone className="size-5" aria-hidden />
          </a>
          <MessageButton order={order} phone={order.customer_phone} />
          <MessageButton order={order} phone={order.customer_phone} channel="whatsapp" />
        </>
      )}

      {collects && (
        <QuickCollect
          orderId={order.id}
          name={order.customer_name}
          balance={order.balance ?? 0}
          amountPaid={order.amount_paid}
          split={paymentSplit(order)}
        />
      )}

      {verify && <CheckButton check={verified} field="verified" name={order.customer_name} />}

      {action && (
        <QuickCheck
          orderId={order.id}
          field={action}
          checked={action === "picked_up" ? order.picked_up : order.returned}
          name={order.customer_name}
        />
      )}
    </>
  );

  // Sortie et Rentrés : deux lignes serrées — nom et date, puis les photos à
  // côté des boutons. Le lien s'étire sur toute la carte (`after:inset-0`) ;
  // les boutons passent au-dessus.
  if (action) {
    return (
      <li
        className={cn(
          "relative overflow-hidden rounded-lg border ps-2 pe-1 pt-1.5",
          isVerified
            ? "bg-success/20 border-success/40 border-s-success border-s-4"
            : "border-border bg-card",
        )}
      >
        <Link
          href={`/commandes/${order.id}`}
          className="hover:after:bg-foreground/5 active:after:bg-foreground/10 focus-visible:after:ring-ring flex items-baseline gap-2 pe-1 outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-inset"
        >
          <span
            className={cn(
              "min-w-0 flex-1 truncate font-medium",
              isOrderDone(order) && DONE_NAME_CLASS,
            )}
          >
            <Highlight text={order.customer_name} />
          </span>
          <span className={cn("tabular shrink-0 text-xs", dateClass)}>{dateText}</span>
        </Link>
        <div className="flex items-center gap-1">
          <CompactThumbs photos={order.photos ?? []} max={verify ? 2 : 3} />
          <div className="relative z-10 ms-auto flex shrink-0 items-center">{buttons}</div>
        </div>
      </li>
    );
  }

  return (
    <li
      className={cn(
        "flex items-center gap-1 overflow-hidden rounded-lg border",
        // Vert : « c'est bon ». Le rouge reste réservé à l'argent dû ($).
        isVerified
          ? "bg-success/20 border-success/40 border-s-success border-s-4"
          : "border-border bg-card",
      )}
    >
      <Link
        href={`/commandes/${order.id}`}
        className="press-row hover:bg-muted/60 flex min-h-14 min-w-0 flex-1 items-center gap-2 py-2 ps-3 pe-1"
      >
        <StatusIcons pickedUp={order.picked_up} returned={order.returned} />
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              // Deux lignes avant de couper : jusqu'à cinq boutons ronds
              // partagent la ligne, le prénom doit rester lisible.
              "line-clamp-2 font-medium break-words",
              isOrderDone(order) && DONE_NAME_CLASS,
            )}
          >
            <Highlight text={order.customer_name} />
          </span>
          <span className={cn("tabular block text-xs", dateClass)}>{dateText}</span>
          {/* Les vêtements de la commande en vignettes : l'équipe sait quoi
              sortir (ou récupérer) sans ouvrir la fiche. */}
          {order.photos && order.photos.length > 0 && (
            <span className="mt-1 flex items-center gap-1">
              {order.photos.slice(0, MAX_THUMBS).map((path) => (
                <ModelThumb key={path} photo={path} className="size-8" />
              ))}
              {order.photos.length > MAX_THUMBS && (
                <span className="text-muted-foreground tabular text-xs">
                  {t("picker.morePhotos", {
                    n: formatNumber(order.photos.length - MAX_THUMBS, locale),
                  })}
                </span>
              )}
            </span>
          )}
        </span>
      </Link>

      {buttons}
    </li>
  );
}

/**
 * Les vignettes dans la place laissée par les boutons. Sous 390 px, une de
 * moins ; sous 360 px, aucune : les boutons gardent leurs 44 px. Le « +N » se
 * pose sur la dernière photo visible, il ne prend pas de largeur.
 */
function CompactThumbs({ photos, max }: { photos: string[]; max: number }) {
  const t = useTranslations();
  const { locale } = useParams<{ locale: Locale }>();

  const more = (shown: number, className?: string) =>
    photos.length > shown && (
      <span
        className={cn(
          "bg-foreground/70 text-background tabular absolute inset-0 flex items-center justify-center rounded-md text-xs font-medium",
          className,
        )}
      >
        {t("picker.morePhotos", { n: formatNumber(photos.length - shown, locale) })}
      </span>
    );

  return (
    <span className="flex shrink-0 items-center gap-1 max-[359px]:hidden">
      {photos.slice(0, max).map((path, i) => (
        <span key={path} className={cn("relative", i === max - 1 && "max-[389px]:hidden")}>
          <ModelThumb photo={path} className="size-7" />
          {i === max - 1 && more(max)}
          {i === max - 2 && more(max - 1, "min-[390px]:hidden")}
        </span>
      ))}
    </span>
  );
}

/**
 * ✈ puis ✓, à la même place sur chaque ligne : une colonne d'icônes qui ne se
 * décale pas se lit de haut en bas. Une place vide reste réservée — sinon les
 * noms ne seraient plus alignés entre une commande sortie et une autre.
 */
function StatusIcons({ pickedUp, returned }: { pickedUp: boolean; returned: boolean }) {
  const t = useTranslations();
  return (
    <span className="flex shrink-0 items-center gap-1">
      <span className="flex size-5 items-center justify-center">
        {(pickedUp || returned) && (
          <Plane className="text-gold-strong size-4 rtl:-scale-x-100" aria-label={t("orders.pickedUp")} />
        )}
      </span>
      <span className="flex size-5 items-center justify-center">
        {returned && <CircleCheck className="text-success-foreground size-4" aria-label={t("orders.returned")} />}
      </span>
    </span>
  );
}

/**
 * Une case de la commande, cochée en un toucher. Optimiste comme les cases de
 * la fiche : elle répond au doigt et revient d'elle-même à la vérité de la
 * base si l'écriture échoue.
 */
function useCheck(orderId: number, field: CheckField, checked: boolean, name: string) {
  const t = useTranslations();
  const [isPending, startTransition] = useTransition();
  const [optimistic, setOptimistic] = useOptimistic(checked);
  // Geste gardé dans la file hors ligne : la base ne le connaît pas encore,
  // la coche le montre quand même. Effacé dès que la base a rattrapé.
  const [queued, setQueued] = useState<boolean | null>(null);
  if (queued !== null && queued === checked) setQueued(null);
  // Écran resservi sans réseau : la coche en file se voit quand même.
  const inQueue = pendingCheck(useOutbox(), orderId, field);
  const shown = isPending ? optimistic : (queued ?? inQueue ?? optimistic);
  const label = t(CHECK_LABEL[field]);

  function toggle() {
    const next = !shown;

    startTransition(async () => {
      setOptimistic(next);
      const result = await sendOrQueue(
        { kind: "check", orderId, field, value: next },
        `${label} — ${name}`,
      );
      if (!result.ok) toast.error(t(result.error));
      else if (result.queued) {
        setQueued(next);
        toast(t("offline.queuedToast"));
      } else if (next) toast.success(t("orders.checkedToast", { label, name }));
    });
  }

  return { shown, isPending, toggle, label };
}

const CHECK_LABEL = {
  picked_up: "orders.pickedUp",
  returned: "orders.returned",
  verified: "orders.verified",
} as const satisfies Record<CheckField, string>;

const CHECK_ICON = { picked_up: Plane, returned: CircleCheck, verified: ShieldCheck } as const;

function QuickCheck({
  orderId,
  field,
  checked,
  name,
}: {
  orderId: number;
  field: "picked_up" | "returned";
  checked: boolean;
  name: string;
}) {
  return <CheckButton check={useCheck(orderId, field, checked, name)} field={field} name={name} />;
}

function CheckButton({
  check,
  field,
  name,
}: {
  check: ReturnType<typeof useCheck>;
  field: CheckField;
  name: string;
}) {
  const { shown, isPending, toggle, label } = check;
  const Icon = CHECK_ICON[field];

  return (
    <button
      type="button"
      role="switch"
      aria-checked={shown}
      aria-label={`${label} — ${name}`}
      disabled={isPending}
      onClick={toggle}
      className={cn(
        "press ms-1 flex h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-full border px-3 text-sm",
        shown
          ? field === "verified"
            ? "bg-success text-background border-transparent"
            : "bg-primary text-primary-foreground border-transparent"
          : "border-border bg-card hover:border-gold-strong",
      )}
    >
      {isPending ? (
        <Spinner className="size-4" />
      ) : (
        <Icon className={cn("size-4", field === "picked_up" && "rtl:-scale-x-100")} aria-hidden />
      )}
    </button>
  );
}

/**
 * « Il rend le costume et paie le reste » — sans quitter la liste. Rouge parce
 * que c'est de l'argent encore dû. Ouvre le même tiroir que la fiche, le reste
 * déjà tapé : un appui de plus sur « Encaisser » solde la commande. Le bouton
 * disparaît quand la base renvoie un reste nul ; hors ligne, dès la mise en file.
 */
function QuickCollect({
  orderId,
  name,
  balance,
  amountPaid,
  split,
}: {
  orderId: number;
  name: string;
  balance: number;
  amountPaid: number;
  split: PaymentSplit | null;
}) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const [queued, setQueued] = useState(false);

  if (queued) return null;

  return (
    <>
      <button
        type="button"
        aria-label={t("orders.collectNamed", { name })}
        onClick={() => setOpen(true)}
        className="press bg-destructive text-destructive-foreground flex size-11 shrink-0 items-center justify-center rounded-full"
      >
        <DollarSign className="size-5" aria-hidden />
      </button>
      <PaymentDrawer
        open={open}
        onOpenChange={setOpen}
        direction="payment"
        orderId={orderId}
        name={name}
        balance={balance}
        amountPaid={amountPaid}
        split={split}
        onSuccess={(wasQueued) => wasQueued && setQueued(true)}
      />
    </>
  );
}

/** La valeur d'une coche encore en file pour cette commande, ou `null`. */
function pendingCheck(items: OutboxItem[], orderId: number, field: CheckField): boolean | null {
  let value: boolean | null = null;
  for (const item of items) {
    const op = item.op;
    if (item.status === "pending" && op.kind === "check" && op.orderId === orderId && op.field === field) {
      value = op.value;
    }
  }
  return value;
}

/** Une liste de lignes : une carte par commande, espacées — chacune se lit à part. */
export function OrderRowList({
  orders,
  date,
  action,
  collect,
  verify,
}: {
  orders: Order[];
  date?: "event" | "return";
  action?: "picked_up" | "returned";
  collect?: boolean;
  verify?: boolean;
}) {
  return (
    <ul className={action ? "space-y-1.5" : "space-y-2"}>
      {orders.map((order) => (
        <OrderListRow
          key={order.id}
          order={order}
          date={date}
          action={action}
          collect={collect}
          verify={verify}
        />
      ))}
    </ul>
  );
}
