-- Reversión de 20261209120000_coag_clinical_vwd_variables.sql
-- Se pierden SOLO los valores de mucocutaneous_bleeding y anemia_iron_deficiency registrados tras la migración.
begin;
create or replace function coag_private.enforce_clinical_assessment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_type text;
  v_diagnosis text;
begin
  if tg_op = 'UPDATE' and new.visit_id is distinct from old.visit_id then
    raise exception 'La visita de un registro clínico no se puede modificar.';
  end if;
  select v.visit_type, p.diagnosis into v_type, v_diagnosis
    from public.coag_visits v join public.coag_patients p on p.id = v.patient_id
   where v.id = new.visit_id;
  if v_type not in ('baseline', 'final') then
    raise exception 'Los datos clínicos del protocolo se registran en las visitas basal y final.';
  end if;
  if v_diagnosis in ('HA', 'HB') and new.vwd_type is not null then
    raise exception 'El tipo de EVW solo aplica a pacientes con enfermedad de von Willebrand.';
  end if;
  if v_diagnosis = 'EVW' and new.hemophilia_severity is not null then
    raise exception 'La gravedad de la hemofilia solo aplica a pacientes con hemofilia A o B.';
  end if;
  return new;
end;
$$;
revoke insert (mucocutaneous_bleeding, anemia_iron_deficiency), update (mucocutaneous_bleeding, anemia_iron_deficiency)
  on public.coag_clinical_assessments from authenticated;
alter table public.coag_clinical_assessments drop column if exists mucocutaneous_bleeding;
alter table public.coag_clinical_assessments drop column if exists anemia_iron_deficiency;
commit;
