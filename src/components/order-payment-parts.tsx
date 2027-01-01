"use client";

import { useTranslations } from "next-intl";
import { MoneyStepper } from "@/components/order-form-parts";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Locale } from "@/i18n/routing";

/** REST : calculé, jamais saisi — comme la colonne générée en base. */
export function BalanceBox({
  label,
  value,
  locale,
}: {
  label: string;
  value: number;
  locale: Locale;
}) {
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium">{label}</p>
      <p
        className={cn(
          "bg-background tabular flex h-12 items-center rounded-md px-3 text-base",
          value > 0 ? "text-warning-foreground font-medium" : "text-muted-foreground",
        )}
        aria-live="polite"
      >
        {formatMoney(value, locale)}
      </p>
    </div>
  );
}

/** Un montant saisi, son libellé et son erreur. */
function MoneyField({
  id,
  label,
  value,
  onChange,
  error,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error: string | null;
}) {
  return (
    <Field data-invalid={!!error || undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <MoneyStepper id={id} value={value} onChange={onChange} invalid={!!error} />
      {error && <FieldError>{error}</FieldError>}
    </Field>
  );
}

/**
 * L'argent d'UNE partie de la commande — la location ou la vente — dans
 * l'ordre de son AppSheet : VERS, PRIX, REST.
 *
 * `split` : la commande a les deux parties. Chacune prend alors son titre, ses
 * libellés complets et son propre reste. Sinon les champs restent ceux d'une
 * commande simple, et le reste est affiché une seule fois, par le formulaire.
 */
export function PaymentPart({
  part,
  split,
  paid,
  price,
  onPaid,
  onPrice,
  paidError,
  priceError,
  locale,
}: {
  part: "rental" | "sale";
  split: boolean;
  paid: string;
  price: string;
  onPaid: (value: string) => void;
  onPrice: (value: string) => void;
  paidError: string | null;
  priceError: string | null;
  locale: Locale;
}) {
  const t = useTranslations("orders");
  const sale = part === "sale";

  const fields = (
    <>
      <MoneyField
        id={sale ? "q-sale-paid" : "q-paid"}
        label={split ? t(`parts.${part}.paid`) : t("paid")}
        value={paid}
        onChange={onPaid}
        error={paidError}
      />
      <MoneyField
        id={sale ? "q-sale-price" : "q-price"}
        label={
          sale ? t("quick.salePrice") : split ? t("parts.rental.price") : t("quick.price")
        }
        value={price}
        onChange={onPrice}
        error={priceError}
      />
    </>
  );
  if (!split) return fields;

  return (
    <div
      role="group"
      aria-labelledby={`q-part-${part}`}
      className="border-border space-y-4 rounded-lg border p-3"
    >
      <h3 id={`q-part-${part}`} className="text-base font-medium">
        {t(`parts.${part}.title`)}
      </h3>
      {fields}
      <BalanceBox
        label={t(`parts.${part}.balance`)}
        value={(Number(price) || 0) - (Number(paid) || 0)}
        locale={locale}
      />
    </div>
  );
}
