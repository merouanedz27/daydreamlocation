"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  AlertTriangle,
  FlaskConical,
  MessageSquareText,
  Search,
  Send,
  Users,
  X,
} from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DatePicker } from "@/components/date-picker";
import { HighlightText } from "@/components/highlight";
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
import { matchesSearch, normalizeSearch } from "@/lib/search";
import type { Locale } from "@/i18n/routing";

/** Au-delà, la recherche trouve plus vite que le pouce. */
const MAX_ROWS = 100;
/** Clients retenus rappelés quand rien n'est cherché. */
const MAX_CHIPS = 20;
/** Comme le surlignage : une seule lettre trouverait tout le monde. */
const MIN_QUERY = 2;

const PANEL = "border-border space-y-4 rounded-lg border p-3";
const PANEL_TITLE = "flex items-center gap-2 text-base font-medium";

/**
 * Écrire l'offre, choisir qui la reçoit, l'envoyer d'un bouton. Personne
 * n'est coché ni listé au départ ; la recherche et les dates ne font que TROUVER :
 * elles ne retirent jamais un client déjà choisi.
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
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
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

  const chosen = useMemo(
    () => recipients.filter((r) => selected.has(r.phone) && !optedOut.has(r.phone)),
    [recipients, selected, optedOut],
  );
  const parts = useMemo(
    () => chosen.reduce((sum, r) => sum + smsParts(renderEventMessage(body, r.name)), 0),
    [chosen, body],
  );
  const searching = normalizeSearch(query).length >= MIN_QUERY;
  const filtering = searching || from !== "" || to !== "";
  const found = filtering
    ? recipients.filter(
        (r) =>
          (!from || (r.last_event !== null && r.last_event >= from)) &&
          (!to || (r.last_event !== null && r.last_event <= to)) &&
          (!searching || matchesSearch(query, r.name, r.phone)),
      )
    : [];
  const reachable = recipients.filter((r) => !optedOut.has(r.phone));
  // La case « tout » porte sur les clients TROUVÉS (recherche et dates), y
  // compris ceux au-delà des lignes affichées. Les désinscrits n'en sont pas.
  const selectable = found.filter((r) => !optedOut.has(r.phone));
  const selectedHere = selectable.filter((r) => selected.has(r.phone)).length;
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
    setSelected((before) => {
      const next = new Set(before);
      if (on) next.add(phone);
      else next.delete(phone);
      return next;
    });
  }

  function toggleAll(on: boolean) {
    setSelected((before) => {
      const next = new Set(before);
      for (const r of selectable) {
        if (on) next.add(r.phone);
        else next.delete(r.phone);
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
    if (out) toggle(phone, false);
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
    if (result.ok) router.push(`/evenements/${id}?envoi=1`);
    return result;
  }

  return (
    <div className="mt-5 space-y-4">
      {!configured && (
        <Alert>
          <AlertTriangle aria-hidden />
          <AlertDescription>{t("events.errorNotConfigured")}</AlertDescription>
        </Alert>
      )}

      <section className={PANEL}>
        <h2 className={PANEL_TITLE}>
          <MessageSquareText className="text-gold-strong size-4" aria-hidden />
          {t("events.composeSection")}
        </h2>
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
          <div>
            <h3 className="text-sm font-medium">{t("events.preview")}</h3>
            <p
              dir="auto"
              className="bg-brown-soft mt-2 rounded-lg p-3 text-sm break-words whitespace-pre-wrap"
            >
              {preview}
            </p>
          </div>
        )}
      </section>

      <section className={PANEL} data-testid="e-recipients">
        <div>
          <h2 className={PANEL_TITLE}>
            <Users className="text-gold-strong size-4" aria-hidden />
            {t("events.recipients", { count: chosen.length })}
          </h2>
          {withoutPhone > 0 && (
            <p className="text-muted-foreground mt-1 text-sm">
              {t("events.withoutPhone", { count: withoutPhone })}
            </p>
          )}
        </div>
        <div className="relative">
          <Search
            className="text-muted-foreground pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2"
            aria-hidden
          />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("events.search")}
            aria-label={t("events.search")}
            autoComplete="off"
            className="h-12 ps-9 pe-12 text-base [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label={t("events.clearSearch")}
              className="text-muted-foreground absolute end-0 top-0 flex size-12 items-center justify-center"
            >
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>
        <div>
          <p className="text-sm">{t("events.lastEvent")}</p>
          <div className="mt-1 grid grid-cols-2 gap-2">
            <DatePicker
              id="e-from"
              value={from}
              onChange={setFrom}
              placeholder={t("events.from")}
            />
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
        </div>
        {!filtering && (
          <>
            {chosen.length > 0 ? (
              <ul className="flex flex-wrap gap-2" data-testid="e-chips">
                {chosen.slice(0, MAX_CHIPS).map((r) => (
                  <li key={r.phone} className="max-w-full">
                    <button
                      type="button"
                      onClick={() => toggle(r.phone, false)}
                      aria-label={t("events.removeRecipient", { name: r.name })}
                      className="bg-gold-soft flex min-h-11 max-w-full items-center gap-2 rounded-full px-3 text-sm"
                    >
                      <bdi className="truncate">{r.name}</bdi>
                      <X className="size-4 shrink-0" aria-hidden />
                    </button>
                  </li>
                ))}
                {chosen.length > MAX_CHIPS && (
                  <li className="text-muted-foreground flex min-h-11 items-center text-sm">
                    {t("events.moreSelected", { count: chosen.length - MAX_CHIPS })}
                  </li>
                )}
              </ul>
            ) : (
              <p className="text-muted-foreground flex flex-col items-center gap-2 py-4 text-center text-sm">
                <Search className="size-6" aria-hidden />
                {t("events.searchFirst")}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {chosen.length < reachable.length && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-11"
                  onClick={() => setSelected(new Set(reachable.map((r) => r.phone)))}
                >
                  {t("events.selectAll", { count: reachable.length })}
                </Button>
              )}
              {chosen.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  className="h-11"
                  onClick={() => setSelected(new Set())}
                >
                  {t("events.unselectAll")}
                </Button>
              )}
            </div>
          </>
        )}
        {filtering && found.length === 0 && (
          <p className="text-muted-foreground text-sm">{t("events.noneFound")}</p>
        )}
        {selectable.length > 0 && (
          <label className="bg-brown-soft flex min-h-12 items-center gap-3 rounded-lg px-3 py-2">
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
            <span className="flex-1 text-sm font-medium">{t("events.allFound")}</span>
            <span className="text-muted-foreground text-sm" data-testid="e-selected">
              <bdi>
                {selectedHere} / {selectable.length}
              </bdi>
            </span>
          </label>
        )}
        {found.length > 0 && (
          <ul
            data-testid="e-found"
            className="border-border divide-y overflow-hidden rounded-lg border empty:hidden"
          >
            {found.slice(0, MAX_ROWS).map((r) => {
              const out = optedOut.has(r.phone);
              return (
                <li key={r.phone} className="flex items-center gap-2 pe-2">
                  <label className="flex min-h-11 min-w-0 flex-1 items-center gap-3 px-3 py-2">
                    <input
                      type="checkbox"
                      checked={!out && selected.has(r.phone)}
                      disabled={out}
                      onChange={(e) => toggle(r.phone, e.target.checked)}
                      className="accent-primary size-5 shrink-0"
                    />
                    <span className="min-w-0 flex-1">
                      <bdi className="block truncate text-sm font-medium">
                        <HighlightText text={r.name} q={query} />
                      </bdi>
                      <span className="text-muted-foreground block text-xs">
                        <bdi>
                          <HighlightText text={r.phone} q={query} />
                        </bdi>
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
        )}
        {found.length > MAX_ROWS && (
          <p className="text-muted-foreground text-sm">
            {t("events.moreRows", { count: found.length - MAX_ROWS })}
          </p>
        )}
      </section>

      <section className={PANEL}>
        <h2 className={PANEL_TITLE}>
          <FlaskConical className="text-gold-strong size-4" aria-hidden />
          {t("events.testSection")}
        </h2>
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
      </section>

      <div className="bottom-above-nav bg-background sticky z-10 border-t py-3 md:bottom-0">
        <p className="text-muted-foreground mb-2 flex justify-between text-sm">
          <span>{t("events.selectedClients", { count: chosen.length })}</span>
          <span>{t("events.smsTotal", { parts })}</span>
        </p>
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
