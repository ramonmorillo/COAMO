import { supabase } from '../lib/supabase';
import type { DashboardData, DashboardPatient, DashboardVisit, DashboardStratification, DashboardQuestionnaire } from '../domain/clinicalDashboard';

type Result<T> = { data: T; error: string | null };
const EMPTY: DashboardData = { patients: [], visits: [], stratifications: [], questionnaires: [] };

async function all<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<Result<T[]>> {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) return { data: [], error: error.message };
    const chunk = (data ?? []) as T[];
    rows.push(...chunk);
    if (chunk.length < 1000) return { data: rows, error: null };
  }
}

/** Solo lectura, columnas necesarias, RLS de COAMO; datos parciales no se presentan como completos. */
export async function loadClinicalDashboard(): Promise<Result<DashboardData>> {
  if (!supabase) return { data: EMPTY, error: 'Supabase no está configurado.' };
  const client = supabase;
  const [patients, visits, stratifications, questionnaires] = await Promise.all([
    all<DashboardPatient>((from,to) => client.from('coag_patients').select('id,center_id,status,diagnosis,age_at_inclusion,sex,inclusion_date').order('id').range(from,to)),
    all<DashboardVisit>((from,to) => client.from('coag_visits').select('id,patient_id,visit_type,visit_date,status').order('id').range(from,to)),
    all<DashboardStratification>((from,to) => client.from('coag_stratifications').select('id,visit_id,status,final_priority,model_version').eq('status','completed').order('id').range(from,to)),
    all<DashboardQuestionnaire>((from,to) => client.from('coag_questionnaire_administrations').select('visit_id,instrument_code,status,scores,instrument_version,scoring_version,administration_mode,responses').order('id').range(from,to)),
  ]);
  const error = patients.error ?? visits.error ?? stratifications.error ?? questionnaires.error;
  return { data: error ? EMPTY : { patients: patients.data, visits: visits.data, stratifications: stratifications.data, questionnaires: questionnaires.data }, error };
}
