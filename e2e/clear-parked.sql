-- Vide la file partagée des clients EN ATTENTE avant les tests E2E : un client
-- laissé par une exécution précédente serait repris par « Enregistrer ».
-- Base LOCALE seulement (global-setup le vérifie avant).
delete from public.parked_orders;
