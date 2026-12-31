"use client";

import { useTranslations } from "next-intl";
import { Loader2, Printer, Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTicketPdf } from "@/components/ticket-pdf";
import { WhatsappIcon } from "@/components/ticket-icons";
import { shareFile } from "@/lib/share-file";

/**
 * Le geste du bon : « Partager / imprimer le PDF » — le fichier (une page
 * 4 × 6 par ticket) remis à la feuille de partage du téléphone : l'appli de
 * l'imprimante d'étiquettes (4BARCODE), WhatsApp, « Imprimer » sur iPhone. Sur
 * ordinateur, il se télécharge.
 *
 * Le partage du PDF et l'impression directe sont deux actions distinctes.
 *
 * « Envoyer au client » (le bon seulement) : son ticket SEUL, en image, par la
 * même feuille de partage. L'employé choisit WhatsApp puis le client : aucun
 * téléphone ne permet de présélectionner la discussion avec un fichier.
 *
 * Le bouton attend que les photos soient prêtes (une seconde à l'ouverture) :
 * c'est ce qui garantit que l'aperçu et le PDF sont identiques.
 */
export function TicketActions({ onUse }: { onUse?: () => void } = {}) {
  const t = useTranslations("print");
  const { file, images, customerFile, failed } = useTicketPdf();
  const ready = Boolean(file && images);

  async function share() {
    if (!file) return;
    onUse?.();
    await shareFile(file);
  }

  function print() {
    onUse?.();
    window.print();
  }

  // Photos ratées : pas de PDF, on imprime quand même la page elle-même.
  if (failed) {
    return (
      <Button
        type="button"
        onClick={print}
        className="h-10 text-sm"
      >
        <Printer className="size-5" aria-hidden />
        {t("print")}
      </Button>
    );
  }

  return (
    <div className="flex w-full flex-wrap items-center gap-2 lg:justify-between">
      <Button
        type="button"
        variant="outline"
        onClick={share}
        disabled={!ready}
        className="h-10 min-w-0 flex-1 px-0 lg:w-40 lg:flex-none"
        aria-label={t("share")}
        title={t("share")}
      >
        {ready ? (
          <Share2 className="size-3.5" aria-hidden />
        ) : (
          <Loader2 className="size-3.5 animate-spin" aria-hidden />
        )}
        <span>{ready ? t("share") : t("preparing")}</span>
      </Button>

      <Button
        type="button"
        onClick={print}
        className="h-10 min-w-0 flex-1 text-sm lg:w-40 lg:flex-none"
      >
        <Printer className="size-4" aria-hidden />
        {t("print")}
      </Button>

      {customerFile && (
        <Button
          type="button"
          variant="outline"
          onClick={() => void shareFile(customerFile)}
          className="h-11 basis-full text-sm"
        >
          <WhatsappIcon className="size-4" aria-hidden />
          {t("sendToCustomer")}
        </Button>
      )}
    </div>
  );
}
