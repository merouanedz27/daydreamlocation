"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Ban, Ellipsis, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { OrderCancelDialog } from "@/components/order-cancel";
import { OrderDeleteDialog } from "@/components/order-delete";

/**
 * Le menu ⋯ en HAUT de la fiche commande : annuler, supprimer (propriétaire).
 *
 * Les mêmes gestes restent tout en bas de la fiche, mais sur un iPhone (barre
 * d'onglets, encoche, barre Safari flottante, bouton ✎) le propriétaire n'a
 * pas pu y faire défiler la page jusqu'au bouton « Supprimer ». Ici il est à
 * portée de pouce sans rien faire défiler. Chaque geste passe toujours par sa
 * confirmation (`ConfirmDialog`).
 */
export function OrderActionsMenu({
  orderId,
  orderNo,
  customerName,
  unitCount,
  expenseCount,
  canCancel,
  canDelete,
}: {
  orderId: number;
  orderNo: string;
  customerName: string;
  unitCount: number;
  expenseCount: number;
  /** Faux pour une commande déjà annulée. */
  canCancel: boolean;
  /** Propriétaire seulement (la RLS refuserait de toute façon). */
  canDelete: boolean;
}) {
  const t = useTranslations();
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirming, setConfirming] = useState<"cancel" | "delete" | null>(null);

  if (!canCancel && !canDelete) return null;

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => setMenuOpen(true)}
        aria-label={t("orders.actionsMenu")}
        className="size-11 shrink-0"
      >
        <Ellipsis className="size-5" aria-hidden />
      </Button>

      {/* Le menu se ferme quand la confirmation s'ouvre : un seul tiroir à la fois. */}
      <Drawer
        open={menuOpen && confirming === null}
        onOpenChange={(open) => {
          if (!open) setMenuOpen(false);
        }}
      >
        <DrawerContent>
          <DrawerHeader className="text-start">
            <DrawerTitle className="truncate">{customerName}</DrawerTitle>
            <DrawerDescription>
              <bdi>{orderNo}</bdi>
            </DrawerDescription>
          </DrawerHeader>
          <div className="grid gap-2 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {canCancel && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setConfirming("cancel")}
                className="h-12 justify-start text-base"
              >
                <Ban className="size-4" aria-hidden />
                {t("orders.cancelOrder")}
              </Button>
            )}
            {canDelete && (
              <Button
                type="button"
                variant="destructive"
                onClick={() => setConfirming("delete")}
                className="h-12 justify-start text-base"
              >
                <Trash2 className="size-4" aria-hidden />
                {t("orders.deleteSection")}
              </Button>
            )}
          </div>
        </DrawerContent>
      </Drawer>

      {canCancel && (
        <OrderCancelDialog
          open={confirming === "cancel"}
          onOpenChange={(open) => {
            if (!open) {
              setConfirming(null);
              setMenuOpen(false);
            }
          }}
          orderId={orderId}
          customerName={customerName}
          unitCount={unitCount}
        />
      )}
      {canDelete && (
        <OrderDeleteDialog
          open={confirming === "delete"}
          onOpenChange={(open) => {
            if (!open) {
              setConfirming(null);
              setMenuOpen(false);
            }
          }}
          orderId={orderId}
          orderNo={orderNo}
          customerName={customerName}
          expenseCount={expenseCount}
        />
      )}
    </>
  );
}
