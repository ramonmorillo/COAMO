-- Pruebas de 20261209122000_coag_strat_model_versions.sql (tras la batería canónica; los bloques con datos hacen rollback).
\set ON_ERROR_STOP on
\set QUIET on
select id as lafe_id from public.coag_centers where code = 'LAFE' \gset

select dermapex_test.expect(coag_private.strat_model_active() = 'CMO-COAG-SEFH-v2.0', 'la versión ACTIVA sigue siendo v2.0 (v2.1 no se activa)');

-- ── v2.0 versionada ≡ canónica (regresión) ───────────────────────────────────
\set case1 '{"age":"gt50","obesity":"no","inhibitors":"no","pain":"mild_moderate","joint_status":"yes","bleeding_management":"outpatient","hemophilia_severity":"severe","spontaneous_bleeds_gt2":"yes","comorbidity":"yes","degenerative_joint":"no","psychological":"yes","advanced_therapy":"no","route":"sc_only","dose_change":"yes","extra_doses":"yes","home_dispensing":"yes","prophylaxis":"yes","non_adherence":"no","socioeconomic":"no","intense_activity":"no","cv_risk":"yes","access_difficulty":"no","limited_knowledge":"no","transition":"no","low_qol":"no"}'
select dermapex_test.expect(
  coag_private.stratification_result_v('CMO-COAG-SEFH-v2.0', 'HA', :'case1'::jsonb) = coag_private.stratification_result('HA', :'case1'::jsonb)
  and coag_private.stratification_result_v('CMO-COAG-SEFH-v2.0', 'HA', '{}') = coag_private.stratification_result('HA', '{}')
  and coag_private.stratification_result_v('CMO-COAG-SEFH-v2.0', 'EVW', '{"age":"lt18"}') = coag_private.stratification_result('EVW', '{"age":"lt18"}')
  and coag_private.stratification_result_v('CMO-COAG-SEFH-v2.0', 'HB', '{"age":"18_50","advanced_therapy":"yes"}') = coag_private.stratification_result('HB', '{"age":"18_50","advanced_therapy":"yes"}'),
  'v2.0 versionada = función canónica (caso clínico 1, vacío, <18, terapia avanzada)');
select dermapex_test.expect((select (r ->> 'score')::int = 31 and (r ->> 'model_priority')::int = 1
   from coag_private.stratification_result_v('CMO-COAG-SEFH-v2.0', 'HA', :'case1'::jsonb) r), 'caso clínico 1: 31 puntos, Prioridad 1 (v2.0)');
select dermapex_test.expect(
  (select (r ->> 'score_max')::int = 59 from coag_private.stratification_result_v('CMO-COAG-SEFH-v2.0', 'HA', '{}') r), 'v2.0: máximo 59');

-- ── v2.1 (preparada) ─────────────────────────────────────────────────────────
select dermapex_test.expect((select count(distinct variable) from coag_private.strat_spec_v('CMO-COAG-SEFH-v2.1')) = 25 and
  not exists (select 1 from coag_private.strat_spec_v('CMO-COAG-SEFH-v2.1') where variable = 'low_qol'), 'v2.1: 25 preguntas, sin calidad de vida');
select dermapex_test.expect(
  (select (r ->> 'score_max')::int = 58 and (r ->> 'score')::int is null from coag_private.stratification_result_v('CMO-COAG-SEFH-v2.1', 'HA', '{}') r), 'v2.1: máximo 58');
select dermapex_test.expect(
  (select (r ->> 'score')::int = 31 and (r ->> 'model_priority')::int = 1 and r ->> 'qol_dependent' = 'false'
     from coag_private.stratification_result_v('CMO-COAG-SEFH-v2.1', 'HA', (:'case1'::jsonb - 'low_qol')) r), 'v2.1: caso clínico 1 sin calidad de vida = 31, Prioridad 1');
select dermapex_test.expect(
  array[coag_private.strat_priority_v('CMO-COAG-SEFH-v2.1', 19), coag_private.strat_priority_v('CMO-COAG-SEFH-v2.1', 20),
        coag_private.strat_priority_v('CMO-COAG-SEFH-v2.1', 27), coag_private.strat_priority_v('CMO-COAG-SEFH-v2.1', 28)] = array[3, 2, 2, 1]::smallint[],
  'v2.1: los puntos de corte NO se han modificado (20/28 inclusivos)');
select dermapex_test.expect_fail($$select coag_private.strat_priority_v('CMO-COAG-SEFH-v9', 10)$$, 'versión desconocida rechazada');
-- Menor de 18: v2.0 siempre pediátrico; v2.1 solo con transición = Sí.
select dermapex_test.expect(
  (select r ->> 'status' = 'pediatric_model' from coag_private.stratification_result_v('CMO-COAG-SEFH-v2.0', 'HA', '{"age":"lt18","transition":"yes"}') r), 'v2.0: <18 → modelo pediátrico incluso con transición');
select dermapex_test.expect(
  (select r ->> 'status' = 'pediatric_model' from coag_private.stratification_result_v('CMO-COAG-SEFH-v2.1', 'HA', '{"age":"lt18","transition":"no"}') r)
  and (select r ->> 'status' = 'pediatric_model' from coag_private.stratification_result_v('CMO-COAG-SEFH-v2.1', 'HA', '{"age":"lt18"}') r),
  'v2.1: <18 sin transición o sin responderla → modelo pediátrico (sin nivel)');
select dermapex_test.expect(
  (select r ->> 'status' = 'determined' and (r ->> 'model_priority')::int = 1 and r ->> 'basis' = 'advanced_therapy'
     from coag_private.stratification_result_v('CMO-COAG-SEFH-v2.1', 'HA', '{"age":"lt18","transition":"yes","advanced_therapy":"yes"}') r),
  'v2.1: <18 en transición se estratifica (terapia avanzada → P1)');
select dermapex_test.expect(
  (select (r ->> 'score_min')::int = 4 and r ->> 'status' = 'indeterminate'
     from coag_private.stratification_result_v('CMO-COAG-SEFH-v2.1', 'HA', '{"age":"lt18","transition":"yes","advanced_therapy":"no"}') r),
  'v2.1: <18 en transición puntúa edad 0 + transición 4; con datos ausentes, indeterminado');

-- ── Disparador: versión fijada al crear y conservada en correcciones ────────
begin;
select dermapex_test.as_user('c0a00000-5000-4000-8000-000000000001');
insert into public.coag_patients (center_id, age_at_inclusion, sex, diagnosis) values (:'lafe_id', 62, 'male', 'HA');
select id as vp from public.coag_patients where age_at_inclusion = 62 order by center_seq desc limit 1 \gset
update public.coag_inclusions set inc_age_18 = true, inc_diagnosis = true, inc_written_consent = true, inc_no_limiting_condition = true,
  inc_hospital_pharmacy_followup = true, exc_unable_without_support = false, exc_unable_visits = false, exc_interfering_trial = false,
  consent_date = current_date - 200 where patient_id = :'vp';
update public.coag_patients set status = 'included' where id = :'vp';
insert into public.coag_visits (patient_id, visit_type, visit_date, modality) values (:'vp', 'baseline', current_date - 190, 'in_person');
select id as vv from public.coag_visits where patient_id = :'vp' and visit_type = 'baseline' \gset
insert into public.coag_stratifications (visit_id, answers) values (:'vv', '{"age":"gt50","low_qol":"yes"}');
select dermapex_test.expect((select model_version = 'CMO-COAG-SEFH-v2.0' from public.coag_stratifications where visit_id = :'vv'), 'una estratificación nueva usa la versión ACTIVA (v2.0)');
select dermapex_test.expect((select (result ->> 'score_min')::int = 3 from public.coag_stratifications where visit_id = :'vv'), 'v2.0 puntúa la calidad de vida (edad 2 + low_qol 1)');
-- Simula una estratificación histórica con v2.1 (solo en esta transacción, como administrador).
reset role;
alter table public.coag_stratifications disable trigger trg_coag_strat_rules;
update public.coag_stratifications set model_version = 'CMO-COAG-SEFH-v2.1', answers = '{"age":"gt50"}' where visit_id = :'vv';
alter table public.coag_stratifications enable trigger trg_coag_strat_rules;
select dermapex_test.as_user('c0a00000-5000-4000-8000-000000000001');
update public.coag_stratifications set answers = '{"age":"gt50","obesity":"yes"}' where visit_id = :'vv';
select dermapex_test.expect((select model_version = 'CMO-COAG-SEFH-v2.1' and (result ->> 'score_min')::int = 3 from public.coag_stratifications where visit_id = :'vv'),
  'una corrección conserva la versión de la fila (v2.1) y NO la recalcula con la activa');
select dermapex_test.expect_fail(format($$update public.coag_stratifications set answers = '{"age":"gt50","low_qol":"yes"}' where visit_id = %L$$, :'vv'),
  'en una estratificación v2.1 la calidad de vida no pertenece al modelo');
rollback;
select 'OK versiones del modelo';
