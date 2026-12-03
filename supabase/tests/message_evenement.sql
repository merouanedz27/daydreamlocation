-- =============================================================================
-- MESSAGE D'ÉVÉNEMENT.
--
--   node scripts/run-sql.mjs supabase/tests/message_evenement.sql
--
-- Accès, dédoublonnage, désinscription, plafond, reprise et sens des statuts.
-- Se termine par un rollback.
-- =============================================================================

begin;

create temp table test_results (
  step text, attendu text, obtenu text, ok boolean
) on commit drop;

do $$
declare
  v_owner uuid := gen_random_uuid();
  v_staff uuid := gen_random_uuid();
  v_tail uuid := gen_random_uuid();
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
  from (values (v_owner, 'evttest-owner@daydream.test'),
               (v_staff, 'evttest-staff@daydream.test'),
               (v_tail, 'evttest-tail@daydream.test')) as u(id, email);

  update public.profiles set role = 'owner', is_active = true, full_name = 'EVT owner' where id = v_owner;
  update public.profiles set role = 'staff', is_active = true, full_name = 'EVT staff' where id = v_staff;
  update public.profiles set role = 'tailleur', is_active = true, full_name = 'EVT tailleur' where id = v_tail;

  create temp table test_ids (owner_id uuid, staff_id uuid, tail_id uuid) on commit drop;
  insert into test_ids values (v_owner, v_staff, v_tail);
end $$;

-- Rend une valeur texte lue sous l'identité d'un utilisateur ('REFUS' sur erreur).
create or replace function pg_temp.text_as(p_user uuid, p_sql text)
returns text
language plpgsql
as $$
declare
  v text;
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user::text, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  execute p_sql into v;
  perform set_config('role', 'postgres', true);
  return v;
exception when others then
  perform set_config('role', 'postgres', true);
  return 'REFUS';
end $$;

create or replace function pg_temp.chk(p_step text, p_want text, p_got text)
returns void language sql as $$
  insert into test_results
  values (p_step, p_want, coalesce(p_got, 'NULL'), p_want is not distinct from p_got);
$$;

do $$
declare
  o uuid; s uuid; w uuid;
  c uuid := gen_random_uuid();
  c2 uuid := gen_random_uuid();
  m uuid; m2 uuid; i integer; n integer;
  sel text;
begin
  select owner_id, staff_id, tail_id into o, s, w from test_ids;

  for i in 1..4 loop
    perform pg_temp.text_as(o, format(
      'select public.create_order(%L, %L, (current_date + %s)::date, null, null, 0, 0, 0, null, %L::jsonb)::text',
      (array['EVT Vieux', 'EVT Milieu', 'EVT Ali', 'EVT Zed'])[i],
      (array['0799000001', '+213 799 00 00 01', '00213-799-000-001', '0799000002'])[i],
      20 + i, '[{"kind":"named","name":"Veste EVT","unitPrice":0}]'));
  end loop;
  -- created_at = now() de la transaction : on force l'ordre.
  update public.orders set created_at = now() + interval '1 minute' where customer_name = 'EVT Ali';

  sel := 'select %s from jsonb_array_elements(public.event_recipients()->''recipients'') x where x->>''phone'' = ''0799000001''';
  perform pg_temp.chk('01. trois ecritures, un client', '1', pg_temp.text_as(o, format(sel, 'count(*)::text')));
  perform pg_temp.chk('02. dernier nom', 'EVT Ali', pg_temp.text_as(o, format(sel, 'x->>''name''')));
  perform pg_temp.chk('03. employe refuse', 'REFUS', pg_temp.text_as(s, format(sel, 'count(*)::text')));
  perform pg_temp.chk('04. tailleur refuse', 'REFUS', pg_temp.text_as(w, format(sel, 'count(*)::text')));

  perform pg_temp.text_as(o, 'select public.set_message_opt_out(''0799000002'', true)::text');
  perform pg_temp.chk('05. desinscrit seul : refus', 'REFUS', pg_temp.text_as(o, format(
    'select public.start_event_campaign(%L, ''T'', ''B'', array[''0799000002''])::text', c2)));
  select count(*) into n from public.event_campaigns where id = c2;
  perform pg_temp.chk('06. rien cree', '0', n::text);
  perform pg_temp.text_as(o, 'select public.set_message_opt_out(''0799000002'', false)::text');

  sel := format('select public.start_event_campaign(%L, ''Offre'', ''Bonjour {nom}'', array[''0799000001'',''0799000002'',''0700000000''])::text', c);
  perform pg_temp.chk('07. employe ne demarre pas', 'REFUS', pg_temp.text_as(s, sel));
  perform pg_temp.text_as(o, sel);
  perform pg_temp.text_as(o, sel);
  select count(*) into n from public.event_campaign_recipients where campaign_id = c;
  perform pg_temp.chk('08. double toucher, inconnu ignore', '2', n::text);
  perform pg_temp.chk('09. texte personnalise', 'Bonjour EVT Ali',
    (select body from public.event_campaign_recipients where campaign_id = c and phone = '0799000001'));
  perform pg_temp.chk('10. employe ne lit pas', '0',
    pg_temp.text_as(s, 'select count(*)::text from public.event_campaign_recipients'));
  perform pg_temp.text_as(o, format('update public.event_campaigns set body = ''x'' where id = %L', c));
  perform pg_temp.chk('11. ecriture directe sans effet', 'Bonjour {nom}',
    (select body from public.event_campaigns where id = c));
  perform pg_temp.chk('12. webhook interdit au proprietaire', 'REFUS',
    pg_temp.text_as(o, format('select public.apply_message_event(%L, ''sent'')::text', c)));

  update public.event_campaign_recipients set claimed_at = null where campaign_id <> c;
  sel := format('select count(*)::text from public.claim_event_batch(%L, 50, 1)', c);
  perform pg_temp.chk('13. plafond du jour', '1', pg_temp.text_as(o, sel));
  perform pg_temp.chk('14. plafond atteint', '0', pg_temp.text_as(o, sel));

  sel := format('select count(*)::text from public.claim_event_batch(%L, 50, 100)', c);
  insert into public.message_opt_outs (phone) values ('0799000001'), ('0799000002');
  perform pg_temp.chk('15. desinscrit apres coup', '0', pg_temp.text_as(o, sel));
  select count(*) into n from public.event_campaign_recipients where campaign_id = c and status = 'cancelled';
  perform pg_temp.chk('16. annule', '1', n::text);
  delete from public.message_opt_outs where phone in ('0799000001', '0799000002');

  select message_id into m from public.event_campaign_recipients where campaign_id = c and status = 'sending';
  update public.event_campaign_recipients set claimed_at = now() - interval '6 minutes' where message_id = m;
  perform pg_temp.chk('17. lot interrompu repris', '1', pg_temp.text_as(o, sel));
  select count(*) into n from public.event_campaign_recipients where message_id = m and status = 'sending';
  perform pg_temp.chk('18. meme identifiant', '1', n::text);

  -- Pause : un lot interrompu ne repart pas non plus.
  update public.event_campaign_recipients set claimed_at = now() - interval '6 minutes' where message_id = m;
  perform pg_temp.text_as(o, format('select public.set_event_campaign_paused(%L, true)::text', c));
  perform pg_temp.chk('19. pause : rien ne part', '0', pg_temp.text_as(o, sel));
  perform pg_temp.text_as(o, format('select public.set_event_campaign_paused(%L, false)::text', c));

  perform pg_temp.text_as(o, format('select public.record_event_sends(%L, %L::jsonb)::text', c,
    jsonb_build_array(jsonb_build_object('message_id', m, 'status', 'queued'))));
  perform pg_temp.chk('20. termine', 'done', (select status from public.event_campaigns where id = c));

  perform public.apply_message_event(m, 'failed', 'reseau');
  perform public.apply_message_event(m, 'sent');
  perform pg_temp.chk('21. echec ne recule pas', 'failed',
    (select status from public.event_campaign_recipients where message_id = m));
  perform pg_temp.text_as(o, format('select public.retry_event_failures(%L)::text', c));
  select message_id into m2 from public.event_campaign_recipients where campaign_id = c and status = 'pending';
  perform pg_temp.chk('22. renvoi : nouvel identifiant', 'true', (m2 <> m)::text);
  perform public.apply_message_event(m, 'delivered');
  perform pg_temp.chk('23. ancien identifiant sans effet', 'pending',
    (select status from public.event_campaign_recipients where message_id = m2));
  perform public.apply_message_event(m2, 'delivered');
  perform public.apply_message_event(m2, 'sent');
  perform public.apply_message_event(m2, 'failed', 'tard');
  perform pg_temp.chk('24. remis gagne', 'delivered',
    (select status from public.event_campaign_recipients where message_id = m2));

  -- Suppression : masquée, l'envoi s'arrête, le plafond du jour reste compté.
  update public.event_campaigns set status = 'sending' where id = c;
  update public.event_campaign_recipients set status = 'pending', claimed_at = null
  where campaign_id = c and message_id <> m2;
  sel := format('select public.delete_event_campaigns(array[%L]::uuid[])::text', c);
  perform pg_temp.chk('25. employe ne supprime pas', 'REFUS', pg_temp.text_as(s, sel));
  perform pg_temp.chk('26. proprietaire supprime', '1', pg_temp.text_as(o, sel));
  perform pg_temp.chk('27. invisible', '0', pg_temp.text_as(o, format(
    'select count(*)::text from public.event_campaigns where id = %L', c)));
  select count(*) into n from public.event_campaign_recipients where campaign_id = c and status = 'pending';
  perform pg_temp.chk('28. le reste est annule', '0', n::text);
  select count(*) into n from public.event_campaign_recipients where campaign_id = c and claimed_at is not null;
  perform pg_temp.chk('29. plafond du jour conserve', '1', n::text);
  update public.event_campaign_recipients set status = 'failed' where message_id = m2;
  perform pg_temp.chk('30. supprime : pas de renvoi', '0',
    pg_temp.text_as(o, format('select public.retry_event_failures(%L)::text', c)));
end $$;

select case when ok then 'OK  ' else 'ECHEC' end as resultat, step, attendu, obtenu
from test_results order by step;

select count(*) filter (where ok) || '/' || count(*) || ' tests reussis' as bilan,
       case when count(*) filter (where not ok) = 0
            then 'TOUT PASSE' else 'DES TESTS ECHOUENT' end as verdict
from test_results;

rollback;
