import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { EventHistory } from "@/components/event-history";
import { EventMessageForm } from "@/components/event-message-form";
import { requireOwner } from "@/lib/auth";
import { getMessageChannel } from "@/lib/messaging";
import { getEventCampaigns, getEventRecipients } from "@/lib/queries/event-messages";
import type { Locale } from "@/i18n/routing";

export async function generateMetadata(props: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: "events" });
  return { title: t("title") };
}

export default async function MessagesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ modele?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireOwner(locale as Locale);

  const t = await getTranslations("events");
  const { modele } = await searchParams;
  const [{ recipients, withoutPhone }, campaigns] = await Promise.all([
    getEventRecipients(),
    getEventCampaigns(),
  ]);
  const model = campaigns.find((c) => c.id === modele);

  return (
    <div>
      <h1 className="font-heading text-xl font-medium">{t("title")}</h1>
      <p className="text-muted-foreground mt-1 text-sm">{t("hint")}</p>

      <EventHistory campaigns={campaigns} />

      {/* `key` : « Réutiliser » repart d'un formulaire neuf. */}
      <EventMessageForm
        key={model?.id ?? "new"}
        recipients={recipients}
        withoutPhone={withoutPhone}
        configured={getMessageChannel() !== null}
        initial={{ title: model?.title ?? "", body: model?.body ?? "" }}
      />
    </div>
  );
}
