import { FormEvent, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { ErrorState } from '../components/common/ErrorState';
import { YesNoField } from '../components/forms/YesNoField';
import { LoadingState } from '../components/ui/LoadingState';
import { Notice } from '../components/ui/Notice';
import { PageHeader } from '../components/ui/PageHeader';
import {
  CLINICAL_SECTIONS, COMPLEMENT_MIGRATION, buildClinicalPayload, dispensingPercentage, fieldOffered, formatClinicalValue, polypharmacyCoherenceNote,
  preservedHistoricValues, retiredHistoricValues, type ClinicalField, type ClinicalValues,
} from '../domain/clinicalSchema';
import { DIAGNOSIS_LABEL, VISIT_TYPE_LABEL, formatDate } from '../domain/study';
import {
  clinicalPendingMigrationsAvailable, getClinicalAssessment, getPatient, getVisit, saveClinicalAssessment, type Patient, type Visit,
} from '../services/patientService';

const ALL_FIELDS = CLINICAL_SECTIONS.flatMap((sec) => sec.fields);
const VWD_MIGRATION = '20261209120000_coag_clinical_vwd_variables';

export function ClinicalAssessmentPage() {
  const { visitId = '' } = useParams();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [visit, setVisit] = useState<Visit | null>(null);
  const [patient, setPatient] = useState<Patient | null>(null);
  const [values, setValues] = useState<ClinicalValues>({});
  const [exists, setExists] = useState(false);
  const [migrations, setMigrations] = useState<Set<string> | null>(null);
  const [stored, setStored] = useState<ClinicalValues>({});
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ tone: 'success' | 'danger'; text: string; details?: string[] } | null>(null);

  useEffect(() => {
    void (async () => {
      const v = await getVisit(visitId);
      if (v.error || !v.data) {
        setError(v.error ?? 'Visita no encontrada o sin acceso.');
        setLoading(false);
        return;
      }
      const [p, ca, cols] = await Promise.all([getPatient(v.data.patient_id), getClinicalAssessment(visitId), clinicalPendingMigrationsAvailable()]);
      setMigrations(cols);
      setVisit(v.data);
      setPatient(p.data);
      setValues(ca.data ?? {});
      setStored(ca.data ?? {});
      setExists(Boolean(ca.data));
      setError(p.error ?? ca.error);
      setLoading(false);
    })();
  }, [visitId]);

  if (loading) return <LoadingState label="Cargando datos clínicos..." />;
  if (error || !visit || !patient) return <ErrorState title="No se pudieron cargar los datos" message={error ?? 'Sin datos.'} />;
  if (visit.visit_type !== 'baseline' && visit.visit_type !== 'final') {
    return <ErrorState title="Visita no válida" message="Los datos clínicos del protocolo se registran en las visitas basal y final." />;
  }

  const columnReady = (f: ClinicalField) => !f.pendingMigration || (migrations?.has(f.pendingMigration) ?? false);
  const offered = (f: ClinicalField) => fieldOffered(f, patient.diagnosis) && columnReady(f);
  const hasValue = (v: unknown) => v !== null && v !== undefined && v !== '';
  const set = (key: string, value: string | number | boolean | null) => setValues((current) => ({ ...current, [key]: value }));
  const pct = dispensingPercentage(
    values.dispensations_collected === '' || values.dispensations_collected == null ? null : Number(values.dispensations_collected),
    values.dispensations_expected === '' || values.dispensations_expected == null ? null : Number(values.dispensations_expected),
  );

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const { payload, errors } = buildClinicalPayload(values, patient.diagnosis);
    // Columnas aún no creadas en la BD (migración pendiente): nunca se envían; el campo tampoco se ofrece.
    for (const f of ALL_FIELDS) if (!columnReady(f)) delete payload[f.key];
    if (errors.length > 0) {
      setResult({ tone: 'danger', text: 'Revisa estos campos antes de guardar:', details: errors });
      return;
    }
    // Un detalle ya guardado se vacía si su variable principal deja de ser «Sí»: se pide confirmación (el valor anterior queda en coag_audit_log).
    const cleared = ALL_FIELDS.filter((f) => f.pendingMigration === COMPLEMENT_MIGRATION && columnReady(f) && f.key in payload
      && payload[f.key] === null && hasValue(stored[f.key]));
    if (cleared.length > 0 && !window.confirm(
      `Al guardar se vaciará el detalle ya registrado de: ${cleared.map((f) => f.label).join('; ')}, porque su variable principal ya no es «Sí». `
      + 'El valor anterior se conserva en el registro de auditoría. ¿Continuar?',
    )) return;
    setSaving(true);
    const saved = await saveClinicalAssessment(visit.id, payload, exists);
    setSaving(false);
    if (saved.error) {
      setResult({ tone: 'danger', text: saved.error });
      return;
    }
    setExists(true);
    const refreshed = await getClinicalAssessment(visit.id);
    if (refreshed.data) { setValues(refreshed.data); setStored(refreshed.data); }
    setResult({ tone: 'success', text: 'Datos clínicos guardados.' });
  };

  const retired = retiredHistoricValues(values);

  const renderField = (field: ClinicalField) => {
    const value = values[field.key];
    const label = (
      <>
        {field.label}
        {'unit' in field && field.unit ? ` (${field.unit})` : ''}
        <span className="coamo-source">{field.source}</span>
      </>
    );
    if (field.kind === 'boolean') {
      const dependents = ALL_FIELDS.filter((d) => 'requires' in d && d.requires === field.key && offered(d));
      const yes = value === true;
      const pendingClear = dependents.filter((d) => !yes && hasValue(stored[d.key]));
      return (
        <div key={field.key} style={dependents.length ? { display: 'grid', gap: 'var(--sp-3)', alignContent: 'start' } : undefined}>
          <YesNoField name={field.key} label={field.label} hint={field.hint}
            value={typeof value === 'boolean' ? value : null} onChange={(v) => set(field.key, v)} />
          {yes ? dependents.map((d) => renderField(d)) : null}
          {pendingClear.length > 0 ? (
            <p className="coamo-field-hint" role="status">
              Hay un detalle registrado ({pendingClear.map((d) => d.label.toLowerCase()).join('; ')}). Si guarda con esta respuesta se vaciará; el valor anterior queda en el registro de auditoría.
            </p>
          ) : null}
        </div>
      );
    }
    return (
      <label key={field.key}>
        {label}
        {field.kind === 'enum' ? (
          <select value={value == null ? '' : String(value)} onChange={(e) => set(field.key, e.target.value || null)}>
            <option value="">Sin registrar</option>
            {field.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        ) : field.kind === 'text' ? (
          <input value={value == null ? '' : String(value)} maxLength={field.maxLength} onChange={(e) => set(field.key, e.target.value)} />
        ) : (
          <input type="number" inputMode="decimal" min={field.min}
            step={field.kind === 'integer' ? '1' : field.step}
            value={value == null ? '' : String(value)} onChange={(e) => set(field.key, e.target.value)} />
        )}
        {field.hint ? <span className="coamo-field-hint" style={{ display: 'block', marginTop: '0.3rem' }}>{field.hint}</span> : null}
        {field.key === 'polypharmacy_count' && polypharmacyCoherenceNote(values.polypharmacy, value)
          ? <span className="coamo-field-hint" role="status" style={{ display: 'block', marginTop: '0.3rem' }}>{polypharmacyCoherenceNote(values.polypharmacy, value)}</span> : null}
      </label>
    );
  };

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow={`${patient.study_code} · ${DIAGNOSIS_LABEL[patient.diagnosis]}`}
        title={`Datos clínicos · ${VISIT_TYPE_LABEL[visit.visit_type]}`}
        description={`Visita del ${formatDate(visit.visit_date)}. Solo se muestran las variables aplicables a ${DIAGNOSIS_LABEL[patient.diagnosis]}. «Sin registrar» no se interpreta como «No»; las variables que no corresponden al diagnóstico no se piden ni cuentan como datos ausentes.`}
        actions={<Link className="button-link button-secondary" to={`/patients/${patient.id}`}>Volver a la ficha</Link>}
      />
      <form className="page-stack" onSubmit={submit}>
        {migrations && !migrations.has(COMPLEMENT_MIGRATION) ? (
          <Notice tone="warning" title="Campos complementarios pendientes de activar">
            El detalle de enfermedad infecciosa, articulaciones afectadas, número de medicamentos y localización de sangrados mucocutáneos requieren la migración
            {' '}{COMPLEMENT_MIGRATION} en la base de datos (ver <code>db/pending/</code>). Hasta entonces no se ofrecen; el resto del formulario funciona con normalidad.
          </Notice>
        ) : null}
        {migrations && !migrations.has(VWD_MIGRATION) && patient.diagnosis === 'EVW' ? (
          <Notice tone="warning" title="Variables de EVW pendientes de activar">
            «Sangrados mucocutáneos» y «Anemia / ferropenia» requieren la migración 20261209120000_coag_clinical_vwd_variables en la base de datos
            (ver <code>db/pending/</code>). Hasta entonces no se ofrecen; el resto del formulario funciona con normalidad.
          </Notice>
        ) : null}
        {CLINICAL_SECTIONS.map((section) => {
          const fields = section.fields.filter((f) => offered(f) && !('requires' in f && f.requires));
          const historic = preservedHistoricValues(values, patient.diagnosis).filter((h) => section.fields.includes(h.field));
          if (fields.length === 0 && historic.length === 0) return null;
          return (
            <section key={section.id} className="card" aria-labelledby={`sec-${section.id}`}>
              <h2 id={`sec-${section.id}`}>{section.title}</h2>
              <div className="grid-2" style={{ marginTop: 'var(--sp-3)' }}>{fields.map(renderField)}</div>
              {historic.length > 0 ? (
                <Notice tone="info" title="Datos registrados anteriormente (solo lectura)">
                  Estas variables ya no se recogen para {DIAGNOSIS_LABEL[patient.diagnosis]}. El valor registrado se conserva sin cambios y se exporta:
                  <ul className="coamo-gap-list">
                    {historic.map((h) => (
                      <li key={h.field.key}>{h.field.label}: {typeof h.value === 'boolean' ? (h.value ? 'Sí' : 'No') : String(h.value)}</li>
                    ))}
                  </ul>
                </Notice>
              ) : null}
              {section.id === 'anthropometry' && typeof values.bmi === 'number' ? (
                <p className="coamo-field-hint" style={{ marginTop: 'var(--sp-3)' }}>IMC guardado: {String(values.bmi).replace('.', ',')} kg/m²</p>
              ) : null}
              {section.id === 'dispensing' ? (
                <p className="coamo-field-hint" style={{ marginTop: 'var(--sp-3)' }}>
                  Dispensaciones recogidas / previstas: {pct === null ? 'no calculable (falta algún dato o no hay dispensaciones previstas)' : `${String(pct).replace('.', ',')} %`}
                  {pct !== null && pct > 100 ? ' · Revisa: más recogidas que previstas.' : ''}
                </p>
              ) : null}
            </section>
          );
        })}
        {result ? (
          <Notice tone={result.tone}>
            {result.text}
            {result.details ? <ul className="coamo-gap-list">{result.details.map((d) => <li key={d}>{d}</li>)}</ul> : null}
          </Notice>
        ) : null}
        {retired.length > 0 ? (
          <section className="card" aria-labelledby="sec-retired">
            <details>
              <summary><h2 id="sec-retired" style={{ display: 'inline' }}>Datos históricos de variables retiradas del formulario ({retired.length})</h2></summary>
              <p className="help-text">
                Estas variables ya no se recogen (simplificación del 09/12/2026). El valor registrado se conserva sin cambios, no se puede editar aquí
                y se incluye en la exportación histórica completa.
              </p>
              <ul className="coamo-gap-list">
                {retired.map((h) => <li key={h.field.key}>{h.field.label}: {formatClinicalValue(h.field, h.value)}</li>)}
              </ul>
            </details>
          </section>
        ) : null}
        <div className="form-actions">
          <button type="submit" disabled={saving}>{saving ? 'Guardando...' : 'Guardar datos clínicos'}</button>
        </div>
      </form>
    </div>
  );
}
