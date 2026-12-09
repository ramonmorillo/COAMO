-- Reversión de 20261209122000_coag_strat_model_versions.sql
-- Restaura enforce_stratification() canónica (v2.0 fija). Si existieran estratificaciones con model_version v2.1, deben
-- revisarse antes: la función restaurada las recalcularía con v2.0 al editarlas.
begin;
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
begin
  if tg_op = 'UPDATE' and new.visit_id is distinct from old.visit_id then
    raise exception 'La visita de una estratificación no se puede modificar.';
  end if;

  select * into v_visit from public.coag_visits v where v.id = new.visit_id;
  if tg_op = 'INSERT' and v_visit.status in ('cancelled', 'not_done') then
    raise exception 'No se estratifica en una visita anulada o no realizada.';
  end if;
  select p.diagnosis into v_diagnosis from public.coag_patients p where p.id = v_visit.patient_id;

  -- Respuestas: preguntas del modelo aplicables al diagnóstico y opciones válidas.
  if jsonb_typeof(new.answers) <> 'object' or jsonb_typeof(new.suggestions) <> 'object' then
    raise exception 'Formato de respuestas no válido.';
  end if;
  for v_key, v_value in select * from jsonb_each(new.answers) loop
    if not exists (select 1 from coag_private.strat_spec() s where s.variable = v_key and (s.applies_to is null or v_diagnosis = any(s.applies_to))) then
      raise exception 'La pregunta «%» no pertenece al modelo o no aplica al diagnóstico.', v_key;
    end if;
    if jsonb_typeof(v_value) <> 'string' or not exists (select 1 from coag_private.strat_spec() s where s.variable = v_key and s.option = (v_value #>> '{}')) then
      raise exception 'Respuesta no válida en «%».', v_key;
    end if;
  end loop;
  for v_key, v_value in select * from jsonb_each(new.suggestions) loop
    if jsonb_typeof(v_value) <> 'object' or jsonb_typeof(v_value -> 'from') is distinct from 'string' or length(v_value ->> 'from') > 300
       or not exists (select 1 from coag_private.strat_spec() s where s.variable = v_key and s.option = (v_value ->> 'value')) then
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
  v_result := coag_private.stratification_result(v_diagnosis, new.answers);
  new.model_version := 'CMO-COAG-SEFH-v2.0';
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

drop function if exists coag_private.stratification_result_v(text, text, jsonb);
drop function if exists coag_private.strat_priority_v(text, integer);
drop function if exists coag_private.strat_spec_v(text);
drop function if exists coag_private.strat_model_active();
commit;
