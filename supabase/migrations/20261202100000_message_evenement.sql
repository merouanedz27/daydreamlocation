-- =============================================================================
-- Message d'événement — une offre envoyée à tous les clients, en un toucher.
--
-- Le propriétaire écrit un texte, choisit ses destinataires (tous par défaut) ;
-- l'application remet chaque message à un canal (aujourd'hui : le téléphone
-- Android de la boutique, par SMS ; demain : WhatsApp).
--
-- LECTURE : propriétaire seul, par RLS. ÉCRITURE : uniquement par les fonctions
-- ci-dessous, qui revérifient le rôle. Aucune policy d'écriture : un texte déjà
-- parti ne se réécrit pas.
--
-- `message_id` est l'identifiant donné au canal, qui refuse un doublon : une
-- reprise après coupure garde le MÊME (pas de double envoi). Seul « Renvoyer
-- les échecs » en tire un nouveau.
--
-- Compatible avec `v1.0.0-stable` : tables et fonctions nouvelles seulement.
-- =============================================================================

create table public.event_campaigns (
  id uuid primary key,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  body text not null check (char_length(btrim(body)) between 1 and 1000),
  channel text not null default 'sms' check (channel in ('sms', 'whatsapp')),
  status text not null default 'sending' check (status in ('sending', 'paused', 'done')),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index event_campaigns_created_by_idx on public.event_campaigns (created_by);

create table public.event_campaign_recipients (
  id bigint generated always as identity primary key,
  campaign_id uuid not null references public.event_campaigns (id) on delete cascade,
  message_id uuid not null unique default gen_random_uuid(),
  phone text not null check (phone ~ '^0[5-7][0-9]{8}$'),
  name text not null,
  body text not null,
  status text not null default 'pending'
    check (status in ('pending', 'sending', 'queued', 'sent', 'delivered', 'failed', 'cancelled')),
  error text,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  -- Jamais deux fois la même offre au même numéro.
  unique (campaign_id, phone)
);
create index event_campaign_recipients_status_idx
  on public.event_campaign_recipients (campaign_id, status);
create index event_campaign_recipients_claimed_idx
  on public.event_campaign_recipients (claimed_at) where claimed_at is not null;

create table public.message_opt_outs (
  phone text primary key check (phone ~ '^0[5-7][0-9]{8}$'),
  created_at timestamptz not null default now()
);

alter table public.event_campaigns enable row level security;
alter table public.event_campaign_recipients enable row level security;
alter table public.message_opt_outs enable row level security;

create policy event_campaigns_owner_read on public.event_campaigns
  for select to authenticated using ((select private.is_owner()));
create policy event_campaign_recipients_owner_read on public.event_campaign_recipients
  for select to authenticated using ((select private.is_owner()));
create policy message_opt_outs_owner_read on public.message_opt_outs
  for select to authenticated using ((select private.is_owner()));

-- -----------------------------------------------------------------------------
-- Même normalisation que `src/lib/phone.ts`. NULL si ce n'est pas un mobile.
-- -----------------------------------------------------------------------------
create or replace function private.mobile_or_null(p_raw text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p ~ '^0[5-7][0-9]{8}$' then p end
  from (
    select regexp_replace(
      regexp_replace(coalesce(p_raw, ''), '[[:space:].()-]', '', 'g'),
      '^(\+|00)213', '0') as p
  ) x;
$$;
revoke all on function private.mobile_or_null(text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Les clients joignables : UN par numéro, dernier nom, dernier événement.
-- Un seul jsonb : l'API plafonne à 1000 lignes.
-- -----------------------------------------------------------------------------
create or replace function public.event_recipients()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select private.is_owner()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return (
    with clients as (
      select private.mobile_or_null(o.customer_phone) as phone,
             btrim(o.customer_name) as name, o.event_date, o.created_at
      from public.orders o
      where o.status <> 'annulee' and btrim(coalesce(o.customer_name, '')) <> ''
    ), latest as (
      select distinct on (phone) phone, name,
             max(event_date) over (partition by phone) as last_event
      from clients where phone is not null
      order by phone, created_at desc
    )
    select jsonb_build_object(
      'recipients', coalesce((
        select jsonb_agg(jsonb_build_object(
          'phone', l.phone, 'name', l.name, 'last_event', l.last_event,
          'opted_out', x.phone is not null) order by l.last_event desc nulls last, l.phone)
        from latest l left join public.message_opt_outs x on x.phone = l.phone), '[]'::jsonb),
      'without_phone', (
        select count(distinct lower(c.name)) from clients c
        where c.phone is null
          and not exists (select 1 from latest l where lower(l.name) = lower(c.name)))
    )
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Démarrer. `p_id` vient du téléphone : un double toucher ne crée qu'un envoi.
-- Les noms sont relus ICI : seuls de vrais clients, non désinscrits, entrent.
-- -----------------------------------------------------------------------------
create or replace function public.start_event_campaign(
  p_id uuid, p_title text, p_body text, p_phones text[]
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not (select private.is_owner()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  insert into public.event_campaigns (id, title, body, created_by)
  values (p_id, btrim(p_title), btrim(p_body), (select auth.uid()))
  on conflict (id) do nothing;
  if not found then
    return p_id;
  end if;

  insert into public.event_campaign_recipients (campaign_id, phone, name, body)
  select p_id, r ->> 'phone', r ->> 'name',
         replace(btrim(p_body), '{nom}', r ->> 'name')
  from jsonb_array_elements(public.event_recipients() -> 'recipients') r
  where (r ->> 'phone') = any (p_phones)
    and not (r ->> 'opted_out')::boolean;

  get diagnostics v_count = row_count;
  if v_count = 0 then
    raise exception 'no_recipients' using errcode = 'P0001';
  end if;
  return p_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Prendre un lot. Le verrou sérialise les prises : le plafond du jour (heure
-- d'Alger, toutes campagnes) tient même avec deux téléphones ouverts.
-- -----------------------------------------------------------------------------
create or replace function public.claim_event_batch(
  p_campaign uuid, p_limit integer, p_daily_cap integer
)
returns table (message_id uuid, phone text, body text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_left integer;
begin
  if not (select private.is_owner()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtext('event_campaign_claim'));

  perform 1 from public.event_campaigns c
  where c.id = p_campaign and c.status = 'sending' for update;
  if not found then
    return;
  end if;

  -- Lot interrompu (page fermée pendant l'appel) : il repart, même message_id.
  update public.event_campaign_recipients r
  set status = 'pending', claimed_at = null
  where r.campaign_id = p_campaign and r.status = 'sending'
    and r.claimed_at < now() - interval '5 minutes';

  update public.event_campaign_recipients r
  set status = 'cancelled'
  where r.campaign_id = p_campaign and r.status = 'pending'
    and exists (select 1 from public.message_opt_outs x where x.phone = r.phone);

  select p_daily_cap - count(*) into v_left
  from public.event_campaign_recipients r
  where r.claimed_at >=
    (date_trunc('day', now() at time zone 'Africa/Algiers') at time zone 'Africa/Algiers');

  return query
  update public.event_campaign_recipients r
  set status = 'sending', claimed_at = now(), error = null
  where r.id in (
    select q.id from public.event_campaign_recipients q
    where q.campaign_id = p_campaign and q.status = 'pending'
    order by q.id
    limit greatest(0, least(p_limit, 50, v_left))
    for update skip locked
  )
  returning r.message_id, r.phone, r.body;
end;
$$;

-- Le canal a répondu. Seul un message encore « sending » bouge : un accusé déjà
-- arrivé par le webhook n'est pas écrasé.
create or replace function public.record_event_sends(p_campaign uuid, p_results jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_owner()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  update public.event_campaign_recipients r
  set status = x.status,
      error = left(x.error, 200),
      claimed_at = case when x.status = 'pending' then null else r.claimed_at end
  from jsonb_to_recordset(p_results) as x(message_id uuid, status text, error text)
  where r.message_id = x.message_id and r.campaign_id = p_campaign
    and r.status = 'sending' and x.status in ('queued', 'pending', 'failed');

  update public.event_campaigns c set status = 'done'
  where c.id = p_campaign and c.status = 'sending'
    and not exists (
      select 1 from public.event_campaign_recipients r
      where r.campaign_id = p_campaign and r.status in ('pending', 'sending'));
end;
$$;

create or replace function public.set_event_campaign_paused(p_campaign uuid, p_paused boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_owner()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.event_campaigns
  set status = case when p_paused then 'paused' else 'sending' end
  where id = p_campaign
    and status = case when p_paused then 'sending' else 'paused' end;
end;
$$;

-- Renvoyer les échecs : NOUVEL identifiant, l'ancien est refusé par le canal.
create or replace function public.retry_event_failures(p_campaign uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not (select private.is_owner()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.event_campaign_recipients
  set status = 'pending', message_id = gen_random_uuid(), error = null, claimed_at = null
  where campaign_id = p_campaign and status = 'failed';
  get diagnostics v_count = row_count;
  if v_count > 0 then
    update public.event_campaigns set status = 'sending' where id = p_campaign;
  end if;
  return v_count;
end;
$$;

create or replace function public.set_message_opt_out(p_phone text, p_out boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_owner()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_out then
    insert into public.message_opt_outs (phone) values (p_phone) on conflict do nothing;
  else
    delete from public.message_opt_outs where phone = p_phone;
  end if;
end;
$$;

-- Accusés du téléphone. Le statut n'avance que dans un sens ; « remis » gagne.
-- Réservé à la clé secrète (webhook signé).
create or replace function public.apply_message_event(
  p_message_id uuid, p_status text, p_error text default null
)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.event_campaign_recipients r
  set status = p_status,
      error = case when p_status = 'failed' then left(p_error, 200) end,
      claimed_at = coalesce(r.claimed_at, now())
  where r.message_id = p_message_id
    and case p_status
      when 'sent' then r.status in ('pending', 'sending', 'queued')
      when 'delivered' then r.status in ('pending', 'sending', 'queued', 'sent', 'failed')
      when 'failed' then r.status in ('pending', 'sending', 'queued', 'sent')
      else false
    end;
$$;

revoke all on function public.event_recipients() from public, anon;
revoke all on function public.start_event_campaign(uuid, text, text, text[]) from public, anon;
revoke all on function public.claim_event_batch(uuid, integer, integer) from public, anon;
revoke all on function public.record_event_sends(uuid, jsonb) from public, anon;
revoke all on function public.set_event_campaign_paused(uuid, boolean) from public, anon;
revoke all on function public.retry_event_failures(uuid) from public, anon;
revoke all on function public.set_message_opt_out(text, boolean) from public, anon;
revoke all on function public.apply_message_event(uuid, text, text) from public, anon, authenticated;

grant execute on function public.event_recipients() to authenticated;
grant execute on function public.start_event_campaign(uuid, text, text, text[]) to authenticated;
grant execute on function public.claim_event_batch(uuid, integer, integer) to authenticated;
grant execute on function public.record_event_sends(uuid, jsonb) to authenticated;
grant execute on function public.set_event_campaign_paused(uuid, boolean) to authenticated;
grant execute on function public.retry_event_failures(uuid) to authenticated;
grant execute on function public.set_message_opt_out(text, boolean) to authenticated;
grant execute on function public.apply_message_event(uuid, text, text) to service_role;
