-- COAMO · Versiones del modelo de estratificación CMO (09/12/2026)
--
-- ESTADO: PENDIENTE. NO aplicada en Supabase. Debe copiarse a ramonmorillo/dermapex (supabase/migrations/) con este
-- mismo nombre, pasar scripts/test-db.sh y aplicarse con autorización expresa y copia de seguridad previa.
--
-- IMPORTANTE — v2.1 NO ACTIVA: la versión activa sigue siendo CMO-COAG-SEFH-v2.0 (coag_private.strat_model_active()).
-- Esta migración añade v2.1 (v2.0 sin la contribución de «calidad de vida» y con el menor en transición asistencial)
-- como versión PREPARADA, pendiente de aprobación metodológica. Los puntos de corte (28/20) NO se modifican: no hay
-- valores alternativos documentados y no se inventan.
--
-- Garantías:
--   · Las funciones canónicas strat_spec(), strat_priority() y stratification_result() NO se tocan (v2.0 intacta).
--   · enforce_stratification() se sustituye conservando TODAS sus reglas; en INSERT usa la versión activa y en UPDATE
--     CONSERVA la model_version de la fila: las estratificaciones históricas no se recalculan con otra versión.
--   · Con v2.0, stratification_result_v('CMO-COAG-SEFH-v2.0', …) es idéntica a stratification_result(…) (probado).
-- Espejo SQL de src/domain/stratificationModel.ts y stratification.ts.
-- Reversión: ver 20261209122000_coag_strat_model_versions.down.sql

begin;

create or replace function coag_private.strat_model_active()
returns text language sql immutable set search_path = '' as $$ select 'CMO-COAG-SEFH-v2.0'::text; $$;

create or replace function coag_private.strat_spec_v(p_version text)
returns table (ord integer, variable text, dimension text, option text, points integer, applies_to text[], exception text)
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_version = 'CMO-COAG-SEFH-v2.0' then
    return query select * from coag_private.strat_spec();
  elsif p_version = 'CMO-COAG-SEFH-v2.1' then
    return query select * from coag_private.strat_spec() s where s.variable <> 'low_qol';
  else
    raise exception 'Versión del modelo de estratificación desconocida: %', p_version;
  end if;
end;
$$;

create or replace function coag_private.strat_priority_v(p_version text, p_score integer)
returns smallint
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_version in ('CMO-COAG-SEFH-v2.0', 'CMO-COAG-SEFH-v2.1') then
    return (case when p_score >= 28 then 1 when p_score >= 20 then 2 else 3 end)::smallint;
  end if;
  raise exception 'Versión del modelo de estratificación desconocida: %', p_version;
end;
$$;

create or replace function coag_private.stratification_result_v(p_version text, p_diagnosis text, p_answers jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v record;
  v_points integer;
  v_min integer := 0;
  v_max integer := 0;
  v_scoring_missing integer := 0;
  v_missing text[] := '{}';
  v_dims jsonb := '{"demographic":{"points":0,"max":0},"clinical":{"points":0,"max":0},"treatment":{"points":0,"max":0},"social":{"points":0,"max":0}}';
  v_low smallint;
  v_high smallint;
  v_status text;
  v_priority smallint;
  v_basis text;
begin
  for v in
    select s.variable, s.dimension, max(s.points) as max_points
      from coag_private.strat_spec_v(p_version) s
     where s.applies_to is null or p_diagnosis = any(s.applies_to)
     group by s.variable, s.dimension
     order by min(s.ord)
  loop
    v_dims := jsonb_set(v_dims, array[v.dimension, 'max'], to_jsonb((v_dims #>> array[v.dimension, 'max'])::integer + v.max_points));
    select s.points into v_points from coag_private.strat_spec_v(p_version) s
     where s.variable = v.variable and s.option = (p_answers ->> v.variable);
    if found then
      v_dims := jsonb_set(v_dims, array[v.dimension, 'points'], to_jsonb((v_dims #>> array[v.dimension, 'points'])::integer + v_points));
      v_min := v_min + v_points;
      v_max := v_max + v_points;
    else
      v_missing := v_missing || v.variable;
      v_max := v_max + v.max_points;
      if v.max_points > 0 then v_scoring_missing := v_scoring_missing + 1; end if;
    end if;
  end loop;

  if (p_answers ->> 'age') = 'lt18' and not (p_version = 'CMO-COAG-SEFH-v2.1' and coalesce((p_answers ->> 'transition') = 'yes', false)) then
    -- v2.0: siempre modelo pediátrico. v2.1: solo se estratifica al menor con transición asistencial documentada.
    v_status := 'pediatric_model';
  elsif (p_answers ->> 'advanced_therapy') = 'yes' then
    v_status := 'determined'; v_priority := 1; v_basis := 'advanced_therapy';
  else
    v_low := coag_private.strat_priority_v(p_version, v_min);
    v_high := coag_private.strat_priority_v(p_version, v_max);
    if v_low <> v_high or (p_answers ->> 'age') is null or (p_answers ->> 'advanced_therapy') is null then
      v_status := 'indeterminate';
    else
      v_status := 'determined'; v_priority := v_low; v_basis := 'score';
    end if;
  end if;

  return jsonb_build_object(
    'status', v_status,
    'model_priority', v_priority,
    'basis', v_basis,
    'score', case when v_scoring_missing = 0 then v_min end,
    'score_min', v_min,
    'score_max', v_max,
    'by_dimension', v_dims,
    'missing', to_jsonb(v_missing),
    'qol_dependent', p_version = 'CMO-COAG-SEFH-v2.0' and v_basis = 'score' and (p_answers ->> 'low_qol') = 'yes' and coag_private.strat_priority_v(p_version, v_min - 1) <> v_priority);
end;
$$;

-- enforce_stratification: misma lógica que la canónica + versión del modelo conservada en correcciones.
create or replace function coag_private.enforce_stratification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_visit public.coag_visits%rowtype;
  v_source public.coag_visits%rowtype;
  v_diagnosis text;
  v_key text;
  v_value jsonb;
  v_result jsonb;
  v_content_changed boolean;
  v_version text;
begin
  if tg_op = 'UPDATE' and new.visit_id is distinct from old.visit_id then
    raise exception 'La visita de una estratificación no se puede modificar.';
  end if;

  select * into v_visit from public.coag_visits v where v.id = new.visit_id;
  if tg_op = 'INSERT' and v_visit.status in ('cancelled', 'not_done') then
    raise exception 'No se estratifica en una visita anulada o no realizada.';
  end if;
  select p.diagnosis into v_diagnosis from public.coag_patients p where p.id = v_visit.patient_id;
  -- Versión del modelo: la activa al crear; en correcciones se CONSERVA la de la estratificación (no se recalcula con otra).
  v_version := case when tg_op = 'INSERT' then coag_private.strat_model_active() else coalesce(old.model_version, 'CMO-COAG-SEFH-v2.0') end;

  -- Respuestas: preguntas del modelo aplicables al diagnóstico y opciones válidas.
  if jsonb_typeof(new.answers) <> 'object' or jsonb_typeof(new.suggestions) <> 'object' then
    raise exception 'Formato de respuestas no válido.';
  end if;
  for v_key, v_value in select * from jsonb_each(new.answers) loop
    if not exists (select 1 from coag_private.strat_spec_v(v_version) s where s.variable = v_key and (s.applies_to is null or v_diagnosis = any(s.applies_to))) then
      raise exception 'La pregunta «%» no pertenece al modelo o no aplica al diagnóstico.', v_key;
    end if;
    if jsonb_typeof(v_value) <> 'string' or not exists (select 1 from coag_private.strat_spec_v(v_version) s where s.variable = v_key and s.option = (v_value #>> '{}')) then
      raise exception 'Respuesta no válida en «%».', v_key;
    end if;
  end loop;
  for v_key, v_value in select * from jsonb_each(new.suggestions) loop
    if jsonb_typeof(v_value) <> 'object' or jsonb_typeof(v_value -> 'from') is distinct from 'string' or length(v_value ->> 'from') > 300
       or not exists (select 1 from coag_private.strat_spec_v(v_version) s where s.variable = v_key and s.option = (v_value ->> 'value')) then
      raise exception 'Propuesta no válida en «%».', v_key;
    end if;
  end loop;

  -- Origen de los datos clínicos: V0/VF del mismo paciente, no posterior a la visita.
  if new.clinical_source_visit_id is not null then
    select * into v_source from public.coag_visits v where v.id = new.clinical_source_visit_id;
    if v_source.patient_id is distinct from v_visit.patient_id or v_source.visit_type not in ('baseline', 'final')
       or v_source.visit_date > v_visit.visit_date then
      raise exception 'La visita de origen de los datos clínicos debe ser una V0/VF del mismo paciente, no posterior a esta visita.';
    end if;
  end if;

  -- Cálculo: lo fija la BD.
  v_result := coag_private.stratification_result_v(v_version, v_diagnosis, new.answers);
  new.model_version := v_version;
  new.result := v_result;
  new.score := (v_result ->> 'score')::integer;
  new.score_min := (v_result ->> 'score_min')::integer;
  new.score_max := (v_result ->> 'score_max')::integer;
  new.model_priority := (v_result ->> 'model_priority')::smallint;

  -- Elevación por criterio profesional (M p. 19): solo hacia arriba y con motivo.
  if new.raised_priority is null then
    new.raised_reason := null;
  else
    if new.model_priority is null then
      raise exception 'No se puede elevar un nivel que aún no está determinado.';
    end if;
    if new.raised_priority >= new.model_priority then
      raise exception 'Solo se puede elevar el nivel (prioridad de número menor que la del modelo), nunca bajarlo.';
    end if;
    if new.raised_reason is null then
      raise exception 'Indique el motivo de la elevación de nivel.';
    end if;
  end if;
  new.final_priority := coalesce(new.raised_priority, new.model_priority);

  if v_visit.visit_type = 'baseline' then
    new.restratification_reason := null;
  elsif new.status = 'completed' and new.restratification_reason is null then
    raise exception 'Para confirmar una reestratificación (visita distinta de la basal) indique el motivo.';
  end if;

  if new.status = 'completed' and new.model_priority is null then
    raise exception 'Para confirmar la estratificación, el nivel del modelo debe estar determinado (complete las respuestas que pueden cambiarlo).';
  end if;

  if tg_op = 'INSERT' then
    new.revision := 1;
    new.created_by := coalesce(auth.uid(), new.created_by);
    new.last_correction_reason := null;
    new.last_corrected_at := null;
    new.last_corrected_by := null;
  else
    new.revision := old.revision + 1;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    v_content_changed := new.status is distinct from old.status
      or new.answers is distinct from old.answers
      or new.suggestions is distinct from old.suggestions
      or new.clinical_source_visit_id is distinct from old.clinical_source_visit_id
      or new.raised_priority is distinct from old.raised_priority
      or new.raised_reason is distinct from old.raised_reason
      or new.restratification_reason is distinct from old.restratification_reason;
    if old.status = 'completed' and v_content_changed then
      if new.correction_reason is null or length(trim(new.correction_reason)) < 5 then
        raise exception 'Esta estratificación está confirmada: indique el motivo de la corrección (mínimo 5 caracteres).';
      end if;
      new.last_correction_reason := left(trim(new.correction_reason), 300);
      new.last_corrected_at := timezone('utc', now());
      new.last_corrected_by := auth.uid();
    else
      new.last_correction_reason := old.last_correction_reason;
      new.last_corrected_at := old.last_corrected_at;
      new.last_corrected_by := old.last_corrected_by;
    end if;
  end if;
  new.correction_reason := null;

  if new.status = 'completed' and (tg_op = 'INSERT' or old.status <> 'completed') then
    new.completed_at := timezone('utc', now());
  elsif new.status <> 'completed' then
    new.completed_at := null;
  else
    new.completed_at := old.completed_at;
  end if;

  if auth.uid() is not null then
    new.updated_by := auth.uid();
  end if;
  new.updated_at := timezone('utc', now());
  return new;
end;
$$;

revoke all on function
  coag_private.strat_model_active(),
  coag_private.strat_spec_v(text),
  coag_private.strat_priority_v(text, integer),
  coag_private.stratification_result_v(text, text, jsonb)
from public, anon, authenticated;

commit;
