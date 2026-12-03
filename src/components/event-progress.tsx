"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Pause, Play, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { useRouter } from "@/i18n/navigation";
import {
  dispatchEventBatch,
  retryEventFailures,
  setEventPaused,
} from "@/lib/actions/event-messages";
import type { EventCounts } from "@/lib/queries/event-messages";

/**
 * Remet les messages au canal, lot après lot, tant que l'écran est ouvert.
 * Le fermer ne perd rien : « Continuer » reprend où la base en était.
 */
export function EventProgress({
  id,
  status,
  counts,
  autoStart,
}: {
  id: string;
  status: string;
  counts: EventCounts;
  autoStart: boolean;
}) {
  const t = useTranslations();
  const router = useRouter();
  const [live, setLive] = useState<EventCounts | null>(null);
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const active = useRef(false);

  const run = useCallback(async () => {
    if (active.current) return;
    active.current = true;
    setRunning(true);
    setNotice(null);
    try {
      while (active.current) {
        const result = await dispatchEventBatch(id);
        if (!result.ok) {
          setNotice(result.error);
          break;
        }
        setLive(result.counts);
        if (result.state === "capped") setNotice("events.capped");
        if (result.state === "gateway") setNotice("events.errorGateway");
        if (result.state !== "more") break;
      }
    } catch {
      setNotice("errors.generic");
    }
    active.current = false;
    setRunning(false);
    router.refresh();
  }, [id, router]);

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

  async function pause() {
    active.current = false;
    const result = await setEventPaused(id, true);
    if (!result.ok) toast.error(t(result.error));
    router.refresh();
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

  const shown = (running && live) || counts;
  const waiting = shown.pending + shown.sending;
  const rows = [
    ["pending", waiting],
    ["queued", shown.queued],
    ["sent", shown.sent],
    ["delivered", shown.delivered],
    ["failed", shown.failed],
    ["cancelled", shown.cancelled],
  ] as const;

  return (
    <section className="mt-5 space-y-4">
      <dl className="border-border divide-y rounded-lg border" aria-live="polite">
        {rows.map(([key, value]) => (
          <div key={key} className="flex min-h-11 items-center justify-between px-3 py-2 text-sm">
            <dt>{t(`events.status.${key}`)}</dt>
            <dd className="font-medium" data-status={key}>
              {value}
            </dd>
          </div>
        ))}
      </dl>

      {notice && (
        <p role="status" className="bg-warning-soft text-warning rounded-lg p-3 text-sm">
          {t(notice)}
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
          <Button variant="ghost" onClick={() => router.refresh()} className="h-12 w-full">
            <RefreshCw className="size-4" aria-hidden />
            {t("events.refresh")}
          </Button>
        </div>
      )}
    </section>
  );
}
