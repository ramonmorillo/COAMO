import { describe, expect, it } from 'vitest';
import { buildClinicalDashboard, type DashboardData, type DashboardPatient, type DashboardVisit, type DashboardQuestionnaire } from '../src/domain/clinicalDashboard';
const centers = [{id:'a',name:'A'},{id:'b',name:'B'}];
const p = (id: string, overrides: Partial<DashboardPatient> = {}): DashboardPatient => ({
  id, center_id:'a',status:'included',diagnosis:'HA',age_at_inclusion:60,sex:'female',inclusion_date:'2026-01-01',...overrides,
});
const v = (id: string, patient_id: string, visit_type: DashboardVisit['visit_type'], visit_date: string, status: DashboardVisit['status']='completed'): DashboardVisit => ({id,patient_id,visit_type,visit_date,status});
const q = (visit_id: string, value: number, overrides: Partial<DashboardQuestionnaire> = {}): DashboardQuestionnaire => ({
  visit_id, instrument_code:'IEXPAC',status:'completed',scores:{complete:true,global_0_10:value} as DashboardQuestionnaire['scores'],
  responses:{},instrument_version:'v1',scoring_version:'s1',administration_mode:'self',...overrides,
});
const empty: DashboardData = {patients:[],visits:[],stratifications:[],questionnaires:[]};
describe('clinical dashboard',()=>{
  it('distinguishes included cohort from screening and restricts to authorized centers',()=>{
    const result = buildClinicalDashboard({...empty,patients:[
      p('a'),p('complete',{status:'completed',sex:'male',age_at_inclusion:40}),p('s',{status:'screening'}),
      p('missing',{age_at_inclusion:null,sex:null}),p('other',{center_id:'not-visible'}),p('w',{status:'withdrawn'}),
    ]},centers,'2026-12-24');
    expect(result.cohort).toBe(4);
    expect(result.registered).toBe(5);
    expect(result.active).toBe(2);
    expect(result.finished).toBe(1);
    expect(result.withdrawals).toBe(1);
    expect(result.ageN).toBe(3);
    expect(result.age).toBeCloseTo(160/3);
    expect(result.knownSex).toBe(3);
    expect(result.womenPct).toBeCloseTo(2/3*100);
    expect(result.priority.none).toBe(4);
    expect(result.centerRows.find(x=>x.id==='b')?.included).toBe(0);
  });
  it('counts completed visits and overdue scheduled visits separately, with protocol final windows',()=>{
    const data: DashboardData = {...empty,patients:[p('a'),p('b'),p('c',{status:'completed'})],visits:[
      v('v0','a','baseline','2025-11-01'),v('f','a','final','2026-12-01','scheduled'),
      v('v02','b','baseline','2026-01-20'),v('scheduled','b','followup','2026-12-24','scheduled'),
      v('v03','c','baseline','2025-11-01'),v('ignore','c','followup','2026-01-01','scheduled'),
      v('cancelled','b','contact','2026-02-01','cancelled'),
    ]};
    const result=buildClinicalDashboard(data,centers,'2026-12-24');
    expect(result.visitCounts).toEqual({baseline:3,followup:0,final:0,contact:0});
    expect(result.overdue).toBe(1);
    expect(result.scheduled).toBe(1);
    expect(result.final).toEqual({upcoming:1,overdue:1});
  });
  it('uses latest completed visit and compares same model only, with N1 as highest complexity',()=>{
    const data: DashboardData={...empty,patients:[p('a'),p('b')],visits:[
      v('v0','a','baseline','2026-01-01'),v('vf','a','final','2026-12-01'),v('future','a','followup','2027-01-01','scheduled'),
      v('b0','b','baseline','2026-01-01'),v('bf','b','followup','2026-02-01'),
    ],stratifications:[
      {id:'1',visit_id:'v0',status:'completed',final_priority:1,model_version:'m1'},
      {id:'2',visit_id:'vf',status:'completed',final_priority:2,model_version:'m1'},
      {id:'3',visit_id:'future',status:'completed',final_priority:3,model_version:'m1'},
      {id:'4',visit_id:'b0',status:'completed',final_priority:2,model_version:'m1'},
      {id:'5',visit_id:'bf',status:'completed',final_priority:1,model_version:'m2'},
    ]};
    const result=buildClinicalDashboard(data,centers,'2026-12-24');
    expect(result.priority).toEqual({1:1,2:1,3:0,none:0});
    expect(result.evolution).toEqual({better:1,stable:0,worse:0,incompatible:1});
  });
  it('pairs results only when score, completed visit, and versions all agree',()=>{
    const data: DashboardData={...empty,patients:[p('a'),p('b'),p('c')],visits:[
      v('a0','a','baseline','2026-01-01'),v('af','a','final','2026-12-01'),
      v('b0','b','baseline','2026-01-01'),v('bf','b','final','2026-12-01'),
      v('c0','c','baseline','2026-01-01'),v('cf','c','final','2026-12-01','scheduled'),
    ],questionnaires:[q('a0',2),q('af',7),q('b0',1),q('bf',9,{scoring_version:'s2'}),q('c0',0),q('cf',10)]};
    const result=buildClinicalDashboard(data,centers,'2026-12-24');
    expect(result.outcomes.find(x=>x.code==='IEXPAC')).toMatchObject({n:1,v0:2,vf:7,delta:5,excluded:1});
    expect(result.outcomes.find(x=>x.code==='EVASAF')).toMatchObject({n:0,v0:null,vf:null,delta:null});
  });
  it('handles empty data without fabricating rates or means',()=>{
    const result=buildClinicalDashboard(empty,centers,'2026-12-24');
    expect(result.age).toBeNull();
    expect(result.womenPct).toBeNull();
    expect(result.cohort).toBe(0);
    expect(result.completion.expected).toBe(0);
    expect(result.outcomes.every(x=>x.n===0 && x.delta===null)).toBe(true);
  });
});
