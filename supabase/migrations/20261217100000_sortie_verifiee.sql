-- =============================================================================
-- « Vérifié » — la tenue a été contrôlée avant la sortie
--
-- Sur l'écran Sortie, l'employé qui a vérifié la commande (pièces prêtes)
-- touche « Vérifié » : la ligne passe en rouge sur TOUS les téléphones. Distinct
-- de « Aller validé » (✈) : rien n'en dépend, ni statut ni disponibilité.
--
-- Additive avec défaut : le code de v1.0.0-stable l'ignore sans dommage.
-- =============================================================================

alter table public.orders
  add column verified boolean not null default false;

comment on column public.orders.verified is
  'Commande vérifiée avant la sortie (écran Sortie). Sans effet sur le statut.';
