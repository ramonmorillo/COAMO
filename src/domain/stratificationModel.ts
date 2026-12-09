// Registro ÚNICO de versiones del modelo de estratificación CMO: pesos excluidos, puntos de corte y reglas por versión.
// Es la fuente de verdad de los umbrales y de las variables que puntúan en cada versión; stratification.ts, la interfaz,
// el diccionario de la exportación y las pruebas leen de aquí (no hay umbrales duplicados en otros componentes).
//
// Las versiones NUNCA se modifican una vez usadas: una versión nueva AÑADE una entrada. La BD guarda `model_version` en
// cada estratificación y no recalcula las históricas con otra versión (espejo en SQL: coag_private.strat_model_active,
// strat_spec_v, strat_priority_v y stratification_result_v; migración pendiente 20261209122000).
//
// ESTADO DE LAS VERSIONES (decisión metodológica pendiente, ver COAMO_UPDATE_REPORT.md §decisiones):
//   · v2.0 — modelo SEFH v2.0 tal como se adoptó el 27/10/2026. ACTIVA.
//   · v2.1 — v2.0 sin la contribución de «Calidad de vida» y con el tratamiento del menor en transición. PREPARADA y
//            probada; NO activa hasta que el IP/autores del modelo la aprueben. Los puntos de corte NO se han modificado:
//            no existe una decisión documentada sobre nuevos valores y no se inventan.

export type ModelStatus = 'active' | 'prepared_pending_approval' | 'superseded';

export type StratificationModelDef = {
  version: string;
  status: ModelStatus;
  label: string;
  /** Variables del modelo base que NO puntúan ni se preguntan en esta versión. */
  excludedVariables: string[];
  cutoffs: { priority1_min: number; priority2_min: number };
  /**
   * Menor de 18 años: v2.0 → modelo pediátrico (sin nivel). v2.1 → solo si hay transición asistencial documentada
   * (pregunta «transition» = Sí) se estratifica con este modelo; sin transición, o sin responderla, no se asigna nivel.
   */
  pediatricTransitionAllowed: boolean;
  justification: string;
  approval: string;
};

export const STRATIFICATION_MODELS: Record<string, StratificationModelDef> = {
  'CMO-COAG-SEFH-v2.0': {
    version: 'CMO-COAG-SEFH-v2.0',
    status: 'superseded',
    label: 'Modelo SEFH v2.0 (23 variables, 26 preguntas; máx. 59)',
    excludedVariables: [],
    cutoffs: { priority1_min: 28, priority2_min: 20 },
    pediatricTransitionAllowed: false,
    justification: 'Transcripción del modelo SEFH v2.0 (Tablas 1-4 y p. 17). Los puntos de corte se fijaron en un pretest (81 pacientes) sin la variable calidad de vida.',
    approval: 'Adoptada por el IP el 27/10/2026.',
  },
  'CMO-COAG-SEFH-v2.1': {
    version: 'CMO-COAG-SEFH-v2.1',
    status: 'active',
    label: 'Modelo v2.1 (sin calidad de vida; máx. 58; transición pediátrica)',
    excludedVariables: ['low_qol'],
    cutoffs: { priority1_min: 28, priority2_min: 20 },
    pediatricTransitionAllowed: true,
    justification:
      'Propuesta del equipo investigador: los cuestionarios de calidad de vida permiten medir cambios longitudinales, pero no hay un punto de corte validado para «baja calidad de vida» ' +
      'en COAMO (el modelo tampoco lo define: juicio profesional). Sin esa variable se restablecen las condiciones del pretest con el que se fijaron los cortes 20/28. ' +
      'Los cortes se mantienen: no hay valores alternativos documentados.',
    approval: 'Activada por decisión del IP (09/12/2026). Cortes sin modificar. Requiere la migración de activación en la BD.',
  },
};

/** Versión con la que se calculan las nuevas estratificaciones. Cambiarla exige decisión formal + migración de BD (strat_model_active). */
export const ACTIVE_STRATIFICATION_MODEL: string = 'CMO-COAG-SEFH-v2.1';

export function modelDef(version: string = ACTIVE_STRATIFICATION_MODEL): StratificationModelDef {
  const def = STRATIFICATION_MODELS[version];
  if (!def) throw new Error(`Versión del modelo de estratificación desconocida: ${version}`);
  return def;
}

export const activeModel = (): StratificationModelDef => modelDef(ACTIVE_STRATIFICATION_MODEL);

/** Prioridad (1 = máxima necesidad) para una puntuación según los cortes de una versión. Cortes inclusivos. */
export function priorityByCutoffs(score: number, cutoffs: { priority1_min: number; priority2_min: number }): 1 | 2 | 3 {
  if (score >= cutoffs.priority1_min) return 1;
  if (score >= cutoffs.priority2_min) return 2;
  return 3;
}

// ── Elegibilidad: versiones de los criterios (trazabilidad; ver study.ts y la migración pendiente 20261209121000) ──

type ElStatus = 'active' | 'prepared_pending_approval' | 'superseded';
export type EligibilityVersionDef = { version: string; status: ElStatus; description: string; approval: string };
export const ELIGIBILITY_VERSIONS: Record<string, EligibilityVersionDef> = {
  'ELIG-v1-adult18': {
    version: 'ELIG-v1-adult18', status: 'superseded' as ElStatus,
    description: 'Protocolo de 30/08/2026 (p. 9): edad ≥ 18 años. HIP/CI de adultos v2 (25/09/2026).',
    approval: 'Aprobada por el CEIm (2026-0810-1, 21/10/2026).',
  },
  'ELIG-v2-transition': {
    version: 'ELIG-v2-transition', status: 'active',
    description: 'Edad ≥ 18 años o menor de 18 en transición asistencial pediátrico-adulto documentada; requiere consentimiento específico de menores.',
    approval: 'Activada por decisión del IP (09/12/2026); la tramitación de la enmienda y del HIP/CI de menores ante el CEIm la gestiona el IP.',
  },
};
/** Criterios con los que se evalúa la elegibilidad en producción. NO cambiar sin enmienda aprobada y activación coordinada en la BD. */
export const ACTIVE_ELIGIBILITY_VERSION: string = 'ELIG-v2-transition';
