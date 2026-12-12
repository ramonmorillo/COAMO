// Esquema declarativo de las variables del protocolo COAMO (memoria IIS La Fe, 30/08/2026) que se
// registran en las visitas basal y final. Cada campo coincide con una columna de
// public.coag_clinical_assessments y cita la página del protocolo (P).
// Regla: un campo vacío es «no registrado» (NULL), nunca «No» ni cero.
//
// Evolución del esquema (versión 2, 09/12/2026, petición del equipo investigador; ver COAMO_UPDATE_REPORT.md):
//   · «Retirada» ≠ «borrada»: una variable con `retired` ya no se ofrece ni se envía al guardar, pero su columna, sus
//     valores históricos y su exportación se conservan (diccionario con estado «retirada»).
//   · Tres estados distintos: valor registrado (Sí/No/…), «No registrado» (NULL en un campo aplicable) y «No aplicable»
//     (campo que no corresponde al diagnóstico: nunca genera error de validación ni cuenta como dato ausente).

export type Diagnosis = 'HA' | 'HB' | 'EVW';

type Option = { value: string; label: string };

type BaseField = {
  key: string;
  label: string;
  source: string; // página del protocolo
  hint?: string;
  /** Solo se registra en estos diagnósticos; en el resto la columna se guarda vacía (regla de la BD). */
  appliesTo?: Diagnosis[];
  /**
   * No se ofrece en estos diagnósticos (formulario condicional, 22/11/2026), pero NO se borra: el guardado omite la
   * columna, de modo que un valor registrado antes se conserva y se muestra como dato histórico de solo lectura.
   */
  hiddenFor?: Diagnosis[];
  /**
   * Variable retirada del formulario de recogida prospectiva (versión 2 del esquema). NO se elimina de la BD: el guardado
   * no la envía, el valor registrado se conserva, se muestra como dato histórico de solo lectura y se exporta.
   */
  retired?: { since: string; reason: string };
  /** Definición provisional (la variable no figura en el protocolo transcrito): pendiente de confirmar por el IP. */
  provisional?: string;
  /** Migración de BD que crea la columna (si aún no está aplicada, el campo no se ofrece y se avisa). */
  pendingMigration?: string;
};

export const CLINICAL_SCHEMA_VERSION = 'coamo-clinical-3';
export const CLINICAL_SCHEMA_HISTORY: Array<{ version: string; from: string; description: string }> = [
  { version: 'coamo-clinical-1', from: '2026-10-07', description: 'Transcripción del CRD del protocolo (pp. 10-12): 7 secciones, 47 variables; formulario condicional hemofilia/EVW desde 22/11/2026.' },
  { version: 'coamo-clinical-2', from: '2026-12-09', description: 'Simplificación del formulario a petición del equipo investigador: variables retiradas de la recogida (conservadas en BD y exportación); «Enfermedad infecciosa por hemoderivados» pasa a variables clínicas; variables de EVW (sangrados mucocutáneos, anemia/ferropenia) pendientes de migración.' },
  { version: 'coamo-clinical-3', from: '2026-12-12', description: 'Campos complementarios condicionales (observaciones del investigador colaborador): detalle de enfermedad infecciosa por hemoderivados, articulaciones con artropatía hemofílica, número de medicamentos (polifarmacia) y localización de sangrados mucocutáneos. Solo se registran con la variable principal en «Sí»; columnas nuevas y opcionales (migración 20261212120000).' },
];

/** Migración que crea las columnas de los campos complementarios condicionales (12/12/2026). */
export const COMPLEMENT_MIGRATION = '20261212120000_coag_clinical_complement_fields';
/** Longitud máxima de los textos complementarios (espejo del CHECK de la BD): admite varias entradas separadas por «;» o comas. */
export const COMPLEMENT_TEXT_MAX = 300;
/** Definición de polifarmacia del protocolo COAMO (P p. 11, ya recogida en la pista de la variable): ≥5 medicamentos concurrentes. */
export const POLYPHARMACY_THRESHOLD = 5;
const COMPLEMENT_SOURCE = 'Petición del investigador colaborador (12/12/2026)';

const RETIRED_V2 = (reason: string) => ({ since: '2026-12-09', reason });
const R_SOCIO = RETIRED_V2('Retirada de la recogida clínica: duplica la estratificación CMO (o no se recoge ya de forma prospectiva).');
const R_COMORB = RETIRED_V2('Apartado «Comorbilidades y hábitos tóxicos» retirado de la recogida prospectiva.');
const R_CLIN = RETIRED_V2('Retirada de las variables clínicas; las necesarias para la estratificación se recogen en la propia estratificación CMO.');
const R_TTO = RETIRED_V2('Retirada del apartado de tratamiento; el algoritmo CMO conserva sus propias preguntas.');
const R_RES = RETIRED_V2('Apartado «Resultados terapéuticos» retirado del formulario de datos clínicos.');

export type ClinicalField =
  | (BaseField & { kind: 'boolean' })
  | (BaseField & { kind: 'enum'; options: Option[] })
  | (BaseField & { kind: 'integer'; min?: number; unit?: string; requires?: string; digitsOnly?: boolean })
  | (BaseField & { kind: 'decimal'; min?: number; step: string; unit?: string })
  | (BaseField & { kind: 'text'; maxLength: number; requires?: string });

export type ClinicalSection = { id: string; title: string; fields: ClinicalField[] };

export const CLINICAL_SECTIONS: ClinicalSection[] = [
  {
    id: 'anthropometry',
    title: 'Datos antropométricos',
    fields: [
      { key: 'weight_kg', label: 'Peso', kind: 'decimal', step: '0.1', min: 0, unit: 'kg', source: 'P p. 10' },
      { key: 'height_m', label: 'Altura', kind: 'decimal', step: '0.01', min: 0, unit: 'm', source: 'P p. 10', hint: 'En metros (p. ej., 1,75). El IMC lo calcula la base de datos.' },
    ],
  },
  {
    id: 'social',
    title: 'Variables sociosanitarias',
    fields: [
      { key: 'education_level', label: 'Nivel de estudios', kind: 'enum', source: 'P p. 10', options: [
        { value: 'none', label: 'Sin estudios' }, { value: 'primary', label: 'Primaria' },
        { value: 'secondary', label: 'Secundaria' }, { value: 'higher', label: 'Estudios superiores' }] },
      { key: 'employment_status', label: 'Situación laboral', kind: 'enum', source: 'P p. 10', options: [
        { value: 'employed', label: 'Empleado' }, { value: 'unemployed', label: 'Desempleado' },
        { value: 'retired', label: 'Jubilado' }, { value: 'sick_leave', label: 'Baja por enfermedad' }] },
      { key: 'socioeconomic_status', retired: R_SOCIO, label: 'Situación socioeconómica', kind: 'enum', source: 'P p. 11', options: [
        { value: 'favorable', label: 'Favorable' }, { value: 'unfavorable', label: 'Desfavorable' }] },
      { key: 'family_support', retired: R_SOCIO, label: 'Soporte familiar disponible', kind: 'boolean', source: 'P p. 11' },
      { key: 'functional_autonomy', retired: R_SOCIO, label: 'Autonomía funcional', kind: 'boolean', source: 'P p. 11' },
      { key: 'physical_activity', label: 'Nivel de actividad física', kind: 'enum', source: 'P p. 11', options: [
        { value: 'sedentary', label: 'Sedentaria' }, { value: 'moderate', label: 'Moderada' }, { value: 'intense', label: 'Intensa' }] },
      { key: 'hospital_access_difficulty', retired: R_SOCIO, label: 'Dificultad de acceso a la atención hospitalaria', kind: 'boolean', source: 'P p. 11' },
      { key: 'ict_access', label: 'Acceso a tecnologías de la información y comunicación', kind: 'boolean', source: 'P p. 11' },
      { key: 'disease_knowledge', retired: R_SOCIO, label: 'Nivel de conocimiento de la enfermedad', kind: 'enum', source: 'P p. 11', options: [
        { value: 'limited', label: 'Limitado' }, { value: 'adequate', label: 'Adecuado' }] },
    ],
  },
  {
    id: 'comorbidities',
    title: 'Comorbilidades y hábitos tóxicos (apartado retirado de la recogida prospectiva)',
    fields: [
      { key: 'diabetes', retired: R_COMORB, label: 'Diabetes', kind: 'boolean', source: 'P p. 11' },
      { key: 'hypertension', retired: R_COMORB, label: 'Hipertensión', kind: 'boolean', source: 'P p. 11' },
      { key: 'obesity', retired: R_COMORB, label: 'Obesidad', kind: 'boolean', source: 'P p. 11' },
      { key: 'psychological_problems', retired: R_COMORB, label: 'Problemas psicológicos', kind: 'boolean', source: 'P p. 11' },
      { key: 'smoking', retired: R_COMORB, label: 'Hábito tabáquico', kind: 'boolean', source: 'P p. 11' },
      { key: 'alcohol_use', retired: R_COMORB, label: 'Consumo de alcohol', kind: 'boolean', source: 'P p. 11' },
    ],
  },
  {
    id: 'clinical',
    title: 'Variables clínicas',
    fields: [
      { key: 'hemophilia_severity', retired: R_CLIN, label: 'Gravedad de la hemofilia', kind: 'enum', source: 'P p. 11', appliesTo: ['HA', 'HB'],
        hint: 'Según concentración plasmática del factor deficitario: leve >5%, moderada 1-5%, grave <1%.', options: [
        { value: 'mild', label: 'Leve' }, { value: 'moderate', label: 'Moderada' }, { value: 'severe', label: 'Grave' }] },
      { key: 'vwd_type', retired: R_CLIN, label: 'Tipo de enfermedad de von Willebrand', kind: 'enum', source: 'P p. 11', appliesTo: ['EVW'], options: [
        { value: '1', label: 'Tipo 1' }, { value: '2', label: 'Tipo 2' }, { value: '3', label: 'Tipo 3' }] },
      { key: 'years_since_diagnosis', label: 'Años desde el diagnóstico', kind: 'integer', min: 0, unit: 'años', source: 'P p. 11' },
      { key: 'infection_from_blood_products', label: 'Enfermedad infecciosa por hemoderivados', kind: 'boolean', source: 'P p. 11',
        hint: 'Variable conservada del antiguo apartado de comorbilidades (misma columna e histórico).' },
      { key: 'infection_from_blood_products_detail', label: 'Enfermedad o enfermedades infecciosas por hemoderivados', kind: 'text', maxLength: COMPLEMENT_TEXT_MAX,
        requires: 'infection_from_blood_products', source: COMPLEMENT_SOURCE, pendingMigration: COMPLEMENT_MIGRATION,
        hint: 'Opcional. Puede indicar varias (p. ej., «VHC; VIH»). Sin datos identificativos.' },
      { key: 'inhibitors', retired: R_CLIN, label: 'Desarrollo de inhibidores', kind: 'boolean', source: 'P pp. 11-12' },
      { key: 'annualized_bleeding_rate', label: 'Tasa anualizada de sangrados', kind: 'decimal', step: '0.01', min: 0, source: 'P p. 11',
        hint: 'Episodios de sangrado registrados en el periodo de seguimiento, ajustados a 12 meses.' },
      { key: 'spontaneous_bleeds', retired: R_CLIN, label: 'Número de sangrados espontáneos', kind: 'integer', min: 0, source: 'P p. 12' },
      { key: 'traumatic_bleeds', retired: R_CLIN, label: 'Número de sangrados traumáticos', kind: 'integer', min: 0, source: 'P p. 12' },
      { key: 'annualized_joint_bleeding_rate', label: 'Tasa anualizada de sangrados articulares', kind: 'decimal', step: '0.01', min: 0, source: 'P p. 11', hiddenFor: ['EVW'],
        hint: 'Episodios de sangrado articular en el periodo de seguimiento, ajustados a 12 meses.' },
      { key: 'bleeding_severity_last_year', retired: R_CLIN, label: 'Gravedad de los sangrados en el último año', kind: 'enum', source: 'P p. 11', options: [
        { value: 'not_applicable', label: 'No aplica' }, { value: 'outpatient', label: 'Manejo ambulatorio' },
        { value: 'hospital_admission', label: 'Ingreso hospitalario' }] },
      { key: 'hemophilic_arthropathy', label: 'Artropatía hemofílica', kind: 'boolean', source: 'P p. 11', hiddenFor: ['EVW'], },
      { key: 'hemophilic_arthropathy_joints', label: 'Articulación o articulaciones afectadas', kind: 'text', maxLength: COMPLEMENT_TEXT_MAX,
        requires: 'hemophilic_arthropathy', source: COMPLEMENT_SOURCE, hiddenFor: ['EVW'], pendingMigration: COMPLEMENT_MIGRATION,
        hint: 'Opcional. Puede indicar varias (p. ej., «rodilla derecha; tobillo izquierdo»). Sin datos identificativos.' },
      { key: 'target_joint_present', label: 'Articulación diana', kind: 'boolean', source: 'P p. 11', hiddenFor: ['EVW'],
        hint: '≥3 hemartrosis en la misma articulación en 6 meses consecutivos.' },
      { key: 'target_joint_detail', label: 'Localización de la articulación diana', kind: 'text', maxLength: 80, requires: 'target_joint_present', source: 'P p. 11', hiddenFor: ['EVW'],
        hint: 'Solo la localización (p. ej., «rodilla derecha»). Sin datos identificativos.' },
      { key: 'mucocutaneous_bleeding', label: 'Sangrados mucocutáneos', kind: 'boolean', appliesTo: ['EVW'], source: 'Petición del equipo investigador (09/12/2026)',
        provisional: 'Definición provisional (Sí/No/No registrado en el periodo de seguimiento): el protocolo transcrito no la define. Confirmar tipo, categorías y periodo con el IP.',
        pendingMigration: '20261209120000_coag_clinical_vwd_variables',
        hint: 'Epistaxis, gingivorragia, menorragia u otros sangrados mucocutáneos en el periodo de seguimiento.' },
      { key: 'mucocutaneous_bleeding_sites', label: 'Localización o localizaciones de los sangrados mucocutáneos', kind: 'text', maxLength: COMPLEMENT_TEXT_MAX,
        requires: 'mucocutaneous_bleeding', appliesTo: ['EVW'], source: COMPLEMENT_SOURCE, pendingMigration: COMPLEMENT_MIGRATION,
        hint: 'Opcional. Puede indicar varias (p. ej., «epistaxis; menorragia»).' },
      { key: 'anemia_iron_deficiency', label: 'Anemia / ferropenia', kind: 'boolean', appliesTo: ['EVW'], source: 'Petición del equipo investigador (09/12/2026)',
        provisional: 'Definición provisional (Sí/No/No registrado): el protocolo transcrito no la define. Confirmar criterios (Hb, ferritina) con el IP.',
        pendingMigration: '20261209120000_coag_clinical_vwd_variables' },
      { key: 'joint_pain', retired: R_CLIN, label: 'Dolor articular', kind: 'enum', source: 'P p. 11', options: [
        { value: 'absent', label: 'Ausente' }, { value: 'mild_moderate', label: 'Leve-moderado' }, { value: 'persistent', label: 'Persistente' }] },
      { key: 'hjhs_score', retired: R_CLIN, label: 'Hemophilia Joint Health Score (HJHS)', kind: 'decimal', step: '0.1', min: 0, source: 'P p. 12', hint: 'Solo si se ha determinado.' },
      { key: 'head_us_score', retired: R_CLIN, label: 'HEAD-US', kind: 'decimal', step: '0.1', min: 0, source: 'P p. 12', hint: 'Solo si se ha determinado.' },
    ],
  },
  {
    id: 'treatment',
    title: 'Tratamiento',
    fields: [
      { key: 'treatment_regimen', retired: R_TTO, label: 'Régimen de tratamiento', kind: 'enum', source: 'P p. 11', options: [
        { value: 'prophylaxis', label: 'Profilaxis' }, { value: 'on_demand', label: 'A demanda' }] },
      { key: 'treatment_type', retired: R_TTO, label: 'Tipo de tratamiento', kind: 'enum', source: 'P p. 11', options: [
        { value: 'plasma_derived', label: 'Plasmático' },
        { value: 'recombinant_standard', label: 'Recombinante de vida media estándar' },
        { value: 'recombinant_extended', label: 'Recombinante de vida media extendida' },
        { value: 'non_replacement', label: 'Terapia no sustitutiva' },
        { value: 'rebalancing', label: 'Terapia rebalanceadora' },
        { value: 'gene_therapy', label: 'Terapia génica' }] },
      { key: 'hemostatic_agent', label: 'Agente hemostático', kind: 'text', maxLength: 120, source: 'P p. 11', hint: 'Principio activo o nombre comercial.' },
      { key: 'regimen_changed_since_last_visit', retired: R_TTO, label: 'Cambios en el régimen desde la última visita', kind: 'boolean', source: 'P p. 11' },
      { key: 'dispensing_mode', retired: R_TTO, label: 'Dispensación del tratamiento', kind: 'enum', source: 'P p. 11', options: [
        { value: 'hospital', label: 'Hospital' }, { value: 'proximity_home', label: 'Proximidad: domicilio' },
        { value: 'proximity_pharmacy', label: 'Proximidad: oficina de farmacia' }] },
      { key: 'polypharmacy', label: 'Polifarmacia', kind: 'boolean', source: 'P p. 11', hint: '≥5 medicamentos concurrentes.' },
      { key: 'polypharmacy_count', label: 'Número de medicamentos', kind: 'integer', min: 1, digitsOnly: true, requires: 'polypharmacy',
        source: COMPLEMENT_SOURCE, pendingMigration: COMPLEMENT_MIGRATION, hint: 'Opcional. Número entero de medicamentos concurrentes.' },
    ],
  },
  {
    id: 'therapeutic',
    title: 'Resultados terapéuticos',
    fields: [
      { key: 'deficient_factor_level', retired: R_RES, label: 'Concentración de factor deficitario', kind: 'decimal', step: '0.001', min: 0, source: 'P p. 12',
        hint: 'En pacientes con terapia de reemplazo.' },
      { key: 'half_life_hours', retired: R_RES, label: 'Tiempo de semivida de la terapia de reemplazo', kind: 'decimal', step: '0.01', min: 0, unit: 'h', source: 'P p. 12', hint: 'Solo si se ha determinado.' },
      { key: 'auc', retired: R_RES, label: 'Área bajo la curva de la terapia de reemplazo', kind: 'decimal', step: '0.01', min: 0, source: 'P p. 12', hint: 'Solo si se ha determinado.' },
      { key: 'dose_modified', retired: R_RES, label: 'Modificación de la pauta de tratamiento', kind: 'boolean', source: 'P p. 12' },
      { key: 'hemostatic_agent_changed', retired: R_RES, label: 'Cambio de agente hemostático', kind: 'boolean', source: 'P p. 12' },
      { key: 'factor_needed_for_bleeds', retired: R_RES, label: 'Necesidad de factor para el manejo de sangrados', kind: 'boolean', source: 'P p. 12' },
    ],
  },
  {
    id: 'dispensing',
    title: 'Registro de dispensaciones (últimos 12 meses)',
    fields: [
      { key: 'dispensations_collected', label: 'Dispensaciones de agentes hemostáticos recogidas', kind: 'integer', min: 0, source: 'P p. 12' },
      { key: 'dispensations_expected', label: 'Dispensaciones previstas', kind: 'integer', min: 0, source: 'P p. 12' },
    ],
  },
];

export const ALL_CLINICAL_FIELDS: ClinicalField[] = CLINICAL_SECTIONS.flatMap((section) => section.fields);

/** ¿Corresponde la variable a este diagnóstico? (No incluye la retirada: una variable retirada puede ser aplicable.) */
export function fieldApplies(field: ClinicalField, diagnosis: Diagnosis): boolean {
  return (!field.appliesTo || field.appliesTo.includes(diagnosis)) && !field.hiddenFor?.includes(diagnosis);
}

export const fieldRetired = (field: ClinicalField): boolean => !!field.retired;

/** ¿Se ofrece en el formulario? Aplicable al diagnóstico y no retirada. */
export function fieldOffered(field: ClinicalField, diagnosis: Diagnosis): boolean {
  return fieldApplies(field, diagnosis) && !fieldRetired(field);
}

/** Campo cuyo valor registrado se conserva sin enviarse al guardar (oculto para el diagnóstico o retirado). */
export function fieldPreserved(field: ClinicalField, diagnosis: Diagnosis): boolean {
  return !!field.hiddenFor?.includes(diagnosis) || fieldRetired(field);
}

/**
 * Estado de una variable en un registro (tres estados que nunca se confunden):
 *  · «recorded»: hay valor (Sí, No, número, opción);
 *  · «not_recorded»: variable aplicable sin valor (NULL) → dato ausente, no un «No»;
 *  · «not_applicable»: no corresponde al diagnóstico → no es un dato ausente ni genera validación.
 * «retired» indica además que la variable ya no se recoge (el valor, si existe, es histórico).
 */
export type FieldState = 'recorded' | 'not_recorded' | 'not_applicable';
export function fieldState(field: ClinicalField, diagnosis: Diagnosis, value: unknown): FieldState {
  if (!fieldApplies(field, diagnosis)) return value === null || value === undefined || value === '' ? 'not_applicable' : 'recorded';
  return value === null || value === undefined || value === '' ? 'not_recorded' : 'recorded';
}

/** Valores históricos de campos ocultos para el diagnóstico (se muestran en solo lectura; nunca se borran). */
export function preservedHistoricValues(values: ClinicalValues, diagnosis: Diagnosis): Array<{ field: ClinicalField; value: string | number | boolean }> {
  return ALL_CLINICAL_FIELDS
    .filter((f) => !fieldRetired(f) && fieldPreserved(f, diagnosis) && values[f.key] !== null && values[f.key] !== undefined && values[f.key] !== '')
    .map((field) => ({ field, value: values[field.key] as string | number | boolean }));
}

/** Valores históricos de variables retiradas del formulario (solo lectura; se conservan y se exportan). */
export function retiredHistoricValues(values: ClinicalValues): Array<{ field: ClinicalField; value: string | number | boolean }> {
  return ALL_CLINICAL_FIELDS
    .filter((f) => fieldRetired(f) && values[f.key] !== null && values[f.key] !== undefined && values[f.key] !== '')
    .map((field) => ({ field, value: values[field.key] as string | number | boolean }));
}

/** Etiqueta legible de un valor (booleano, opción de enumerado o número). */
export function formatClinicalValue(field: ClinicalField, value: string | number | boolean): string {
  if (typeof value === 'boolean') return value ? 'Sí' : 'No';
  if (field.kind === 'enum') return field.options.find((o) => o.value === value)?.label ?? String(value);
  return String(value);
}

export type ClinicalValues = Record<string, string | number | boolean | null>;

/**
 * Saneado de texto libre: elimina caracteres de control, unifica saltos y espacios en uno solo y recorta. No se escapa
 * HTML (React lo escapa al mostrar; escapar al guardar corrompería el dato) y la exportación protege las fórmulas.
 */
export function sanitizeFreeText(raw: string): string {
  // eslint-disable-next-line no-control-regex
  return raw.normalize('NFC').replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Coherencia de «Número de medicamentos» con la definición de polifarmacia del protocolo (≥5). Aviso NO bloqueante:
 * no se impone un umbral nuevo ni se corrige la respuesta del profesional; solo se señala la posible incoherencia.
 */
export function polypharmacyCoherenceNote(polypharmacy: unknown, count: unknown): string | null {
  if (polypharmacy !== true || count === null || count === undefined || count === '') return null;
  const n = Number(count);
  if (!Number.isInteger(n) || n < 1 || n >= POLYPHARMACY_THRESHOLD) return null;
  return `Polifarmacia marcada como «Sí» con ${n} medicamento${n === 1 ? '' : 's'}: el protocolo la define como ≥${POLYPHARMACY_THRESHOLD}. Revise la respuesta o el número (no impide guardar).`;
}

/**
 * Prepara el envío: solo campos aplicables al diagnóstico; '' → null; números convertidos.
 * Devuelve errores de validación en lugar de enviar datos dudosos.
 */
export function buildClinicalPayload(values: ClinicalValues, diagnosis: Diagnosis): { payload: ClinicalValues; errors: string[] } {
  const payload: ClinicalValues = {};
  const errors: string[] = [];

  for (const field of ALL_CLINICAL_FIELDS) {
    const raw = values[field.key];
    if (fieldPreserved(field, diagnosis)) continue; // retirada u oculta: ni se envía ni se borra, conserva lo registrado
    if (!fieldApplies(field, diagnosis)) {
      payload[field.key] = null;
      continue;
    }
    if (raw === undefined || raw === null || raw === '') {
      payload[field.key] = null;
      continue;
    }
    switch (field.kind) {
      case 'boolean':
        payload[field.key] = raw === true || raw === 'true';
        break;
      case 'enum':
        if (!field.options.some((option) => option.value === raw)) errors.push(`${field.label}: opción no válida.`);
        payload[field.key] = String(raw);
        break;
      case 'integer': {
        if ('digitsOnly' in field && field.digitsOnly && !/^\d+$/.test(String(raw).trim())) {
          errors.push(`${field.label}: solo números enteros positivos (sin decimales, signos ni letras).`);
          payload[field.key] = null;
          break;
        }
        const n = Number(String(raw).replace(',', '.'));
        if (!Number.isInteger(n) || (field.min !== undefined && n < field.min)) errors.push(`${field.label}: debe ser un número entero ≥ ${field.min ?? 0}.`);
        payload[field.key] = n;
        break;
      }
      case 'decimal': {
        const n = Number(String(raw).replace(',', '.'));
        if (!Number.isFinite(n) || (field.min !== undefined && n < field.min)) errors.push(`${field.label}: debe ser un número ≥ ${field.min ?? 0}.`);
        payload[field.key] = n;
        break;
      }
      case 'text': {
        const text = sanitizeFreeText(String(raw));
        if (text.length > field.maxLength) errors.push(`${field.label}: máximo ${field.maxLength} caracteres.`);
        payload[field.key] = text === '' ? null : text;
        break;
      }
    }
  }

  for (const field of ALL_CLINICAL_FIELDS) {
    if ((field.kind === 'text' || field.kind === 'integer') && field.requires && field.key in payload && payload[field.key] !== null && payload[field.requires] !== true) {
      payload[field.key] = null;
    }
  }
  if (typeof payload.height_m === 'number' && payload.height_m > 3) {
    errors.push('Altura: indíquela en metros (p. ej., 1,75).');
  }
  return { payload, errors };
}

/** % de dispensaciones recogidas/previstas (P p. 12). Sin denominador no hay porcentaje. */
export function dispensingPercentage(collected: number | null, expected: number | null): number | null {
  if (collected == null || expected == null || expected === 0) return null;
  return Math.round((collected / expected) * 1000) / 10;
}
