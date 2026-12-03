"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { AlertTriangle, Send } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DatePicker } from "@/components/date-picker";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useRouter } from "@/i18n/navigation";
import { sendEventTest, setMessageOptOut, startEventCampaign } from "@/lib/actions/event-messages";
import { NAME_FIELD, renderEventMessage, smsParts } from "@/lib/event-message";
import { formatDate } from "@/lib/format";
import type { EventRecipient } from "@/lib/queries/event-messages";
import { matchesSearch } from "@/lib/search";
import type { Locale } from "@/i18n/routing";

/** Au-delà, la recherche trouve plus vite que le pouce. */
const MAX_ROWS = 100;

/**
 * Écrire l'offre, choisir qui la reçoit, l'envoyer d'un bouton. Tout le monde
 * est coché au départ ; les filtres RETIRENT, la recherche ne fait que trouver.
 */
export function EventMessageForm({
  recipients,
  withoutPhone,
  configured,
  initial,
}: {
  recipients: EventRecipient[];
  withoutPhone: number;
  configured: boolean;
  initial: { title: string; body: string };
}) {
  const t = useTranslations();
  const { locale } = useParams<{ locale: Locale }>();
  const router = useRouter();

  const [title, setTitle] = useState(initial.title);
  const [body, setBody] = useState(initial.body);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [query, setQuery] = useState("");
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [optedOut, setOptedOut] = useState<ReadonlySet<string>>(
    () => new Set(recipients.filter((r) => r.opted_out).map((r) => r.phone)),
  );
  const [testPhone, setTestPhone] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState(false);
  const [testing, startTest] = useTransition();
  const [, startOptOut] = useTransition();
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  // Le même pour tous les essais de cet écran : jamais deux envois.
  const campaignId = useRef<string | null>(null);

  const inRange = useMemo(
    () =>
      recipients.filter(
        (r) =>
          (!from || (r.last_event !== null && r.last_event >= from)) &&
          (!to || (r.last_event !== null && r.last_event <= to)),
      ),
    [recipients, from, to],
  );
  const chosen = useMemo(
    () => inRange.filter((r) => !excluded.has(r.phone) && !optedOut.has(r.phone)),
    [inRange, excluded, optedOut],
  );
  const parts = useMemo(
    () => chosen.reduce((sum, r) => sum + smsParts(renderEventMessage(body, r.name)), 0),
    [chosen, body],
  );
  const found = inRange.filter((r) => matchesSearch(query, r.name, r.phone));
  // La case « tout » porte sur les clients TROUVÉS (recherche comprise), y
  // compris ceux au-delà des lignes affichées. Les désinscrits n'en sont pas.
  const selectable = found.filter((r) => !optedOut.has(r.phone));
  const selectedHere = selectable.filter((r) => !excluded.has(r.phone)).length;
  const allSelected = selectable.length > 0 && selectedHere === selectable.length;
  const preview = renderEventMessage(body, chosen[0]?.name ?? t("events.sampleName"));

  function insertName() {
    const field = bodyRef.current;
    const start = field?.selectionStart ?? body.length;
    const end = field?.selectionEnd ?? body.length;
    setBody(body.slice(0, start) + NAME_FIELD + body.slice(end));
    field?.focus();
  }

  function toggle(phone: string, on: boolean) {
    setExcluded((before) => {
      const next = new Set(before);
      if (on) next.delete(phone);
      else next.add(phone);
      return next;
    });
  }

  function toggleAll(on: boolean) {
    setExcluded((before) => {
      const next = new Set(before);
      for (const r of selectable) {
        if (on) next.delete(r.phone);
        else next.add(r.phone);
      }
      return next;
    });
  }

  function toggleOptOut(phone: string, out: boolean) {
    const apply = (value: boolean) =>
      setOptedOut((before) => {
        const next = new Set(before);
        if (value) next.add(phone);
        else next.delete(phone);
        return next;
      });
    apply(out);
    startOptOut(async () => {
      const result = await setMessageOptOut(phone, out);
      if (!result.ok) {
        apply(!out);
        toast.error(t(result.error));
      }
    });
  }

  function test() {
    setErrors({});
    startTest(async () => {
      const result = await sendEventTest({ body, phone: testPhone });
      if (result.ok) toast.success(t("events.testSent"));
      else if (result.field) setErrors({ [result.field]: result.error });
      else toast.error(t(result.error));
    });
  }

  function ask() {
    const next: Record<string, string> = {};
    if (!title.trim()) next.title = "errors.required";
    if (!body.trim()) next.body = "errors.required";
    setErrors(next);
    if (Object.keys(next).length === 0) setConfirming(true);
    else document.getElementById(next.title ? "e-title" : "e-body")?.focus();
  }

  async function send() {
    campaignId.current ??= crypto.randomUUID();
    const id = campaignId.current;
    const result = await startEventCampaign({
      id,
      title,
      body,
      phones: chosen.map((r) => r.phone),
    });
    if (result.ok) router.push(`/messages/${id}?envoi=1`);
    return result;
  }

  return (
    <div className="mt-5 space-y-6">
      {!configured && (
        <Alert>
          <AlertTriangle aria-hidden />
          <AlertDescription>{t("events.errorNotConfigured")}</AlertDescription>
        </Alert>
      )}

      <Field data-invalid={!!errors.title || undefined}>
        <FieldLabel htmlFor="e-title">{t("events.titleLabel")}</FieldLabel>
        <Input
          id="e-title"
          dir="auto"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={80}
          aria-required
          aria-invalid={!!errors.title || undefined}
          className="h-12 text-base"
        />
        <FieldDescription>{t("events.titleHint")}</FieldDescription>
        {errors.title && <FieldError>{t(errors.title)}</FieldError>}
      </Field>

      <Field data-invalid={!!errors.body || undefined}>
        <FieldLabel htmlFor="e-body">{t("events.body")}</FieldLabel>
        <Textarea
          ref={bodyRef}
          id="e-body"
          dir="auto"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={6}
          maxLength={1000}
          aria-required
          aria-invalid={!!errors.body || undefined}
          className="text-base"
        />
        {errors.body && <FieldError>{t(errors.body)}</FieldError>}
        <div className="flex items-center justify-between gap-3">
          <Button type="button" variant="outline" onClick={insertName} className="h-11">
            {t("events.insertName")}
          </Button>
          <span className="text-muted-foreground text-sm">
            {t("events.parts", { count: smsParts(preview) })}
          </span>
        </div>
      </Field>

      {body.trim() && (
        <section>
          <h2 className="text-sm font-medium">{t("events.preview")}</h2>
          <p
            dir="auto"
            className="bg-brown-soft mt-2 rounded-lg p-3 text-sm break-words whitespace-pre-wrap"
          >
            {preview}
          </p>
        </section>
      )}

      <section>
        <h2 className="text-base font-medium">
          {t("events.recipients", { count: chosen.length })}
        </h2>
        {withoutPhone > 0 && (
          <p className="text-muted-foreground mt-1 text-sm">
            {t("events.withoutPhone", { count: withoutPhone })}
          </p>
        )}
        <p className="mt-3 text-sm">{t("events.lastEvent")}</p>
        <div className="mt-1 grid grid-cols-2 gap-2">
          <DatePicker id="e-from" value={from} onChange={setFrom} placeholder={t("events.from")} />
          <DatePicker id="e-to" value={to} onChange={setTo} placeholder={t("events.to")} />
        </div>
        {(from || to) && (
          <Button
            type="button"
            variant="ghost"
            className="mt-1 h-11"
            onClick={() => {
              setFrom("");
              setTo("");
            }}
          >
            {t("events.clearDates")}
          </Button>
        )}
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("events.search")}
          aria-label={t("events.search")}
          className="mt-2 h-12 text-base"
        />
        {found.length === 0 && (
          <p className="text-muted-foreground mt-3 text-sm">{t("events.noneFound")}</p>
        )}
        {selectable.length > 0 && (
          <label className="bg-brown-soft mt-2 flex min-h-12 items-center gap-3 rounded-lg px-3 py-2">
            <input
              id="e-all"
              type="checkbox"
              ref={(el) => {
                if (el) el.indeterminate = selectedHere > 0 && !allSelected;
              }}
              checked={allSelected}
              onChange={() => toggleAll(!allSelected)}
              className="accent-primary size-5 shrink-0"
            />
            <span className="flex-1 text-sm font-medium">
              {query.trim() ? t("events.allFound") : t("events.everyone")}
            </span>
            <span className="text-muted-foreground text-sm" data-testid="e-selected">
              <bdi>
                {selectedHere} / {selectable.length}
              </bdi>
            </span>
          </label>
        )}
        <ul className="border-border mt-2 divide-y rounded-lg border empty:hidden">
          {found.slice(0, MAX_ROWS).map((r) => {
            const out = optedOut.has(r.phone);
            return (
              <li key={r.phone} className="flex items-center gap-2 pe-2">
                <label className="flex min-h-11 min-w-0 flex-1 items-center gap-3 px-3 py-2">
                  <input
                    type="checkbox"
                    checked={!out && !excluded.has(r.phone)}
                    disabled={out}
                    onChange={(e) => toggle(r.phone, e.target.checked)}
                    className="accent-primary size-5 shrink-0"
                  />
                  <span className="min-w-0 flex-1">
                    <bdi className="block truncate text-sm font-medium">{r.name}</bdi>
                    <span className="text-muted-foreground block text-xs">
                      <bdi>{r.phone}</bdi>
                      {r.last_event && <> · {formatDate(r.last_event, locale)}</>}
                    </span>
                  </span>
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-11 shrink-0 px-2 text-xs"
                  onClick={() => toggleOptOut(r.phone, !out)}
                >
                  {out ? t("events.optIn") : t("events.optOut")}
                </Button>
              </li>
            );
          })}
        </ul>
        {found.length > MAX_ROWS && (
          <p className="text-muted-foreground mt-2 text-sm">
            {t("events.moreRows", { count: found.length - MAX_ROWS })}
          </p>
        )}
      </section>

      <Field data-invalid={!!errors.phone || undefined}>
        <FieldLabel htmlFor="e-test">{t("events.testLabel")}</FieldLabel>
        <div className="flex gap-2">
          <Input
            id="e-test"
            type="tel"
            inputMode="tel"
            dir="ltr"
            value={testPhone}
            onChange={(e) => setTestPhone(e.target.value)}
            aria-invalid={!!errors.phone || undefined}
            className="h-12 text-base"
          />
          <Button
            type="button"
            variant="outline"
            disabled={testing || !configured || !testPhone || !body.trim()}
            onClick={test}
            className="h-12 shrink-0"
          >
            {testing && <Spinner />}
            {t("events.test")}
          </Button>
        </div>
        {errors.phone && <FieldError>{t(errors.phone)}</FieldError>}
      </Field>

      <div className="bottom-above-nav bg-background sticky border-t py-3 md:bottom-0">
        <Button
          type="button"
          disabled={!configured || chosen.length === 0}
          onClick={ask}
          className="h-12 w-full text-base"
        >
          <Send className="size-4 rtl:-scale-x-100" aria-hidden />
          {t("events.send", { count: chosen.length })}
        </Button>
      </div>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        tone="danger"
        icon={<Send className="size-4 rtl:-scale-x-100" />}
        title={t("events.confirmTitle", { title })}
        description={t("events.confirmBody", { count: chosen.length, parts })}
        confirmLabel={t("events.confirm")}
        onConfirm={send}
      />
    </div>
  );
}
