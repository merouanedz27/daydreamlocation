-- =============================================================================
-- Qui a utilisé l'application aujourd'hui.
--
-- Une ligne par membre et par jour : premier et dernier geste. Affichée au
-- propriétaire sur l'écran Équipe. Ce n'est PAS le pointage (`attendance`,
-- `presences`) : rien n'en dépend, ni la paie.
--
-- Écriture par `touch_activity()` seulement, à l'heure du SERVEUR : le
-- téléphone ne choisit ni la personne, ni l'heure.
--
-- Compatible avec v1.0.0-stable : ce code ignore la table.
-- =============================================================================
create table public.app_activity (
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  primary key (user_id, day)
);

comment on table public.app_activity is
  'Premier et dernier geste de chaque membre, par jour (Africa/Algiers). Écriture via touch_activity() seulement ; sans lien avec la paie.';

-- L'écran Équipe lit TOUTE l'équipe pour un jour donné.
create index app_activity_day_idx on public.app_activity (day);

alter table public.app_activity enable row level security;

create policy app_activity_read on public.app_activity
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_owner()));

-- Aucune policy d'écriture ; les droits sont retirés en plus, par prudence.
revoke insert, update, delete, truncate on public.app_activity from anon, authenticated;

create or replace function public.touch_activity()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_tailor_or_staff()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.app_activity (user_id, day)
  values ((select auth.uid()), (now() at time zone 'Africa/Algiers')::date)
  on conflict (user_id, day) do update set last_seen = now();
end;
$$;

revoke execute on function public.touch_activity() from public, anon;
grant execute on function public.touch_activity() to authenticated;

comment on function public.touch_activity() is
  'Note un geste de l''appelant dans l''application (premier / dernier du jour).';
