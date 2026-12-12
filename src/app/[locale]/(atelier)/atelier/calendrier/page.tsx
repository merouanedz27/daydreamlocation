import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { AtelierCalendar } from "@/components/atelier-calendar";
import { Link } from "@/i18n/navigation";
import { listAlterations } from "@/lib/queries/alterations";
import { todayIso } from "@/lib/rental-range";
import type { Locale } from "@/i18n/routing";

export async function generateMetadata(props: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: "alterations" });
  return { title: t("calendar.title") };
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Le calendrier du tailleur : ses pantalons, sur la date de l'événement.
 * Toutes les pièces à venir, taillées ou non — la base écarte d'elle-même
 * les événements passés.
 */
export default async function AtelierCalendarPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ d?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const raw = await searchParams;
  const today = todayIso();
  const day = raw.d && ISO.test(raw.d) && !Number.isNaN(Date.parse(raw.d)) ? raw.d : today;

  const [t, pending, done] = await Promise.all([
    getTranslations("alterations"),
    listAlterations("a_faire"),
    listAlterations("taillee", { doneWithin: "all" }),
  ]);

  return (
    <div className="space-y-3">
      <Link
        href="/atelier"
        className="text-muted-foreground hover:text-foreground -ms-2 inline-flex min-h-11 items-center gap-1.5 px-2 text-sm"
      >
        <ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden />
        {t("calendar.back")}
      </Link>
      <AtelierCalendar day={day} today={today} items={[...pending, ...done]} locale={locale as Locale} />
    </div>
  );
}
