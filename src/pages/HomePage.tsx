import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ErrorState } from '../components/common/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { Notice } from '../components/ui/Notice';
import { PageHeader } from '../components/ui/PageHeader';
import { buildClinicalDashboard, type DashboardData } from '../domain/clinicalDashboard';
import { toIsoDate } from '../domain/agenda';
import { completionPercentage } from '../domain/questionnaires/dashboard';
import { summarizeCenters, type CoamoCenter } from '../services/centerDisplay';
import { getOwnProfile, listActiveMembersByCenter, listVisibleCenters, type CoamoProfile } from '../services/coamoDataService';
import { loadClinicalDashboard } from '../services/clinicalDashboardService';

// No se desactiva el aviso automáticamente al llegar la fecha prevista:
// el IP debe confirmar la copia, limpieza y cierre de la fase de pruebas.
const START_LABEL = '1 de febrero de 2027';
const fmt = (n: number | null, digits = 1) => n === null ? '—' : n.toLocaleString('es-ES', { maximumFractionDigits: digits });
const signed = (n: number | null) => n === null ? '—' : (n > 0 ? '+' : '') + fmt(n, 2);
const percent = (n: number, d: number) => d ? fmt(n / d * 100) + ' %' : '—';

function Metric({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return <div className="metric"><dt className="metric-label">{label}</dt><dd className="metric-value">{value}</dd>{hint ? <dd className="metric-hint">{hint}</dd> : null}</div>;
}

type Series = { label: string; count: number; color: string };
function Distribution({ items, label }: { items: Series[]; label: string }) {
  const total = items.reduce((sum, item) => sum + item.count, 0);
  return <div className="coamo-dash-distribution">
    <div className="coamo-dash-track" role="img" aria-label={label + ': ' + items.map(i => i.label + ' ' + i.count).join(', ')}>
      {items.filter(i => i.count > 0).map(i => <span key={i.label} style={{ width: (100 * i.count / total) + '%', background: i.color }} />)}
    </div>
    <ul className="coamo-dash-legend">{items.map(i => <li key={i.label}><span aria-hidden="true" style={{ background: i.color }} />{i.label} <b>{i.count}</b> <small>{percent(i.count,total)}</small></li>)}</ul>
  </div>;
}
function Bars({ rows }: { rows: { label: string; count: number }[] }) {
  const max = Math.max(1,...rows.map(r => r.count));
  return <div className="coamo-dash-bars">{rows.map(r => <div key={r.label} className="coamo-dash-bar-row">
    <span>{r.label}</span><div className="coamo-dash-track" aria-hidden="true"><span style={{ width: (100*r.count/max)+'%', background:'var(--iris-teal-700)' }} /></div><strong>{r.count}</strong>
  </div>)}</div>;
}
function Section({ title, description, children, id }: { title: string; description?: string; children: ReactNode; id: string }) {
  return <section className="card coamo-dash-card" aria-labelledby={id}><h2 id={id}>{title}</h2>{description ? <p className="coamo-dash-subtitle">{description}</p> : null}{children}</section>;
}
type State = { profile: CoamoProfile | null; centers: CoamoCenter[]; data: DashboardData; professionals: number | null; memberError: string | null };

export function HomePage() {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let mounted = true;
    setError(null);
    setState(null);
    void (async () => {
      try {
        const [profile, centers, clinical] = await Promise.all([getOwnProfile(), listVisibleCenters(), loadClinicalDashboard()]);
        const e = profile.errorMessage ?? centers.errorMessage ?? clinical.error;
        if (!mounted) return;
        if (e) { setError(e); return; }
        const coordinator = profile.data?.role === 'coordinator';
        const members = coordinator ? await listActiveMembersByCenter() : null;
        if (!mounted) return;
        const professionals = members && !members.errorMessage ? Object.values(members.data).reduce((n,list) => n+list.length,0) : null;
        setState({ profile: profile.data, centers: centers.data, data: clinical.data, professionals, memberError: members?.errorMessage ?? null });
      } catch {
        if (mounted) setError('No se pudieron cargar los datos. Vuelve a intentarlo.');
      }
    })();
    return () => { mounted = false; };
  },[reload]);
  const today = toIsoDate(new Date());
  const d = useMemo(() => state ? buildClinicalDashboard(state.data,state.centers,today) : null,[state,today]);
  const coordinator = state?.profile?.role === 'coordinator';
  const network = state ? summarizeCenters(state.centers) : null;
  const q = d?.completion;
  const qpct = q ? completionPercentage(q) : null;
  return <div className="page-stack coamo-dashboard">
    <PageHeader eyebrow="COAMO INSIGHTS" title="Dashboard clínico y de investigación"
      description={state?.profile?.full_name ? state.profile.full_name + ' · ' + (coordinator ? 'Coordinación · todos los centros' : 'Investigación · centros autorizados') : 'Seguimiento del modelo CMO en coagulopatías congénitas'}
      actions={<><Link className="button-link button-secondary" to="/export">Exportar datos</Link><button type="button" className="button-secondary" onClick={()=>setReload(n=>n+1)}>Actualizar</button></>} />
    <Notice tone="warning" title="FASE DE PRUEBAS · No son datos del estudio">
      Periodo de puesta a punto y familiarización. Inicio previsto: <strong>{START_LABEL}</strong>. Los registros son ficticios; no deben utilizarse para análisis ni incorporarse pacientes reales hasta que la coordinación confirme la limpieza y el cierre de pruebas.
    </Notice>
    {error ? <ErrorState title="No se pudieron cargar los indicadores" message={error} /> : !state || !d || !network || !q ? <LoadingState label="Cargando dashboard..." /> : state.centers.length === 0 ? (
      <Notice tone="warning">Sin centros asignados. Contacta con la coordinación.</Notice>
    ) : <>
      <nav className="coamo-dash-actions" aria-label="Accesos rápidos">
        <Link className="button-link" to="/patients/new">Nuevo paciente</Link>
        <Link className="button-link button-secondary" to="/patients">Pacientes</Link>
        <Link className="button-link button-secondary" to="/agenda">Agenda</Link>
        <Link className="button-link button-secondary" to="/centers">Centros</Link>
      </nav>
      <Section title="Red del estudio" id="dash-network" description={coordinator ? 'Centros y profesionales en el ámbito de coordinación.' : state.centers.map(c=>c.name).join(' · ')}>
        <dl className="metric-grid metric-grid-3">
          <Metric label="Centros reclutadores activos" value={network.recruiting}/>
          <Metric label="Centros consultores activos" value={network.consulting}/>
          {coordinator && <Metric label="Asignaciones profesionales activas" value={state.professionals ?? '—'} hint="Un profesional en varios centros cuenta una vez por centro."/>}
        </dl>
        {state.memberError && <p className="help-text" role="alert">No se pudo cargar el recuento profesional.</p>}
        {network.inactive>0 && <p className="help-text">{network.inactive} centros inactivos.</p>}
      </Section>
      <Section title="Cohorte" id="dash-cohort" description="Pacientes que han sido incluidos (incluye finalizados, retirados y pérdidas de seguimiento).">
        <dl className="metric-grid metric-grid-4">
          <Metric label="Pacientes incluidos acumulados" value={d.cohort} hint={d.registered+' registrados · '+d.screening+' en cribado · '+d.notIncluded+' no incluidos'}/>
          <Metric label="En seguimiento" value={d.active} hint={d.finished+' finalizados · '+d.withdrawals+' retirados o pérdidas'}/>
          <Metric label="Edad media" value={fmt(d.age)} hint={'Años · n='+d.ageN}/>
          <Metric label="Mujeres" value={d.womenPct===null?'—':fmt(d.womenPct)+' %'} hint={d.women+' / '+d.knownSex+' con sexo registrado'}/>
        </dl>
        <div className="coamo-dash-rule"/>
        <div className="coamo-dash-grid">
          <div><h3>Distribución por diagnóstico</h3><Distribution label="Diagnósticos" items={d.diagnoses.map((r,i)=>({label:r.label,count:r.count,color:['#74213a','#bc758b','#d9afb9'][i]}))}/></div>
          <div><h3>Distribución por prioridad CMO</h3><Distribution label="Prioridades CMO" items={[
            {label:'Nivel 1 · Prioridad',count:d.priority[1],color:'#74213a'},{label:'Nivel 2 · Intermedia',count:d.priority[2],color:'#bc758b'},
            {label:'Nivel 3 · Basal',count:d.priority[3],color:'#d9afb9'},{label:'Sin estratificación',count:d.priority.none,color:'#dbe0e2'}]}/>
            <p className="help-text">Última estratificación completada en visita realizada. Nivel 1 = mayor complejidad.</p></div>
        </div>
      </Section>
      <div className="coamo-dash-grid">
        <Section title="Seguimiento" id="dash-followup" description="Visitas realizadas en la cohorte incluida.">
          <Bars rows={[{label:'Basal',count:d.visitCounts.baseline},{label:'Seguimiento',count:d.visitCounts.followup},{label:'Final',count:d.visitCounts.final},{label:'Contacto asistencial',count:d.visitCounts.contact}]}/>
          <div className="coamo-dash-rule"/>
          <dl className="metric-grid"><Metric label="Visitas programadas" value={d.scheduled}/><Metric label="Programadas vencidas" value={d.overdue}/></dl>
          <p className="help-text">Solo pacientes actualmente incluidos. <Link to="/agenda?period=all&status=overdue">Ver agenda de vencidas</Link></p>
        </Section>
        <Section title="Evolución CMO" id="dash-cmo" description="Cambio entre basal y última visita posterior estratificada, con la misma versión del modelo.">
          <Distribution label="Cambio de nivel CMO" items={[{label:'Mejoran nivel',count:d.evolution.better,color:'#5f9a82'},{label:'Estables',count:d.evolution.stable,color:'#aab9bd'},{label:'Empeoran nivel',count:d.evolution.worse,color:'#c49a46'}]}/>
          <p className="help-text">n={d.evolution.better+d.evolution.stable+d.evolution.worse} pares comparables. Mejoría = menor complejidad (p. ej., N1 a N2). Excluidos por versión distinta o no registrada: {d.evolution.incompatible}. No equivale a mejoría clínica demostrada.</p>
          <div className="coamo-dash-rule"/>
          <dl className="metric-grid"><Metric label="Final con ventana abierta o en próximos 30 días" value={d.final.upcoming}/><Metric label="Final fuera de ventana pendiente" value={d.final.overdue}/></dl>
          <p className="help-text">Solo incluidos activos con basal realizada y sin final realizada. Ventana: 12 meses ±1 mes desde basal.</p>
        </Section>
      </div>
      <Section title="Cumplimiento de cuestionarios" id="dash-completion" description="V0 y VF registradas no anuladas · mismos criterios de cumplimentación del estudio.">
        <dl className="metric-grid metric-grid-4">
          <Metric label="Pacientes con V0 completa" value={q.patientsWithV0Complete+' / '+q.patientsWithV0}/>
          <Metric label="Pacientes con VF completa" value={q.patientsWithVFComplete+' / '+q.patientsWithVF}/>
          <Metric label="Cuestionarios completados" value={qpct===null?'—':fmt(qpct)+' %'} hint={q.completed+' de '+q.expected+' esperados'}/>
          <Metric label="Pares V0/VF IEXPAC completos" value={q.pairedIexpac} hint={'Con algún cuestionario emparejado: '+q.pairedAny}/>
        </dl>
        <div className="coamo-dash-track" role="img" aria-label={'Cuestionarios completados '+(qpct===null?'sin datos':fmt(qpct)+' %')}><span style={{width:(qpct??0)+'%',background:'var(--iris-teal-700)'}}/></div>
        <p className="help-text">Pendientes/en curso: V0 {q.pendingByVisit.V0} · VF {q.pendingByVisit.VF}. No realizados: {q.notDone}. Se excluyen del denominador los no aplicables. Visita completa = todos los instrumentos completados o no aplicables.</p>
        <Link to="/questionnaires/export">Exportar cuestionarios (CSV)</Link>
      </Section>
      <Section title="Evolución de resultados" id="dash-results" description="Comparación descriptiva basal-final, solo en los mismos pacientes con ambas visitas realizadas, puntuaciones válidas y versiones compatibles.">
        <div className="table-wrap"><table><thead><tr><th>Instrumento (escala)</th><th>Pares n</th><th>Media V0</th><th>Media VF</th><th>Δ VF−V0</th><th>Modalidad distinta</th><th>Excluidos por versión</th></tr></thead><tbody>
          {d.outcomes.map(r=><tr key={r.code}><th scope="row">{r.label} <small>({r.scale})</small></th><td>{r.n}</td><td>{fmt(r.v0,2)}</td><td>{fmt(r.vf,2)}</td><td>{signed(r.delta)}</td><td>{r.differentMode}</td><td>{r.excluded}</td></tr>)}
        </tbody></table></div>
        <p className="help-text">Sin imputación. IEXPAC y EVA: más alto es más favorable; VERITAS: más bajo es mayor adherencia. EVASAF: suma exclusivamente descriptiva, no validada y sin umbrales. No se calcula utilidad EQ-5D. Cambios de modalidad pueden afectar la comparabilidad. Sin inferencia ni puntos de corte de relevancia clínica.</p>
      </Section>
      <Section title={coordinator?'Monitorización multicéntrica':'Actividad de tu centro'} id="dash-centers" description="Incluidos acumulados y cumplimiento por centro autorizado, también si no hay actividad.">
        <div className="table-wrap"><table><thead><tr><th>Centro</th><th>Incluidos</th><th>Activos</th><th>Finalizados</th><th>V0 completas</th><th>VF completas</th><th>% cuestionarios</th><th>Pendientes V0/VF</th></tr></thead><tbody>
          {d.centerRows.map(r=><tr key={r.id}><th scope="row">{r.name}</th><td>{r.included}</td><td>{r.active}</td><td>{r.completed}</td><td>{r.q?r.q.patientsWithV0Complete+' / '+r.q.patientsWithV0:'—'}</td><td>{r.q?r.q.patientsWithVFComplete+' / '+r.q.patientsWithVF:'—'}</td><td>{r.pct===null?'—':fmt(r.pct)+' %'}</td><td>{r.q?r.q.pendingByVisit.V0+' / '+r.q.pendingByVisit.VF:'—'}</td></tr>)}
        </tbody></table></div>
        <div className="coamo-dash-rule"/><h3>Inclusiones por mes</h3>
        {d.monthly.length ? <Bars rows={d.monthly.map(([label,count])=>({label,count}))}/> : <p className="help-text">Sin fechas de inclusión registradas.</p>}
        <p className="help-text">Con fecha de inclusión: {d.monthly.reduce((n,[,c])=>n+c,0)} / {d.cohort}. <Link to="/centers">Ver centros e investigadores</Link></p>
      </Section>
      <Section title="Calidad de datos y alertas" id="dash-quality" description="Revisión operativa de registros. No son recomendaciones clínicas.">
        <dl className="metric-grid metric-grid-4">
          <Metric label="Activos sin basal realizada" value={d.activeWithoutBaseline}/>
          <Metric label="Activos sin estratificación completada" value={d.activeWithoutPriority}/>
          <Metric label="Cuestionarios pendientes o en curso" value={q.pendingByVisit.V0+q.pendingByVisit.VF}/>
          <Metric label="Incluidos sin edad registrada" value={d.cohort-d.ageN} hint={d.cohort-d.knownSex+' sin sexo registrado'}/>
        </dl>
        <p><Link to="/patients">Revisar pacientes</Link> · <Link to="/agenda">Revisar agenda</Link></p>
      </Section>
    </>}
  </div>;
}
