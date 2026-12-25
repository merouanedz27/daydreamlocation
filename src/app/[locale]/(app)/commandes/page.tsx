import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ClipboardCheck, Download, History, Plus, ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Link, redirectTo } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { OrdersFilters } from "@/components/orders-filters";
import { OrdersList } from "@/components/orders-list";
import { getOrdersTable } from "@/lib/queries/orders-list";
import { getProfile, isOwner } from "@/lib/auth";
import {
  ORDERS_PARAM_KEYS,
  SCOPE_STATUSES,
  parseOrdersQuery,
  type OrderStatus,
  type OrdersParams,
} from "@/lib/orders-query";

export async function generateMetadata(props: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: "orders" });
  return { title: t("title") };
}

/**
 * Les commandes À FAIRE : réservées et en cours. Revenues, vendues ou annulées,
 * elles passent dans `/commandes/historique`.
 */
export default async function OrdersPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<OrdersParams>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations();

  // Recherche, filtre et tri viennent de l'URL et sont appliqués EN BASE ; le
  // tableau charge ensuite la suite tout seul, en se déroulant. Toute valeur
  // inconnue retombe sur la valeur par défaut plutôt que de produire une
  // erreur — un lien mal recopié ne doit pas casser l'écran.
  const raw = await searchParams;

  // Un ancien lien vers les retournées ou les annulées mène à leur nouvel écran.
  if (SCOPE_STATUSES.historique.includes(raw.statut as OrderStatus)) {
    const moved = new URLSearchParams();
    for (const key of ORDERS_PARAM_KEYS) {
      if (raw[key]) moved.set(key, raw[key]);
    }
    redirectTo(`/commandes/historique?${moved}`, locale as Locale);
  }
  const query = parseOrdersQuery(raw, "actives");

  // L'export reprend les filtres AFFICHÉS (recherche, statut, dates, tri) : le fichier
  // contient tout le résultat filtré, pas seulement les lignes déjà chargées.
  const exportParams = new URLSearchParams({ locale });
  for (const key of ORDERS_PARAM_KEYS) {
    if (raw[key]) exportParams.set(key, raw[key]);
  }
  const [{ rows, total }, profile] = await Promise.all([getOrdersTable(query), getProfile()]);

  // Toute la liste repart de zéro quand un filtre ou le tri change.
  const listKey = ORDERS_PARAM_KEYS.map((key) => raw[key] ?? "").join("|");

  return (
    <div>
      {/* Titre reporté en `sr-only` : la barre de navigation dit déjà où l'on
          est. On le garde dans le DOM — un écran sans `h1` casse la navigation
          par titres des lecteurs d'écran. */}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <h1 className="sr-only">{t("orders.title")}</h1>
        {/* Les documents de l'équipe, À TOUTES LES LARGEURS : la feuille du jour
            se prépare aussi depuis le téléphone, la veille au soir. */}
        <Button asChild variant="outline" className="h-11">
          <Link href="/imprimer/journee">
            <ClipboardCheck className="size-4" aria-hidden />
            {t("print.daySheetButton")}
          </Link>
        </Button>
        {/* Un vrai lien de téléchargement, pas un `Link` : la route `/api` ne
            porte pas de locale et renvoie un fichier, pas une page. */}
        <Button asChild variant="outline" className="h-11">
          <a href={`/api/commandes/export?${exportParams}`} download>
            <Download className="size-4" aria-hidden />
            {t("orders.export")}
          </a>
        </Button>
        {/* La vente au comptoir : pas de bouton rond pour elle, donc visible
            aussi sur téléphone. */}
        <Button asChild variant="outline" className="h-11">
          <Link href="/commandes/vente">
            <ScanLine className="size-4" aria-hidden />
            {t("orders.sale.nav")}
          </Link>
        </Button>
        <Button asChild className="hidden h-11 md:inline-flex">
          <Link href="/commandes/nouvelle">
            <Plus className="size-4" aria-hidden />
            {t("orders.new")}
          </Link>
        </Button>
      </div>

      <OrdersFilters scope="actives" />

      {/* Un ancien client n'est plus dans cette liste : la même recherche, un
          toucher plus loin. */}
      {query.q && (
        <Link
          href={`/commandes/historique?q=${encodeURIComponent(query.q)}`}
          className="text-muted-foreground hover:text-foreground mt-2 inline-flex min-h-11 items-center gap-2 text-sm underline underline-offset-4"
        >
          <History className="size-4 shrink-0" aria-hidden />
          {t("orders.searchHistory")}
        </Link>
      )}

      <OrdersList
        key={listKey}
        initialRows={rows}
        total={total}
        sort={query.sort}
        ascending={query.ascending}
        isOwner={isOwner(profile)}
        scope="actives"
      />
    </div>
  );
}
