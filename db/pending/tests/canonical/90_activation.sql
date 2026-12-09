-- Prueba de la ACTIVACIÓN (se ejecuta con la activación ya aplicada por el arnés; la reversa lo comprueba después).
\set ON_ERROR_STOP on
\set QUIET on
select id as lafe_id from public.coag_centers where code = 'LAFE' \gset
select dermapex_test.expect(coag_private.eligibility_extended_enabled() and coag_private.strat_model_active() = 'CMO-COAG-SEFH-v2.1', 'activación: criterios ampliados y modelo v2.1 vigentes');
begin;
select dermapex_test.as_user('c0a00000-5000-4000-8000-000000000001');
insert into public.coag_patients (center_id, age_at_inclusion, sex, diagnosis) values (:'lafe_id', 16, 'female', 'HA');
select id as mp from public.coag_patients where age_at_inclusion = 16 order by center_seq desc limit 1 \gset
update public.coag_inclusions set inc_diagnosis = true, inc_written_consent = true, inc_no_limiting_condition = true, inc_hospital_pharmacy_followup = true,
  exc_unable_without_support = false, exc_unable_visits = false, exc_interfering_trial = false, consent_date = current_date - 30,
  inc_pediatric_transition = true, minor_consent_documented = true where patient_id = :'mp';
update public.coag_patients set status = 'included' where id = :'mp';
insert into public.coag_visits (patient_id, visit_type, visit_date, modality) values (:'mp', 'baseline', current_date - 20, 'in_person');
select id as mv from public.coag_visits where patient_id = :'mp' and visit_type = 'baseline' \gset
insert into public.coag_stratifications (visit_id, answers) values (:'mv', '{"age":"lt18","transition":"yes"}');
select dermapex_test.expect((select model_version = 'CMO-COAG-SEFH-v2.1' and (result ->> 'status') <> 'pediatric_model' and (result ->> 'score_min')::int = 4
   from public.coag_stratifications where visit_id = :'mv'), 'menor en transición incluido y estratificado con v2.1 (edad 0 + transición 4)');
rollback;
select 'OK activación';
