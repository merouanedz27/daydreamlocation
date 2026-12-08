"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { List, Minus, Package, Plus, ScanLine, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ListPicker, type PickerOption } from "@/components/list-picker";
import { QrScanSheet, type ScanOutcome } from "@/components/qr-scan-sheet";
import { resolveUnitPrice } from "@/lib/order-draft";
import { formatMoney, formatNumber } from "@/lib/format";
import type { PickerModel } from "@/lib/queries/orders";
import type { Locale } from "@/i18n/routing";

/**
 * Le choix des articles à VENDRE — scanner l'étiquette QR de la boîte, ou
 * piocher dans la liste. Partagé par la vente au comptoir (`OrderSaleForm`)
 * et le bloc « Vente » de la saisie d'une commande (`OrderQuickForm`) : une
 * location et ses achats sur UNE commande, UN ticket (demande du client).
 *
 * Seul le stock de VENTE est proposé : une pièce de location scannée ici est
 * refusée, avec la raison.
 */

/** Les références se comparent sans casse ni espaces : « gio-079-01 » = « GIO-079-01 ». */
const refKey = (ref: string) => ref.trim().toUpperCase();

export type SaleUnit = {
  model: PickerModel;
  unit: PickerModel["units"][number];
  name: string;
  price: number;
};

export type SaleCatalog = {
  saleUnits: Map<number, SaleUnit>;
  byRef: Map<string, { id: number; purpose: PickerModel["purpose"] }>;
  /** Pourquoi un article ne peut pas être vendu maintenant ; `null` = il peut. */
  blockReason: (id: number) => string | null;
  /** Vendu par une AUTRE commande : il a quitté la boutique. */
  soldElsewhere: (id: number) => boolean;
};

export function useSaleCatalog(
  models: PickerModel[],
  {
    ownOrderId,
    holds,
  }: {
    /** En modification : les articles de CETTE commande ne sont pas « déjà vendus ». */
    ownOrderId?: number;
    /** Articles tenus par un client en attente sur ce téléphone. */
    holds?: Map<number, string>;
  } = {},
): SaleCatalog {
  const t = useTranslations();
  const { locale } = useParams<{ locale: Locale }>();

  const { saleUnits, byRef } = useMemo(() => {
    const saleUnits = new Map<number, SaleUnit>();
    const byRef = new Map<string, { id: number; purpose: PickerModel["purpose"] }>();
    for (const model of models) {
      const name = (locale === "ar" ? model.name_ar : model.name_fr) || model.name_fr;
      for (const unit of model.units) {
        byRef.set(refKey(unit.ref_code), { id: unit.id, purpose: model.purpose });
        if (model.purpose === "vente") {
          saleUnits.set(unit.id, { model, unit, name, price: resolveUnitPrice(model, unit) });
        }
      }
    }
    return { saleUnits, byRef };
  }, [models, locale]);

  const soldElsewhere = (id: number) => {
    const sold = saleUnits.get(id)?.unit.sold_order_id;
    return Boolean(sold && sold !== ownOrderId);
  };

  function blockReason(id: number): string | null {
    const found = saleUnits.get(id);
    if (!found) return t("orders.sale.notForSale");
    // Déjà dans la commande qu'on modifie : rien à revérifier.
    if (ownOrderId && found.unit.sold_order_id === ownOrderId) return null;
    if (found.unit.sold_order_id) return t("orders.sale.alreadySold");
    if (found.unit.status !== "disponible") {
      return t(found.unit.status === "nettoyage" ? "stock.cleaning" : "stock.repair");
    }
    const heldBy = holds?.get(id);
    if (heldBy !== undefined) return t("orders.parked.heldBy", { name: heldBy });
    return null;
  }

  return { saleUnits, byRef, blockReason, soldElsewhere };
}

/** Un même modèle dans une même taille : les pièces qui se vendent au compteur. */
const groupKeyOf = (model: PickerModel, unit: PickerModel["units"][number]) =>
  `${model.id}|${unit.size ?? ""}`;

/**
 * Les boutons Scanner / Liste, puis les articles choisis — groupés par modèle
 * et taille, avec un COMPTEUR (demande du client : vendre six paires de
 * chaussettes sans rouvrir la liste six fois). Contrôlé : la liste des
 * articles (`unitIds`) vit dans le brouillon du formulaire parent.
 *
 * Le compteur ne change rien à la garantie : « + » ajoute la PIÈCE suivante
 * libre du même modèle et de la même taille, chacune reste une ligne de vente
 * bloquée par la contrainte `EXCLUDE`.
 */
export function SaleItemsSection({
  catalog,
  unitIds,
  fallback,
  onAdd,
  onRemove,
  error,
  scanId,
}: {
  catalog: SaleCatalog;
  unitIds: number[];
  /** Nom / référence / taille gardés dans le brouillon, pour un article sorti du catalogue. */
  fallback?: (id: number) => { name: string; ref: string | null; size: string | null } | null;
  onAdd: (id: number) => void;
  onRemove: (id: number) => void;
  error?: string | null;
  /** Identifiant du bouton Scanner — la cible d'une erreur à l'envoi. */
  scanId?: string;
}) {
  const t = useTranslations();
  const { locale } = useParams<{ locale: Locale }>();
  const { saleUnits, byRef, blockReason, soldElsewhere } = catalog;
  const [scanOpen, setScanOpen] = useState(false);
  const [picker, setPicker] = useState<{ n: number; open: boolean } | null>(null);

  /** Groupe → ses pièces encore en boutique, dans l'ordre des références. */
  const stockByGroup = useMemo(() => {
    const map = new Map<string, number[]>();
    const sorted = [...saleUnits.entries()]
      .filter(([id]) => !soldElsewhere(id))
      .sort(([, a], [, b]) =>
        a.unit.ref_code.localeCompare(b.unit.ref_code, undefined, { numeric: true }),
      );
    for (const [id, { model, unit }] of sorted) {
      const key = groupKeyOf(model, unit);
      map.set(key, [...(map.get(key) ?? []), id]);
    }
    return map;
    // `soldElsewhere` ne dépend que du catalogue.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saleUnits]);

  const groupOf = (id: number): string => {
    const found = saleUnits.get(id);
    return found ? groupKeyOf(found.model, found.unit) : `u:${id}`;
  };

  /** Les pièces du groupe qu'on peut encore ajouter. */
  const freeIn = (key: string, taken: number[] = unitIds) =>
    (stockByGroup.get(key) ?? []).filter((id) => !taken.includes(id) && !blockReason(id));

  /** Les articles choisis, groupés, dans l'ordre où ils ont été ajoutés. */
  const groups: { key: string; ids: number[] }[] = [];
  for (const id of unitIds) {
    const key = groupOf(id);
    const group = groups.find((g) => g.key === key);
    if (group) group.ids.push(id);
    else groups.push({ key, ids: [id] });
  }

  /** Le compteur d'un groupe passe à `wanted` : ajoute ou retire des pièces. */
  function setQuantity(key: string, ids: number[], wanted: number) {
    const target = Math.max(0, Math.min(999, Math.floor(wanted)));
    if (target < ids.length) {
      // Les dernières ajoutées partent d'abord.
      for (const id of ids.slice(target).reverse()) onRemove(id);
      return;
    }
    const free = freeIn(key);
    const adding = free.slice(0, target - ids.length);
    for (const id of adding) onAdd(id);
    if (adding.length < target - ids.length) {
      const n = ids.length + adding.length;
      toast(t("orders.sale.onlyAvailable", { count: n, n: formatNumber(n, locale) }));
    }
  }

  /** Un QR lu (ou une référence tapée) → l'article s'ajoute, ou on dit pourquoi pas. */
  function onScan(ref: string): ScanOutcome {
    const hit = byRef.get(refKey(ref));
    const shown = ref.trim();
    if (!hit) return { ok: false, message: t("orders.sale.unknownRef", { ref: shown }) };
    if (hit.purpose !== "vente") {
      return { ok: false, message: t("orders.sale.rentalRef", { ref: shown }) };
    }
    const found = saleUnits.get(hit.id)!;
    if (unitIds.includes(hit.id)) {
      return { ok: false, message: t("orders.sale.alreadyInSale", { ref: found.unit.ref_code }) };
    }
    const reason = blockReason(hit.id);
    if (reason) return { ok: false, message: `${found.unit.ref_code} · ${reason}` };
    onAdd(hit.id);
    return {
      ok: true,
      message: t("orders.sale.added", {
        name: found.name,
        size: found.unit.size ?? "—",
        price: formatMoney(found.price, locale),
      }),
    };
  }

  // Un modèle dans une taille = UNE ligne de la liste, avec ce qu'il en reste.
  const pickerOptions: PickerOption[] = picker
    ? [...stockByGroup.entries()]
        .map(([key, ids]) => {
          const first = saleUnits.get(ids[0])!;
          const { model, name, unit, price } = first;
          const free = freeIn(key);
          const blocked = ids.find((id) => !unitIds.includes(id) && blockReason(id));
          const reason = free.length === 0 && blocked ? blockReason(blocked) : null;
          return {
            option: {
              key,
              label: name,
              search: `${name} ${ids.map((id) => saleUnits.get(id)!.unit.ref_code).join(" ")}`,
              secondary: (
                <>
                  {unit.size ? `${t("stock.size")} ${unit.size}` : <bdi>{unit.ref_code}</bdi>}
                  {free.length > 0 &&
                    ` · ${t("orders.sale.available", { count: free.length, n: formatNumber(free.length, locale) })}`}
                  {reason && <span className="text-warning-foreground"> · {reason}</span>}
                </>
              ),
              trailing: <span className="tabular">{formatMoney(price, locale)}</span>,
              photo: model.photo_path,
              disabled: free.length === 0,
              featured: true,
            } satisfies PickerOption,
            name,
            size: unit.size ?? "",
          };
        })
        .sort(
          (a, b) =>
            Number(Boolean(a.option.disabled)) - Number(Boolean(b.option.disabled)) ||
            a.name.localeCompare(b.name) ||
            a.size.localeCompare(b.size, undefined, { numeric: true }),
        )
        .map((r) => r.option)
    : [];

  return (
    <>
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <Button
          id={scanId}
          type="button"
          onClick={() => setScanOpen(true)}
          className="h-14 text-base"
        >
          <ScanLine className="size-5" aria-hidden />
          {t("orders.sale.scan")}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => setPicker({ n: Date.now(), open: true })}
          className="h-14 px-4 text-base"
        >
          <List className="size-5" aria-hidden />
          {t("orders.sale.pickFromList")}
        </Button>
      </div>

      {unitIds.length === 0 ? (
        <p className="text-muted-foreground mt-4 text-sm">{t("orders.sale.empty")}</p>
      ) : (
        <ul className="divide-border border-border bg-background mt-4 divide-y rounded-lg border">
          {groups.map(({ key, ids }) => {
            const found = saleUnits.get(ids[0]);
            const kept = found ? null : fallback?.(ids[0]);
            const name = found?.name ?? kept?.name ?? "—";
            const ref = found?.unit.ref_code ?? kept?.ref ?? null;
            const size = found?.unit.size ?? kept?.size ?? null;
            const reasonId = ids.find((id) => blockReason(id));
            const reason = reasonId ? blockReason(reasonId) : null;
            const total = ids.reduce((sum, id) => sum + (saleUnits.get(id)?.price ?? 0), 0);
            const canAdd = Boolean(found) && freeIn(key).length > 0;
            const qty = ids.length;
            return (
              <li key={key} className="flex items-center gap-2 py-2 ps-3 pe-1">
                <Package className="text-gold-strong size-5 shrink-0" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{name}</p>
                  <p className="text-muted-foreground text-xs">
                    {qty === 1 && ref ? <bdi>{ref}</bdi> : null}
                    {size && `${qty === 1 && ref ? " · " : ""}${t("stock.size")} ${size}`}
                    {found && (
                      <>
                        {(qty === 1 && ref) || size ? " · " : ""}
                        <span className="tabular text-foreground">{formatMoney(total, locale)}</span>
                      </>
                    )}
                    {reason && <span className="text-destructive font-medium"> · {reason}</span>}
                  </p>
                </div>
                <div className="flex shrink-0 items-center">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setQuantity(key, ids, qty - 1)}
                    className="text-muted-foreground hover:text-destructive size-11"
                  >
                    {qty === 1 ? (
                      <X className="size-4" aria-hidden />
                    ) : (
                      <Minus className="size-4" aria-hidden />
                    )}
                    <span className="sr-only">
                      {qty === 1 ? t("orders.removeLine") : t("orders.sale.decrease", { name })}
                    </span>
                  </Button>
                  <QuantityInput
                    value={qty}
                    label={t("orders.sale.quantity", { name })}
                    onCommit={(n) => setQuantity(key, ids, n)}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={!canAdd}
                    onClick={() => setQuantity(key, ids, qty + 1)}
                    className="size-11"
                  >
                    <Plus className="size-4" aria-hidden />
                    <span className="sr-only">{t("orders.sale.increase", { name })}</span>
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {error && (
        <p role="alert" className="text-destructive mt-3 text-sm">
          {error}
        </p>
      )}

      <QrScanSheet open={scanOpen} onOpenChange={setScanOpen} onScan={onScan} />

      {picker && (
        <ListPicker
          key={picker.n}
          open={picker.open}
          onOpenChange={(open) => setPicker({ ...picker, open })}
          title={t("orders.sale.pickFromList")}
          options={pickerOptions}
          selected={[]}
          onDone={(keys) => {
            for (const key of keys) {
              const id = freeIn(key)[0];
              if (id !== undefined) onAdd(id);
            }
            setPicker({ ...picker, open: false });
          }}
          allowNew={false}
          instant
          emptyText={t("orders.quick.noSaleStock")}
        />
      )}
    </>
  );
}

/**
 * Le nombre du compteur : un toucher ouvre le pavé numérique, on tape « 10 ».
 * Appliqué en quittant le champ (ou sur « OK » du clavier).
 */
function QuantityInput({
  value,
  label,
  onCommit,
}: {
  value: number;
  label: string;
  onCommit: (n: number) => void;
}) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    if (text === null) return;
    const n = Number(text);
    setText(null);
    if (text.trim() !== "" && Number.isFinite(n) && n !== value) onCommit(n);
  };
  return (
    <input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      aria-label={label}
      value={text ?? String(value)}
      onFocus={(e) => {
        setText(String(value));
        e.currentTarget.select();
      }}
      onChange={(e) => setText(e.target.value.replace(/[^0-9]/g, "").slice(0, 3))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      className="tabular border-input bg-background focus-visible:ring-ring h-11 w-11 rounded-md border text-center text-base font-medium focus-visible:ring-2 focus-visible:outline-none"
    />
  );
}
