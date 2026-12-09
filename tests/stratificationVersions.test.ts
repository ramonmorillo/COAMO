import { describe, expect, it } from 'vitest';

import { computeStratification, PRIORITY_1_CUTOFF, PRIORITY_2_CUTOFF, STRATIFICATION_MODEL_VERSION, STRATIFICATION_RULES, STRAT_VARIABLES } from '../src/domain/stratification';
import {
  answersForScore, compareVersions, qolRemovalReclassifications, scoreRanges, validateCutoffs,
} from '../src/domain/stratificationAnalysis';
import { ACTIVE_STRATIFICATION_MODEL, STRATIFICATION_MODELS, modelDef } from '../src/domain/stratificationModel';

const V0 = 'CMO-COAG-SEFH-v2.0';
const V1 = 'CMO-COAG-SEFH-v2.1';
const DX = ['HA', 'HB', 'EVW'] as const;

describe('registro de versiones: fuente única de umbrales y pesos', () => {
  it('la versión activa es la v2.1 (decisión del IP 09/12/2026); la v2.0 queda como histórica', () => {
    expect(ACTIVE_STRATIFICATION_MODEL).toBe(V1);
    expect(STRATIFICATION_MODEL_VERSION).toBe(V1);
    expect(STRATIFICATION_MODELS[V0].status).toBe('superseded');
    expect(STRATIFICATION_MODELS[V1].status).toBe('active');
    expect(() => modelDef('inexistente')).toThrow();
  });

  it('los cortes exportados y los de STRATIFICATION_RULES salen del registro (sin valores duplicados)', () => {
    expect(PRIORITY_1_CUTOFF).toBe(STRATIFICATION_MODELS[V0].cutoffs.priority1_min);
    expect(PRIORITY_2_CUTOFF).toBe(STRATIFICATION_MODELS[V0].cutoffs.priority2_min);
    for (const v of [V0, V1]) expect(STRATIFICATION_RULES[v].cutoffs).toEqual(STRATIFICATION_MODELS[v].cutoffs);
  });

  it('NO se han modificado los puntos de corte (no existe decisión documentada sobre nuevos valores)', () => {
    expect(STRATIFICATION_MODELS[V0].cutoffs).toEqual({ priority1_min: 28, priority2_min: 20 });
    expect(STRATIFICATION_MODELS[V1].cutoffs).toEqual({ priority1_min: 28, priority2_min: 20 });
  });
});

describe('matemática de puntuaciones y niveles', () => {
  it('v2.0: máximos por dimensión 3/25/15/16 y total 59 en los tres diagnósticos', () => {
    for (const dx of DX) {
      const r = scoreRanges(V0, dx);
      expect(r.dimensions.map((d) => d.max)).toEqual([3, 25, 15, 16]);
      expect(r.totalMax).toBe(59);
      expect(r.totalMax).toBe(STRATIFICATION_RULES[V0].theoretical_max);
    }
  });

  it('v2.1: sin calidad de vida, la dimensión sociosanitaria baja a 15 y el total a 58', () => {
    for (const dx of DX) {
      const r = scoreRanges(V1, dx);
      expect(r.dimensions.map((d) => d.max)).toEqual([3, 25, 15, 15]);
      expect(r.totalMax).toBe(58);
      expect(r.totalMax).toBe(STRATIFICATION_RULES[V1].theoretical_max);
      expect(r.totalMin).toBe(0);
    }
  });

  it('niveles contiguos y sin solapes: 0-19 → P3, 20-27 → P2, 28-máx → P1, en ambas versiones', () => {
    expect(scoreRanges(V0).levels).toEqual([{ priority: 3, from: 0, to: 19 }, { priority: 2, from: 20, to: 27 }, { priority: 1, from: 28, to: 59 }]);
    expect(scoreRanges(V1).levels).toEqual([{ priority: 3, from: 0, to: 19 }, { priority: 2, from: 20, to: 27 }, { priority: 1, from: 28, to: 58 }]);
    for (const v of [V0, V1]) for (const dx of DX) expect(validateCutoffs(v, dx), `${v} ${dx}`).toEqual([]);
  });

  it('el validador detecta cortes incoherentes (huecos, inversión, nivel inalcanzable)', () => {
    expect(validateCutoffs(V1, 'HA', { priority1_min: 20, priority2_min: 28 })).not.toEqual([]);
    expect(validateCutoffs(V1, 'HA', { priority1_min: 59, priority2_min: 20 }).join(' ')).toMatch(/supera la puntuación máxima/);
    expect(validateCutoffs(V1, 'HA', { priority1_min: 28, priority2_min: 0 }).join(' ')).toMatch(/Prioridad 3/);
  });

  it('simulación en los límites (inmediatamente antes, en y después de cada corte): la v2.1 conserva los niveles de la v2.0', () => {
    for (const dx of DX) {
      for (const [score, expected] of [[19, 3], [20, 2], [21, 2], [27, 2], [28, 1], [29, 1], [58, 1]] as const) {
        const answers = answersForScore(dx, score, V1);
        const r = computeStratification(dx, answers, V1);
        expect(r.score, `${dx} ${score}`).toBe(score);
        expect(r.modelPriority, `${dx} ${score}`).toBe(expected);
      }
    }
  });

  it('puntuación mínima (adulto, 1 punto de edad) y máxima teórica se clasifican (sin puntuaciones sin nivel)', () => {
    const min = computeStratification('HA', answersForScore('HA', 1, V0));
    expect(min).toMatchObject({ score: 1, modelPriority: 3 });
    const max: Record<string, string> = {};
    for (const v of STRAT_VARIABLES.filter((x) => !x.appliesTo || x.appliesTo.includes('HA'))) {
      if (v.exception === 'advanced_therapy') continue;
      max[v.id] = [...v.options].sort((a, b) => b.points - a.points)[0].value;
    }
    expect(computeStratification('HA', { ...max, advanced_therapy: 'no' }, V0)).toMatchObject({ score: 59, modelPriority: 1 });
    expect(computeStratification('HA', { ...max, advanced_therapy: 'no' }, V1)).toMatchObject({ score: 58, modelPriority: 1 });
  });
});

describe('impacto de retirar «calidad de vida» (v2.0 → v2.1)', () => {
  it('solo cambian de nivel los pacientes con calidad de vida = Sí cuya puntuación v2.0 era exactamente 28 (P1→P2) o 20 (P2→P3)', () => {
    expect(qolRemovalReclassifications(V0, V1)).toEqual([{ score: 20, from: 2, to: 3 }, { score: 28, from: 1, to: 2 }]);
  });

  it('simulación con calidad de vida = Sí en el límite: v2.0 → P1 a 28; v2.1 (27 sin ese punto) → P2', () => {
    const base = answersForScore('HA', 27, V0, { lowQol: true }); // 27 + 1 de calidad de vida = 28 en v2.0
    const old = computeStratification('HA', base, V0);
    const next = computeStratification('HA', base, V1);
    expect(old).toMatchObject({ score: 28, modelPriority: 1 });
    expect(next).toMatchObject({ score: 27, modelPriority: 2 });
  });

  it('sin el punto de calidad de vida ambas versiones coinciden en TODAS las puntuaciones (adultos)', () => {
    for (let s = 1; s <= 58; s += 1) {
      const a = answersForScore('HA', s, V1);
      expect(computeStratification('HA', { ...a, low_qol: 'no' }, V0).modelPriority, `${s}`).toBe(computeStratification('HA', a, V1).modelPriority);
    }
  });

  it('una respuesta residual de calidad de vida no puntúa ni se lista en v2.1', () => {
    const a = { ...answersForScore('HA', 20, V1), low_qol: 'yes' };
    const r = computeStratification('HA', a, V1);
    expect(r.score).toBe(20);
    expect(r.items.some((i) => i.variable.id === 'low_qol')).toBe(false);
    expect(r.warnings.join(' ')).not.toMatch(/calidad de vida/);
  });

  it('tabla comparativa: solo la calidad de vida cambia (peso 1 → retirada); el resto, igual', () => {
    const rows = compareVersions(V0, V1);
    const changed = rows.filter((r) => r.change !== 'sin cambio');
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatchObject({ questionId: 'low_qol', weightFrom: 1, weightTo: null, dimension: 'social' });
    expect(changed[0].justification).toMatch(/punto de corte validado/);
    expect(rows).toHaveLength(STRAT_VARIABLES.length);
  });
});

describe('transición pediátrica y no doble contabilización', () => {
  const adult = answersForScore('HA', 15, V1);

  it('v2.0 (activa): un menor sigue en modelo pediátrico aunque tenga transición documentada', () => {
    expect(computeStratification('HA', { ...adult, age: 'lt18', transition: 'yes' }, V0)).toMatchObject({ status: 'pediatric_model', modelPriority: null });
  });

  it('v2.1: menor con transición documentada → se estratifica (edad 0 puntos + transición 4, una sola vez)', () => {
    const answers = { ...adult, age: 'lt18', transition: 'yes' };
    const r = computeStratification('HA', answers, V1);
    expect(r.status).toBe('determined');
    expect(r.items.filter((i) => i.variable.id === 'transition')).toHaveLength(1);
    expect(r.items.find((i) => i.variable.id === 'age')).toMatchObject({ answer: 'lt18', points: 0 });
    expect(r.items.find((i) => i.variable.id === 'transition')!.points).toBe(4);
    expect(r.byDimension.demographic.points).toBe(adult.obesity === 'yes' ? 1 : 0);
    expect(r.warnings.join(' ')).toMatch(/transición asistencial/);
  });

  it('v2.1: menor sin transición, o con la transición sin responder, no recibe nivel', () => {
    expect(computeStratification('HA', { ...adult, age: 'lt18', transition: 'no' }, V1)).toMatchObject({ status: 'pediatric_model', modelPriority: null });
    const pending = computeStratification('HA', { ...adult, age: 'lt18', transition: null }, V1);
    expect(pending).toMatchObject({ status: 'pediatric_model', modelPriority: null });
    expect(pending.warnings.join(' ')).toMatch(/indique si está en transición/);
  });

  it('v2.1: menor en transición con datos incompletos → indeterminado (no se asigna nivel por defecto)', () => {
    const r = computeStratification('HA', { age: 'lt18', transition: 'yes', advanced_therapy: 'no' }, V1);
    expect(r.status).toBe('indeterminate');
    expect(r.modelPriority).toBeNull();
  });

  it('el comportamiento para adultos no cambia por la transición pediátrica', () => {
    for (const age of ['18_50', 'gt50']) {
      const a = { ...adult, age, transition: 'no' };
      const withQolNo = { ...a, low_qol: 'no' };
      expect(computeStratification('HA', withQolNo, V0)).toMatchObject({ status: 'determined' });
      expect(computeStratification('HA', a, V1).score).toBe(computeStratification('HA', withQolNo, V0).score);
    }
  });

  it('terapia avanzada sigue asignando Prioridad 1 en ambas versiones', () => {
    for (const v of [V0, V1]) expect(computeStratification('HA', { ...adult, advanced_therapy: 'yes' }, v)).toMatchObject({ modelPriority: 1, basis: 'advanced_therapy' });
  });
});

describe('conservación de las estratificaciones históricas', () => {
  it('computeStratification sin versión == versión activa (v2.1); la v2.0 explícita sigue disponible para los registros históricos', () => {
    for (const s of [1, 15, 20, 27, 28, 45, 59]) {
      const a = answersForScore('EVW', Math.min(s, 58), V1);
      expect(computeStratification('EVW', a)).toEqual(computeStratification('EVW', a, V1));
    }
  });
});
