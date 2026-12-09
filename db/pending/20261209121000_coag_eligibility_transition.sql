-- COAMO · Elegibilidad ampliada: transición pediátrico-adulto (09/12/2026)
--
-- ESTADO: PENDIENTE. NO aplicada en Supabase. Debe copiarse a ramonmorillo/dermapex (supabase/migrations/) con este
-- mismo nombre, pasar scripts/test-db.sh y aplicarse con autorización expresa y copia de seguridad previa.
--
-- IMPORTANTE — NO ACTIVA: esta migración instala la capacidad, pero los criterios ampliados quedan DESACTIVADOS
-- (coag_private.coag_config 'eligibility_extended' = 'off'). Con la bandera apagada el comportamiento es idéntico al
-- actual (edad ≥ 18) y la BD rechaza escribir las columnas nuevas. Activarla requiere enmienda del protocolo y
-- HIP/CI de menores aprobados por el CEIm (decisión del IP) y una orden explícita:
--   update coag_private.coag_config set value = 'on' where key = 'eligibility_extended';
--
-- Qué añade (ADITIVA, no destructiva):
--   · coag_inclusions.inc_pediatric_transition  (NULL = no registrado)  — transición pediátrico-adulto documentada.
--   · coag_inclusions.minor_consent_documented  (NULL = no registrado)  — consentimiento/asentimiento específico de
--     menores. El consentimiento de adultos NO se asume para menores.
--   · coag_inclusions.eligibility_criteria_version — versión de criterios vigente al evaluar (ELIG-v1-adult18 por defecto).
--     La fija la BD; no se modifica una vez el paciente deja el cribado (no se reevalúa retrospectivamente).
--   · coag_private.eligibility_extended_enabled() e inclusion_ready() con rama para menores (solo con la bandera 'on').
-- Reversión: ver 20261209121000_coag_eligibility_transition.down.sql

begin;

create table if not exists coag_private.coag_config (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default timezone('utc', now())
);
revoke all on coag_private.coag_config from public, anon, authenticated;
insert into coag_private.coag_config (key, value) values ('eligibility_extended', 'off') on conflict (key) do nothing;
comment on table coag_private.coag_config is 'Configuración controlada (no editable desde la API). eligibility_extended = off|on.';

create or replace function coag_private.eligibility_extended_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select c.value = 'on' from coag_private.coag_config c where c.key = 'eligibility_extended'), false);
$$;
revoke all on function coag_private.eligibility_extended_enabled() from public, anon, authenticated;

alter table public.coag_inclusions add column if not exists inc_pediatric_transition boolean;
alter table public.coag_inclusions add column if not exists minor_consent_documented boolean;
alter table public.coag_inclusions add column if not exists eligibility_criteria_version text not null default 'ELIG-v1-adult18';
alter table public.coag_inclusions drop constraint if exists coag_inclusions_eligibility_version_check;
alter table public.coag_inclusions add constraint coag_inclusions_eligibility_version_check
  check (eligibility_criteria_version in ('ELIG-v1-adult18', 'ELIG-v2-transition'));

comment on column public.coag_inclusions.inc_pediatric_transition is
  'Criterio ampliado (ELIG-v2-transition): menor de 18 años en transición pediátrico-adulto documentada. NULL = no registrado. Solo se escribe con la bandera eligibility_extended activa.';
comment on column public.coag_inclusions.minor_consent_documented is
  'Consentimiento/asentimiento específico de menores documentado (HIP/CI de menores). NULL = no registrado. El consentimiento de adultos no se asume para menores.';
comment on column public.coag_inclusions.eligibility_criteria_version is
  'Versión de los criterios con que se evaluó la elegibilidad. Fijada por la BD durante el cribado; inmutable después (no se reevalúa retrospectivamente).';

-- ¿Cumple la elegibilidad? Adultos: exactamente la regla anterior. Menores: solo con la bandera activa.
create or replace function coag_private.inclusion_ready(p_patient_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select i.inc_diagnosis is true and i.inc_written_consent is true
       and i.inc_no_limiting_condition is true and i.inc_hospital_pharmacy_followup is true
       and i.exc_unable_without_support is false and i.exc_unable_visits is false
       and i.exc_interfering_trial is false
       and i.consent_date is not null
       and p.sex is not null
       and (
         (i.inc_age_18 is true and p.age_at_inclusion >= 18)
         or (coag_private.eligibility_extended_enabled()
             and p.age_at_inclusion < 18
             and i.inc_pediatric_transition is true
             and i.minor_consent_documented is true)
       )
      from public.coag_inclusions i
      join public.coag_patients p on p.id = i.patient_id
     where i.patient_id = p_patient_id
  ), false);
$$;

create or replace function coag_private.enforce_inclusion_eligibility_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_extended boolean := coag_private.eligibility_extended_enabled();
begin
  if tg_op = 'INSERT' then
    new.eligibility_criteria_version := case when v_extended then 'ELIG-v2-transition' else 'ELIG-v1-adult18' end;
    return new;
  end if;
  select p.status into v_status from public.coag_patients p where p.id = new.patient_id;
  if v_status is distinct from 'screening' then
    -- Ya incluido (o fuera del cribado): la elegibilidad no se reevalúa retrospectivamente.
    if new.inc_pediatric_transition is distinct from old.inc_pediatric_transition
       or new.minor_consent_documented is distinct from old.minor_consent_documented
       or new.eligibility_criteria_version is distinct from old.eligibility_criteria_version then
      raise exception 'La elegibilidad ya evaluada no se modifica retrospectivamente (versión de criterios %).', old.eligibility_criteria_version;
    end if;
    return new;
  end if;
  if not v_extended and (new.inc_pediatric_transition is not null or new.minor_consent_documented is not null) then
    raise exception 'Los criterios ampliados (transición pediátrico-adulto) no están activados.';
  end if;
  new.eligibility_criteria_version := case when v_extended then 'ELIG-v2-transition' else 'ELIG-v1-adult18' end;
  return new;
end;
$$;
revoke all on function coag_private.enforce_inclusion_eligibility_version() from public, anon, authenticated;

drop trigger if exists trg_coag_inclusions_eligibility_version on public.coag_inclusions;
create trigger trg_coag_inclusions_eligibility_version before insert or update on public.coag_inclusions
for each row execute function coag_private.enforce_inclusion_eligibility_version();

grant update (inc_pediatric_transition, minor_consent_documented) on public.coag_inclusions to authenticated;

commit;
