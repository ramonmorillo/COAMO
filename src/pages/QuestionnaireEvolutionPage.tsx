import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { ErrorState } from '../components/common/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { Notice } from '../components/ui/Notice';
import { PageHeader } from '../components/ui/PageHeader';
import { StatusBadge } from '../components/ui/StatusBadge';
import {
  DATA_SOURCE_LABEL, effectiveStatus, REASON_LABEL, STATUS_LABEL, STATUS_TONE, studyVisitOf, VISIT_LABEL,
  type QuestionnaireAdministration, type StudyVisit,
} from '../domain/questionnaires/administration';
import { CHANGE_LABEL, compareInstrument, type InstrumentComparison } from '../domain/questionnaires/comparison';
import { ADMINISTRATION_MODE_LABEL, INSTRUMENTS, INSTRUMENT_CODES, VERITAS_INTERPRETATION_TEXT, type InstrumentCode } from '../domain/questionnaires/instruments';
import { formatScore, isComplete, veritasItemScore } from '../domain/questionnaires/scoring';
import { DIAGNOSIS_LABEL, formatDate, todayIso } from '../domain/study';
import { listAdministrationsForVisits } from '../services/questionnaireService';
import { listEvolutionsForVisits } from '../services/evolutionService';
import { listInterventionsForVisits } from '../services/interventionService';
import { DOMAIN_LABEL, DOMAIN_ORDER, performedInterventions, type InterventionRecord } from '../domain/interventions';
import { listStratificationsForVisits, type StratificationRecord } from '../services/stratificationService';
import { InstrumentTrendChart } from '../components/questionnaires/InstrumentTrendChart';
import { buildSeries, SERIES_SPECS } from '../domain/questionnaires/evolutionSeries';
import { categoricalRow, clinicalRows, numericRow, stratificationRows, type LongitudinalRow } from '../domain/longitudinal';
import type { ClinicalValues } from '../domain/clinicalSchema';
import { getClinicalAssessment, getPatient, listVisits, type Patient, type Visit } from '../services/patientService';

export function QuestionnaireEvolutionPage() {
  const { id = '' } = useParams();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [patient, setPatient] = useState<Patient | null>(null);
  const [visits, setVisits] = useState<Partial<Record<StudyVisit, Visit>>>({});
  const [admins, setAdmins] = useState<QuestionnaireAdministration[]>([]);
  const [clinical, setClinical] = useState<Partial<Record<StudyVisit, ClinicalValues | null>>>({});
  const [strata, setStrata] = useState<StratificationRecord[]>([]);
  const [evolutionCount, setEvolutionCount] = useState<number | null>(null);
  const [interventions, setInterventions] = useState<InterventionRecord[] | null>(null);
  const [chartCode, setChartCode] = useState<InstrumentCode | 'all'>('all');

  useEffect(() => {
    void (async () => {
      const [p, v] = await Promise.all([getPatient(id), listVisits(id)]);
      const study = v.data.filter((x) => (x.visit_type === 'baseline' || x.visit_type === 'final') && x.status !== 'cancelled');
      const byMoment: Partial<Record<StudyVisit, Visit>> = {};
      for (const x of study) byMoment[studyVisitOf(x.visit_type)!] = x;
      const [a, c0, cf, st, ev, iv] = await Promise.all([
        listAdministrationsForVisits(study.map((x) => x.id)),
        byMoment.V0 ? getClinicalAssessment(byMoment.V0.id) : Promise.resolve({ data: null, error: null }),
        byMoment.VF ? getClinicalAssessment(byMoment.VF.id) : Promise.resolve({ data: null, error: null }),
        listStratificationsForVisits(study.map((x) => x.id)),
        listEvolutionsForVisits(v.data.filter((x) => x.status !== 'cancelled').map((x) => x.id)),
        listInterventionsForVisits(v.data.filter((x) => x.status !== 'cancelled').map((x) => x.id)),
      ]);
      setClinical({ V0: c0.data, VF: cf.data });
      setStrata(st.data);
      setEvolutionCount(ev.error ? null : ev.data.length);
      setInterventions(iv.error ? null : iv.data);
      setPatient(p.data);
      setVisits(byMoment);
      setAdmins(a.data);
      setError(p.error ?? v.error ?? a.error ?? c0.error ?? cf.error ?? st.error);
      setLoading(false);
    })();
  }, [id]);

  if (loading) return <LoadingState label="Cargando evolución..." />;
  if (error) return <ErrorState title="No se pudo cargar la evolución" message={error} />;
  if (!patient) return <ErrorState title="Paciente no encontrado" message="No existe o no tienes acceso a su centro." />;

  const find = (moment: StudyVisit, code: InstrumentCode) => {
    const visit = visits[moment];
    return visit ? admins.find((a) => a.visit_id === visit.id && a.instrument_code === code) ?? null : null;
  };
  const comparisons = INSTRUMENT_CODES.map((code) => ({ code, v0: find('V0', code), vf: find('VF', code), cmp: compareInstrument(code, find('V0', code), find('VF', code)) }));
  const pending = comparisons.flatMap(({ code, cmp }) =>
    (['V0', 'VF'] as const)
      .filter((m) => visits[m] && (m === 'V0' ? cmp.v0Status : cmp.vfStatus) !== 'completed' && (m === 'V0' ? cmp.v0Status : cmp.vfStatus) !== 'not_applicable')
      .map((m) => `${INSTRUMENTS[code].shortName} · ${m}: ${STATUS_LABEL[m === 'V0' ? cmp.v0Status : cmp.vfStatus]}`));
  const strataAt = (m: StudyVisit) => {
    const r = visits[m] ? strata.find((x) => x.visit_id === visits[m]!.id && x.status === 'completed') : undefined;
    return r ? { finalPriority: r.final_priority, score: r.score, modelVersion: r.model_version } : null;
  };
  const metricOf = (code: InstrumentCode, key: string) => comparisons.find((c) => c.code === code)!.cmp.metrics.find((m) => m.key === key);
  const profile = (a: QuestionnaireAdministration | null) => (a?.status === 'completed' ? (a.scores as { profile?: string | null }).profile ?? null : null);
  const qRows: LongitudinalRow[] = [
    numericRow('Cuestionarios', 'IEXPAC global (0-10; mayor = mejor experiencia) · variable principal', metricOf('IEXPAC', 'global')?.v0 ?? null, metricOf('IEXPAC', 'global')?.vf ?? null, { decimals: 2, higherIsBetter: true }),
    numericRow('Cuestionarios', 'EQ-5D-3L EVA (0-100; mayor = mejor salud percibida)', metricOf('EQ5D3L', 'vas')?.v0 ?? null, metricOf('EQ5D3L', 'vas')?.vf ?? null, { higherIsBetter: true }),
    categoricalRow('Cuestionarios', 'EQ-5D-3L perfil (5 dígitos)', profile(find('V0', 'EQ5D3L')), profile(find('VF', 'EQ5D3L'))),
    numericRow('Cuestionarios', 'EVASAF suma descriptiva (10-50; mayor = mejor atención percibida; no validada)', metricOf('EVASAF', 'descriptive_sum')?.v0 ?? null, metricOf('EVASAF', 'descriptive_sum')?.vf ?? null, { higherIsBetter: true }),
    numericRow('Cuestionarios', `VERITAS-PRN total. ${VERITAS_INTERPRETATION_TEXT}`, metricOf('VERITAS_PRN', 'total')?.v0 ?? null, metricOf('VERITAS_PRN', 'total')?.vf ?? null, { higherIsBetter: false }),
    numericRow('Cuestionarios', `VERITAS-Pro total. ${VERITAS_INTERPRETATION_TEXT}`, metricOf('VERITAS_PRO', 'total')?.v0 ?? null, metricOf('VERITAS_PRO', 'total')?.vf ?? null, { higherIsBetter: false }),
  ];
  const longitudinal: LongitudinalRow[] = [...stratificationRows(strataAt('V0'), strataAt('VF')), ...qRows, ...clinicalRows(clinical.V0 ?? null, clinical.VF ?? null)];
  const iexpac = comparisons[0].cmp.metrics.find((m) => m.key === 'global')!;
  const seriesVisits = (['V0', 'VF'] as const).filter((m) => visits[m]).map((m) => ({ id: visits[m]!.id, visit_date: visits[m]!.visit_date, label: m }));

  return (
    <div className="page-stack coamo-report">
      <PageHeader
        eyebrow={`${patient.study_code} · ${DIAGNOSIS_LABEL[patient.diagnosis]}`}
        title="Evolución V0–VF"
        description={`V0: ${visits.V0 ? formatDate(visits.V0.visit_date) : 'sin registrar'} · VF: ${visits.VF ? formatDate(visits.VF.visit_date) : 'sin registrar'} · Resumen generado el ${formatDate(todayIso())}. Datos seudonimizados.`}
        actions={
          <>
            <button type="button" className="button-secondary coamo-no-print" onClick={() => window.print()}>Imprimir / guardar PDF</button>
            <Link className="button-link button-secondary coamo-no-print" to={`/patients/${patient.id}`}>Volver a la ficha</Link>
          </>
        }
      />

      <section className="card" aria-labelledby="evo-summary">
        <h2 id="evo-summary">Resumen</h2>
        <dl className="metric-grid metric-grid-3">
          <Metric label="IEXPAC global V0 (0-10)" value={formatScore(iexpac.v0)} />
          <Metric label="IEXPAC global VF (0-10)" value={formatScore(iexpac.vf)} />
          <Metric label="Δ IEXPAC (VF − V0)" value={iexpac.delta === null ? '—' : signed(iexpac.delta)}
            hint={iexpac.delta === null ? 'Requiere V0 y VF completos (11 ítems)' : 'Variable principal. Mayor = experiencia más favorable'} />
        </dl>
        {pending.length > 0 ? (
          <Notice tone="warning" title="Cuestionarios pendientes o no completados">
            <ul className="coamo-gap-list">{pending.map((p) => <li key={p}>{p}</li>)}</ul>
          </Notice>
        ) : <Notice tone="success">Sin cuestionarios pendientes en las visitas registradas.</Notice>}
        {!visits.VF ? <Notice tone="info">La visita final no está registrada: no hay comparación V0–VF todavía.</Notice> : null}
        <p className="coamo-field-hint" style={{ marginTop: 'var(--sp-3)' }}>
          Las diferencias son descriptivas (Δ = VF − V0) y solo se calculan con ambas mediciones completas. No se aplican umbrales de
          mejoría o empeoramiento: no están definidos para la interpretación individual.
        </p>
      </section>

      <section className="card coamo-break" aria-labelledby="evo-long">
        <h2 id="evo-long">Resumen longitudinal integrado</h2>
        <p className="help-text">
          Estratificación CMO, cuestionarios y variables clínicas comparables registradas en V0 y VF. Δ = VF − V0 solo con ambas observaciones;
          «más/menos favorable» solo donde la dirección de la escala está documentada (en las variables clínicas no se rotula). Cambio individual,
          sin inferencia estadística.
        </p>
        <div className="table-wrap">
          <table>
            <caption className="visually-hidden">Variable, V0, VF y cambio</caption>
            <thead><tr><th scope="col">Bloque</th><th scope="col">Variable</th><th scope="col">V0</th><th scope="col">VF</th><th scope="col">Cambio</th></tr></thead>
            <tbody>
              {longitudinal.map((r) => (
                <tr key={`${r.group}-${r.variable}`}>
                  <td className="cell-muted">{r.group}</td>
                  <th scope="row" style={{ fontWeight: 500 }}>{r.variable}</th>
                  <td>{r.v0}</td><td>{r.vf}</td>
                  <td>{r.change}{r.direction ? <span className="text-muted"> · {CHANGE_LABEL[r.direction]}</span> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="coamo-field-hint">
          Evoluciones farmacéuticas registradas (todas las visitas): {evolutionCount ?? '—'}. Actuaciones farmacéuticas realizadas durante el seguimiento
          (todas las visitas): {interventions === null ? '—' : `${performedInterventions(interventions).length}`}
          {interventions ? ` (${DOMAIN_ORDER.map((d) => `${DOMAIN_LABEL[d]}: ${performedInterventions(interventions).filter((r) => r.domain === d).length}`).join(' · ')})` : ''}.
          Variables clínicas no registradas en ninguna de las dos visitas no se muestran.
        </p>
      </section>

      <section className="card" aria-labelledby="evo-charts">
        <h2 id="evo-charts">Evolución gráfica por instrumento</h2>
        <div className="coamo-no-print" style={{ display: 'inline-grid', gap: '0.25rem', marginBottom: 'var(--sp-3)' }}>
          <label htmlFor="evo-chart-instrument">Instrumento del gráfico</label>
          <select id="evo-chart-instrument" value={chartCode} onChange={(e) => setChartCode(e.target.value as InstrumentCode | 'all')}>
            <option value="all">Todos (un gráfico por instrumento)</option>
            {SERIES_SPECS.map((sp) => <option key={sp.code} value={sp.code}>{sp.label}</option>)}
          </select>
        </div>
        <div className="coamo-trend-list">
          {SERIES_SPECS.filter((sp) => chartCode === 'all' || sp.code === chartCode).map((sp) => (
            <InstrumentTrendChart key={sp.code} series={buildSeries(sp.code, admins, seriesVisits)} />
          ))}
        </div>
        <p className="coamo-field-hint">
          Un gráfico por instrumento con su propia escala (no se mezclan escalas). Eje temporal: fecha real de administración. Solo se dibujan mediciones
          completas; las visitas sin dato se marcan con un aspa en el eje y no se interpolan. Las flechas indican si mejorar es aumentar (↑) o disminuir (↓).
          Los cambios son individuales y descriptivos: no hay umbrales de relevancia clínica documentados.
        </p>
      </section>

      {comparisons.map(({ code, v0, vf, cmp }) => (
        <InstrumentSection key={code} code={code} v0={v0} vf={vf} cmp={cmp} visitIds={{ V0: visits.V0?.id, VF: visits.VF?.id }} />
      ))}
    </div>
  );
}

function signed(value: number): string {
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${formatScore(Math.abs(value))}`;
}

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="metric">
      <dt className="metric-label">{label}</dt>
      <dd className="metric-value">{value}</dd>
      {hint ? <dd className="metric-hint">{hint}</dd> : null}
    </div>
  );
}


function AdminFacts({ admin, moment, code, visitId }: { admin: QuestionnaireAdministration | null; moment: StudyVisit; code: InstrumentCode; visitId?: string }) {
  const status = effectiveStatus(admin);
  return (
    <div className="coamo-q-facts">
      <p className="text-strong">{VISIT_LABEL[moment]}</p>
      <StatusBadge tone={STATUS_TONE[status]} dot>{STATUS_LABEL[status]}</StatusBadge>
      {admin?.status === 'completed' ? (
        <span className="coamo-q-cell-detail">{isComplete(code, admin.scores) ? 'Resultado completo' : 'Resultado incompleto (ítems sin responder)'}</span>
      ) : null}
      {admin?.status_reason_code ? <span className="coamo-q-cell-detail">{REASON_LABEL[admin.status_reason_code]}</span> : null}
      <span className="coamo-q-cell-detail">Fecha: {formatDate(admin?.administration_date)}</span>
      <span className="coamo-q-cell-detail">Modalidad: {admin?.administration_mode ? ADMINISTRATION_MODE_LABEL[admin.administration_mode] : '—'}</span>
      <span className="coamo-q-cell-detail">Origen: {admin?.data_source ? DATA_SOURCE_LABEL[admin.data_source] : '—'}</span>
      <span className="coamo-q-cell-detail">Versión: {admin?.instrument_version ?? '—'}{admin && admin.last_corrected_at ? ' · corregido' : ''}</span>
      {code === 'EVASAF' && admin && admin.status !== 'not_applicable' && admin.status !== 'not_done' ? (
        <span className="coamo-q-cell-detail" style={{ whiteSpace: 'pre-wrap' }}>Comentarios: {admin.comments ?? '— (sin comentarios o no recogido)'}</span>
      ) : null}
      {visitId ? <Link className="coamo-no-print" to={`/visits/${visitId}/questionnaires/${code}`}>Abrir</Link> : null}
    </div>
  );
}

function InstrumentSection({ code, v0, vf, cmp, visitIds }: {
  code: InstrumentCode; v0: QuestionnaireAdministration | null; vf: QuestionnaireAdministration | null; cmp: InstrumentComparison;
  visitIds: Partial<Record<StudyVisit, string>>;
}) {
  const def = INSTRUMENTS[code];
  const isVeritas = code === 'VERITAS_PRN' || code === 'VERITAS_PRO';
  const showDirection = true;
  const itemPoints = (n: string, v: number | null) => (v === null || !isVeritas ? v : veritasItemScore(code, Number(n.slice(1)), v));
  return (
    <section className={`card coamo-break${def.primaryEndpoint ? ' coamo-q-primary-card' : ''}`} aria-labelledby={`evo-${code}`}>
      <h2 id={`evo-${code}`}>
        {def.shortName} {def.primaryEndpoint ? <span className="coamo-q-tag">Variable principal</span> : null}
      </h2>
      <p className="help-text">{def.construct} {cmp.directionNote}</p>
      <div className="grid-2">
        <AdminFacts admin={v0} moment="V0" code={code} visitId={visitIds.V0} />
        <AdminFacts admin={vf} moment="VF" code={code} visitId={visitIds.VF} />
      </div>
      {cmp.warnings.length > 0 ? (
        <Notice tone="warning"><ul className="coamo-gap-list">{cmp.warnings.map((w) => <li key={w}>{w}</li>)}</ul></Notice>
      ) : null}
      {cmp.metrics.length > 0 ? (
        <div className="table-wrap" style={{ marginTop: 'var(--sp-3)' }}>
          <table>
            <caption className="visually-hidden">Resultados {def.shortName}</caption>
            <thead><tr><th scope="col">Resultado</th><th scope="col">Escala</th><th scope="col">V0</th><th scope="col">VF</th><th scope="col">Δ VF − V0</th><th scope="col">Sentido</th></tr></thead>
            <tbody>
              {cmp.metrics.map((m) => (
                <tr key={m.key}>
                  <th scope="row">{m.label}</th>
                  <td>{m.scale}</td>
                  <td className="numeric">{formatScore(m.v0, m.key === 'global' ? 2 : 0)}</td>
                  <td className="numeric">{formatScore(m.vf, m.key === 'global' ? 2 : 0)}</td>
                  <td className="numeric">{m.delta === null ? '—' : signed(m.delta)}</td>
                  <td>{m.change ? CHANGE_LABEL[m.change] : '—'}{m.direction === 'lower_is_better' ? <span className="text-muted"> (menor = mejor)</span> : null}</td>
                </tr>
              ))}
              {code === 'EQ5D3L' ? (
                <tr>
                  <th scope="row">Perfil (5 dígitos)</th><td>11111-33333</td>
                  <td>{(v0?.status === 'completed' && (v0.scores as { profile?: string | null }).profile) || '—'}</td>
                  <td>{(vf?.status === 'completed' && (vf.scores as { profile?: string | null }).profile) || '—'}</td>
                  <td>No se resta (perfil categórico)</td>
                  <td>—</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : null}
      {def.available ? (
        <details className="coamo-q-details" open>
          <summary>{code === 'EQ5D3L' ? 'Perfil por dimensiones' : 'Respuestas individuales'}</summary>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th scope="col">Ítem</th><th scope="col">V0</th><th scope="col">VF</th>{showDirection ? <th scope="col">Cambio</th> : null}</tr>
              </thead>
              <tbody>
                {cmp.items.map((item) => (
                  <tr key={item.code}>
                    <th scope="row" style={{ fontWeight: 500 }}>{item.label}</th>
                    <td>{item.v0Label}{item.v0 !== null && code !== 'EVASAF' ? <span className="text-muted"> ({isVeritas ? `${itemPoints(item.code, item.v0)} p.` : item.v0})</span> : null}</td>
                    <td>{item.vfLabel}{item.vf !== null && code !== 'EVASAF' ? <span className="text-muted"> ({isVeritas ? `${itemPoints(item.code, item.vf)} p.` : item.vf})</span> : null}</td>
                    {showDirection ? <td>{item.change ? CHANGE_LABEL[item.change] : '—'}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {code === 'IEXPAC' ? (
            <p className="coamo-field-hint">Ítems 12-15 condicionados: se muestran si se cumplió su condición; no entran en la puntuación global.</p>
          ) : null}
          {code === 'VERITAS_PRN' || code === 'VERITAS_PRO' ? (
            <p className="coamo-field-hint">Entre paréntesis, puntos del ítem según la clave (1 = máxima adherencia … 5 = mínima; ítems invertidos ya recodificados). «Más favorable» = menos puntos. Es un cambio individual, no una inferencia estadística.</p>
          ) : null}
        </details>
      ) : null}
    </section>
  );
}
