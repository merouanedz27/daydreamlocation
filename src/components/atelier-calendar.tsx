import { getTranslations } from "next-intl/server";
import { CalendarX2, ChevronLeft, ChevronRight } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { AlterationList } from "@/components/alteration-board";
import { calendarRange } from "@/components/booking-calendar";
import {
  formatLongDay,
  formatMonthYear,
  formatNumber,
  formatWeekdayShort,
} from "@/lib/format";
import { addDays, type IsoDate } from "@/lib/rental-range";
import { cn } from "@/lib/utils";
import type { Alteration } from "@/lib/queries/alterations";
import type { Locale } from "@/i18n/routing";

/** Lien vers un jour : le mois affiché suit le jour choisi. */
function href(day: IsoDate) {
  return `/atelier/calendrier?d=${day}`;
}

function shiftMonth(day: IsoDate, step: -1 | 1): IsoDate {
  const [y, m] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + step, 1)).toISOString().slice(0, 10);
}

/**
 * Le calendrier de l'ATELIER : les événements à venir, posés sur leur date,
 * avec le nombre de pantalons à tailler. Toucher un jour liste ses pièces.
 *
 * Il ne lit QUE `list_alterations()` — la seule porte du tailleur. Il voit
 * donc les événements qui ont un pantalon pour lui, jamais les autres
 * commandes, ni prix, ni téléphone.
 */
export async function AtelierCalendar({
  day,
  today,
  items,
  locale,
}: {
  /** Le jour choisi ; le mois affiché est le sien. */
  day: IsoDate;
  today: IsoDate;
  items: Alteration[];
  locale: Locale;
}) {
  const t = await getTranslations("alterations");
  const { from, to } = calendarRange("mois", day, locale);
  const month = day.slice(0, 7);

  const byDay = new Map<IsoDate, Alteration[]>();
  for (const item of items) {
    const list = byDay.get(item.event_date) ?? [];
    list.push(item);
    byDay.set(item.event_date, list);
  }

  const days: IsoDate[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  const selected = byDay.get(day) ?? [];

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Link
          href={href(shiftMonth(day, -1))}
          replace
          aria-label={t("calendar.previous")}
          className="hover:bg-muted flex size-11 shrink-0 items-center justify-center rounded-full"
        >
          <ChevronLeft className="size-5 rtl:-scale-x-100" aria-hidden />
        </Link>
        <h1 className="min-w-0 flex-1 truncate text-center text-lg first-letter:uppercase">
          {formatMonthYear(day, locale)}
        </h1>
        <Link
          href={href(shiftMonth(day, 1))}
          replace
          aria-label={t("calendar.next")}
          className="hover:bg-muted flex size-11 shrink-0 items-center justify-center rounded-full"
        >
          <ChevronRight className="size-5 rtl:-scale-x-100" aria-hidden />
        </Link>
      </div>

      <div className="border-border bg-card overflow-hidden rounded-lg border">
        <div className="border-border grid grid-cols-7 border-b">
          {days.slice(0, 7).map((d) => (
            <div key={d} className="text-muted-foreground py-2 text-center text-xs">
              {formatWeekdayShort(d, locale)}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {days.map((d, i) => {
            const list = byDay.get(d) ?? [];
            const pending = list.filter((a) => a.status === "a_faire").length;
            const inMonth = d.startsWith(month);
            const isToday = d === today;
            const isSelected = d === day;
            return (
              <Link
                key={d}
                href={href(d)}
                replace
                scroll={false}
                aria-current={isSelected ? "date" : undefined}
                aria-label={`${formatLongDay(d, locale)} — ${t("calendar.dayCount", {
                  count: list.length,
                  n: formatNumber(list.length, locale),
                })}`}
                className={cn(
                  "border-border hover:bg-muted/60 flex min-h-16 min-w-0 flex-col items-center gap-1 border-t pt-1 pb-1.5",
                  i % 7 !== 0 && "border-s",
                  i < 7 && "border-t-0",
                  !inMonth && "bg-muted/40",
                  isSelected && "bg-gold-soft/60",
                )}
              >
                <span
                  className={cn(
                    "tabular flex size-6 items-center justify-center rounded-full text-xs",
                    isToday && "bg-primary text-primary-foreground font-semibold",
                    !isToday && !inMonth && "text-muted-foreground",
                  )}
                >
                  {formatNumber(Number(d.slice(8)), locale)}
                </span>
                {list.length > 0 && (
                  <span
                    className={cn(
                      "tabular min-w-6 rounded-full px-1.5 text-center text-xs leading-5 font-semibold",
                      pending > 0
                        ? "bg-warning-soft text-warning-foreground"
                        : "bg-success-soft text-success-foreground",
                    )}
                  >
                    {formatNumber(list.length, locale)}
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      </div>

      <ul className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs">
        <li className="flex items-center gap-1.5">
          <span className="bg-warning-soft size-3 rounded-sm" aria-hidden />
          {t("calendar.legendPending")}
        </li>
        <li className="flex items-center gap-1.5">
          <span className="bg-success-soft size-3 rounded-sm" aria-hidden />
          {t("calendar.legendDone")}
        </li>
      </ul>

      <h2 className="pt-2 text-base font-medium first-letter:uppercase">
        {formatLongDay(day, locale)}
      </h2>
      {selected.length ? (
        <AlterationList items={selected} mode="tailor" />
      ) : (
        <div className="border-border text-muted-foreground flex flex-col items-center gap-2 rounded-lg border border-dashed px-6 py-10 text-center text-sm">
          <CalendarX2 className="size-8" aria-hidden />
          {t("calendar.dayEmpty")}
        </div>
      )}
    </div>
  );
}
