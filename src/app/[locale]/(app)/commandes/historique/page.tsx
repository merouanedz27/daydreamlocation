import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { OrdersFilters } from "@/components/orders-filters";
import { OrdersList } from "@/components/orders-list";
import { getOrdersTable } from "@/lib/queries/orders-list";
import { getProfile, isOwner } from "@/lib/auth";
import { ORDERS_PARAM_KEYS, parseOrdersQuery, type OrdersParams } from "@/lib/orders-query";

export async function generateMetadata(props: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: "nav" });
  return { title: t("history") };
}

/**
 * « Historique » : les commandes TERMINÉES — revenues, vendues ou annulées. Le
 * même tableau que « Commandes », ouvert à toute l'équipe ; décocher « Retour
 * validé » y renvoie la commande parmi celles à faire.
 */
export default async function HistoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<OrdersParams>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();

  const raw = await searchParams;
  const query = parseOrdersQuery(raw, "historique");

  // L'export reprend les filtres AFFICHÉS, comme sur « Commandes ».
  const exportParams = new URLSearchParams({ locale, vue: "historique" });
  for (const key of ORDERS_PARAM_KEYS) {
    if (raw[key]) exportParams.set(key, raw[key]);
  }
  const [{ rows, total }, profile] = await Promise.all([getOrdersTable(query), getProfile()]);

  // Toute la liste repart de zéro quand un filtre ou le tri change.
  const listKey = ORDERS_PARAM_KEYS.map((key) => raw[key] ?? "").join("|");

  return (
    <div>
      {/* Titre VISIBLE : aucun onglet de la barre basse ne dit où l'on est. */}
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl">{t("nav.history")}</h1>
        <Button asChild variant="outline" className="h-11">
          <a href={`/api/commandes/export?${exportParams}`} download>
            <Download className="size-4" aria-hidden />
            {t("orders.export")}
          </a>
        </Button>
      </div>

      <OrdersFilters scope="historique" />

      <OrdersList
        key={listKey}
        initialRows={rows}
        total={total}
        sort={query.sort}
        ascending={query.ascending}
        isOwner={isOwner(profile)}
        scope="historique"
      />
    </div>
  );
}
