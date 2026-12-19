import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PartyPopper } from "lucide-react";
import { OrderRowList } from "@/components/order-row";
import { RefreshOnNewDay } from "@/components/refresh-on-new-day";
import { SortieDays } from "@/components/sortie-days";
import { getOrdersByEventDate } from "@/lib/queries/orders-list";
import { addDays, todayIso } from "@/lib/rental-range";
import { SORTIE_TABS, parseSortieDay, type SortieTab } from "@/lib/sortie-day";
import { formatLongDay, formatNumber } from "@/lib/format";
import type { OrderRow } from "@/lib/orders-query";
import type { Locale } from "@/i18n/routing";

export async function generateMetadata(props: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: "nav" });
  return { title: t("tomorrow") };
}

/** La consigne sous le titre : elle change selon l'onglet. */
const HINTS = {
  today: "calendar.todayHint",
  tomorrow: "calendar.tomorrowHint",
  afterTomorrow: "sortie.afterTomorrowHint",
} as const satisfies Record<SortieTab, string>;

/** Pas encore sortie : c'est elle qu'on attend. */
const isWaiting = (o: OrderRow) => !o.picked_up && !o.returned;

/**
 * « Demain Location » de son AppSheet, un onglet par jour : les clients dont le
 * MARIAGE est aujourd'hui, demain, après-demain, ou un jour choisi. On ouvre sur
 * AUJOURD'HUI : un client marié aujourd'hui qui n'est pas encore passé est
 * celui qu'on oublie.
 *
 * Le bouton ✈ de chaque ligne valide la sortie en un toucher ; « Vérifié »
 * marque la commande contrôlée, et la ligne passe en vert.
 */
export default async function SortiePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ q?: string; jour?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const l = locale as Locale;
  const t = await getTranslations();

  const today = todayIso();
  const { q = "", jour } = await searchParams;
  const day = parseSortieDay(jour, today);
  const tab = SORTIE_TABS.find((s) => addDays(today, s.offset) === day);

  // Les trois jours d'onglet viennent toujours : leurs compteurs en dépendent.
  const [tabOrders, otherOrders] = await Promise.all([
    getOrdersByEventDate(today, addDays(today, 2), q),
    tab ? null : getOrdersByEventDate(day, day, q),
  ]);

  const waitingOn = (offset: number) =>
    tabOrders.filter((o) => o.event_date === addDays(today, offset) && isWaiting(o)).length;

  // Les tenues pas encore sorties d'abord : ce sont elles qu'on prépare.
  const orders = (otherOrders ?? tabOrders.filter((o) => o.event_date === day)).sort(
    (a, b) => Number(isWaiting(b)) - Number(isWaiting(a)),
  );

  return (
    <div>
      <RefreshOnNewDay day={today} />

      <h1 className="truncate text-center text-xl">{t("nav.tomorrow")}</h1>

      <SortieDays
        day={day}
        today={today}
        remaining={{ today: waitingOn(0), tomorrow: waitingOn(1), afterTomorrow: waitingOn(2) }}
        q={q}
      />

      <section className="mt-2">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold first-letter:uppercase">{formatLongDay(day, l)}</h2>
          <p className="text-muted-foreground tabular shrink-0 text-xs">
            {t("calendar.count", { count: orders.length, n: formatNumber(orders.length, l) })}
          </p>
        </div>
        <p className="text-muted-foreground mt-1 text-xs">
          {t(tab ? HINTS[tab.key] : "sortie.otherDayHint")}
        </p>

        {orders.length ? (
          <div className="mt-3">
            <OrderRowList orders={orders} action="picked_up" collect verify />
          </div>
        ) : (
          <div className="border-border mt-4 flex flex-col items-center rounded-lg border border-dashed px-6 py-14 text-center">
            <PartyPopper className="text-muted-foreground size-8" aria-hidden />
            <p className="text-muted-foreground mt-3 text-sm">
              {q ? t("search.noMatch", { q }) : t("calendar.dayEmpty")}
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
