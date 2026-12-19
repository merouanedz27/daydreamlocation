"use client";

import { useTransition } from "react";
import { useTranslations } from "next-intl";
import { DatePicker } from "@/components/date-picker";
import { Link, useRouter } from "@/i18n/navigation";
import { addDays, type IsoDate } from "@/lib/rental-range";
import { SORTIE_TABS, sortieHref, type SortieTab } from "@/lib/sortie-day";
import { cn } from "@/lib/utils";

/**
 * Aujourd'hui | Demain | Après-demain | 📅 — une journée à la fois, en un
 * toucher, au lieu de faire défiler tout aujourd'hui pour voir demain.
 *
 * Des liens, comme les onglets du stock : la journée vit dans l'URL. `replace`
 * pour que le bouton retour quitte l'écran au lieu de rejouer les onglets.
 *
 * Le chiffre est le nombre de tenues qui doivent ENCORE sortir : un client
 * d'aujourd'hui pas encore passé se voit aussi depuis les autres onglets.
 */
export function SortieDays({
  day,
  today,
  remaining,
  q,
}: {
  day: IsoDate;
  today: IsoDate;
  remaining: Record<SortieTab, number>;
  q: string;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const isOther = !SORTIE_TABS.some((s) => addDays(today, s.offset) === day);

  return (
    // `top-14` : sous la barre du haut (`h-14` dans `app-header.tsx`).
    <div className="bg-background sticky top-14 z-20 -mx-4 mt-3 px-4 py-2">
      <nav
        aria-label={t("sortie.days")}
        aria-busy={isPending}
        className="border-border bg-muted flex gap-1 rounded-lg border p-1"
      >
        {SORTIE_TABS.map(({ key, offset }) => {
          const tabDay = addDays(today, offset);
          const current = tabDay === day;
          const count = remaining[key];
          return (
            <Link
              key={key}
              href={sortieHref(tabDay, today, q)}
              replace
              aria-current={current ? "page" : undefined}
              className={cn(
                "flex min-h-12 min-w-0 flex-auto flex-col items-center justify-center rounded-md border px-1 text-sm transition-colors",
                current
                  ? "bg-background text-foreground border-border font-medium"
                  : "text-muted-foreground hover:text-foreground border-transparent",
              )}
            >
              <span className="whitespace-nowrap">{t(`sortie.${key}`)}</span>
              <span className={cn("tabular text-xs", count > 0 && "text-gold-strong font-medium")}>
                {t("sortie.remaining", { n: count })}
              </span>
            </Link>
          );
        })}
        <DatePicker
          compact
          label={t("sortie.pickDay")}
          value={day}
          showValue={isOther}
          onChange={(next) =>
            startTransition(() => router.replace(sortieHref(next, today, q)))
          }
          className={cn(
            "h-auto min-h-12 w-auto min-w-11 rounded-md px-1",
            isOther
              ? "bg-background text-foreground border-border font-medium"
              : "text-muted-foreground border-transparent bg-transparent",
          )}
        />
      </nav>
    </div>
  );
}
