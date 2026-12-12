-- Pruebas de 20261212120000_coag_clinical_complement_fields.sql (tras la batería canónica; rollback).
\set ON_ERROR_STOP on
\set QUIET on
select id as lafe_id from public.coag_centers where code = 'LAFE' \gset

select dermapex_test.expect((select count(*) = 4 from information_schema.columns where table_name = 'coag_clinical_assessments'
   and column_name in ('infection_from_blood_products_detail', 'hemophilic_arthropathy_joints', 'polypharmacy_count', 'mucocutaneous_bleeding_sites')
   and is_nullable = 'YES'), 'cuatro columnas complementarias anulables (registros históricos quedan vacíos)');

begin;
select dermapex_test.as_user('c0a00000-5000-4000-8000-000000000001');
insert into public.coag_patients (center_id, age_at_inclusion, sex, diagnosis) values (:'lafe_id', 36, 'male', 'HA');
select id as ph from public.coag_patients where age_at_inclusion = 36 order by center_seq desc limit 1 \gset
update public.coag_inclusions set inc_age_18 = true, inc_diagnosis = true, inc_written_consent = true, inc_no_limiting_condition = true,
  inc_hospital_pharmacy_followup = true, exc_unable_without_support = false, exc_unable_visits = false, exc_interfering_trial = false,
  consent_date = current_date - 20 where patient_id = :'ph';
update public.coag_patients set status = 'included' where id = :'ph';
insert into public.coag_visits (patient_id, visit_type, visit_date, modality) values (:'ph', 'baseline', current_date - 10, 'in_person');
select id as vh from public.coag_visits where patient_id = :'ph' and visit_type = 'baseline' \gset

select dermapex_test.expect(dermapex_test.affected(format(
  $$insert into public.coag_clinical_assessments (visit_id, infection_from_blood_products, infection_from_blood_products_detail, hemophilic_arthropathy,
     hemophilic_arthropathy_joints, polypharmacy, polypharmacy_count) values (%L, true, 'VHC; VIH', true, 'rodilla derecha; tobillo izquierdo', true, 7)$$, :'vh')) = 1,
  'con la variable principal en «Sí» se registran los cuatro detalles (varias entradas)');
select dermapex_test.expect_fail(format($$update public.coag_clinical_assessments set polypharmacy_count = 0 where visit_id = %L$$, :'vh'), 'número de medicamentos: 0 rechazado');
select dermapex_test.expect_fail(format($$update public.coag_clinical_assessments set polypharmacy_count = -2 where visit_id = %L$$, :'vh'), 'número de medicamentos: negativo rechazado');
select dermapex_test.expect_fail(format($$update public.coag_clinical_assessments set infection_from_blood_products_detail = '  ' where visit_id = %L$$, :'vh'), 'texto vacío rechazado');
select dermapex_test.expect_fail(format($$update public.coag_clinical_assessments set polypharmacy = false where visit_id = %L$$, :'vh'), 'Sí→No sin vaciar el detalle: rechazado');
select dermapex_test.expect(dermapex_test.affected(format(
  $$update public.coag_clinical_assessments set polypharmacy = false, polypharmacy_count = null where visit_id = %L$$, :'vh')) = 1, 'Sí→No vaciando el detalle: permitido');
select dermapex_test.expect((select count(*) >= 1 from public.coag_audit_log where table_name = 'coag_clinical_assessments' and old_row ->> 'polypharmacy_count' = '7'),
  'la auditoría conserva el valor anterior del detalle vaciado');
select dermapex_test.expect_fail(format(
  $$update public.coag_clinical_assessments set mucocutaneous_bleeding_sites = 'epistaxis' where visit_id = %L$$, :'vh'), 'localización de sangrados sin variable principal «Sí»: rechazada');
rollback;
select 'OK campos complementarios';
