-- =============================================================================
-- Supprimer un membre de l'équipe.
--
-- Le compte disparaît de l'application, mais la LIGNE reste : `orders` et
-- `expenses` disent toujours qui a saisi quoi, et un vrai DELETE emporterait en
-- cascade ses présences, ses absences et l'historique de ses paies.
--
-- Écrit par l'administrateur seul (policy existante `profiles_update_owner`).
-- Supprimé implique désactivé : la contrainte interdit de réactiver une ligne
-- supprimée, et le garde-fou du dernier administrateur joue comme avant.
--
-- Compatible avec v1.0.0-stable : ce code y verrait un membre « Désactivé ».
-- =============================================================================
alter table public.profiles
  add column if not exists removed_at timestamptz;

alter table public.profiles
  add constraint profiles_removed_is_inactive
  check (removed_at is null or not is_active);

comment on column public.profiles.removed_at is
  'Membre supprimé de l''équipe : invisible et sans accès. La ligne reste pour l''historique (commandes, frais, paies).';
