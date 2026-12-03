"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { History, Trash2, X } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EventStatusBadge } from "@/components/event-status-badge";
import { SelectBox } from "@/components/select-box";
import { Button } from "@/components/ui/button";
import { Link, useRouter } from "@/i18n/navigation";
import { deleteEventCampaigns } from "@/lib/actions/event-messages";
import { formatDate } from "@/lib/format";
import { useHold } from "@/lib/use-hold";
import { cn } from "@/lib/utils";
import type { EventCampaign } from "@/lib/queries/event-messages";
import type { Locale } from "@/i18n/routing";

type Campaign = Pick<EventCampaign, "id" | "title" | "status" | "created_at" | "counts">;

const RECENT = 5;

/** Les messages envoyés. Appui long : sélection, puis suppression. */
export function EventHistory({ campaigns }: { campaigns: Campaign[] }) {
  const t = useTranslations();
  const { locale } = useParams<{ locale: Locale }>();
  const router = useRouter();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState(false);

  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? campaigns : campaigns.slice(0, RECENT);

  // La sélection ne garde que ce qui est encore affiché.
  const chosen = visible.filter((c) => selected.has(c.id));
  const selecting = chosen.length > 0;
  const allSelected = chosen.length === visible.length;

  function toggle(id: string) {
    setSelected((before) => {
      const next = new Set(before);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  const clear = () => setSelected(new Set());
  const hold = useHold<Campaign>(true, selecting, (c) => toggle(c.id));

  if (campaigns.length === 0) return null;

  return (
    <section className="border-border mt-6 overflow-hidden rounded-lg border">
      <h2 className="flex min-h-12 items-center gap-2 px-3 text-base font-medium">
        <History className="text-gold-strong size-4" aria-hidden />
        {t("events.history", { count: campaigns.length })}
      </h2>

      {selecting ? (
        <div
          role="toolbar"
          aria-label={t("events.selected", { count: chosen.length })}
          className="bg-gold-soft flex items-center gap-1.5 border-t p-1.5"
        >
          <Button
            type="button"
            variant="ghost"
            onClick={clear}
            aria-label={t("orders.clearSelection")}
            className="size-11"
          >
            <X className="size-5" aria-hidden />
          </Button>
          <SelectBox
            checked={allSelected}
            indeterminate={!allSelected}
            onChange={() =>
              setSelected(allSelected ? new Set() : new Set(visible.map((c) => c.id)))
            }
            label={t("orders.selectAll")}
          />
          <span className="me-auto text-sm font-medium">
            {t("events.selected", { count: chosen.length })}
          </span>
          <Button
            type="button"
            variant="destructive"
            onClick={() => setConfirming(true)}
            className="h-11"
          >
            <Trash2 className="size-4" aria-hidden />
            {t("common.delete")}
          </Button>
        </div>
      ) : (
        <p className="text-muted-foreground border-t px-3 py-2 text-xs">{t("events.holdHint")}</p>
      )}

      <ul className="divide-y border-t">
        {visible.map((c) => (
          <li
            key={c.id}
            data-campaign={c.id}
            {...hold(c)}
            className={cn(
              "flex items-center select-none [-webkit-touch-callout:none]",
              selected.has(c.id) && "bg-gold-soft",
            )}
          >
            {selecting && (
              <SelectBox
                checked={selected.has(c.id)}
                onChange={() => toggle(c.id)}
                label={c.title}
              />
            )}
            <Link
              href={`/evenements/${c.id}`}
              className="hover:bg-muted active:bg-muted block min-h-11 min-w-0 flex-1 px-3 py-2.5 text-sm"
            >
              <bdi className="block truncate font-medium">{c.title}</bdi>
              <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                <EventStatusBadge status={c.status} counts={c.counts} />
                <span className="text-muted-foreground text-xs">
                  {formatDate(c.created_at, locale)}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>

      {visible.length < campaigns.length && (
        <Button
          type="button"
          variant="ghost"
          onClick={() => setShowAll(true)}
          className="h-12 w-full rounded-none border-t"
        >
          {t("events.showAll", { count: campaigns.length })}
        </Button>
      )}

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        tone="danger"
        icon={<Trash2 className="size-4" />}
        title={
          chosen.length === 1
            ? t("events.deleteOneTitle", { title: chosen[0].title })
            : t("events.deleteTitle", { count: chosen.length })
        }
        description={t("events.deleteBody")}
        confirmLabel={t("common.delete")}
        onConfirm={async () => {
          const result = await deleteEventCampaigns(chosen.map((c) => c.id));
          if (result.ok) {
            toast.success(t("events.deleted"));
            clear();
            router.refresh();
          }
          return result;
        }}
      />
    </section>
  );
}
