-- Pruebas de 20261209121000_coag_eligibility_transition.sql (se ejecutan tras la batería canónica; cada bloque hace rollback).
\set ON_ERROR_STOP on
\set QUIET on
select id as lafe_id from public.coag_centers where code = 'LAFE' \gset

select dermapex_test.expect(coag_private.eligibility_extended_enabled() = false, 'la bandera de criterios ampliados está APAGADA por defecto');
select dermapex_test.expect((select value = 'off' from coag_private.coag_config where key = 'eligibility_extended'), 'configuración eligibility_extended = off');

-- ── Bandera APAGADA: regresión (solo adultos) ────────────────────────────────
begin;
select dermapex_test.as_user('c0a00000-5000-4000-8000-000000000001');
insert into public.coag_patients (center_id, age_at_inclusion, sex, diagnosis) values (:'lafe_id', 40, 'male', 'HA');
select id as adult from public.coag_patients where age_at_inclusion = 40 order by center_seq desc limit 1 \gset
insert into public.coag_patients (center_id, age_at_inclusion, sex, diagnosis) values (:'lafe_id', 16, 'female', 'HB');
select id as minor from public.coag_patients where age_at_inclusion = 16 order by center_seq desc limit 1 \gset
select dermapex_test.expect((select eligibility_criteria_version = 'ELIG-v1-adult18' from public.coag_inclusions where patient_id = :'adult'), 'versión de criterios v1 con la bandera apagada');
select dermapex_test.expect_fail(format($$update public.coag_inclusions set inc_pediatric_transition = true where patient_id = %L$$, :'minor'),
  'con la bandera apagada la BD rechaza escribir la transición');
select dermapex_test.expect_fail(format($$update public.coag_inclusions set minor_consent_documented = true where patient_id = %L$$, :'minor'),
  'con la bandera apagada la BD rechaza el consentimiento de menores');
update public.coag_inclusions set inc_age_18 = true, inc_diagnosis = true, inc_written_consent = true, inc_no_limiting_condition = true,
  inc_hospital_pharmacy_followup = true, exc_unable_without_support = false, exc_unable_visits = false, exc_interfering_trial = false,
  consent_date = current_date where patient_id in (:'adult', :'minor');
select dermapex_test.expect(coag_private.inclusion_ready(:'adult') = true, 'adulto elegible (comportamiento anterior)');
select dermapex_test.expect(coag_private.inclusion_ready(:'minor') = false, 'menor NO elegible con la bandera apagada, aunque se marque inc_age_18');
select dermapex_test.expect_fail(format($$update public.coag_patients set status = 'included' where id = %L$$, :'minor'), 'no se puede incluir a un menor con la bandera apagada');
select dermapex_test.expect(dermapex_test.affected(format($$update public.coag_patients set status = 'included' where id = %L$$, :'adult')) = 1, 'el adulto se incluye como siempre');
rollback;

-- ── Bandera ENCENDIDA (solo en la transacción de prueba) ─────────────────────
begin;
update coag_private.coag_config set value = 'on' where key = 'eligibility_extended';
select dermapex_test.expect(coag_private.eligibility_extended_enabled() = true, 'bandera encendida en la prueba');
select dermapex_test.as_user('c0a00000-5000-4000-8000-000000000001');
insert into public.coag_patients (center_id, age_at_inclusion, sex, diagnosis) values (:'lafe_id', 16, 'female', 'HB');
select id as m1 from public.coag_patients where age_at_inclusion = 16 order by center_seq desc limit 1 \gset
insert into public.coag_patients (center_id, age_at_inclusion, sex, diagnosis) values (:'lafe_id', 15, 'male', 'HA');
select id as m2 from public.coag_patients where age_at_inclusion = 15 order by center_seq desc limit 1 \gset
insert into public.coag_patients (center_id, age_at_inclusion, sex, diagnosis) values (:'lafe_id', 17, 'male', 'EVW');
select id as m3 from public.coag_patients where age_at_inclusion = 17 order by center_seq desc limit 1 \gset
select dermapex_test.expect((select eligibility_criteria_version = 'ELIG-v2-transition' from public.coag_inclusions where patient_id = :'m1'), 'la BD fija la versión v2 al evaluar con la bandera encendida');
-- Resto de criterios cumplidos; lo que cambia es edad/transición/consentimiento de menores.
update public.coag_inclusions set inc_age_18 = false, inc_diagnosis = true, inc_written_consent = true, inc_no_limiting_condition = true,
  inc_hospital_pharmacy_followup = true, exc_unable_without_support = false, exc_unable_visits = false, exc_interfering_trial = false,
  consent_date = current_date where patient_id in (:'m1', :'m2', :'m3');
select dermapex_test.expect(coag_private.inclusion_ready(:'m1') = false, '<18 sin transición registrada (NULL = pendiente): no elegible');
update public.coag_inclusions set inc_pediatric_transition = false where patient_id = :'m2';
select dermapex_test.expect(coag_private.inclusion_ready(:'m2') = false, '<18 SIN transición: no elegible');
update public.coag_inclusions set inc_pediatric_transition = true where patient_id = :'m1';
select dermapex_test.expect(coag_private.inclusion_ready(:'m1') = false, '<18 con transición pero SIN consentimiento de menores: no elegible (no se asume el de adultos)');
update public.coag_inclusions set inc_pediatric_transition = true, minor_consent_documented = false where patient_id = :'m3';
select dermapex_test.expect(coag_private.inclusion_ready(:'m3') = false, '<18 con transición y consentimiento de menores = No: no elegible');
update public.coag_inclusions set minor_consent_documented = true where patient_id = :'m1';
select dermapex_test.expect(coag_private.inclusion_ready(:'m1') = true, '<18 con transición documentada y consentimiento de menores: elegible');
select dermapex_test.expect(dermapex_test.affected(format($$update public.coag_patients set status = 'included' where id = %L$$, :'m1')) = 1, 'el menor elegible se incluye');
select dermapex_test.expect_fail(format($$update public.coag_inclusions set inc_pediatric_transition = false where patient_id = %L$$, :'m1'),
  'una vez incluido, la elegibilidad no se reevalúa retrospectivamente');
select dermapex_test.expect_fail(format($$update public.coag_inclusions set minor_consent_documented = false where patient_id = %L$$, :'m1'),
  'ni el consentimiento de menores tras la inclusión');
rollback;

-- ── Paciente incluido ANTES de activar: conserva su versión de criterios ─────
begin;
select dermapex_test.as_user('c0a00000-5000-4000-8000-000000000001');
insert into public.coag_patients (center_id, age_at_inclusion, sex, diagnosis) values (:'lafe_id', 50, 'female', 'HA');
select id as old_adult from public.coag_patients where age_at_inclusion = 50 order by center_seq desc limit 1 \gset
update public.coag_inclusions set inc_age_18 = true, inc_diagnosis = true, inc_written_consent = true, inc_no_limiting_condition = true,
  inc_hospital_pharmacy_followup = true, exc_unable_without_support = false, exc_unable_visits = false, exc_interfering_trial = false,
  consent_date = current_date where patient_id = :'old_adult';
update public.coag_patients set status = 'included' where id = :'old_adult';
reset role;
update coag_private.coag_config set value = 'on' where key = 'eligibility_extended';
select dermapex_test.as_user('c0a00000-5000-4000-8000-000000000001');
update public.coag_inclusions set verified_in_clinical_record = true where patient_id = :'old_adult';
select dermapex_test.expect((select eligibility_criteria_version = 'ELIG-v1-adult18' from public.coag_inclusions where patient_id = :'old_adult'),
  'el paciente incluido con v1 conserva v1 tras activar la bandera (sin reevaluación retrospectiva)');
rollback;

select dermapex_test.expect(coag_private.eligibility_extended_enabled() = false, 'tras las pruebas la bandera sigue APAGADA (todo revertido)');
select 'OK eligibilidad';
