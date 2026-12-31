-- =============================================================================
-- Un client EN ATTENTE y reste jusqu'à l'enregistrement de sa commande.
--
-- LA DEMANDE DU CLIENT
--
-- « Une fois en attente, il doit rester dans cette page jusqu'à la confirmation
-- de la commande ou la suppression. » Jusqu'ici, OUVRIR un client l'effaçait de
-- la file (`delete … returning draft`).
--
-- CE QUI CHANGE
--
-- Ouvrir = lire. La ligne n'est supprimée que par « Retirer », ou une fois la
-- commande créée. La saisie modifiée est donc réécrite EN PLACE : il faut une
-- policy UPDATE, réservée à l'équipe du magasin.
--
-- `revision` — un identifiant tiré par le téléphone à chaque écriture. Il
-- remplace seulement la version qu'il a lue (`where revision in (…)`) : la
-- modification d'un collègue n'est jamais écrasée en silence, et un renvoi
-- après coupure se reconnaît (même révision) au lieu de passer pour un conflit.
--
-- Compatible avec `v1.0.0-stable` : une colonne avec une valeur par défaut.
-- =============================================================================

alter table public.parked_orders
  add column revision uuid not null default gen_random_uuid();

comment on column public.parked_orders.revision is
  'Version de la saisie, tirée par le téléphone à chaque écriture : on ne remplace que celle qu''on a lue.';

comment on table public.parked_orders is
  'Saisies de commande mises EN ATTENTE, visibles par toute l''équipe. Pas une commande : '
  'rien n''est réservé. L''ouvrir ne la retire pas : elle part à la création de la commande '
  '(orders.client_op_id = parked_orders.id) ou par « Retirer ».';

-- Ce qui se modifie : la saisie. L'auteur et l'heure d'arrivée ne bougent pas.
revoke update on public.parked_orders from anon, authenticated;
grant update (draft, customer_name, revision) on public.parked_orders to authenticated;

create policy parked_orders_staff_update on public.parked_orders
  for update to authenticated
  using ((select private.is_staff()))
  with check ((select private.is_staff()));
