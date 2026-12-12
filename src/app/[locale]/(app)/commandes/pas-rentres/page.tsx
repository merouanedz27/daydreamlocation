import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CircleCheck } from "lucide-react";
import { OrderRowList } from "@/components/order-row";
import { getNotReturned } from "@/lib/queries/orders-list";
import { daysBetween, todayIso } from "@/lib/rental-range";
import { formatNumber } from "@/lib/format";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import type { Locale } from "@/i18n/routing";

export async function generateMetadata(props: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: "nav" });
  return { title: t("notReturned") };
}

/**
 * « Li Marj3ouch » de son AppSheet : les tenues SORTIES et pas encore
 * revenues. C'est la liste qu'on appelle pour récupérer les costumes — d'où le
 * téléphone sur chaque ligne et le retour prévu à la place de l'événement.
 *
 * Le bouton ✓ valide le retour en un toucher : la ligne quitte la liste.
 */
export default async function NotReturnedPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ q?: string; vue?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const l = locale as Locale;
  const t = await getTranslations();

  const { q = "", vue } = await searchParams;
  const all = await getNotReturned(q);
  const today = todayIso();
  // « Aujourd'hui » (par défaut) : ce qui doit être rentré ce soir — retour
  // prévu aujourd'hui ou déjà dépassé. « Tous » : aussi les retours à venir.
  // Filtré en mémoire : la requête charge déjà toute la liste.
  const showAll = vue === "tous";
  const due = all.filter((o) => daysBetween(today, o.return_due_date) <= 0);
  const orders = showAll ? all : due;
  const late = orders.filter((o) => daysBetween(today, o.return_due_date) < 0).length;
  const qs = q ? `q=${encodeURIComponent(q)}` : "";
  const filters = [
    {
      key: "today",
      href: `/commandes/pas-rentres${qs ? `?${qs}` : ""}`,
      label: t("calendar.today"),
      count: due.length,
      active: !showAll,
    },
    {
      key: "all",
      href: `/commandes/pas-rentres?vue=tous${qs ? `&${qs}` : ""}`,
      label: t("calendar.all"),
      count: all.length,
      active: showAll,
    },
  ];

  return (
    <div>
      <h1 className="text-xl">{t("nav.notReturned")}</h1>
      <p className="text-muted-foreground mt-1 text-sm">
        {t("calendar.count", { count: orders.length, n: formatNumber(orders.length, l) })}
        {late > 0 && (
          <>
            {" · "}
            <span className="text-warning-foreground font-medium">
              {t("calendar.lateCount", { count: late, n: formatNumber(late, l) })}
            </span>
          </>
        )}
      </p>

      <nav aria-label={t("calendar.returnFilter")} className="mt-4 flex gap-2">
        {filters.map((f) => (
          <Link
            key={f.key}
            href={f.href}
            replace
            aria-current={f.active ? "page" : undefined}
            className={cn(
              "press flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full border px-4 text-sm whitespace-nowrap",
              f.active
                ? "border-primary bg-primary text-primary-foreground font-medium"
                : "border-border text-muted-foreground hover:bg-muted",
            )}
          >
            {f.label}
            <span className="tabular opacity-80">{formatNumber(f.count, l)}</span>
          </Link>
        ))}
      </nav>

      <div className="mt-4">
        {orders.length ? (
          <OrderRowList orders={orders} date="return" action="returned" collect />
        ) : (
          <div className="border-border flex flex-col items-center rounded-lg border border-dashed px-6 py-14 text-center">
            <CircleCheck className="text-success-foreground size-8" aria-hidden />
            <p className="text-muted-foreground mt-3 text-sm">
              {q
                ? t("search.noMatch", { q })
                : showAll
                  ? t("calendar.allBack")
                  : t("calendar.noneDueToday")}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
