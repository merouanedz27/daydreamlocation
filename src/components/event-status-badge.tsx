import { useTranslations } from "next-intl";
import { Ban, CheckCheck, Check, Clock, Pause, Smartphone, TriangleAlert, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { eventState, type EventCounts, type EventState } from "@/lib/event-message";
import { cn } from "@/lib/utils";

const STYLE: Record<EventState, { icon: typeof Check; className: string }> = {
  paused: { icon: Pause, className: "bg-warning-soft text-warning" },
  sending: { icon: Clock, className: "bg-gold-soft text-foreground" },
  cancelled: { icon: Ban, className: "bg-muted text-muted-foreground" },
  failed: { icon: X, className: "bg-destructive text-destructive-foreground" },
  queued: { icon: Smartphone, className: "bg-brown-soft text-foreground" },
  partial: { icon: TriangleAlert, className: "bg-warning-soft text-warning" },
  delivered: { icon: CheckCheck, className: "bg-success text-success-foreground" },
  sent: { icon: Check, className: "bg-success-soft text-success" },
};

/** L'état d'un envoi : couleur, icône ET mot. */
export function EventStatusBadge({ status, counts }: { status: string; counts: EventCounts }) {
  const t = useTranslations("events");
  const state = eventState(status, counts);
  const { icon: Icon, className } = STYLE[state];
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Badge data-state={state} className={cn("h-6", className)}>
        <Icon aria-hidden />
        {t(`state.${state}`, { count: counts.failed })}
      </Badge>
      {counts.failed > 0 && state !== "partial" && state !== "failed" && (
        <Badge className="bg-warning-soft text-warning h-6">
          {t("failedCount", { count: counts.failed })}
        </Badge>
      )}
    </span>
  );
}
