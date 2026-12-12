import { getTranslations } from "next-intl/server";
import { CalendarDays, CircleCheck, Printer, Scissors } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlterationList,
  AlterationScanButton,
  AlterationTabs,
} from "@/components/alteration-board";
import { Link } from "@/i18n/navigation";
import {
  DONE_WINDOW_DAYS,
  listAlterations,
  type AlterationStatus,
} from "@/lib/queries/alterations";
import { matchesSearch } from "@/lib/search";

/**
 * La liste des retouches — la MÊME page pour l'atelier du tailleur
 * (`/atelier`) et pour le magasin (`/retouches`). Le magasin voit en plus
 * l'impression des étiquettes et le lien vers chaque commande. Les deux
 * peuvent annuler un scan (le tailleur, les siens seulement).
 */
export async function AlterationsView({
  mode,
  status,
  q = "",
}: {
  mode: "tailor" | "staff";
  status: AlterationStatus;
  /**
   * La recherche de l'en-tête (`?q=`) : client, retouche, pièce, référence,
   * taille, n° de commande. Filtrée EN MÉMOIRE — la liste est courte et déjà
   * chargée en entier. La référence n'est plus affichée mais reste cherchable.
   */
  q?: string;
}) {
  const tailor = mode === "tailor";
  const base = tailor ? "/atelier" : "/retouches";
  const [t, pending, done] = await Promise.all([
    getTranslations("alterations"),
    listAlterations("a_faire"),
    // Le tailleur : seulement les scans du JOUR — une pièce taillée quitte sa
    // liste, il ne garde que de quoi annuler une erreur. Liste courte, donc
    // toujours chargée : son compteur s'affiche sur les deux onglets.
    tailor
      ? listAlterations("taillee", { doneWithin: "today" })
      : status === "taillee"
        ? listAlterations("taillee")
        : Promise.resolve(null),
  ]);
  const all = status === "a_faire" ? pending : (done ?? []);
  const items = all.filter((a) =>
    matchesSearch(q, a.customer_name, a.note, a.model_name, a.ref_code, a.size, a.order_no),
  );
  const unprinted = pending.filter((a) => !a.printed_at).length;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl">{t(tailor ? "atelierTitle" : "title")}</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          {t(tailor ? "atelierHint" : "hint")}
        </p>
      </div>

      <AlterationScanButton />

      {/* Les événements à venir, jour par jour — ses pantalons seulement. */}
      {tailor && (
        <Button asChild variant="outline" className="h-12 w-full gap-2">
          <Link href="/atelier/calendrier">
            <CalendarDays className="size-5" aria-hidden />
            {t("calendar.open")}
          </Link>
        </Button>
      )}

      {/* Deux gestes : les NOUVELLES étiquettes seules (s'il y en a) et
          TOUTES les pièces à faire — sinon, une fois les premières imprimées,
          on ne pouvait plus sortir que la dernière arrivée. */}
      {mode === "staff" && pending.length > 0 && (
        <div className="space-y-2">
          {unprinted > 0 && (
            <Button asChild className="h-12 w-full gap-2">
              <Link href="/imprimer/retouches?nouvelles=1">
                <Printer className="size-5" aria-hidden />
                {t("printNew", { count: unprinted })}
              </Link>
            </Button>
          )}
          <Button asChild variant="outline" className="h-12 w-full gap-2">
            <Link href="/imprimer/retouches">
              <Printer className="size-5" aria-hidden />
              {t("printAll", { count: pending.length })}
            </Link>
          </Button>
        </div>
      )}

      <AlterationTabs
        base={base}
        pending={pending.length}
        done={done?.length ?? null}
        tailor={tailor}
      />

      {items.length === 0 && all.length > 0 ? (
        <p className="text-muted-foreground rounded-lg border border-dashed px-4 py-10 text-center text-sm">
          {t("noResults", { q })}
        </p>
      ) : items.length === 0 ? (
        <div className="text-muted-foreground flex flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-10 text-center text-sm">
          {status === "a_faire" ? (
            <Scissors className="size-8" aria-hidden />
          ) : (
            <CircleCheck className="size-8" aria-hidden />
          )}
          {status === "a_faire"
            ? t("emptyPending")
            : tailor
              ? t("emptyDoneToday")
              : t("emptyDone", { days: DONE_WINDOW_DAYS })}
        </div>
      ) : (
        <AlterationList items={items} mode={mode} />
      )}
    </div>
  );
}
