import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ChevronLeft, RotateCcw, TriangleAlert } from "lucide-react";
import { EventProgress } from "@/components/event-progress";
import { EventStatusBadge } from "@/components/event-status-badge";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { requireOwner } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { getEventCampaign } from "@/lib/queries/event-messages";
import { campaignIdSchema } from "@/lib/validation/event-messages";
import type { Locale } from "@/i18n/routing";

export async function generateMetadata(props: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: "events" });
  return { title: t("title") };
}

export default async function MessagePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ envoi?: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  await requireOwner(locale as Locale);
  if (!campaignIdSchema.safeParse(id).success) notFound();

  const [t, data, { envoi }] = await Promise.all([
    getTranslations("events"),
    getEventCampaign(id),
    searchParams,
  ]);
  if (!data) notFound();
  const { campaign, counts, failed } = data;

  return (
    <div>
      <Link
        href="/evenements"
        className="text-muted-foreground hover:text-foreground -ms-2 mb-2 inline-flex min-h-11 items-center gap-1 px-2 text-sm"
      >
        <ChevronLeft className="size-4 rtl:-scale-x-100" aria-hidden />
        {t("title")}
      </Link>

      <h1 dir="auto" className="font-heading text-xl font-medium break-words">
        {campaign.title}
      </h1>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <EventStatusBadge status={campaign.status} counts={counts} />
        <span className="text-muted-foreground text-sm">
          {formatDate(campaign.created_at, locale as Locale)}
        </span>
      </div>
      <p
        dir="auto"
        className="bg-brown-soft mt-4 rounded-lg p-3 text-sm break-words whitespace-pre-wrap"
      >
        {campaign.body}
      </p>

      <EventProgress
        id={campaign.id}
        status={campaign.status}
        counts={counts}
        autoStart={envoi === "1"}
      />

      {failed.length > 0 && (
        <section className="mt-6">
          <h2 className="text-destructive flex items-center gap-2 text-base font-medium">
            <TriangleAlert className="size-4" aria-hidden />
            {t("failedList")}
          </h2>
          <ul className="border-border mt-2 divide-y rounded-lg border">
            {failed.map((r) => (
              <li key={r.id} className="px-3 py-2 text-sm">
                <bdi className="block truncate font-medium">{r.name}</bdi>
                <span className="text-muted-foreground text-xs">
                  <bdi>{r.phone}</bdi>
                  {r.error && (
                    <>
                      {" · "}
                      <bdi>{r.error}</bdi>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Button asChild variant="outline" className="mt-6 h-12 w-full">
        <Link href={`/evenements?modele=${campaign.id}`}>
          <RotateCcw className="size-4" aria-hidden />
          {t("reuse")}
        </Link>
      </Button>
    </div>
  );
}
