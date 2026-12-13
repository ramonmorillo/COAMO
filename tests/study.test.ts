import { describe, expect, it } from 'vitest';

import { daysBetween, formatDate, inclusionGaps as inclusionGapsIn, type InclusionRecord } from '../src/domain/study';
import { STRAT_VARIABLES } from '../src/domain/stratification';

// Los escenarios históricos del protocolo (≥18) se fijan en ELIG-v1; los de la ampliación pasan V2 explícitamente.
const inclusionGaps = (r: Parameters<typeof inclusionGapsIn>[0], p: Parameters<typeof inclusionGapsIn>[1], v: string = 'ELIG-v1-adult18') => inclusionGapsIn(r, p, v);

const complete: InclusionRecord = {
  inc_age_18: true,
  inc_diagnosis: true,
  inc_written_consent: true,
  inc_no_limiting_condition: true,
  inc_hospital_pharmacy_followup: true,
  exc_unable_without_support: false,
  exc_unable_visits: false,
  exc_interfering_trial: false,
  questionnaire_support: 'family_or_caregiver',
  consent_date: '2026-10-01',
  consent_version: 'v1.0',
  verified_in_clinical_record: true,
};
const adult = { age_at_inclusion: 40, sex: 'male' };

describe('inclusionGaps (protocolo p. 9; misma regla que la base de datos)', () => {
  it('todos los criterios cumplidos y consentimiento con fecha → incluible, aunque haya apoyo en cuestionarios', () => {
    expect(inclusionGaps(complete, adult)).toEqual([]);
  });

  it('un criterio de inclusión sin confirmar bloquea', () => {
    expect(inclusionGaps({ ...complete, inc_hospital_pharmacy_followup: null }, adult)).toHaveLength(1);
  });

  it('un criterio de exclusión presente o sin evaluar bloquea', () => {
    expect(inclusionGaps({ ...complete, exc_interfering_trial: true }, adult)[0]).toMatch(/exclusión presente/);
    expect(inclusionGaps({ ...complete, exc_unable_visits: null }, adult)[0]).toMatch(/sin evaluar/);
  });

  it('sin fecha de consentimiento, menor de 18 o sin sexo no se incluye', () => {
    expect(inclusionGaps({ ...complete, consent_date: null }, adult)).toEqual(['Falta la fecha del consentimiento escrito.']);
    expect(inclusionGaps(complete, { age_at_inclusion: 17, sex: 'female' })).toEqual(['El paciente es menor de 18 años.']);
    expect(inclusionGaps(complete, { age_at_inclusion: 40, sex: null })).toEqual(['Falta el sexo del paciente.']);
  });
});

describe('fechas', () => {
  it('formatea ISO a dd/mm/aaaa sin desplazamiento de zona horaria', () => {
    expect(formatDate('2026-10-07')).toBe('07/10/2026');
    expect(formatDate(null)).toBe('—');
  });
  it('cuenta días entre fechas, incluido el cambio de año', () => {
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2027-02-01', '2026-02-01')).toBe(-365);
  });
});

// ── Fase 2: elegibilidad por edad y transición (protocolo p. 9; HIP/CI solo de adultos v2 25/09/2026) ──
// El protocolo aprobado incluye solo pacientes ≥ 18 años; no prevé menores en transición ni un consentimiento de
// menores. La transición pediátrico-adulto es una VARIABLE del modelo CMO para pacientes ya incluidos (≥ 18 años),
// no una vía de inclusión. Misma regla en la BD: coag_private.inclusion_ready exige age_at_inclusion >= 18.


describe('escenarios de elegibilidad (fase 2)', () => {
  it('adulto elegible: incluible', () => {
    expect(inclusionGaps(complete, { age_at_inclusion: 18, sex: 'female' })).toEqual([]);
  });
  it('adulto no elegible (criterio de exclusión presente): no incluible, con motivo explícito', () => {
    const gaps = inclusionGaps({ ...complete, exc_unable_without_support: true }, { age_at_inclusion: 45, sex: 'male' });
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatch(/Criterio de exclusión presente/);
  });
  it('menor «en transición»: el protocolo no lo autoriza → no incluible aunque el resto se cumpla', () => {
    const gaps = inclusionGaps(complete, { age_at_inclusion: 17, sex: 'male' });
    expect(gaps).toEqual(['El paciente es menor de 18 años.']);
  });
  it('menor excluido: además el criterio «Edad ≥ 18» no puede darse por cumplido', () => {
    const gaps = inclusionGaps({ ...complete, inc_age_18: false }, { age_at_inclusion: 12, sex: 'female' });
    expect(gaps).toContain('El paciente es menor de 18 años.');
    expect(gaps.some((g) => /Edad ≥ 18 años/.test(g))).toBe(true);
  });
  it('la transición es una variable del modelo para incluidos (≥ 18), sin efecto en la elegibilidad', () => {
    const t = STRAT_VARIABLES.find((v) => v.id === 'transition')!;
    expect(t.hint).toMatch(/No modifica la elegibilidad/);
    expect(t.options.find((o) => o.value === 'yes')!.points).toBe(4);
  });
});

// ── Criterios ampliados ELIG-v2-transition (09/12/2026): IMPLEMENTADOS Y PROBADOS, NO ACTIVOS ──
// Condición de activación: enmienda del protocolo y HIP/CI de menores aprobadas por el CEIm. Mientras tanto la versión activa es v1.

import { ageCriterion, eligibilityVersionLabel } from '../src/domain/study';
import { suggestFromClinical } from '../src/domain/stratification';
import { ACTIVE_ELIGIBILITY_VERSION, ELIGIBILITY_VERSIONS } from '../src/domain/stratificationModel';

const V2 = 'ELIG-v2-transition';
const minor = (age = 16) => ({ age_at_inclusion: age, sex: 'female' });

describe('configuración de los criterios de elegibilidad', () => {
  it('rige ELIG-v1-adult18; la ampliación no está activa', () => {
    expect(ACTIVE_ELIGIBILITY_VERSION).toBe('ELIG-v1-adult18');
    expect(ELIGIBILITY_VERSIONS['ELIG-v1-adult18'].status).toBe('active');
    expect(ELIGIBILITY_VERSIONS[V2].status).toBe('prepared_pending_approval');
    expect(ELIGIBILITY_VERSIONS[V2].approval).toMatch(/CEIm/);
    expect(eligibilityVersionLabel()).toMatch(/≥ 18/);
  });

  it('con los criterios vigentes, un menor con transición documentada NO es incluible (comportamiento sin cambios)', () => {
    expect(inclusionGapsIn({ ...complete, inc_pediatric_transition: true, minor_consent_documented: true }, minor(17))).toEqual(['El paciente es menor de 18 años.']);
    expect(inclusionGapsIn(complete, { age_at_inclusion: 18, sex: 'male' })).toEqual([]);
  });
});

describe('criterio de edad ampliado (ELIG-v2-transition)', () => {
  it('adulto de 18 años y adulto mayor de 18: cumplen la edad y son incluibles como hasta ahora', () => {
    for (const age of [18, 19, 45, 90]) {
      expect(ageCriterion(age, null, V2)).toBe('meets_age');
      expect(inclusionGaps(complete, { age_at_inclusion: age, sex: 'male' }, V2)).toEqual([]);
    }
  });

  it('menor con transición documentada: cumple el criterio ampliado, pero hace falta el consentimiento específico de menores', () => {
    const rec = { ...complete, inc_age_18: false, inc_pediatric_transition: true };
    expect(ageCriterion(17, true, V2)).toBe('meets_extended');
    const gaps = inclusionGaps(rec, minor(17), V2);
    expect(gaps).toEqual(['Menor de 18 años: falta documentar el consentimiento específico para menores (el consentimiento de adultos no es aplicable).']);
    expect(inclusionGaps({ ...rec, minor_consent_documented: true }, minor(17), V2)).toEqual([]);
  });

  it('cumplir el criterio de edad no implica cumplir el resto: otros criterios pendientes siguen bloqueando', () => {
    const rec = { ...complete, inc_age_18: false, inc_pediatric_transition: true, minor_consent_documented: true, inc_hospital_pharmacy_followup: null, exc_interfering_trial: true };
    const gaps = inclusionGaps(rec, minor(15), V2);
    expect(gaps).toHaveLength(2);
    expect(gaps.join(' ')).toMatch(/seguimiento en consulta externa/);
    expect(gaps.join(' ')).toMatch(/exclusión presente/);
  });

  it('menor SIN transición asistencial: no cumple', () => {
    expect(ageCriterion(17, false, V2)).toBe('not_met');
    expect(inclusionGaps({ ...complete, inc_age_18: false, inc_pediatric_transition: false }, minor(17), V2))
      .toEqual(['Menor de 18 años sin transición asistencial pediátrico-adulto: no cumple el criterio de edad ampliado.']);
  });

  it('menor con la información de transición NO registrada: evaluación pendiente (ni cumple ni se excluye)', () => {
    for (const unknown of [null, undefined]) {
      expect(ageCriterion(17, unknown, V2)).toBe('pending');
      expect(inclusionGaps({ ...complete, inc_age_18: false, inc_pediatric_transition: unknown }, minor(17), V2))
        .toEqual(['Menor de 18 años: falta registrar si está en transición asistencial pediátrico-adulto (evaluación pendiente).']);
    }
  });

  it('el consentimiento de adultos no se asume para menores (aunque conste fecha y versión del de adultos)', () => {
    const rec = { ...complete, inc_age_18: false, inc_pediatric_transition: true, minor_consent_documented: null };
    expect(inclusionGaps(rec, minor(17), V2).join(' ')).toMatch(/consentimiento específico para menores/);
  });

  it('paciente previamente incluido con criterios históricos: se evalúa con los criterios con que se incluyó (v1), sin cambiar el resultado', () => {
    const historic = { ...complete }; // sin columnas nuevas (registro anterior a la migración)
    expect(inclusionGaps(historic, adult)).toEqual(inclusionGaps(historic, adult, 'ELIG-v1-adult18'));
    expect(inclusionGaps(historic, adult)).toEqual([]);
    expect('inc_pediatric_transition' in historic).toBe(false);
  });
});

describe('transición: una sola fuente (sin doble registro)', () => {
  it('la estratificación propone «transición» desde la elegibilidad, no la pregunta aparte', () => {
    expect(suggestFromClinical(17, null, { inc_pediatric_transition: true }).transition).toMatchObject({ value: 'yes' });
    expect(suggestFromClinical(17, null, { inc_pediatric_transition: false }).transition).toMatchObject({ value: 'no' });
  });
  it('sin dato de transición no se propone nada (ausente ≠ «No»)', () => {
    expect(suggestFromClinical(17, null, { inc_pediatric_transition: null }).transition).toBeUndefined();
    expect(suggestFromClinical(40, null, null).transition).toBeUndefined();
  });
});
