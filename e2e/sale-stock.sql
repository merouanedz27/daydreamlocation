-- Stock de VENTE pour les tests E2E : 5 paires de chaussettes, même modèle,
-- même taille — de quoi tester le compteur de quantité. Idempotent.
-- Base LOCALE seulement (global-setup le vérifie avant).
insert into public.article_models (ref_code, name_fr, name_ar, category_id, base_price, purpose)
select 'E2E-CHT', 'E2E Chaussettes', 'E2E جوارب',
       (select id from public.categories where slug = 'accessoire'), 300, 'vente'
where not exists (select 1 from public.article_models where ref_code = 'E2E-CHT');

insert into public.article_units (model_id, ref_code, size)
select m.id, 'E2E-CHT-0' || n, '42'
from public.article_models m, generate_series(1, 5) n
where m.ref_code = 'E2E-CHT'
  and not exists (select 1 from public.article_units u where u.ref_code = 'E2E-CHT-0' || n);
