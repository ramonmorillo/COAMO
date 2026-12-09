-- COAMO · ACTIVACIÓN de los criterios ampliados (transición pediátrico-adulto) y del modelo CMO v2.1 (09/12/2026)
--
-- Solo afecta a objetos coag_* de COAMO. No toca nada de DERMAPEX (proyecto distinto que comparte el Supabase).
-- Decisión del IP (09/12/2026): activar ambos. La gestión ante el CEIm corre a cargo del IP.
-- REQUISITO: aplicar ANTES las tres migraciones 20261209120000/121000/122000. Aplicar antes de publicar el frontend activado.
-- Efecto: (1) bandera eligibility_extended = on; (2) strat_model_active() = CMO-COAG-SEFH-v2.1.
-- Las estratificaciones y elegibilidades ya registradas conservan su versión (no se recalculan). Cortes 28/20 sin cambios.
-- Reversión: activation/20261209123000_…down.sql (las filas creadas con v2.1/v2 conservan su versión).
begin;
update coag_private.coag_config set value = 'on', updated_at = timezone('utc', now()) where key = 'eligibility_extended';
create or replace function coag_private.strat_model_active()
returns text language sql immutable set search_path = '' as $$ select 'CMO-COAG-SEFH-v2.1'::text; $$;
commit;
