-- =============================================================================
-- Versement de la LOCATION et versement de la VENTE, à part
--
-- Une commande peut louer une tenue ET vendre des articles. Elle n'avait qu'un
-- versement pour les deux : impossible de dire ce qui restait dû sur chacun.
--
-- `amount_paid` reste le versement TOTAL — reste, caisse du jour, tableau de
-- bord, exports et l'ancienne version de l'application n'y voient aucun
-- changement. On enregistre seulement la part de la vente :
--   versement location = amount_paid − sale_amount_paid
--   prix location      = total_price − sale_total
--
-- SANS PART INDIQUÉE (ancienne application, encaissement déjà en file hors
-- ligne), la vente se paie d'abord : l'article part pour de bon.
--
-- Les fonctions gagnent un dernier paramètre FACULTATIF. Il faut les recréer
-- (`drop` puis `create`) : un `create or replace` avec un paramètre de plus
-- ferait une seconde fonction, et PostgREST ne saurait plus laquelle appeler.
-- =============================================================================

-- --- 1. Les deux colonnes ------------------------------------------------------
alter table public.orders
  add column sale_total numeric(12, 2) not null default 0,
  add column sale_amount_paid numeric(12, 2) not null default 0;

comment on column public.orders.sale_total is
  'Part de la vente dans le prix : somme des lignes `vente`. Tenu par le trigger orders_recompute_totals.';
comment on column public.orders.sale_amount_paid is
  'Part de la vente dans amount_paid (le versement TOTAL). Location = la différence. '
  'Gardée cohérente par le trigger orders_sale_paid_trg.';

-- Les commandes existantes : la vente d'abord. Triggers coupés le temps de la
-- reprise — ni `version` (modifications hors ligne en attente) ni `updated_at`
-- ne doivent bouger pour un calcul.
alter table public.orders disable trigger user;

update public.orders o
set sale_total = s.total,
    sale_amount_paid = case
      when o.has_rental then least(o.amount_paid, s.total)
      else o.amount_paid
    end
from (
  select order_id, sum(unit_price) as total
  from public.order_lines
  where line_kind = 'vente'
  group by order_id
) s
where s.order_id = o.id;

alter table public.orders enable trigger user;

-- --- 2. La part de la vente reste toujours possible ------------------------------
-- Un trigger qui RAMÈNE dans les bornes, pas une contrainte qui refuse :
-- l'ancienne application, qui ignore cette colonne, doit pouvoir corriger un
-- versement à la baisse.
create or replace function private.orders_keep_sale_paid()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.sale_amount_paid := case
    when not new.has_rental then new.amount_paid
    when new.sale_total <= 0 then 0
    else greatest(least(coalesce(new.sale_amount_paid, 0), new.amount_paid), 0)
  end;
  return new;
end;
$$;

revoke all on function private.orders_keep_sale_paid() from public, anon, authenticated;

create trigger orders_sale_paid_trg
  before insert or update on public.orders
  for each row execute function private.orders_keep_sale_paid();

-- --- 3. Le prix de la vente suit les lignes --------------------------------------
create or replace function public.orders_recompute_totals()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order_id bigint := coalesce(new.order_id, old.order_id);
  v_subtotal numeric(12, 2);
  v_sale_total numeric(12, 2);
  v_has_rental boolean;
begin
  select coalesce(sum(unit_price), 0),
         coalesce(sum(unit_price) filter (where line_kind = 'vente'), 0),
         -- Une commande vide reste « location » : c'est le cas normal.
         coalesce(bool_or(line_kind = 'location'), true)
    into v_subtotal, v_sale_total, v_has_rental
  from public.order_lines
  where order_id = v_order_id;

  update public.orders
  set subtotal = v_subtotal,
      total_price = greatest(v_subtotal - discount, 0),
      sale_total = v_sale_total,
      has_rental = v_has_rental
  where id = v_order_id
    and (subtotal is distinct from v_subtotal
         or total_price is distinct from greatest(v_subtotal - discount, 0)
         or sale_total is distinct from v_sale_total
         or has_rental is distinct from v_has_rental);

  return null;
end;
$$;

-- --- 4. La répartition, une fois les lignes écrites ------------------------------
-- `p_sale_amount_paid` nul = part non indiquée : la vente d'abord. Les bornes,
-- elles, sont l'affaire du trigger.
create or replace function private.set_sale_paid(p_order_id bigint, p_sale_amount_paid numeric)
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.orders
  set sale_amount_paid = coalesce(p_sale_amount_paid, least(amount_paid, sale_total))
  where id = p_order_id
    and sale_total > 0
    and has_rental
    and sale_amount_paid is distinct from
        coalesce(p_sale_amount_paid, least(amount_paid, sale_total));
$$;

revoke all on function private.set_sale_paid(bigint, numeric) from public, anon;
grant execute on function private.set_sale_paid(bigint, numeric) to authenticated;

-- --- 5. create_order -------------------------------------------------------------
drop function public.create_order_once(uuid, text, text, date, date, date, numeric, numeric, numeric, text, jsonb);
drop function public.create_order(text, text, date, date, date, numeric, numeric, numeric, text, jsonb);

create function public.create_order(
  p_customer_name text,
  p_customer_phone text,
  p_event_date date,
  p_pickup_date date default null,
  p_return_due_date date default null,
  p_discount numeric default 0,
  p_amount_paid numeric default 0,
  p_caution_amount numeric default 0,
  p_notes text default null,
  p_lines jsonb default '[]'::jsonb,
  p_sale_amount_paid numeric default null
)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_order_id bigint;
begin
  if p_customer_name is null or btrim(p_customer_name) = '' then
    raise exception 'customer_name_required' using errcode = '22023';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'lines_required' using errcode = '22023';
  end if;

  -- `pickup_date` / `return_due_date` peuvent rester NULL : le trigger
  -- `orders_default_window` les déduit de la date de l'événement (J-1 / J+1).
  insert into public.orders (
    customer_name, customer_phone, event_date, pickup_date, return_due_date,
    discount, amount_paid, caution_amount, notes, created_by
  ) values (
    btrim(p_customer_name),
    nullif(btrim(coalesce(p_customer_phone, '')), ''),
    p_event_date,
    p_pickup_date,
    p_return_due_date,
    coalesce(p_discount, 0),
    coalesce(p_amount_paid, 0),
    coalesce(p_caution_amount, 0),
    nullif(btrim(coalesce(p_notes, '')), ''),
    -- Jamais reçu du client : c'est la traçabilité de qui a saisi quoi.
    (select auth.uid())
  )
  returning id into v_order_id;

  perform private.insert_order_lines(v_order_id, p_lines);
  perform private.set_sale_paid(v_order_id, p_sale_amount_paid);
  return v_order_id;
end;
$$;

comment on function public.create_order is
'Crée une commande et toutes ses lignes en UNE transaction. Si une pièce est déjà réservée sur ces dates, lève 23P01 « unit_unavailable:<ref> » et rien n''est écrit. `p_lines` : tableau d''objets {unitId, unitPrice, note} (pièce du stock), {kind:"named", name, size, unitPrice, note} (vêtement nommé hors stock) ou {source, label, cost, unitPrice, note} (pièce externe). `p_amount_paid` est le versement total, `p_sale_amount_paid` la part de la vente (nul : la vente d''abord).';

revoke all on function public.create_order(text, text, date, date, date, numeric, numeric, numeric, text, jsonb, numeric) from public, anon;
grant execute on function public.create_order(text, text, date, date, date, numeric, numeric, numeric, text, jsonb, numeric) to authenticated;

create function public.create_order_once(
  p_client_op_id    uuid,
  p_customer_name   text,
  p_customer_phone  text,
  p_event_date      date,
  p_pickup_date     date default null,
  p_return_due_date date default null,
  p_discount        numeric default 0,
  p_amount_paid     numeric default 0,
  p_caution_amount  numeric default 0,
  p_notes           text default null,
  p_lines           jsonb default '[]'::jsonb,
  p_sale_amount_paid numeric default null
)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_order_id bigint;
begin
  if p_client_op_id is null then
    raise exception 'client_op_id_required' using errcode = '22023';
  end if;

  -- Déjà reçue : on rend la commande existante, sans rien recréer.
  select o.id into v_order_id from public.orders o where o.client_op_id = p_client_op_id;
  if found then
    return v_order_id;
  end if;

  v_order_id := public.create_order(
    p_customer_name, p_customer_phone, p_event_date, p_pickup_date, p_return_due_date,
    p_discount, p_amount_paid, p_caution_amount, p_notes, p_lines, p_sale_amount_paid
  );

  -- Deux renvois simultanés : le second bute ici sur l'index unique (23505)
  -- et TOUTE sa transaction s'annule — sa commande en double avec.
  update public.orders set client_op_id = p_client_op_id where id = v_order_id;

  return v_order_id;
end;
$$;

comment on function public.create_order_once is
  'create_order() pour une commande saisie hors ligne : le même p_client_op_id ne crée qu''une commande.';

revoke all on function public.create_order_once(uuid, text, text, date, date, date, numeric, numeric, numeric, text, jsonb, numeric) from public, anon;
grant execute on function public.create_order_once(uuid, text, text, date, date, date, numeric, numeric, numeric, text, jsonb, numeric) to authenticated;

-- --- 6. update_order -------------------------------------------------------------
drop function public.update_order_checked(bigint, bigint, text, text, date, date, date, numeric, numeric, text, boolean, boolean, jsonb);
drop function public.update_order(bigint, text, text, date, date, date, numeric, numeric, text, boolean, boolean, jsonb);

create function public.update_order(
  p_order_id bigint,
  p_customer_name text,
  p_customer_phone text,
  p_event_date date,
  p_pickup_date date,
  p_return_due_date date,
  p_amount_paid numeric default 0,
  p_caution_amount numeric default 0,
  p_notes text default null,
  p_picked_up boolean default false,
  p_returned boolean default false,
  p_lines jsonb default '[]'::jsonb,
  p_sale_amount_paid numeric default null
)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_status text;
begin
  if p_customer_name is null or btrim(p_customer_name) = '' then
    raise exception 'customer_name_required' using errcode = '22023';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'lines_required' using errcode = '22023';
  end if;

  -- a. Verrou : deux téléphones qui modifient la même commande en même temps
  --    passent l'un après l'autre, jamais entremêlés.
  select status into v_status from public.orders where id = p_order_id for update;
  if not found then
    -- Inexistante, OU invisible pour l'appelant (RLS) : même réponse.
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  -- Une commande annulée a rendu ses pièces : la modifier les rebloquerait en
  -- silence. On la rétablit d'abord, depuis la fiche.
  if v_status = 'annulee' then
    raise exception 'order_cancelled' using errcode = '22023';
  end if;

  -- b. Les anciennes lignes partent AVANT le changement de dates.
  delete from public.order_lines where order_id = p_order_id;

  -- c. La commande. `discount` repart à 0 : le formulaire saisit un PRIX DE
  --    TENUE, porté par les lignes — une remise restante le fausserait.
  --    Le statut n'est jamais écrit ici : `orders_before_update` le déduit des
  --    deux cases.
  update public.orders set
    customer_name = btrim(p_customer_name),
    customer_phone = nullif(btrim(coalesce(p_customer_phone, '')), ''),
    event_date = p_event_date,
    pickup_date = coalesce(p_pickup_date, pickup_date),
    return_due_date = coalesce(p_return_due_date, return_due_date),
    discount = 0,
    amount_paid = coalesce(p_amount_paid, 0),
    caution_amount = coalesce(p_caution_amount, 0),
    notes = nullif(btrim(coalesce(p_notes, '')), ''),
    -- Une tenue ne revient pas sans être partie.
    picked_up = coalesce(p_picked_up, false) or coalesce(p_returned, false),
    returned = coalesce(p_returned, false)
  where id = p_order_id;

  -- d. Les nouvelles lignes, revérifiées une à une par la contrainte EXCLUDE.
  perform private.insert_order_lines(p_order_id, p_lines);

  -- e. La part de la vente, maintenant que son prix est connu.
  perform private.set_sale_paid(p_order_id, p_sale_amount_paid);
  return p_order_id;
end;
$$;

comment on function public.update_order is
'Modifie une commande et REMPLACE toutes ses lignes en UNE transaction (même format de `p_lines` et même `p_sale_amount_paid` que create_order). Pièce déjà prise : 23P01 « unit_unavailable:<ref> », et rien n''est modifié. Commande annulée : order_cancelled.';

revoke all on function public.update_order(bigint, text, text, date, date, date, numeric, numeric, text, boolean, boolean, jsonb, numeric) from public, anon;
grant execute on function public.update_order(bigint, text, text, date, date, date, numeric, numeric, text, boolean, boolean, jsonb, numeric) to authenticated;

create function public.update_order_checked(
  p_expected_version bigint,
  p_order_id        bigint,
  p_customer_name   text,
  p_customer_phone  text,
  p_event_date      date,
  p_pickup_date     date,
  p_return_due_date date,
  p_amount_paid     numeric default 0,
  p_caution_amount  numeric default 0,
  p_notes           text default null,
  p_picked_up       boolean default false,
  p_returned        boolean default false,
  p_lines           jsonb default '[]'::jsonb,
  p_sale_amount_paid numeric default null
)
returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_current bigint;
begin
  -- Verrou d'abord : personne ne modifie la commande entre la comparaison et
  -- l'écriture.
  select o.version into v_current from public.orders o where o.id = p_order_id for update;
  if not found then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  if p_expected_version is null or v_current is distinct from p_expected_version then
    raise exception 'order_changed' using errcode = 'P0005';
  end if;

  return public.update_order(
    p_order_id, p_customer_name, p_customer_phone, p_event_date, p_pickup_date,
    p_return_due_date, p_amount_paid, p_caution_amount, p_notes, p_picked_up,
    p_returned, p_lines, p_sale_amount_paid
  );
end;
$$;

comment on function public.update_order_checked is
  'update_order() pour une modification faite hors ligne : refusée (order_changed, P0005) si la commande a changé depuis p_expected_version.';

revoke all on function public.update_order_checked(bigint, bigint, text, text, date, date, date, numeric, numeric, text, boolean, boolean, jsonb, numeric) from public, anon;
grant execute on function public.update_order_checked(bigint, bigint, text, text, date, date, date, numeric, numeric, text, boolean, boolean, jsonb, numeric) to authenticated;

-- --- 7. add_order_payment ----------------------------------------------------------
drop function public.add_order_payment(bigint, numeric, uuid);

create function public.add_order_payment(
  p_order_id     bigint,
  p_amount       numeric,
  p_client_op_id uuid default null,
  p_sale_amount  numeric default null
)
returns numeric
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_order   record;
  v_sale    numeric := 0;
  v_balance numeric;
begin
  if p_amount is null or p_amount = 0 then
    raise exception 'payment_zero' using errcode = '22023';
  end if;

  -- Verrou : la part de la vente se calcule sur ce qui est DÉJÀ versé. Deux
  -- encaissements simultanés passent l'un après l'autre et s'additionnent.
  select o.status, o.amount_paid, o.balance, o.has_rental, o.sale_total, o.sale_amount_paid
    into v_order
  from public.orders o
  where o.id = p_order_id
  for update;

  if not found then
    raise exception 'payment_order_not_found' using errcode = 'P0002';
  end if;

  -- Renvoi d'un geste déjà enregistré : on rend le reste dû, sans rien ajouter.
  -- L'index unique du journal (23505) reste le dernier garde-fou.
  if p_client_op_id is not null and private.payment_op_done(p_client_op_id) then
    return v_order.balance;
  end if;

  if v_order.status = 'annulee' then
    raise exception 'payment_on_cancelled' using errcode = '22023';
  end if;

  if v_order.amount_paid + p_amount < 0 then
    raise exception 'payment_too_large' using errcode = '22023';
  end if;

  -- Commande mixte : quelle part pour la vente ? Ailleurs, le trigger décide.
  if v_order.has_rental and v_order.sale_total > 0 then
    if p_sale_amount is not null then
      -- La part va dans le même sens que le tout, et ne le dépasse pas.
      if p_sale_amount * sign(p_amount) < 0 or abs(p_sale_amount) > abs(p_amount) then
        raise exception 'payment_split_invalid' using errcode = '22023';
      end if;
      v_sale := p_sale_amount;
    elsif p_amount > 0 then
      -- Part non indiquée : la vente d'abord.
      v_sale := least(p_amount, greatest(v_order.sale_total - v_order.sale_amount_paid, 0));
    else
      -- Une correction reprend d'abord sur la location, l'inverse exact.
      v_sale := least(p_amount + (v_order.amount_paid - v_order.sale_amount_paid), 0);
    end if;

    -- On ne retire d'une part que ce qui y a été versé.
    if v_order.sale_amount_paid + v_sale < 0
       or (v_order.amount_paid - v_order.sale_amount_paid) + (p_amount - v_sale) < 0
    then
      raise exception 'payment_too_large' using errcode = '22023';
    end if;
  end if;

  perform set_config('daydream.payment_kind', 'reste', true);
  perform set_config('daydream.payment_op', coalesce(p_client_op_id::text, ''), true);

  update public.orders
     set amount_paid = amount_paid + p_amount,
         sale_amount_paid = sale_amount_paid + v_sale
   where id = p_order_id
  returning balance into v_balance;

  return v_balance;
end;
$$;

comment on function public.add_order_payment is
  'Ajoute un versement (POSITIF) ou corrige une saisie (NÉGATIF) et rend le nouveau reste dû. '
  'Avec p_client_op_id, un renvoi du même geste (file hors ligne) n''ajoute rien. '
  'p_sale_amount : la part de la vente dans p_amount (nul : la vente d''abord).';

revoke all on function public.add_order_payment(bigint, numeric, uuid, numeric) from public, anon;
grant execute on function public.add_order_payment(bigint, numeric, uuid, numeric) to authenticated;
