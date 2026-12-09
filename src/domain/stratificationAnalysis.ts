// Análisis matemático y comparación entre versiones del modelo de estratificación (sin efectos: solo lectura de la
// configuración de stratificationModel.ts y de las variables de stratification.ts). Sirve para verificar que los niveles
// cubren todas las puntuaciones sin solaparse, simular pacientes en los límites y generar la tabla comparativa del informe.
// No inventa pesos ni cortes: cualquier corte alternativo debe pasarse explícitamente (simulación hipotética).

import type { Diagnosis } from './clinicalSchema';
import { STRAT_VARIABLES, applicableVariables, computeStratification, type Dimension, type StratAnswers, type StratVariable } from './stratification';
import { STRATIFICATION_MODELS, modelDef, priorityByCutoffs } from './stratificationModel';

const maxOf = (v: StratVariable) => Math.max(...v.options.map((o) => o.points));
const minOf = (v: StratVariable) => Math.min(...v.options.map((o) => o.points));
const DX: Diagnosis[] = ['HA', 'HB', 'EVW'];
const DIMS: Dimension[] = ['demographic', 'clinical', 'treatment', 'social'];

export type DimensionRange = { dimension: Dimension; min: number; max: number };
export type ScoreRanges = {
  version: string;
  dimensions: DimensionRange[];
  totalMin: number;
  totalMax: number;
  /** Rango de puntuaciones de cada nivel, por los cortes de la versión (o los hipotéticos indicados). */
  levels: Array<{ priority: 1 | 2 | 3; from: number; to: number }>;
};

/** Máximos/mínimos teóricos por dimensión y total, para un diagnóstico (las preguntas exclusivas por diagnóstico no se suman). */
export function scoreRanges(version: string, diagnosis: Diagnosis = 'HA', cutoffs = modelDef(version).cutoffs): ScoreRanges {
  const vars = applicableVariables(diagnosis, version);
  const dimensions = DIMS.map((dimension) => {
    const inDim = vars.filter((v) => v.dimension === dimension);
    return { dimension, min: inDim.reduce((a, v) => a + minOf(v), 0), max: inDim.reduce((a, v) => a + maxOf(v), 0) };
  });
  const totalMin = dimensions.reduce((a, d) => a + d.min, 0);
  const totalMax = dimensions.reduce((a, d) => a + d.max, 0);
  return {
    version, dimensions, totalMin, totalMax,
    levels: [
      { priority: 3, from: totalMin, to: cutoffs.priority2_min - 1 },
      { priority: 2, from: cutoffs.priority2_min, to: cutoffs.priority1_min - 1 },
      { priority: 1, from: cutoffs.priority1_min, to: totalMax },
    ],
  };
}

/**
 * Comprueba que cada puntuación entera entre el mínimo y el máximo teóricos pertenece a EXACTAMENTE un nivel (sin huecos ni
 * solapes) y que los cortes son coherentes (priority2_min < priority1_min ≤ máximo; priority2_min > mínimo).
 */
export function validateCutoffs(version: string, diagnosis: Diagnosis = 'HA', cutoffs = modelDef(version).cutoffs): string[] {
  const problems: string[] = [];
  const r = scoreRanges(version, diagnosis, cutoffs);
  if (!(cutoffs.priority2_min > r.totalMin)) problems.push(`El corte de Prioridad 2 (${cutoffs.priority2_min}) no deja puntuaciones para la Prioridad 3.`);
  if (!(cutoffs.priority2_min < cutoffs.priority1_min)) problems.push('Los cortes están invertidos o coinciden.');
  if (!(cutoffs.priority1_min <= r.totalMax)) problems.push(`El corte de Prioridad 1 (${cutoffs.priority1_min}) supera la puntuación máxima (${r.totalMax}): nadie alcanzaría la Prioridad 1 por puntuación.`);
  for (let score = r.totalMin; score <= r.totalMax; score += 1) {
    const hits = r.levels.filter((l) => score >= l.from && score <= l.to).map((l) => l.priority);
    if (hits.length !== 1) problems.push(`La puntuación ${score} pertenece a ${hits.length} niveles.`);
    else if (hits[0] !== priorityByCutoffs(score, cutoffs)) problems.push(`La puntuación ${score}: el rango y la regla de corte no coinciden.`);
  }
  return problems;
}

export type ComparisonRow = {
  variable: string; dimension: Dimension; questionId: string;
  weightFrom: number | null; weightTo: number | null; maxFrom: number | null; maxTo: number | null; change: string; justification: string;
};

/** Tabla comparativa por pregunta entre dos versiones (pesos máximos; los niveles de respuesta no cambian). */
export function compareVersions(fromVersion: string, toVersion: string): ComparisonRow[] {
  const from = new Set(applicableVariablesAll(fromVersion).map((v) => v.id));
  const to = new Set(applicableVariablesAll(toVersion).map((v) => v.id));
  return STRAT_VARIABLES.map((v) => {
    const inFrom = from.has(v.id);
    const inTo = to.has(v.id);
    const w = maxOf(v);
    return {
      variable: v.modelVariable, dimension: v.dimension, questionId: v.id,
      weightFrom: inFrom ? w : null, weightTo: inTo ? w : null, maxFrom: inFrom ? w : null, maxTo: inTo ? w : null,
      change: inFrom && !inTo ? 'RETIRADA de la puntuación' : !inFrom && inTo ? 'AÑADIDA' : 'sin cambio',
      justification: inFrom && !inTo ? modelDef(toVersion).justification : '',
    };
  });
}

function applicableVariablesAll(version: string): StratVariable[] {
  const seen = new Map<string, StratVariable>();
  for (const dx of DX) for (const v of applicableVariables(dx, version)) seen.set(v.id, v);
  return [...seen.values()];
}

export type Reclassification = { score: number; from: 1 | 2 | 3; to: 1 | 2 | 3 };

/**
 * Pacientes situados en los límites: para cada puntuación v2.0 posible con «calidad de vida = Sí» (−1 punto en v2.1) o sin ella (igual),
 * nivel en cada versión. Solo cambian los pacientes cuya puntuación v2.0 está en un corte y tenían el punto de calidad de vida.
 */
export function qolRemovalReclassifications(fromVersion: string, toVersion: string): Reclassification[] {
  const rf = scoreRanges(fromVersion);
  const out: Reclassification[] = [];
  for (let s = Math.max(1, rf.totalMin + 1); s <= rf.totalMax; s += 1) {
    const before = priorityByCutoffs(s, modelDef(fromVersion).cutoffs);
    const after = priorityByCutoffs(s - 1, modelDef(toVersion).cutoffs);
    if (before !== after) out.push({ score: s, from: before, to: after });
  }
  return out;
}

/**
 * Respuestas de un adulto que suman exactamente `target` puntos (SIN contar «calidad de vida»; con `lowQol` se añade además esa
 * respuesta «Sí», que en v2.0 suma 1 más). Terapia avanzada = No. Sirve para simular pacientes en los límites entre niveles.
 * Selección exacta por programación dinámica (una opción por pregunta): lanza error si la puntuación no es alcanzable.
 */
export function answersForScore(diagnosis: Diagnosis, target: number, version: string, opts: { lowQol?: boolean } = {}): StratAnswers {
  const vars = applicableVariables(diagnosis, version).filter((v) => v.id !== 'low_qol');
  const choices = vars.map((v) => (v.exception === 'pediatric' ? v.options.filter((o) => o.value !== 'lt18') : v.options));
  // reachable[i] = mapa suma → índice de opción elegida en la pregunta i-1 (para reconstruir)
  const reach: Array<Map<number, { prev: number; opt: number }>> = [new Map([[0, { prev: -1, opt: -1 }]])];
  choices.forEach((opts2, i) => {
    const next = new Map<number, { prev: number; opt: number }>();
    for (const sum of reach[i].keys()) {
      opts2.forEach((o, k) => { const t = sum + o.points; if (!next.has(t)) next.set(t, { prev: sum, opt: k }); });
    }
    reach.push(next);
  });
  if (!reach[vars.length].has(target)) throw new Error(`La puntuación ${target} no es alcanzable para un adulto con ${diagnosis} (${version}).`);
  const answers: StratAnswers = {};
  let sum = target;
  for (let i = vars.length; i >= 1; i -= 1) {
    const step = reach[i].get(sum)!;
    answers[vars[i - 1].id] = choices[i - 1][step.opt].value;
    sum = step.prev;
  }
  answers.advanced_therapy = 'no';
  if (applicableVariables(diagnosis, version).some((v) => v.id === 'low_qol')) answers.low_qol = opts.lowQol ? 'yes' : 'no';
  return answers;
}

export const MODEL_VERSIONS = Object.keys(STRATIFICATION_MODELS);

export { computeStratification };
