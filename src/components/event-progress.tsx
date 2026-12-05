"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Ban, Check, CheckCheck, Clock, Pause, Play, RefreshCw, Smartphone, X } from "lucide-react";
import { EventStatusBadge } from "@/components/event-status-badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useRouter } from "@/i18n/navigation";
import {
  dispatchEventBatch,
  retryEventFailures,
  setEventPaused,
} from "@/lib/actions/event-messages";
import type { EventCounts } from "@/lib/event-message";
import { cn } from "@/lib/utils";

/** Les accusés arrivent par le webhook : on relit, sans insister. */
const RECEIPT_POLL_MS = 10_000;
const RECEIPT_POLL_MAX_MS = 10 * 60_000;

/**
 * Un lot coupé garde ses messages 5 minutes (`claim_event_batch`) : on
 * retente seul toutes les 20 s, un peu au-delà, plutôt que d'abandonner.
 */
const HELD_RETRY_MS = 20_000;
const HELD_RETRY_MAX = 20;

type Notice = { key: string; values?: Record<string, number> };

/**
 * Remet les messages au canal, lot après lot, tant que l'écran est ouvert.
 * Le fermer ne perd rien : « Continuer » reprend où la base en était.
 */
export function EventProgress({
  id,
  status,
  counts,
  autoStart,
  date,
  children,
}: {
  id: string;
  status: string;
  counts: EventCounts;
  autoStart: boolean;
  date: string;
  /** Le texte du message, entre le statut et le détail. */
  children: React.ReactNode;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [live, setLive] = useState<EventCounts | null>(null);
  const [liveStatus, setLiveStatus] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [refreshing, startRefresh] = useTransition();
  const active = useRef(false);

  // Les comptes du dernier lot restent affichés jusqu'à ceux du serveur.
  const [seen, setSeen] = useState(counts);
  if (seen !== counts) {
    setSeen(counts);
    if (!running) {
      setLive(null);
      setLiveStatus(null);
    }
  }

  const refresh = useCallback(() => startRefresh(() => router.refresh()), [router]);

  const run = useCallback(async () => {
    if (active.current) return;
    active.current = true;
    setRunning(true);
    setLiveStatus("sending");
    setNotice(null);
    let held = 0;
    try {
      while (active.current) {
        const result = await dispatchEventBatch(id);
        if (!result.ok) {
          setNotice({ key: result.error });
          break;
        }
        setLive(result.counts);
        if (result.state === "done" || result.state === "paused") setLiveStatus(result.state);
        if (result.state === "capped") {
          setNotice({ key: "events.capped", values: { used: result.used, cap: result.cap } });
        }
        if (result.state === "gateway") setNotice({ key: "events.errorGateway" });
        if (result.state === "waiting") {
          if (++held > HELD_RETRY_MAX) {
            setNotice({ key: "events.heldStuck" });
            break;
          }
          setNotice({ key: "events.held" });
          await new Promise((resolve) => setTimeout(resolve, HELD_RETRY_MS));
          continue;
        }
        if (result.state !== "more") break;
        held = 0;
        setNotice(null);
      }
    } catch {
      setNotice({ key: "errors.generic" });
    }
    active.current = false;
    setRunning(false);
    refresh();
  }, [id, refresh]);

  const started = useRef(false);
  useEffect(() => {
    if (!autoStart || started.current || status !== "sending") return;
    started.current = true;
    // Après le rendu : `run` pose de l'état.
    const timer = setTimeout(() => void run(), 0);
    return () => {
      clearTimeout(timer);
      started.current = false;
    };
  }, [autoStart, run, status]);

  // L'écran quitté : le lot en cours finit, le suivant ne part pas.
  useEffect(
    () => () => {
      active.current = false;
    },
    [],
  );

  // « Remis » devient « Envoyé » puis « Reçu » sans qu'on touche à rien. UNE
  // relecture à la fois : sur un réseau lent, la suivante remplacerait celle en
  // cours, et l'écran ne bougerait jamais.
  const shown = live ?? counts;
  const awaiting = !running && shown.queued > 0;
  const pollUntil = useRef(0);
  useEffect(() => {
    if (awaiting) pollUntil.current = Date.now() + RECEIPT_POLL_MAX_MS;
  }, [awaiting]);
  useEffect(() => {
    if (!awaiting || refreshing) return;
    const timer = setInterval(() => {
      if (Date.now() > pollUntil.current) clearInterval(timer);
      else if (document.visibilityState === "visible") refresh();
    }, RECEIPT_POLL_MS);
    return () => clearInterval(timer);
  }, [awaiting, refreshing, refresh]);

  async function pause() {
    active.current = false;
    const result = await setEventPaused(id, true);
    if (!result.ok) toast.error(t(result.error));
    refresh();
  }

  async function resume() {
    if (status === "paused") {
      const result = await setEventPaused(id, false);
      if (!result.ok) {
        toast.error(t(result.error));
        return;
      }
    }
    await run();
  }

  async function retry() {
    const result = await retryEventFailures(id);
    if (!result.ok) {
      toast.error(t(result.error));
      return;
    }
    await run();
  }

  const waiting = shown.pending + shown.sending;
  const rows = [
    ["pending", waiting, Clock, "bg-gold-soft"],
    ["queued", shown.queued, Smartphone, "bg-brown-soft"],
    ["sent", shown.sent, Check, "bg-success-soft text-success"],
    ["delivered", shown.delivered, CheckCheck, "bg-success text-success-foreground"],
    ["failed", shown.failed, X, "bg-destructive text-destructive-foreground"],
    ["cancelled", shown.cancelled, Ban, "bg-muted"],
  ] as const;
  const total = rows.reduce((sum, [, value]) => sum + value, 0);
  const handled = total - waiting;

  return (
    <>
      <div className="mt-2 flex flex-wrap items-center gap-2" aria-live="polite">
        <EventStatusBadge status={liveStatus ?? status} counts={shown} />
        <span className="text-muted-foreground text-sm">{date}</span>
      </div>
      {children}
      <section className="mt-5 space-y-4">
        {total > 0 && (
          <div>
            <div className="mb-1 flex justify-between text-sm">
              <span className="text-muted-foreground">{t("events.progress")}</span>
              <bdi className="font-medium">
                {handled} / {total}
              </bdi>
            </div>
            <div
              role="progressbar"
              aria-label={t("events.progress")}
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={handled}
              className="bg-muted h-2 overflow-hidden rounded-full"
            >
              <div className="bg-primary h-full" style={{ width: `${(handled / total) * 100}%` }} />
            </div>
          </div>
        )}

        <dl className="border-border divide-y overflow-hidden rounded-lg border" aria-live="polite">
          {rows.map(([key, value, Icon, tint]) => (
            <div
              key={key}
              className={cn(
                "flex min-h-11 items-center justify-between px-3 py-2 text-sm",
                value > 0 ? tint : "text-muted-foreground",
              )}
            >
              <dt className="flex items-center gap-2">
                <Icon className="size-4" aria-hidden />
                {t(`events.status.${key}`)}
              </dt>
              <dd className="font-medium" data-status={key}>
                {value}
              </dd>
            </div>
          ))}
        </dl>

        {notice && (
          <p role="status" className="bg-warning-soft text-warning rounded-lg p-3 text-sm">
            {t(notice.key, notice.values)}
          </p>
        )}

        {running ? (
          <>
            <p className="text-muted-foreground text-sm">{t("events.keepOpen")}</p>
            <Button variant="outline" onClick={pause} className="h-12 w-full">
              <Spinner />
              <Pause className="size-4" aria-hidden />
              {t("events.pause")}
            </Button>
          </>
        ) : (
          <div className="space-y-2">
            {status !== "done" && waiting > 0 && (
              <Button onClick={resume} className="h-12 w-full">
                <Play className="size-4 rtl:-scale-x-100" aria-hidden />
                {t("events.continue")}
              </Button>
            )}
            {shown.failed > 0 && (
              <Button variant="outline" onClick={retry} className="h-12 w-full">
                {t("events.retry")}
              </Button>
            )}
            <Button variant="ghost" disabled={refreshing} onClick={refresh} className="h-12 w-full">
              {refreshing ? <Spinner /> : <RefreshCw className="size-4" aria-hidden />}
              {t("events.refresh")}
            </Button>
          </div>
        )}
      </section>
    </>
  );
}
