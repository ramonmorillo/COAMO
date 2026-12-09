-- COAMO · Variables clínicas específicas de EVW (09/12/2026)
--
-- ESTADO: PENDIENTE. NO aplicada en Supabase. Debe copiarse a ramonmorillo/dermapex (supabase/migrations/) con
-- este mismo nombre, pasar scripts/test-db.sh y aplicarse con autorización expresa y copia de seguridad previa.
--
-- Qué resuelve: el formulario clínico dinámico por patología añade para la enfermedad de von Willebrand (EVW)
-- «sangrados mucocutáneos» y «anemia/ferropenia». Son variables PROVISIONALES: el protocolo no las define; su
-- definición operativa queda pendiente de validación por el IP.
--
-- Carácter: ADITIVA y no destructiva. Dos columnas booleanas anulables (NULL = no registrado), permisos de columna
-- y sustitución de coag_private.enforce_clinical_assessment() conservando TODAS sus reglas y añadiendo que estas
-- dos variables solo valen para EVW. Las variables retiradas de la interfaz NO se tocan (siguen en la BD).
-- Reversión: ver 20261209120000_coag_clinical_vwd_variables.down.sql

begin;

alter table public.coag_clinical_assessments add column if not exists mucocutaneous_bleeding boolean;
alter table public.coag_clinical_assessments add column if not exists anemia_iron_deficiency boolean;

comment on column public.coag_clinical_assessments.mucocutaneous_bleeding is
  'EVW: sangrados mucocutáneos. NULL = no registrado. Variable provisional (definición pendiente de validación). Solo aplica a EVW.';
comment on column public.coag_clinical_assessments.anemia_iron_deficiency is
  'EVW: anemia/ferropenia. NULL = no registrado. Variable provisional (definición pendiente de validación). Solo aplica a EVW.';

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
  if v_diagnosis in ('HA', 'HB') and (new.mucocutaneous_bleeding is not null or new.anemia_iron_deficiency is not null) then
    raise exception 'Los sangrados mucocutáneos y la anemia/ferropenia (variables de EVW) solo aplican a pacientes con enfermedad de von Willebrand.';
  end if;
  return new;
end;
$$;

grant insert (mucocutaneous_bleeding, anemia_iron_deficiency), update (mucocutaneous_bleeding, anemia_iron_deficiency)
  on public.coag_clinical_assessments to authenticated;

commit;
