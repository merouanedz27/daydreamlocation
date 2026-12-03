-- =============================================================================
-- Supprimer des messages envoyés de l'historique.
--
-- Masqués, pas effacés : le plafond du jour compte les messages déjà partis ;
-- effacer les lignes permettrait de le dépasser (et de bloquer la puce). Ce qui
-- n'est pas encore parti est annulé. RLS ne montre plus un message supprimé.
--
-- Compatible avec `v1.0.0-stable`.
-- =============================================================================

alter table public.event_campaigns add column deleted_at timestamptz;

drop policy event_campaigns_owner_read on public.event_campaigns;
create policy event_campaigns_owner_read on public.event_campaigns
  for select to authenticated
  using ((select private.is_owner()) and deleted_at is null);

create or replace function public.delete_event_campaigns(p_ids uuid[])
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

  -- Même verrou que la prise d'un lot : pas de lot pris pendant la suppression.
  perform pg_advisory_xact_lock(hashtext('event_campaign_claim'));

  update public.event_campaigns
  set deleted_at = now(), status = 'done'
  where id = any (p_ids) and deleted_at is null;
  get diagnostics v_count = row_count;

  update public.event_campaign_recipients
  set status = 'cancelled'
  where campaign_id = any (p_ids) and status = 'pending';

  return v_count;
end;
$$;

-- Un vieil écran resté ouvert ne relance pas un message supprimé.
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

  perform 1 from public.event_campaigns
  where id = p_campaign and deleted_at is null for update;
  if not found then
    return 0;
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

revoke all on function public.delete_event_campaigns(uuid[]) from public, anon;
grant execute on function public.delete_event_campaigns(uuid[]) to authenticated;
