import { addDays, finalWindow, getAgendaStatus } from './agenda';
import { DIAGNOSIS_LABEL, type PatientStatus, type VisitStatus, type VisitType } from './study';
import { completionPercentage, questionnaireCompletion, type CompletionCounts, type DashboardAdministration } from './questionnaires/dashboard';
import { evasafDescriptiveSum, type Eq5dScores, type IexpacScores, type VeritasScores } from './questionnaires/scoring';
import { INSTRUMENT_CODES, type InstrumentCode } from './questionnaires/instruments';

export type DashboardPatient = {
  id: string; center_id: string; status: PatientStatus; diagnosis: keyof typeof DIAGNOSIS_LABEL;
  age_at_inclusion: number | null; sex: 'male' | 'female' | null; inclusion_date: string | null;
};
export type DashboardVisit = { id: string; patient_id: string; visit_type: VisitType; visit_date: string; status: VisitStatus };
export type DashboardStratification = { id: string; visit_id: string; status: string; final_priority: number | null; model_version: string | null };
export type DashboardQuestionnaire = DashboardAdministration & {
  instrument_version: string | null; scoring_version: string | null; administration_mode: string | null;
  responses: Record<string, number>;
};
export type DashboardData = {
  patients: DashboardPatient[]; visits: DashboardVisit[]; stratifications: DashboardStratification[];
  questionnaires: DashboardQuestionnaire[];
};
type Center = { id: string; name: string };
export const INCLUDED_STATUSES = new Set<PatientStatus>(['included', 'completed', 'withdrawn', 'lost_to_followup']);
const pct = (n: number, d: number) => d ? n / d * 100 : null;
const mean = (a: number[]) => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

export const OUTCOME_LABELS: Record<InstrumentCode, { label: string; scale: string }> = {
  IEXPAC: { label: 'IEXPAC global', scale: '0–10' },
  EQ5D3L: { label: 'EQ-5D · EVA', scale: '0–100' },
  EVASAF: { label: 'EVASAF · suma descriptiva no validada', scale: '10–50' },
  VERITAS_PRN: { label: 'VERITAS-PRN', scale: '24–120' },
  VERITAS_PRO: { label: 'VERITAS-Pro', scale: '24–120' },
};
function score(q: DashboardQuestionnaire): number | null {
  if (q.status !== 'completed') return null;
  let n: number | null | undefined;
  let min = 0, max = 10;
  switch (q.instrument_code) {
    case 'IEXPAC': { const s = q.scores as IexpacScores; n = s?.complete ? s.global_0_10 : null; break; }
    case 'EQ5D3L': n = (q.scores as Eq5dScores)?.vas; max = 100; break;
    case 'EVASAF': n = evasafDescriptiveSum(q.responses); min = 10; max = 50; break;
    case 'VERITAS_PRN':
    case 'VERITAS_PRO': { const s = q.scores as VeritasScores; n = s?.complete ? s.total : null; min = 24; max = 120; break; }
  }
  return finite(n) && n >= min && n <= max ? n : null;
}

function dateOrder(a: DashboardVisit, b: DashboardVisit): number {
  return a.visit_date.localeCompare(b.visit_date) || a.id.localeCompare(b.id);
}
function hasPriority(s: DashboardStratification | undefined): s is DashboardStratification & { final_priority: 1 | 2 | 3 } {
  return !!s && s.status === 'completed' && [1, 2, 3].includes(s.final_priority ?? 0);
}

/** Datos descriptivos; sin imputación ni inferencia. El ámbito lo aplica la RLS. */
export function buildClinicalDashboard(data: DashboardData, centers: Center[], today: string) {
  const centerIds = new Set(centers.map(c => c.id));
  const visiblePatients = data.patients.filter(p => centerIds.has(p.center_id));
  const cohort = visiblePatients.filter(p => INCLUDED_STATUSES.has(p.status));
  const active = cohort.filter(p => p.status === 'included');
  const cohortIds = new Set(cohort.map(p => p.id));
  const activeIds = new Set(active.map(p => p.id));
  const ages = cohort.map(p => p.age_at_inclusion).filter(finite);
  const knownSex = cohort.filter(p => p.sex === 'male' || p.sex === 'female').length;
  const women = cohort.filter(p => p.sex === 'female').length;
  const visits = data.visits.filter(v => cohortIds.has(v.patient_id));
  const visitsByPatient = new Map<string, DashboardVisit[]>();
  for (const v of visits) {
    const list = visitsByPatient.get(v.patient_id) ?? [];
    list.push(v); visitsByPatient.set(v.patient_id, list);
  }
  for (const list of visitsByPatient.values()) list.sort(dateOrder);
  const strats = new Map(data.stratifications.map(s => [s.visit_id, s]));
  const admin = new Map(data.questionnaires.map(q => [q.visit_id + ':' + q.instrument_code, q]));
  const priority = { 1: 0, 2: 0, 3: 0, none: 0 };
  const evolution = { better: 0, stable: 0, worse: 0, incompatible: 0 };
  const final = { upcoming: 0, overdue: 0 };
  let activeWithoutBaseline = 0, activeWithoutPriority = 0;
  const pairs = Object.fromEntries(INSTRUMENT_CODES.map(code => [code, { basal: [] as number[], final: [] as number[], excluded: 0, differentMode: 0 }])) as Record<InstrumentCode, { basal: number[]; final: number[]; excluded: number; differentMode: number }>;
  for (const p of cohort) {
    const completed = (visitsByPatient.get(p.id) ?? []).filter(v => v.status === 'completed');
    const baseline = completed.find(v => v.visit_type === 'baseline');
    const finalVisit = completed.find(v => v.visit_type === 'final');
    const latest = [...completed].reverse().find(v => hasPriority(strats.get(v.id)));
    const cur = latest ? strats.get(latest.id) : undefined;
    if (hasPriority(cur)) priority[cur.final_priority]++;
    else priority.none++;
    if (activeIds.has(p.id)) {
      if (!baseline) activeWithoutBaseline++;
      if (!hasPriority(cur)) activeWithoutPriority++;
      if (baseline && !finalVisit) {
        const window = finalWindow(baseline.visit_date);
        if (window.end < today) final.overdue++;
        else if (window.start <= addDays(today, 30)) final.upcoming++;
      }
    }
    const baseStrat = baseline ? strats.get(baseline.id) : undefined;
    if (baseline && latest && latest.id !== baseline.id && latest.visit_date >= baseline.visit_date && hasPriority(baseStrat) && hasPriority(cur)) {
      if (!baseStrat.model_version || baseStrat.model_version !== cur.model_version) evolution.incompatible++;
      else if (cur.final_priority > baseStrat.final_priority) evolution.better++;
      else if (cur.final_priority === baseStrat.final_priority) evolution.stable++;
      else evolution.worse++;
    }
    if (!baseline || !finalVisit || finalVisit.visit_date < baseline.visit_date) continue;
    for (const code of INSTRUMENT_CODES) {
      const a = admin.get(baseline.id + ':' + code), b = admin.get(finalVisit.id + ':' + code);
      if (!a || !b) continue;
      const n0 = score(a), nf = score(b);
      if (n0 === null || nf === null) continue;
      if (!a.instrument_version || a.instrument_version !== b.instrument_version || !a.scoring_version || a.scoring_version !== b.scoring_version) {
        pairs[code].excluded++; continue;
      }
      if (a.administration_mode !== b.administration_mode) pairs[code].differentMode++;
      pairs[code].basal.push(n0); pairs[code].final.push(nf);
    }
  }
  const visitCounts = { baseline: 0, followup: 0, final: 0, contact: 0 };
  for (const v of visits) if (v.status === 'completed') visitCounts[v.visit_type]++;
  const activeVisits = visits.filter(v => activeIds.has(v.patient_id));
  const scheduled = activeVisits.filter(v => getAgendaStatus(v, today) === 'scheduled').length;
  const overdue = activeVisits.filter(v => getAgendaStatus(v, today) === 'overdue').length;
  const completion = questionnaireCompletion(cohort, visits, data.questionnaires);
  const centerRows = centers.map(c => {
    const ps = cohort.filter(p => p.center_id === c.id);
    const q: CompletionCounts | undefined = completion.byCenter[c.id];
    return { ...c, included: ps.length, active: ps.filter(p => p.status === 'included').length,
      completed: ps.filter(p => p.status === 'completed').length, q, pct: q ? completionPercentage(q) : null };
  });
  const monthly = new Map<string, number>();
  for (const p of cohort) if (p.inclusion_date && /^\d{4}-\d{2}-\d{2}/.test(p.inclusion_date)) {
    const month = p.inclusion_date.slice(0, 7); monthly.set(month, (monthly.get(month) ?? 0) + 1);
  }
  return {
    registered: visiblePatients.length, screening: visiblePatients.filter(p => p.status === 'screening').length,
    notIncluded: visiblePatients.filter(p => p.status === 'not_included').length,
    cohort: cohort.length, active: active.length, finished: cohort.filter(p => p.status === 'completed').length,
    withdrawals: cohort.filter(p => p.status === 'withdrawn' || p.status === 'lost_to_followup').length,
    age: mean(ages), ageN: ages.length, womenPct: pct(women, knownSex), knownSex, women,
    diagnoses: Object.entries(DIAGNOSIS_LABEL).map(([code, label]) => ({ code, label, count: cohort.filter(p => p.diagnosis === code).length })),
    priority, evolution, visitCounts, scheduled, overdue, final, activeWithoutBaseline, activeWithoutPriority,
    completion: completion.total, centerRows, monthly: [...monthly].sort(([a],[b]) => a.localeCompare(b)),
    outcomes: INSTRUMENT_CODES.map(code => {
      const { basal, final: vf, excluded, differentMode } = pairs[code];
      return { code, ...OUTCOME_LABELS[code], n: basal.length, v0: mean(basal), vf: mean(vf), delta: mean(vf.map((n, i) => n - basal[i])), excluded, differentMode };
    }),
  };
}
