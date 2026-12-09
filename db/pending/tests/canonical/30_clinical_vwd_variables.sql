-- Pruebas de 20261209120000_coag_clinical_vwd_variables.sql (tras la batería canónica; rollback).
\set ON_ERROR_STOP on
\set QUIET on
select id as lafe_id from public.coag_centers where code = 'LAFE' \gset

select dermapex_test.expect((select count(*) = 2 from information_schema.columns where table_name = 'coag_clinical_assessments'
   and column_name in ('mucocutaneous_bleeding', 'anemia_iron_deficiency') and is_nullable = 'YES' and data_type = 'boolean'),
  'columnas EVW booleanas y anulables (NULL = no registrado)');

begin;
select dermapex_test.as_user('c0a00000-5000-4000-8000-000000000001');
insert into public.coag_patients (center_id, age_at_inclusion, sex, diagnosis) values (:'lafe_id', 33, 'female', 'EVW');
select id as pe from public.coag_patients where age_at_inclusion = 33 order by center_seq desc limit 1 \gset
insert into public.coag_patients (center_id, age_at_inclusion, sex, diagnosis) values (:'lafe_id', 34, 'male', 'HA');
select id as ph from public.coag_patients where age_at_inclusion = 34 order by center_seq desc limit 1 \gset
update public.coag_inclusions set inc_age_18 = true, inc_diagnosis = true, inc_written_consent = true, inc_no_limiting_condition = true,
  inc_hospital_pharmacy_followup = true, exc_unable_without_support = false, exc_unable_visits = false, exc_interfering_trial = false,
  consent_date = current_date - 20 where patient_id in (:'pe', :'ph');
update public.coag_patients set status = 'included' where id in (:'pe', :'ph');
insert into public.coag_visits (patient_id, visit_type, visit_date, modality) values (:'pe', 'baseline', current_date - 10, 'in_person');
insert into public.coag_visits (patient_id, visit_type, visit_date, modality) values (:'ph', 'baseline', current_date - 10, 'in_person');
select id as ve from public.coag_visits where patient_id = :'pe' and visit_type = 'baseline' \gset
select id as vh from public.coag_visits where patient_id = :'ph' and visit_type = 'baseline' \gset
select dermapex_test.expect(dermapex_test.affected(format(
  $$insert into public.coag_clinical_assessments (visit_id, mucocutaneous_bleeding, anemia_iron_deficiency) values (%L, true, false)$$, :'ve')) = 1,
  'EVW: se registran sangrados mucocutáneos y anemia/ferropenia');
select dermapex_test.expect((select mucocutaneous_bleeding is true and anemia_iron_deficiency is false from public.coag_clinical_assessments where visit_id = :'ve'), 'valores guardados (Sí / No)');
select dermapex_test.expect_fail(format(
  $$insert into public.coag_clinical_assessments (visit_id, mucocutaneous_bleeding) values (%L, true)$$, :'vh'),
  'hemofilia: las variables de EVW se rechazan');
select dermapex_test.expect(dermapex_test.affected(format(
  $$insert into public.coag_clinical_assessments (visit_id, hemophilia_severity) values (%L, 'severe')$$, :'vh')) = 1, 'hemofilia: la regla anterior (gravedad) sigue vigente');
select dermapex_test.expect_fail(format(
  $$update public.coag_clinical_assessments set hemophilia_severity = 'mild' where visit_id = %L$$, :'ve'),
  'EVW: la gravedad de hemofilia sigue rechazándose (regla canónica conservada)');
rollback;
select 'OK variables EVW';
