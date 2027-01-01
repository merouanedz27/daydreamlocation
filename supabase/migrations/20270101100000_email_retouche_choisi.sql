-- =============================================================================
-- E-mail « Retouche terminée » : aux SEULES personnes choisies.
--
-- Jusqu'ici il partait à tous les administrateurs. L'administrateur coche
-- désormais qui le reçoit (Paramètres → E-mails), équipe du magasin comprise.
-- Personne n'est coché au départ : c'est le choix du client.
--
-- Écrit par la policy existante `profiles_update_owner` : aucune nouvelle
-- policy. Compatible avec v1.0.0-stable : une colonne de plus, avec défaut.
-- =============================================================================
alter table public.profiles
  add column if not exists notify_alteration boolean not null default false;

comment on column public.profiles.notify_alteration is
  'Reçoit un e-mail à chaque pièce marquée taillée (administrateur ou équipe, jamais le tailleur).';
