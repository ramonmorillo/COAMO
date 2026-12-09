-- Reversión de la activación: vuelve a criterios v1 y modelo v2.0 para NUEVOS registros (los existentes conservan su versión).
begin;
update coag_private.coag_config set value = 'off', updated_at = timezone('utc', now()) where key = 'eligibility_extended';
create or replace function coag_private.strat_model_active()
returns text language sql immutable set search_path = '' as $$ select 'CMO-COAG-SEFH-v2.0'::text; $$;
commit;
