import { describe, expect, it } from 'vitest';

import {
  ALL_CLINICAL_FIELDS, CLINICAL_SCHEMA_VERSION, CLINICAL_SECTIONS, COMPLEMENT_MIGRATION, COMPLEMENT_TEXT_MAX, POLYPHARMACY_THRESHOLD, buildClinicalPayload, dispensingPercentage, fieldApplies, fieldOffered, fieldState,
  polypharmacyCoherenceNote, preservedHistoricValues, retiredHistoricValues, sanitizeFreeText, type Diagnosis,
} from '../src/domain/clinicalSchema';

const field = (key: string) => ALL_CLINICAL_FIELDS.find((f) => f.key === key)!;
const offeredKeys = (dx: Diagnosis) => ALL_CLINICAL_FIELDS.filter((f) => fieldOffered(f, dx)).map((f) => f.key);

// Variables retiradas del formulario el 09/12/2026 a petición del equipo investigador (apartados 4.1-4.6 de la petición).
const RETIRED = {
  sociosanitarias: ['functional_autonomy', 'disease_knowledge', 'socioeconomic_status', 'family_support', 'hospital_access_difficulty'],
  comorbilidades: ['diabetes', 'hypertension', 'obesity', 'psychological_problems', 'smoking', 'alcohol_use'],
  clinicas: ['hemophilia_severity', 'vwd_type', 'spontaneous_bleeds', 'traumatic_bleeds', 'head_us_score', 'hjhs_score', 'inhibitors', 'joint_pain', 'bleeding_severity_last_year'],
  tratamiento: ['treatment_regimen', 'treatment_type', 'dispensing_mode', 'regimen_changed_since_last_visit'],
  resultados: ['deficient_factor_level', 'half_life_hours', 'auc', 'dose_modified', 'hemostatic_agent_changed', 'factor_needed_for_bleeds'],
};
const ALL_RETIRED = Object.values(RETIRED).flat();

describe('esquema clínico', () => {
  it('cada variable aparece una sola vez y cita su origen (protocolo o petición del equipo investigador)', () => {
    const keys = ALL_CLINICAL_FIELDS.map((f) => f.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(ALL_CLINICAL_FIELDS.every((f) => /^P pp?\. \d/.test(f.source) || (f.provisional && /^Petición del equipo investigador/.test(f.source)) || /^Petición del investigador colaborador \(12\/12\/2026\)$/.test(f.source))).toBe(true);
  });

  it('ninguna variable se ha eliminado del esquema (retirar ≠ borrar): las 47 originales siguen declaradas', () => {
    expect(ALL_CLINICAL_FIELDS.length).toBe(53); // 47 originales + 2 de EVW (provisionales) + 4 detalles condicionales
    expect(CLINICAL_SCHEMA_VERSION).toBe('coamo-clinical-3');
  });
});

describe('retirada de variables del formulario (09/12/2026)', () => {
  it('todas las variables solicitadas quedan retiradas, con fecha y motivo', () => {
    for (const key of ALL_RETIRED) {
      expect(field(key).retired?.since, key).toBe('2026-12-09');
      expect(field(key).retired?.reason.length, key).toBeGreaterThan(10);
    }
  });

  it('ninguna variable retirada se ofrece en ningún diagnóstico', () => {
    for (const dx of ['HA', 'HB', 'EVW'] as const) {
      for (const key of ALL_RETIRED) expect(offeredKeys(dx)).not.toContain(key);
    }
  });

  it('se conservan las variables no retiradas (antropometría, estudios, empleo, actividad física, TIC, años de diagnóstico, ABR, agente, polifarmacia, dispensaciones)', () => {
    const kept = ['weight_kg', 'height_m', 'education_level', 'employment_status', 'physical_activity', 'ict_access', 'years_since_diagnosis',
      'annualized_bleeding_rate', 'hemostatic_agent', 'polypharmacy', 'dispensations_collected', 'dispensations_expected'];
    for (const key of kept) {
      expect(field(key).retired, key).toBeUndefined();
      expect(offeredKeys('HA'), key).toContain(key);
    }
  });

  it('«Enfermedad infecciosa por hemoderivados» se conserva con su identificador y pasa a variables clínicas (sin duplicar la variable)', () => {
    const where = CLINICAL_SECTIONS.filter((s) => s.fields.some((f) => f.key === 'infection_from_blood_products')).map((s) => s.id);
    expect(where).toEqual(['clinical']);
    expect(ALL_CLINICAL_FIELDS.filter((f) => f.key === 'infection_from_blood_products')).toHaveLength(1);
    expect(field('infection_from_blood_products').retired).toBeUndefined();
    for (const dx of ['HA', 'HB', 'EVW'] as const) expect(offeredKeys(dx)).toContain('infection_from_blood_products');
    expect(field('infection_from_blood_products').label).toBe('Enfermedad infecciosa por hemoderivados');
  });

  it('el apartado de resultados terapéuticos y el de comorbilidades no ofrecen ningún campo', () => {
    for (const id of ['therapeutic', 'comorbidities']) {
      const section = CLINICAL_SECTIONS.find((s) => s.id === id)!;
      expect(section.fields.filter((f) => fieldOffered(f, 'HA')), id).toEqual([]);
    }
  });

  it('el guardado NO envía las variables retiradas: un valor histórico nunca se borra ni se sobrescribe', () => {
    const historic = Object.fromEntries(ALL_RETIRED.map((k) => [k, field(k).kind === 'boolean' ? true : field(k).kind === 'enum' ? (field(k) as { options: Array<{ value: string }> }).options[0].value : 1]));
    for (const dx of ['HA', 'HB', 'EVW'] as const) {
      const { payload, errors } = buildClinicalPayload({ ...historic, weight_kg: '70' }, dx);
      expect(errors).toEqual([]);
      for (const key of ALL_RETIRED) expect(key in payload, `${key} en ${dx}`).toBe(false);
      expect(payload.weight_kg).toBe(70);
    }
  });

  it('los valores históricos de las variables retiradas se muestran (solo lectura) y no se pierden', () => {
    const values = { diabetes: true, treatment_regimen: 'prophylaxis', hjhs_score: 12.5, inhibitors: false, weight_kg: 70 };
    const found = retiredHistoricValues(values).map((h) => h.field.key).sort();
    expect(found).toEqual(['diabetes', 'hjhs_score', 'inhibitors', 'treatment_regimen']);
    expect(retiredHistoricValues({ diabetes: null, inhibitors: '' })).toEqual([]);
    expect(preservedHistoricValues(values, 'HA')).toEqual([]); // los retirados no se mezclan con los ocultos por diagnóstico
  });
});

describe('formulario adaptado a la patología', () => {
  const HEMO = ['annualized_joint_bleeding_rate', 'hemophilic_arthropathy', 'target_joint_present', 'target_joint_detail'];
  const VWD = ['mucocutaneous_bleeding', 'anemia_iron_deficiency'];

  it('hemofilia (A y B): ve sangrados articulares, artropatía hemofílica y articulación diana, y NO las de EVW', () => {
    for (const dx of ['HA', 'HB'] as const) {
      for (const key of HEMO) expect(offeredKeys(dx), `${key} ${dx}`).toContain(key);
      for (const key of VWD) expect(offeredKeys(dx), `${key} ${dx}`).not.toContain(key);
    }
  });

  it('EVW: ve sangrados mucocutáneos y anemia/ferropenia, y NO las específicas de hemofilia', () => {
    for (const key of VWD) expect(offeredKeys('EVW')).toContain(key);
    for (const key of HEMO) expect(offeredKeys('EVW')).not.toContain(key);
  });

  it('las variables de EVW son provisionales y dependen de una migración pendiente', () => {
    for (const key of VWD) {
      expect(field(key).provisional).toMatch(/provisional/i);
      expect(field(key).pendingMigration).toBe('20261209120000_coag_clinical_vwd_variables');
      expect(field(key).kind).toBe('boolean');
    }
  });

  it('EVW: guardar no envía las columnas de hemofilia (no se borra el histórico) y los datos de EVW se guardan', () => {
    const historic = { hemophilic_arthropathy: true, target_joint_present: true, target_joint_detail: 'rodilla derecha', annualized_joint_bleeding_rate: 1.5 };
    const { payload, errors } = buildClinicalPayload({ ...historic, mucocutaneous_bleeding: true, anemia_iron_deficiency: false }, 'EVW');
    expect(errors).toEqual([]);
    for (const key of HEMO) expect(key in payload).toBe(false);
    expect(payload.mucocutaneous_bleeding).toBe(true);
    expect(payload.anemia_iron_deficiency).toBe(false);
    expect(preservedHistoricValues(historic, 'EVW').map((h) => h.field.key).sort()).toEqual([...HEMO].sort());
  });

  it('hemofilia: las variables de EVW se guardan vacías (no aplican) y NO generan errores', () => {
    const { payload, errors } = buildClinicalPayload({ mucocutaneous_bleeding: true, anemia_iron_deficiency: true }, 'HB');
    expect(errors).toEqual([]);
    expect(payload.mucocutaneous_bleeding).toBeNull();
    expect(payload.anemia_iron_deficiency).toBeNull();
  });

  it('cambio controlado de diagnóstico HA → EVW: nada se pierde ni genera validaciones', () => {
    const stored = { hemophilic_arthropathy: true, annualized_joint_bleeding_rate: 2, mucocutaneous_bleeding: null };
    const asEvw = buildClinicalPayload(stored, 'EVW');
    expect(asEvw.errors).toEqual([]);
    expect('hemophilic_arthropathy' in asEvw.payload).toBe(false); // el valor previo se conserva en BD
    expect(preservedHistoricValues(stored, 'EVW').map((h) => h.field.key)).toContain('hemophilic_arthropathy');
  });
});

describe('estados «No», «No registrado» y «No aplicable»', () => {
  it('distingue los tres estados y nunca convierte la ausencia en un «No»', () => {
    const joint = field('hemophilic_arthropathy');
    expect(fieldState(joint, 'HA', false)).toBe('recorded'); // «No» es un valor registrado
    expect(fieldState(joint, 'HA', null)).toBe('not_recorded'); // sin dato ≠ No
    expect(fieldState(joint, 'EVW', null)).toBe('not_applicable'); // no corresponde a EVW
    expect(fieldState(field('mucocutaneous_bleeding'), 'HA', null)).toBe('not_applicable');
    expect(fieldState(field('mucocutaneous_bleeding'), 'EVW', null)).toBe('not_recorded');
  });

  it('un valor registrado en un campo hoy no aplicable sigue siendo un valor (histórico), no «No aplicable»', () => {
    expect(fieldState(field('hemophilic_arthropathy'), 'EVW', true)).toBe('recorded');
  });

  it('un formulario vacío no genera ningún error de validación en ningún diagnóstico (los no aplicables no son datos ausentes)', () => {
    for (const dx of ['HA', 'HB', 'EVW'] as const) {
      const { payload, errors } = buildClinicalPayload({}, dx);
      expect(errors).toEqual([]);
      for (const [key, value] of Object.entries(payload)) expect(value, key).toBeNull();
    }
  });
});

describe('buildClinicalPayload', () => {
  it('vacío = no registrado (null), nunca «No» ni cero', () => {
    const { payload, errors } = buildClinicalPayload({ polypharmacy: null, years_since_diagnosis: '', education_level: '' }, 'HA');
    expect(errors).toEqual([]);
    expect(payload.polypharmacy).toBeNull();
    expect(payload.years_since_diagnosis).toBeNull();
    expect(payload.education_level).toBeNull();
  });

  it('convierte números con coma decimal y respeta booleanos', () => {
    const { payload, errors } = buildClinicalPayload({ weight_kg: '80,5', height_m: '1,75', polypharmacy: false, years_since_diagnosis: '3', infection_from_blood_products: true }, 'HA');
    expect(errors).toEqual([]);
    expect(payload).toMatchObject({ weight_kg: 80.5, height_m: 1.75, polypharmacy: false, years_since_diagnosis: 3, infection_from_blood_products: true });
  });

  it('rechaza valores imposibles en lugar de enviarlos', () => {
    const { errors } = buildClinicalPayload({ years_since_diagnosis: '-1', dispensations_collected: '2.5', weight_kg: 'abc', education_level: 'doctorado' }, 'HB');
    expect(errors).toHaveLength(4);
  });

  it('detecta la altura escrita en centímetros', () => {
    expect(buildClinicalPayload({ height_m: '175' }, 'HA').errors).toContain('Altura: indíquela en metros (p. ej., 1,75).');
  });

  it('la localización de la articulación diana solo se envía si hay articulación diana', () => {
    expect(buildClinicalPayload({ target_joint_present: false, target_joint_detail: 'Rodilla' }, 'HA').payload.target_joint_detail).toBeNull();
    expect(buildClinicalPayload({ target_joint_present: true, target_joint_detail: ' Rodilla derecha ' }, 'HA').payload.target_joint_detail).toBe('Rodilla derecha');
  });

  it('fieldApplies describe la aplicabilidad al diagnóstico, independiente de la retirada', () => {
    expect(fieldApplies(field('hemophilia_severity'), 'HA')).toBe(true); // aplicable pero retirada
    expect(fieldOffered(field('hemophilia_severity'), 'HA')).toBe(false);
    expect(fieldApplies(field('vwd_type'), 'HB')).toBe(false);
  });
});

describe('dispensingPercentage (P p. 12)', () => {
  it('recogidas / previstas en %', () => {
    expect(dispensingPercentage(11, 12)).toBe(91.7);
  });
  it('sin dispensaciones previstas o con datos ausentes no hay porcentaje (no se asume 100 %)', () => {
    expect(dispensingPercentage(0, 0)).toBeNull();
    expect(dispensingPercentage(null, 12)).toBeNull();
  });
  it('no trunca valores por encima de 100 (se señalan para revisión)', () => {
    expect(dispensingPercentage(13, 12)).toBe(108.3);
  });
});

// ── Campos complementarios condicionales (12/12/2026, observaciones del investigador colaborador) ─────────────
describe('campos complementarios condicionales', () => {
  const PAIRS: Array<[string, string]> = [
    ['infection_from_blood_products', 'infection_from_blood_products_detail'],
    ['hemophilic_arthropathy', 'hemophilic_arthropathy_joints'],
    ['polypharmacy', 'polypharmacy_count'],
    ['mucocutaneous_bleeding', 'mucocutaneous_bleeding_sites'],
  ];
  const sample = (key: string) => (key === 'polypharmacy_count' ? 6 : 'VHC; VIH');

  it('cada detalle depende de su variable principal, es opcional y cuelga de la migración pendiente', () => {
    for (const [parent, child] of PAIRS) {
      expect(field(child)).toMatchObject({ requires: parent, pendingMigration: COMPLEMENT_MIGRATION });
      expect(field(parent).kind).toBe('boolean');
    }
    expect(field('polypharmacy_count')).toMatchObject({ kind: 'integer', min: 1 });
    expect(CLINICAL_SCHEMA_VERSION).toBe('coamo-clinical-3');
  });

  it('con «Sí» el detalle se envía (varias entradas admitidas); con «No» o sin responder se envía vacío', () => {
    for (const [parent, child] of PAIRS) {
      const dx: Diagnosis = parent === 'mucocutaneous_bleeding' ? 'EVW' : 'HA';
      expect(buildClinicalPayload({ [parent]: true, [child]: sample(child) }, dx).payload[child]).toBe(sample(child));
      expect(buildClinicalPayload({ [parent]: false, [child]: sample(child) }, dx).payload[child]).toBeNull();
      expect(buildClinicalPayload({ [parent]: null, [child]: sample(child) }, dx).payload[child]).toBeNull();
    }
  });

  it('ausencia de respuesta NO se interpreta como «No»: la variable principal sigue siendo null', () => {
    const { payload } = buildClinicalPayload({ polypharmacy: null, polypharmacy_count: 7 }, 'HA');
    expect(payload.polypharmacy).toBeNull();
    expect(payload.polypharmacy_count).toBeNull();
  });

  it('aplicabilidad por diagnóstico: articulaciones solo hemofilia, localización mucocutánea solo EVW, infección y nº de medicamentos en todos', () => {
    expect(offeredKeys('HA')).toContain('hemophilic_arthropathy_joints');
    expect(offeredKeys('EVW')).not.toContain('hemophilic_arthropathy_joints');
    expect(offeredKeys('EVW')).toContain('mucocutaneous_bleeding_sites');
    expect(offeredKeys('HB')).not.toContain('mucocutaneous_bleeding_sites');
    for (const dx of ['HA', 'HB', 'EVW'] as Diagnosis[]) expect(offeredKeys(dx)).toEqual(expect.arrayContaining(['infection_from_blood_products_detail', 'polypharmacy_count']));
  });

  it('EVW: el detalle de articulaciones registrado antes se conserva (no se envía ni se borra)', () => {
    const { payload } = buildClinicalPayload({ hemophilic_arthropathy: true, hemophilic_arthropathy_joints: 'rodilla' }, 'EVW');
    expect('hemophilic_arthropathy_joints' in payload).toBe(false);
    expect(preservedHistoricValues({ hemophilic_arthropathy_joints: 'rodilla' }, 'EVW').map((h) => h.field.key)).toContain('hemophilic_arthropathy_joints');
  });

  describe('número de medicamentos', () => {
    const run = (raw: string | number) => buildClinicalPayload({ polypharmacy: true, polypharmacy_count: raw }, 'HA');
    it('admite solo enteros positivos', () => {
      for (const ok of ['1', '5', 12, ' 8 ']) { const r = run(ok); expect(r.errors).toEqual([]); expect(r.payload.polypharmacy_count).toBe(Number(String(ok).trim())); }
    });
    it('rechaza decimales, negativos, cero, signos, notación científica y letras (y no los envía)', () => {
      for (const bad of ['5.5', '5,5', '-3', '0', '+4', '1e1', 'cinco', '5 meds', '٣']) {
        const r = run(bad);
        expect(r.errors.length, bad).toBe(1);
        if (bad !== '0') expect(r.payload.polypharmacy_count, bad).toBeNull(); // con error de validación la página no envía nada
      }
    });
    it('aviso no bloqueante si no es coherente con la definición del protocolo (≥5); sin aviso en el resto', () => {
      expect(POLYPHARMACY_THRESHOLD).toBe(5);
      expect(polypharmacyCoherenceNote(true, 3)).toMatch(/≥5/);
      expect(polypharmacyCoherenceNote(true, 1)).toMatch(/1 medicamento:/);
      expect(polypharmacyCoherenceNote(true, 5)).toBeNull();
      expect(polypharmacyCoherenceNote(true, '')).toBeNull();
      expect(polypharmacyCoherenceNote(false, 3)).toBeNull();
      expect(polypharmacyCoherenceNote(null, 3)).toBeNull();
      expect(run(3).errors).toEqual([]); // no impide guardar
    });
  });

  describe('textos complementarios', () => {
    it('se sanean (control, saltos y espacios) sin alterar acentos ni escapar HTML', () => {
      expect(sanitizeFreeText('  VHC\n\n;\tVIH\u0000  ')).toBe('VHC ; VIH');
      expect(sanitizeFreeText('Rodilla <derecha> & "tobillo"')).toBe('Rodilla <derecha> & "tobillo"');
      expect(sanitizeFreeText('ñandú')).toBe('ñandú');
    });
    it('admiten varias entradas y hasta el máximo; superarlo es un error y vacío es sin dato', () => {
      const multi = 'rodilla derecha; tobillo izquierdo, codo';
      expect(buildClinicalPayload({ hemophilic_arthropathy: true, hemophilic_arthropathy_joints: multi }, 'HA').payload.hemophilic_arthropathy_joints).toBe(multi);
      expect(buildClinicalPayload({ hemophilic_arthropathy: true, hemophilic_arthropathy_joints: 'x'.repeat(COMPLEMENT_TEXT_MAX) }, 'HA').errors).toEqual([]);
      expect(buildClinicalPayload({ hemophilic_arthropathy: true, hemophilic_arthropathy_joints: 'x'.repeat(COMPLEMENT_TEXT_MAX + 1) }, 'HA').errors.length).toBe(1);
      expect(buildClinicalPayload({ hemophilic_arthropathy: true, hemophilic_arthropathy_joints: '  \n ' }, 'HA').payload.hemophilic_arthropathy_joints).toBeNull();
    });
  });

  it('compatibilidad con registros previos: sin columnas nuevas, ningún detalle aparece como dato y el estado es «no registrado»', () => {
    const legacy = { polypharmacy: true, infection_from_blood_products: true, hemophilic_arthropathy: true };
    expect(fieldState(field('polypharmacy_count'), 'HA', (legacy as Record<string, unknown>).polypharmacy_count)).toBe('not_recorded');
    expect(fieldState(field('mucocutaneous_bleeding_sites'), 'HA', undefined)).toBe('not_applicable');
  });
});
