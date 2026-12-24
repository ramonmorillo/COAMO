// Indicadores técnicos de análisis y exportación minimizada. No modifica registros ni decide la población del SAP.
import { INCLUSION_CRITERIA, EXCLUSION_CRITERIA } from '../../domain/study';
import { STRATIFICATION_MODELS } from '../../domain/stratificationModel';
import { STRAT_VARIABLES } from '../../domain/stratification';
import { INSTRUMENT_CODES, instrumentItems, instrumentVersion, type InstrumentCode } from '../../domain/questionnaires/instruments';
import type { RawData } from './datasets';
import type { ColumnSpec, Dataset } from './spec';

type Row = Record<string, unknown>;
const yesNo = { '1': 'Sí', '0': 'No' };
const col = (name: string, label: string, type: ColumnSpec['type'], extra: Partial<ColumnSpec> = {}): ColumnSpec =>
  ({ name, label, type, source: 'derivada', ...extra });
const flag = (name: string, label: string, rule: string) => col(name, label, 'boolean', { values: yesNo, rule });
const eligibilityCols = [
  col('elegibilidad_version_analisis', 'Versión de criterios aplicada a esta comprobación', 'string'),
  col('elegibilidad_estado', 'Comprobación de criterios de elegibilidad', 'string', { values: { cumple: 'Cumple criterios registrados', no_cumple: 'Algún incumplimiento', indeterminada: 'Datos insuficientes' } }),
  flag('cohorte_analitica', 'Candidato técnico a cohorte analítica (rev. SAP)', 'Criterios completos, estado incluido/completado/pérdida de seguimiento. Retirados, no incluidos y cribados separados; no sustituye al SAP.'),
  ...[...INCLUSION_CRITERIA, ...EXCLUSION_CRITERIA].map(k => col(k.key, k.label, 'boolean', { values: yesNo, source: 'coag_inclusions.' + k.key })),
];
export function eligibility(p: Row, i?: Row): Row {
  const age = p.age_at_inclusion;
  const knownAge = typeof age === 'number' && Number.isFinite(age);
  const violated = (knownAge && Number(age) < 18) || INCLUSION_CRITERIA.some(k => i?.[k.key] === false) ||
    EXCLUSION_CRITERIA.some(k => i?.[k.key] === true) ||
    (p.diagnosis != null && !['HA', 'HB', 'EVW'].includes(String(p.diagnosis)));
  const incomplete = !knownAge || !p.sex || !p.diagnosis || !i?.consent_date ||
    INCLUSION_CRITERIA.some(k => i?.[k.key] !== true) || EXCLUSION_CRITERIA.some(k => i?.[k.key] !== false);
  const state = violated ? 'no_cumple' : incomplete ? 'indeterminada' : 'cumple';
  return { elegibilidad_version_analisis: 'ELIG-v1-adult18', elegibilidad_estado: state,
    cohorte_analitica: state === 'cumple' && ['included', 'completed', 'lost_to_followup'].includes(String(p.status)),
    ...Object.fromEntries([...INCLUSION_CRITERIA, ...EXCLUSION_CRITERIA].map(k => [k.key, typeof i?.[k.key] === 'boolean' ? i?.[k.key] : null])) };
}

export const PAIR_METRICS = [
  { id: 'iexpac', score: 'iexpac_global', prefix: 'iexpac', min: 0, max: 10 },
  { id: 'eq5d', score: 'eq5d_eva', prefix: 'eq5d', min: 0, max: 100 },
  { id: 'vprn', score: 'vprn_total', prefix: 'vprn', min: 24, max: 120 },
  { id: 'vpro', score: 'vpro_total', prefix: 'vpro', min: 24, max: 120 },
  { id: 'cmo', score: 'cmo_puntuacion', prefix: 'cmo', min: 0, max: 59 },
  { id: 'prioridad', score: 'cmo_prioridad', prefix: 'cmo', min: 1, max: 3 },
  { id: 'evasaf', score: 'evasaf_suma_descriptiva', prefix: 'evasaf', min: 10, max: 50 },
] as const;
const pairReasons = { valido: 'Par válido', no_cohorte: 'No candidato a cohorte', visitas_invalidas: 'Visitas ausentes, duplicadas, no realizadas o cronología inválida',
  fuera_ventana: 'VF fuera de ventana', ventana_desconocida: 'Ventana no confirmada', no_aplica: 'No aplicable al menos en una visita',
  falta_registro: 'Falta registro o no completado', puntuacion_invalida: 'Puntuación ausente, fuera de rango o instrumento incompleto', version_incompatible: 'Versión distinta o ausente' };
const pairCols = [
  flag('par_temporal_valido', 'V0/VF realizadas y en ventana del protocolo', 'Una basal y una final no anuladas, realizadas, fechas en orden y no futuras; ventana de 12 meses ±1 mes confirmada. Independiente de elegibilidad.'),
  col('par_temporal_estado', 'Estado de la comparación temporal', 'string', { values: pairReasons }),
  ...PAIR_METRICS.flatMap(m => [
    flag('par_' + m.id + '_valido', 'Par comparable: ' + m.score, 'Candidato a cohorte, par temporal válido, registros completados, ambas puntuaciones en rango y versiones conocidas iguales. EVASAF solo descriptiva.'),
    col('par_' + m.id + '_estado', 'Estado de comparabilidad: ' + m.score, 'string', { values: pairReasons }),
    col('delta_' + m.id + '_valido', 'VF menos V0: ' + m.score, 'decimal', { rule: 'Solo si par_' + m.id + '_valido = 1. EVASAF no validada; prioridad es ordinal, no una escala continua.' }),
  ]),
];
function temporal(row: Row, visits: Row[], today: string): keyof typeof pairReasons {
  const base = visits.filter(v => v.visit_type === 'baseline' && v.status !== 'cancelled');
  const end = visits.filter(v => v.visit_type === 'final' && v.status !== 'cancelled');
  if (base.length !== 1 || end.length !== 1 || row.estado_v0 !== 'completed' || row.estado_vf !== 'completed' ||
    typeof row.fecha_v0 !== 'string' || typeof row.fecha_vf !== 'string' || row.fecha_v0 >= row.fecha_vf || row.fecha_vf > today ||
    (typeof row.inclusion_date === 'string' && row.fecha_v0 < row.inclusion_date)) return 'visitas_invalidas';
  return row.final_in_window === true ? 'valido' : row.final_in_window === false ? 'fuera_ventana' : 'ventana_desconocida';
}
const versionKnown = (x: unknown): x is string => typeof x === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(x);
const same = (a: unknown, b: unknown) => versionKnown(a) && a === b;
export function pairIndicators(row: Row, visits: Row[], today: string): Row {
  const t = temporal(row, visits, today);
  const out: Row = { par_temporal_valido: t === 'valido', par_temporal_estado: t };
  for (const m of PAIR_METRICS) {
    const a = row[m.score + '_v0'], b = row[m.score + '_vf'];
    const validValue = (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x >= m.min && x <= m.max;
    const requiredItems = m.id === 'iexpac' ? ['iexpac_n_respondidos',11] as const : m.id === 'eq5d' ? ['eq5d_n_dimensiones',5] as const : m.id === 'vprn' || m.id === 'vpro' ? [m.prefix+'_n_respondidos',24] as const : null;
    const completeItems = !requiredItems || (row[requiredItems[0]+'_v0'] === requiredItems[1] && row[requiredItems[0]+'_vf'] === requiredItems[1]);
    const s0 = row[m.prefix + '_estado_v0'], sf = row[m.prefix + '_estado_vf'];
    const instrument = ({ iexpac: 'IEXPAC', eq5d: 'EQ5D3L', vprn: 'VERITAS_PRN', vpro: 'VERITAS_PRO', evasaf: 'EVASAF' } as const)[m.prefix as 'iexpac' | 'eq5d' | 'vprn' | 'vpro' | 'evasaf'];
    const v0 = row[m.prefix + '_version_v0'];
    const scoring = row[m.prefix + '_version_calculo_v0'];
    const recognized = m.prefix === 'cmo' ? typeof v0 === 'string' && Object.prototype.hasOwnProperty.call(STRATIFICATION_MODELS, v0) :
      !!instrument && (v0 === instrumentVersion(instrument, 'self') || v0 === instrumentVersion(instrument, 'interviewer')) &&
      (m.prefix === 'vprn' || m.prefix === 'vpro' ? scoring === 'coamo-q-2' : scoring === 'coamo-q-1' || scoring === 'coamo-q-2');
    const versions = recognized && same(v0, row[m.prefix + '_version_vf']) &&
      (m.prefix === 'cmo' || same(scoring, row[m.prefix + '_version_calculo_vf']));
    let state: keyof typeof pairReasons = 'valido';
    if (row.cohorte_analitica !== true) state = 'no_cohorte';
    else if (t !== 'valido') state = t;
    else if (s0 === 'not_applicable' || sf === 'not_applicable') state = 'no_aplica';
    else if (s0 !== 'completed' || sf !== 'completed') state = 'falta_registro';
    else if (!validValue(a) || !validValue(b) || !completeItems) state = 'puntuacion_invalida';
    else if (!versions) state = 'version_incompatible';
    out['par_' + m.id + '_estado'] = state;
    out['par_' + m.id + '_valido'] = state === 'valido';
    out['delta_' + m.id + '_valido'] = state === 'valido' ? Math.round((Number(b) - Number(a)) * 10000) / 10000 : null;
  }
  return out;
}

export function enrichAnalysis(datasets: Dataset[], raw: RawData, today: string): Dataset[] {
  const inclusion = new Map(raw.inclusions.map(i => [i.patient_id, i]));
  const patients = new Map(raw.patients.map(p => [p.study_code, p]));
  const visits = new Map<unknown, Row[]>();
  for (const v of raw.visits) visits.set(v.patient_id, [...(visits.get(v.patient_id) ?? []), v]);
  const elig = (code: unknown) => { const p = patients.get(code); return eligibility(p ?? {}, inclusion.get(p?.id)); };
  const wide = datasets.find(d => d.id === 'wide_pacientes')!;
  wide.columns.push(...eligibilityCols, ...pairCols);
  wide.rows = wide.rows.map(r => {
    const base = { ...r, ...elig(r.study_code) };
    return { ...base, ...pairIndicators(base, visits.get(patients.get(r.study_code)?.id) ?? [], today) };
  });
  const long = datasets.find(d => d.id === 'long_visitas')!;
  long.columns.push(...eligibilityCols);
  long.rows = long.rows.map(r => ({ ...r, ...elig(r.study_code) }));
  const evolution = datasets.find(d => d.id === 'evolucion')!;
  const wideByStudy = new Map(wide.rows.map(r => [r.study_code, r]));
  evolution.columns.push(...eligibilityCols.slice(0,3),
    flag('par_v0_vf_valido', 'Comparación basal-final válida del indicador', 'Solo se evalúa en VF; ver indicadores técnicos WIDE.'),
    col('delta_v0_vf_valido', 'Diferencia válida frente a V0', 'decimal', {rule:'Solo VF cuando par_v0_vf_valido = 1.'}));
  evolution.rows = evolution.rows.map(r => {
    const w = wideByStudy.get(r.study_code);
    const m = PAIR_METRICS.find(metric => metric.score === r.indicador);
    const flagValue = r.visit_type === 'final' && m ? w?.['par_'+m.id+'_valido'] ?? null : null;
    return {...r, ...Object.fromEntries(eligibilityCols.slice(0,3).map(c => [c.name, w?.[c.name] ?? null])),
      par_v0_vf_valido: flagValue, delta_v0_vf_valido: flagValue === true && m ? w?.['delta_'+m.id+'_valido'] ?? null : null};
  });
  return datasets;
}

// Proyección por tipo y vocabulario declarado: nunca copia fechas, UUID, JSON ni texto clínico abierto.
const numeric = (c: ColumnSpec) => ['integer', 'decimal', 'boolean'].includes(c.type);
const version = (c: ColumnSpec) => /(?:^|_)version(?:_calculo)?(?:_v[0f])?$/.test(c.name);
const coded = (c: ColumnSpec) => c.type === 'string' && !!c.values;
const keepMain = (c: ColumnSpec) => (numeric(c) && !/_cambio_vf_v0$/.test(c.name)) || coded(c) || (version(c) && c.name !== 'consent_version') ||
  ['study_code', 'center_code', 'elegibilidad_version_analisis'].includes(c.name) || /^eq5d_perfil(?:_v[0f])?$/.test(c.name);
const safeValue = (c: ColumnSpec, r: Row): unknown => {
  const x = r[c.name];
  if (x == null) return null;
  if (numeric(c)) return x;
  if (coded(c)) return Object.prototype.hasOwnProperty.call(c.values, String(x)) ? x : null;
  if (c.name === 'study_code') {
    if (typeof x !== 'string' || !/^COAMO-\d+-\d+$/.test(x)) throw new Error('Código de estudio inesperado: revisar antes de exportar estadística.');
    return x;
  }
  if (c.name === 'center_code') return typeof x === 'string' && /^[A-Z0-9_-]{1,20}$/.test(x) ? x : null;
  if (version(c) || c.name === 'elegibilidad_version_analisis') return versionKnown(x) ? x : null;
  if (/^eq5d_perfil/.test(c.name)) return typeof x === 'string' && /^[1-3]{5}$/.test(x) ? x : null;
  if (c.name === 'instrument_code') return INSTRUMENT_CODES.includes(x as InstrumentCode) ? x : null;
  if (c.name === 'item') return INSTRUMENT_CODES.includes(r.instrument_code as InstrumentCode) &&
    instrumentItems(r.instrument_code as InstrumentCode).some(i => i.code === x) ? x : null;
  if (c.name === 'pregunta') return STRAT_VARIABLES.some(v => v.id === x) ? x : null;
  if (c.name === 'respuesta') return STRAT_VARIABLES.find(v => v.id === r.pregunta)?.options.some(o => o.value === x) ? x : null;
  return null;
};
export function statisticalDatasets(datasets: Dataset[]): Dataset[] {
  const sequence = new Map<unknown, number>();
  const counters = new Map<unknown, number>();
  for (const r of datasets.find(d => d.id === 'long_visitas')!.rows) {
    const next = (counters.get(r.study_code) ?? 0) + 1;
    counters.set(r.study_code, next);
    sequence.set(r.visit_id, next);
  }
  const seqCol = col('visita_numero', 'Orden de visita dentro del paciente y extracción', 'integer', { rule: 'Orden cronológico y desempate interno; puede cambiar en otra extracción. Enlace study_code + visita_numero.' });
  return datasets.filter(d => ['wide_pacientes', 'long_visitas', 'cuestionarios_items', 'estratificaciones_respuestas'].includes(d.id)).map(d => {
    const main = d.id === 'wide_pacientes' || d.id === 'long_visitas';
    const wide = d.id === 'wide_pacientes';
    const allowed = d.id === 'cuestionarios_items' ? ['study_code','visit_type','instrument_code','instrument_version','scoring_version','status','item','valor','aplica','puntos'] :
      ['study_code','visit_type','model_version','status','pregunta','dimension','respuesta','puntos','coincide_con_sugerencia'];
    const columns = d.columns.filter(c => main ? keepMain(c) : allowed.includes(c.name));
    const key = wide ? ['study_code'] : ['study_code','visita_numero', ...(main ? [] : d.id === 'cuestionarios_items' ? ['instrument_code','item'] : ['pregunta'])];
    const rows = d.rows.map(r => {
      const row = Object.fromEntries(columns.map(c => [c.name, safeValue(c, r)]));
      if (!wide) row.visita_numero = sequence.get(r.visit_id) ?? null;
      if (key.some(k => row[k] == null)) throw new Error('Clave no válida en ' + d.id + ': revisar datos antes de exportar estadística.');
      return row;
    });
    return { ...d, key, columns: wide ? columns : [...columns, seqCol], rows };
  });
}

export function observedVersions(raw: RawData) {
  const counts = (rows: Row[], keys: string[]) => {
    const map = new Map<string, number>();
    for (const r of rows) {
      const k = JSON.stringify(keys.map(key => versionKnown(r[key]) ? r[key] : null));
      map.set(k, (map.get(k) ?? 0) + 1);
    }
    return [...map.entries()].map(([key, count]) => ({ ...Object.fromEntries(keys.map((k, i) => [k, JSON.parse(key)[i]])), count }));
  };
  return { stratifications: counts(raw.stratifications, ['model_version']), questionnaires: counts(raw.questionnaires, ['instrument_code','instrument_version','scoring_version']) };
}

/** Scripts autocontenidos con la importación exacta de cada ZIP y análisis sin imputación. */
export function analysisSyntax(wide: Dataset, importSyntax: string): Array<{ name: string; syntax: string }> {
  const has = (name: string) => wide.rows.some(r => r[name] != null);
  const vars = (names: string[]) => names.filter(has).join(' ');
  const freq = (names: string[]) => wide.rows.length && names.length ? 'FREQUENCIES VARIABLES=' + names.join(' ') + '.\n' : '';
  const desc = (names: string[]) => vars(names) ? 'DESCRIPTIVES VARIABLES=' + vars(names) + ' /STATISTICS=MEAN STDDEV MIN MAX.\n' : '';
  const cohortCount = wide.rows.filter(r => r.cohorte_analitica === true).length;
  const descriptive = '* Auditoría de inclusión: todos los registros.\n' +
    freq(['status','elegibilidad_estado','cohorte_analitica','center_code','final_in_window','par_temporal_estado']) +
    '* Descripción basal de candidatos técnicos; revisar población definitiva en SAP.\n' +
    (cohortCount ? 'TEMPORARY.\nSELECT IF (cohorte_analitica=1).\n' + freq(['sex','diagnosis','center_code','cmo_prioridad_v0']) +
      'TEMPORARY.\nSELECT IF (cohorte_analitica=1).\n' + desc(['age_at_inclusion','iexpac_global_v0','eq5d_eva_v0','cmo_puntuacion_v0','vprn_total_v0','vpro_total_v0','evasaf_suma_descriptiva_v0']) : '* Sin candidatos técnicos en esta extracción.\n');
  const missing = '* Recuento de estados por instrumento: no aplicable, no realizado, pendiente y no registrado se distinguen.\n' +
    freq(['elegibilidad_estado','estado_v0','estado_vf','par_temporal_estado', ...['iexpac','eq5d','vprn','vpro','evasaf','cmo'].flatMap(p => [p+'_estado_v0',p+'_estado_vf']),
      ...PAIR_METRICS.map(m => 'par_'+m.id+'_estado')]) +
    '* N válido y N perdido por puntuación, sin imputar. Consultar estados para separar no aplicable.\n' +
    // FREQUENCIES sin tabla de valores mantiene las estadísticas N válidos / perdidos.
    (wide.rows.length ? 'FREQUENCIES VARIABLES='+PAIR_METRICS.flatMap(m => [m.score+'_v0',m.score+'_vf']).join(' ')+' /FORMAT=NOTABLE.\n' : '');
  let paired = '* Comparación basal-final restringida a pares técnicos válidos, sin imputación.\n' +
    '* IEXPAC es variable principal; otras comparaciones son descriptivas hasta aprobar SAP.\n' + freq(PAIR_METRICS.map(m => 'par_'+m.id+'_estado'));
  for (const m of PAIR_METRICS) {
    paired += '* ' + m.score + ': ' + wide.rows.filter(r => r['par_'+m.id+'_valido'] === true).length + ' pares técnicos válidos en esta extracción.\n';
    if (!wide.rows.some(r => r['par_'+m.id+'_valido'] === true)) continue;
    paired += 'TEMPORARY.\nSELECT IF (par_'+m.id+'_valido=1).\n';
    paired += m.id === 'prioridad' ? 'CROSSTABS /TABLES=cmo_prioridad_v0 BY cmo_prioridad_vf /CELLS=COUNT.\n' :
      'DESCRIPTIVES VARIABLES='+m.score+'_v0 '+m.score+'_vf delta_'+m.id+'_valido /STATISTICS=MEAN STDDEV MIN MAX.\n';
    if (m.id === 'iexpac') paired += '* Opcional tras aprobar SAP y comprobar supuestos: quitar el asterisco y espacio inicial a las tres líneas del método elegido.\n' +
      '* TEMPORARY.\n* SELECT IF (par_iexpac_valido=1).\n* T-TEST PAIRS=iexpac_global_v0 WITH iexpac_global_vf (PAIRED) /CRITERIA=CI(.95).\n' +
      '* TEMPORARY.\n* SELECT IF (par_iexpac_valido=1).\n* NPAR TESTS /WILCOXON=iexpac_global_v0 WITH iexpac_global_vf (PAIRED).\n';
  }
  return [{ name:'analisis_descriptivo', syntax:importSyntax+descriptive }, { name:'analisis_datos_perdidos', syntax:importSyntax+missing }, { name:'analisis_basal_final', syntax:importSyntax+paired }];
}
