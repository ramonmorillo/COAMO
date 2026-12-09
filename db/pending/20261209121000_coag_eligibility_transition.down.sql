-- Reversión de 20261209121000_coag_eligibility_transition.sql
-- Se pierden SOLO los valores de las columnas ampliadas y de la versión de criterios registrados tras la migración.
begin;
drop trigger if exists trg_coag_inclusions_eligibility_version on public.coag_inclusions;
drop function if exists coag_private.enforce_inclusion_eligibility_version();
create or replace function coag_private.inclusion_ready(p_patient_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select i.inc_age_18 is true and i.inc_diagnosis is true and i.inc_written_consent is true
       and i.inc_no_limiting_condition is true and i.inc_hospital_pharmacy_followup is true
       and i.exc_unable_without_support is false and i.exc_unable_visits is false
       and i.exc_interfering_trial is false
       and i.consent_date is not null
       and p.age_at_inclusion >= 18
       and p.sex is not null
      from public.coag_inclusions i
      join public.coag_patients p on p.id = i.patient_id
     where i.patient_id = p_patient_id
  ), false);
$$;
revoke update (inc_pediatric_transition, minor_consent_documented) on public.coag_inclusions from authenticated;
alter table public.coag_inclusions drop constraint if exists coag_inclusions_eligibility_version_check;
alter table public.coag_inclusions drop column if exists inc_pediatric_transition;
alter table public.coag_inclusions drop column if exists minor_consent_documented;
alter table public.coag_inclusions drop column if exists eligibility_criteria_version;
drop function if exists coag_private.eligibility_extended_enabled();
drop table if exists coag_private.coag_config;
commit;
