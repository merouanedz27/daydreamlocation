-- =============================================================================
-- Versement location / versement vente : la répartition ne perd jamais un dinar.
--
--   node scripts/run-sql.mjs supabase/tests/versement_vente.sql
--
-- Chaque état se lit « total / vente / reste » : amount_paid, sale_amount_paid,
-- balance. Le script se termine par rollback.
-- =============================================================================

begin;

create temp table test_results (
  n int, step text, attendu text, obtenu text, ok boolean
) on commit drop;

create function pg_temp.etat(p_id bigint) returns text language sql as $$
  select trim_scale(amount_paid) || ' / ' || trim_scale(sale_amount_paid) || ' / ' || trim_scale(balance)
  from public.orders where id = p_id;
$$;
create function pg_temp.verifie(p_n int, p_step text, p_attendu text, p_obtenu text)
returns void language sql as $$
  insert into test_results values (p_n, p_step, p_attendu, p_obtenu, p_attendu is not distinct from p_obtenu);
$$;

do $$
declare
  v_shoe   bigint;
  v_jacket bigint;
  v_pair   bigint[];
  v_veste  bigint[];
  v_mixte  jsonb[];
  v_loc    jsonb;
  v_vente  jsonb;
  v_id     bigint;
  v_id2    bigint;
  v_op     uuid := gen_random_uuid();
  v_ver    bigint;
  v_msg    text;
begin
  insert into public.article_models (ref_code, name_fr, category_id, base_price, purpose)
  values ('ZZW-Shoe', 'Chaussure', (select id from public.categories where slug = 'chaussures'), 9000, 'vente')
  returning id into v_shoe;
  insert into public.article_models (ref_code, name_fr, category_id, base_price)
  values ('ZZW-Veste', 'Veste', (select id from public.categories where slug = 'veste'), 10000)
  returning id into v_jacket;
  for i in 1..5 loop
    insert into public.article_units (model_id, ref_code, size)
    values (v_shoe, 'ZZW-Shoe-0' || i, '42') returning id into v_id;
    v_pair := v_pair || v_id;
    insert into public.article_units (model_id, ref_code, size)
    values (v_jacket, 'ZZW-Veste-0' || i, '50') returning id into v_id;
    v_veste := v_veste || v_id;
    v_mixte := v_mixte || jsonb_build_array(
      jsonb_build_object('unitId', v_veste[i], 'unitPrice', 10000),
      jsonb_build_object('unitId', v_pair[i], 'unitPrice', 9000));
  end loop;

  -- --- Création ---------------------------------------------------------------
  v_id := public.create_order('ZZW 1', null, '2031-06-10', p_amount_paid := 7000,
    p_lines := v_mixte[1], p_sale_amount_paid := 2000);
  perform pg_temp.verifie(1, 'Mixte : 5000 location + 2000 vente', '7000 / 2000 / 12000', pg_temp.etat(v_id));
  perform pg_temp.verifie(2, 'Prix de la vente tenu par les lignes', '9000',
    (select trim_scale(sale_total)::text from public.orders where id = v_id));

  v_id2 := public.create_order('ZZW 2', null, '2031-06-10', p_amount_paid := 12000, p_lines := v_mixte[2]);
  perform pg_temp.verifie(3, 'Sans part indiquée : la vente d''abord', '12000 / 9000 / 7000', pg_temp.etat(v_id2));

  v_loc := jsonb_build_array(jsonb_build_object('unitId', v_veste[3], 'unitPrice', 10000));
  v_vente := jsonb_build_array(jsonb_build_object('unitId', v_pair[3], 'unitPrice', 9000));
  v_id2 := public.create_order('ZZW 3', null, '2031-06-10', p_amount_paid := 4000,
    p_lines := v_loc, p_sale_amount_paid := 4000);
  perform pg_temp.verifie(4, 'Location seule : rien pour la vente', '4000 / 0 / 6000', pg_temp.etat(v_id2));
  v_id2 := public.create_order('ZZW 4', null, '2031-06-10', p_amount_paid := 4000, p_lines := v_vente);
  perform pg_temp.verifie(5, 'Vente seule : tout pour la vente', '4000 / 4000 / 5000', pg_temp.etat(v_id2));
  perform public.add_order_payment(v_id2, 5000);
  perform pg_temp.verifie(6, 'Vente seule : encaisser suit', '9000 / 9000 / 0', pg_temp.etat(v_id2));

  -- --- Encaissement -------------------------------------------------------------
  perform public.add_order_payment(v_id, 3000, null, 1000);
  perform pg_temp.verifie(7, 'Encaisser 2000 location + 1000 vente', '10000 / 3000 / 9000', pg_temp.etat(v_id));

  perform public.add_order_payment(v_id, 500, v_op, 500);
  perform public.add_order_payment(v_id, 500, v_op, 500);
  perform pg_temp.verifie(8, 'Renvoi du même geste : compté une fois', '10500 / 3500 / 8500', pg_temp.etat(v_id));
  perform pg_temp.verifie(9, 'Un encaissement mixte = un seul mouvement', '3',
    (select count(*)::text from public.order_payments where order_id = v_id));

  perform public.add_order_payment(v_id, 6000);
  perform pg_temp.verifie(10, 'Sans part (ancienne app) : la vente d''abord', '16500 / 9000 / 2500', pg_temp.etat(v_id));

  -- --- Correction ---------------------------------------------------------------
  perform public.add_order_payment(v_id, -1500, null, -1000);
  perform pg_temp.verifie(11, 'Corriger les deux parts', '15000 / 8000 / 4000', pg_temp.etat(v_id));
  perform public.add_order_payment(v_id, -8000);
  perform pg_temp.verifie(12, 'Corriger sans part : la location d''abord', '7000 / 7000 / 12000', pg_temp.etat(v_id));

  v_msg := 'acceptée';
  begin perform public.add_order_payment(v_id, -100, null, 0);
  exception when others then v_msg := sqlerrm; end;
  perform pg_temp.verifie(13, 'Retirer plus que versé sur la location : refusé', 'payment_too_large', v_msg);

  v_msg := 'acceptée';
  begin perform public.add_order_payment(v_id, 1000, null, 1500);
  exception when others then v_msg := sqlerrm; end;
  perform pg_temp.verifie(14, 'Part plus grande que le tout : refusée', 'payment_split_invalid', v_msg);
  v_msg := 'acceptée';
  begin perform public.add_order_payment(v_id, 1000, null, -500);
  exception when others then v_msg := sqlerrm; end;
  perform pg_temp.verifie(15, 'Part en sens inverse : refusée', 'payment_split_invalid', v_msg);
  perform pg_temp.verifie(16, 'Les refus n''ont rien changé', '7000 / 7000 / 12000', pg_temp.etat(v_id));

  -- L'ancienne application écrit `amount_paid` sans connaître la part.
  update public.orders set amount_paid = 3000 where id = v_id;
  perform pg_temp.verifie(17, 'Total abaissé seul : la part suit', '3000 / 3000 / 16000', pg_temp.etat(v_id));

  -- --- Modification ---------------------------------------------------------------
  select version into v_ver from public.orders where id = v_id;
  perform public.update_order_checked(v_ver, v_id, 'ZZW 1', null, '2031-06-10', '2031-06-09', '2031-06-11',
    p_amount_paid := 8000, p_lines := v_mixte[1], p_sale_amount_paid := 1000);
  perform pg_temp.verifie(18, 'Modifier la répartition', '8000 / 1000 / 11000', pg_temp.etat(v_id));

  perform public.update_order(v_id, 'ZZW 1', null, '2031-06-10', '2031-06-09', '2031-06-11',
    p_amount_paid := 8000,
    p_lines := jsonb_build_array(jsonb_build_object('unitId', v_veste[1], 'unitPrice', 10000)),
    p_sale_amount_paid := 1000);
  perform pg_temp.verifie(19, 'Vente retirée : tout revient à la location', '8000 / 0 / 2000', pg_temp.etat(v_id));

  -- --- Commande hors ligne --------------------------------------------------------
  v_op := gen_random_uuid();
  v_id := public.create_order_once(v_op, 'ZZW 5', null, '2031-06-10', p_amount_paid := 6000,
    p_lines := v_mixte[5], p_sale_amount_paid := 1000);
  v_id2 := public.create_order_once(v_op, 'ZZW 5', null, '2031-06-10', p_amount_paid := 6000,
    p_lines := v_mixte[5], p_sale_amount_paid := 1000);
  perform pg_temp.verifie(20, 'Renvoi hors ligne : une commande, sa répartition', 'true 6000 / 1000 / 13000',
    (v_id = v_id2)::text || ' ' || pg_temp.etat(v_id));
end $$;

select
  case when ok then 'OK  ' else 'ECHEC' end as resultat,
  n, step, attendu, obtenu
from test_results
order by n;

select
  count(*) filter (where ok) || '/' || count(*) || ' tests reussis' as bilan,
  case when count(*) filter (where not ok) = 0
       then 'TOUT PASSE' else 'DES TESTS ECHOUENT' end as verdict
from test_results;

rollback;
