-- =============================================================================
-- Clients EN ATTENTE, partagés par toute l'équipe.
--
-- LA DEMANDE DU CLIENT
--
-- « Un client mis en attente sur mon téléphone, je dois le reprendre sur le
-- même téléphone. Je veux le retrouver sur le téléphone de tous les membres. »
-- Jusqu'ici la saisie mise de côté vivait dans le `localStorage` du téléphone.
--
-- CE QUI NE CHANGE PAS
--
-- Une saisie en attente n'est PAS une commande : rien n'est réservé en base,
-- aucune ligne dans `order_lines`, la contrainte `no_double_booking` n'est pas
-- concernée. Le brouillon est gardé tel quel (`draft`, le JSON du formulaire),
-- relu et nettoyé côté application (`sanitizeQuickDraft`).
--
-- REPRENDRE UN CLIENT = LE SUPPRIMER
--
-- « Reprendre » fait un `delete … returning draft` : deux téléphones qui
-- touchent le même client au même instant, un seul le récupère, l'autre ne
-- reçoit aucune ligne (« déjà repris par un collègue »).
--
-- CLÉ PRIMAIRE UUID — exception assumée à la convention `bigint identity`
--
-- L'identifiant est tiré PAR LE TÉLÉPHONE : un client mis en attente sans
-- réseau garde le même id jusqu'à son envoi, et un renvoi après coupure ne
-- crée pas de doublon (`on conflict do nothing`).
--
-- Compatible avec `v1.0.0-stable` : table nouvelle seulement.
-- =============================================================================

create table public.parked_orders (
  id uuid primary key,
  draft jsonb not null
    check (jsonb_typeof(draft) = 'object' and pg_column_size(draft) <= 65536),
  customer_name text not null check (char_length(btrim(customer_name)) between 1 and 120),
  -- Posés par trigger, jamais par le téléphone.
  parked_by uuid references public.profiles (id) on delete set null,
  parked_by_name text not null default '',
  parked_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index parked_orders_parked_at_idx on public.parked_orders (parked_at);
create index parked_orders_parked_by_idx on public.parked_orders (parked_by);

comment on table public.parked_orders is
  'Saisies de commande mises EN ATTENTE, visibles par toute l''équipe. Pas une commande : '
  'rien n''est réservé. Reprendre = delete … returning draft (un seul téléphone gagne).';

-- --- Qui l'a mis en attente : l'appelant, jamais une valeur du téléphone ------
-- `profiles` n'est lisible que par soi-même (ou le propriétaire) : le prénom est
-- recopié ici pour que toute l'équipe voie « par Amine ».
create or replace function private.parked_orders_set_author()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.parked_by := (select auth.uid());
  new.parked_by_name := coalesce(
    (select p.full_name from public.profiles p where p.id = new.parked_by), '');
  new.parked_at := now();
  new.created_at := now();
  return new;
end;
$$;

revoke all on function private.parked_orders_set_author() from public, anon, authenticated;

create trigger parked_orders_set_author
  before insert on public.parked_orders
  for each row execute function private.parked_orders_set_author();

-- --- RLS : l'équipe du magasin (pas le tailleur) -----------------------------
alter table public.parked_orders enable row level security;

create policy parked_orders_staff_read on public.parked_orders
  for select to authenticated using ((select private.is_staff()));

create policy parked_orders_staff_insert on public.parked_orders
  for insert to authenticated with check ((select private.is_staff()));

-- N'importe quel membre reprend (ou abandonne) le client d'un collègue :
-- c'est toute la demande.
create policy parked_orders_staff_delete on public.parked_orders
  for delete to authenticated using ((select private.is_staff()));

-- Aucune policy UPDATE : une saisie en attente ne se modifie pas en place, on
-- la reprend.

-- --- Temps réel : la liste se met à jour sur tous les téléphones -------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public' and tablename = 'parked_orders'
     ) then
    alter publication supabase_realtime add table public.parked_orders;
  end if;
end;
$$;
