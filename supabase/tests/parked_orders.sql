-- =============================================================================
-- CLIENTS EN ATTENTE PARTAGÉS : toute l'équipe les voit, un seul les reprend.
--
--   node scripts/run-sql.mjs supabase/tests/parked_orders.sql
--
-- Un membre met un client en attente ; un collègue le voit, avec le nom de
-- l'auteur (posé par la base, pas par le téléphone) ; deux reprises du même
-- client : une seule rend une ligne ; le tailleur ne voit rien et ne peut rien
-- écrire. Se termine par un rollback.
-- =============================================================================

begin;

create temp table test_results (
  step text, attendu text, obtenu text, ok boolean
) on commit drop;
grant all on test_results to authenticated;

do $$
declare
  v_staff uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_tailor uuid := gen_random_uuid();
  v_id uuid := gen_random_uuid();
  v_count int;
  v_name text;
  v_author uuid;
  v_first int;
  v_second int;
  v_failed boolean := false;
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    confirmation_token, recovery_token, email_change,
    email_change_token_new, email_change_token_current,
    reauthentication_token, phone_change, phone_change_token,
    created_at, updated_at)
  select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated',
     u.email, 'x', now(), '{}'::jsonb, '{}'::jsonb,
     '', '', '', '', '', '', '', '', now(), now()
  from (values (v_staff, 'parktest-staff@daydream.test'),
               (v_other, 'parktest-other@daydream.test'),
               (v_tailor, 'parktest-tailor@daydream.test')) as u(id, email);

  update public.profiles set role = 'staff', is_active = true, full_name = 'Amine' where id = v_staff;
  update public.profiles set role = 'staff', is_active = true, full_name = 'Karim' where id = v_other;
  update public.profiles set role = 'tailleur', is_active = true, full_name = 'Tailleur' where id = v_tailor;

  perform set_config('role', 'authenticated', true);

  -- 1. Amine met un client en attente — en prétendant être Karim.
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_staff::text, 'role', 'authenticated')::text, true);
  insert into public.parked_orders (id, draft, customer_name, parked_by, parked_by_name)
  values (v_id, '{"customerName":"Yacine"}'::jsonb, 'Yacine', v_other, 'Karim');

  -- 2. Le tailleur : rien à lire, rien à écrire.
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_tailor::text, 'role', 'authenticated')::text, true);
  select count(*) into v_count from public.parked_orders where id = v_id;
  insert into test_results values ('le tailleur ne voit pas la file', '0', v_count::text, v_count = 0);
  begin
    insert into public.parked_orders (id, draft, customer_name)
    values (gen_random_uuid(), '{"customerName":"X"}'::jsonb, 'X');
  exception when others then
    v_failed := true;
  end;
  insert into test_results values ('le tailleur ne peut rien mettre en attente', 'erreur',
    case when v_failed then 'erreur' else 'accepté' end, v_failed);
  delete from public.parked_orders where id = v_id;

  -- 3. Karim, sur un autre téléphone, voit le client d'Amine.
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_other::text, 'role', 'authenticated')::text, true);
  select parked_by_name, parked_by into v_name, v_author from public.parked_orders where id = v_id;
  insert into test_results values ('un collègue voit le client (tailleur sans effet)', 'Amine',
    coalesce(v_name, '∅'), v_name = 'Amine');
  insert into test_results values ('l''auteur vient de la session, pas du téléphone', v_staff::text,
    coalesce(v_author::text, '∅'), v_author = v_staff);

  -- 4. Deux reprises du même client : une seule le récupère.
  with d as (delete from public.parked_orders where id = v_id returning draft)
  select count(*) into v_first from d;
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_staff::text, 'role', 'authenticated')::text, true);
  with d as (delete from public.parked_orders where id = v_id returning draft)
  select count(*) into v_second from d;
  insert into test_results values ('reprise : un seul téléphone gagne', '1 puis 0',
    v_first || ' puis ' || v_second, v_first = 1 and v_second = 0);

  perform set_config('role', 'postgres', true);
end $$;

select step, attendu, obtenu, case when ok then 'OK' else 'ÉCHEC' end as resultat
from test_results;

do $$
begin
  if exists (select 1 from test_results where not ok) then
    raise exception 'Au moins un test a échoué.';
  end if;
end $$;

rollback;
