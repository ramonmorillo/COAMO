// Uso: VITE_SUPABASE_URL=http://127.0.0.1:54399 VITE_SUPABASE_ANON_KEY=fake COAMO_BASE_PATH=/COAMO/ npx vite build
//      node e2e/clinical-complements.smoke.cjs   (requiere Playwright con Chromium)
// Campos complementarios condicionales de los datos clínicos (12/12/2026): aparición/ocultación, validación del nº de
// medicamentos, saneado, Sí→No con confirmación, recuperación y persistencia. API Supabase simulada en memoria (sin red
// ni datos reales): NO valida los CHECK/RLS de la BD (ver db/pending/tests).
const http = require('http'); const fs = require('fs'); const path = require('path');
const { chromium } = require('playwright');
const DIST = process.env.COAMO_DIST || path.resolve(__dirname, '../dist'); const API = 'http://127.0.0.1:54399';
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]).replace(/^\/COAMO\/?/, '/');
  if (p === '/') p = '/index.html';
  const f = path.join(DIST, p);
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.svg') ? 'image/svg+xml' : 'text/html' });
  fs.createReadStream(f).pipe(res);
}).listen(4181);

const UID = '11111111-1111-4111-8111-111111111111';
const today = new Date(); const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const TODAY = iso(today); const plus = (n) => { const d = new Date(today); d.setDate(d.getDate() + n); return iso(d); };
const db = {
  coag_profiles: [{ id: UID, full_name: 'Investigadora prueba', role: 'investigator', is_active: true, must_change_password: false }],
  coag_centers: [{ id: 'c1', code: 'LAFE', name: 'Hospital La Fe', city: 'Valencia', center_role: 'recruiting', study_number: 1, is_active: true }],
  coag_center_memberships: [{ center_id: 'c1' }],
  coag_patients: [
    { id: 'p1', center_id: 'c1', study_code: 'COAMO-1-0001', center_seq: 1, age_at_inclusion: 40, sex: 'male', diagnosis: 'HA', status: 'included', status_reason: null, inclusion_date: '2026-01-10', status_changed_at: null, created_at: '2026-01-10T00:00:00Z', updated_at: '2026-01-10T00:00:00Z' },
    { id: 'p2', center_id: 'c1', study_code: 'COAMO-1-0002', center_seq: 2, age_at_inclusion: 55, sex: 'female', diagnosis: 'EVW', status: 'included', status_reason: null, inclusion_date: plus(-3), status_changed_at: null, created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z' }],
  coag_inclusions: [],
  coag_visits: [
    { id: 've', patient_id: 'p2', visit_type: 'baseline', visit_date: '2026-02-01', status: 'completed', modality: 'in_person', is_scheduled: true, created_at: '2026-02-01T00:00:00Z' },
    { id: 'v0', patient_id: 'p1', visit_type: 'baseline', visit_date: '2026-01-15', status: 'completed', modality: 'in_person', is_scheduled: true, created_at: '2026-01-15T00:00:00Z', updated_at: '2026-01-15T00:00:00Z' },
    { id: 'v1', patient_id: 'p1', visit_type: 'followup', visit_date: plus(-2), status: 'scheduled', modality: 'phone', is_scheduled: true, created_at: '2026-01-15T00:00:00Z', updated_at: '2026-01-15T00:00:00Z' },
    { id: 'v2', patient_id: 'p1', visit_type: 'followup', visit_date: plus(5), status: 'scheduled', modality: 'video', is_scheduled: true, created_at: '2026-01-15T00:00:00Z', updated_at: '2026-01-15T00:00:00Z' }],
  coag_patient_schedule: [{ patient_id: 'p1', baseline_date: '2026-01-15', final_due_date: '2027-01-15', final_window_start: '2026-12-15', final_window_end: '2027-02-15', final_date: null, final_status: null, final_deviation_days: null, final_in_window: null }],
  coag_clinical_assessments: [
    { visit_id: 'v0', polypharmacy: true, polypharmacy_count: 3, infection_from_blood_products: true, infection_from_blood_products_detail: 'VHC; VIH', hemophilic_arthropathy: null, hemophilic_arthropathy_joints: null },
    { visit_id: 've', mucocutaneous_bleeding: true, mucocutaneous_bleeding_sites: 'epistaxis; menorragia' }],
  coag_questionnaire_administrations: [],
  coag_visit_evolutions: [{ visit_id: 'v0', evolution_text: 'Texto sintético', revision: 1, created_at: '2026-01-15T00:00:00Z', updated_at: '2026-01-15T00:00:00Z' }],
  coag_intervention_catalog: [], coag_interventions: [],
  coag_stratifications: [{ id: 's1', visit_id: 'v0', model_version: 'CMO-COAG-SEFH-v2.0', status: 'completed', answers: { age: '18_50' }, suggestions: {}, clinical_source_visit_id: 'v0', raised_priority: null, result: {}, score: 21, score_min: 21, score_max: 21, model_priority: 2, final_priority: 2, revision: 1, last_corrected_at: null, completed_at: '2026-01-15T00:00:00Z', created_at: '2026-01-15T00:00:00Z', updated_at: '2026-01-15T00:00:00Z' }],
};
const writes = [];
function filterRows(rows, params) {
  return rows.filter((row) => [...params].every(([k, v]) => {
    if (['select', 'order', 'offset', 'limit', 'columns'].includes(k)) return true;
    if (v.startsWith('eq.')) return String(row[k]) === v.slice(3);
    if (v.startsWith('in.(')) return v.slice(4, -1).split(',').map((x) => x.replace(/"/g, '')).includes(String(row[k]));
    return true;
  }));
}
// Proyección mínima del select de PostgREST: columnas simples y el embebido coag_patients!inner(study_code).
function project(rows, select) {
  if (!select || select === '*') return rows;
  const embed = /coag_patients!inner\(([^)]*)\)/.exec(select);
  const cols = select.replace(/,?coag_patients!inner\([^)]*\)/, '').split(',').filter(Boolean);
  return rows.map((row) => {
    const out = Object.fromEntries(cols.map((c) => [c, row[c] ?? null]));
    if (embed) { const p = db.coag_patients.find((x) => x.id === row.patient_id); out.coag_patients = p ? Object.fromEntries(embed[1].split(',').map((c) => [c, p[c]])) : null; }
    return out;
  });
}
async function handle(route) {
  const req = route.request(); const url = new URL(req.url()); const m = req.method();
  if (url.pathname.startsWith('/auth/v1/user')) return route.fulfill({ json: { id: UID, email: 'i@test', aud: 'authenticated', role: 'authenticated' } });
  if (url.pathname.startsWith('/auth/')) return route.fulfill({ json: {} });
  const table = url.pathname.replace('/rest/v1/', '');
  const rows = db[table] || [];
  const one = (req.headers()['accept'] || '').includes('vnd.pgrst.object');
  if (m === 'HEAD') {
    const n = filterRows(rows, url.searchParams).length;
    return route.fulfill({ status: 200, headers: { 'content-range': `*/${n}`, 'access-control-expose-headers': 'content-range' }, body: '' });
  }
  let out;
  if (m === 'GET') {
    let all = filterRows(rows, url.searchParams);
    const order = url.searchParams.get('order');
    if (order) { const col = order.split('.')[0]; all = [...all].sort((a, b) => String(a[col]).localeCompare(String(b[col]))); }
    const range = req.headers()['range'];
    if (range) { const [from, to] = range.split('-').map(Number); all = all.slice(from, to + 1); }
    out = project(all, url.searchParams.get('select'));
  } else if (m === 'POST') {
    const body = JSON.parse(req.postData()); writes.push({ m, table, body });
    const row = { id: 'n' + (rows.length + 1), created_at: '2026-10-28T00:00:00Z', updated_at: '2026-10-28T00:00:00Z', ...body };
    rows.push(row); out = [row];
  } else if (m === 'PATCH') {
    const body = JSON.parse(req.postData()); writes.push({ m, table, body, filter: url.search });
    const hits = filterRows(rows, url.searchParams); for (const r of hits) Object.assign(r, body); out = hits;
  }
  if (one) return out.length ? route.fulfill({ json: out[0] }) : route.fulfill({ status: 406, json: { code: 'PGRST116', message: 'no rows' } });
  return route.fulfill({ json: out, headers: { 'content-range': `0-${Math.max(out.length - 1, 0)}/${out.length}` } });
}
const results = []; const ok = (cond, msg) => { if (process.env.TRACE) console.log(cond ? 'OK ' : 'FALLO', msg); results.push(`${cond ? 'OK ' : 'FALLO'} ${msg}`); if (!cond) process.exitCode = 1; };
const SHOTS = process.env.SHOTS || '/tmp';

(async () => {
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: Number(process.env.VW || 1280), height: 900 } });
  const page = await ctx.newPage(); page.setDefaultTimeout(15000);
  const dialogs = []; page.on('dialog', (d) => { dialogs.push(d.message()); d.accept(); });
  const errs = []; page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push(String(e)));
  await page.route(API + '/**', handle);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: UID, exp: 4102444800, role: 'authenticated', aud: 'authenticated' })}.sig`;
  await page.addInitScript(([jwt, uid]) => { localStorage.setItem('coamo-auth', JSON.stringify({ access_token: jwt, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: 4102444800, user: { id: uid, aud: 'authenticated', role: 'authenticated', email: 'i@test' } })); }, [jwt, UID]);
  const lbl = (t) => page.getByLabel(t, { exact: false });
  const main = () => page.locator('main').innerText();

  // HA, registro previo: polifarmacia Sí (3), infección Sí con detalle, artropatía sin responder
  await page.goto('http://127.0.0.1:4181/COAMO/#/visits/v0/clinical');
  await page.getByRole('heading', { name: /Datos clínicos/ }).waitFor();
  ok(await lbl('Número de medicamentos').inputValue() === '3', 'recuperación: nº de medicamentos guardado (3) visible al editar');
  ok(await lbl('Enfermedad o enfermedades infecciosas por hemoderivados').inputValue() === 'VHC; VIH', 'recuperación: detalle de infección visible al editar');
  ok(await lbl('Articulación o articulaciones afectadas').count() === 0, 'artropatía «Sin registrar»: el detalle permanece oculto (ausencia ≠ No)');
  ok((await main()).includes('el protocolo la define como ≥5'), 'aviso no bloqueante: Sí con 3 medicamentos frente a ≥5');
  const polyRadios = page.locator('input[name="polypharmacy"]');
  const arthSi = page.locator('input[name="hemophilic_arthropathy"]').nth(0);
  await arthSi.check();
  ok(await lbl('Articulación o articulaciones afectadas').isVisible(), 'artropatía «Sí»: aparece el detalle sin recargar');
  ok(await page.evaluate(() => { const l = document.querySelector('input[name="hemophilic_arthropathy"]').closest('fieldset'); const d = [...document.querySelectorAll('label')].find((x) => x.textContent.startsWith('Articulación o articulaciones')); return !!(l && d && (l.compareDocumentPosition(d) & Node.DOCUMENT_POSITION_FOLLOWING)); }), 'el detalle aparece debajo de la variable principal');
  await lbl('Articulación o articulaciones afectadas').fill('  rodilla derecha;\n tobillo izquierdo ');
  // validación del nº de medicamentos
  const cnt = lbl('Número de medicamentos');
  await cnt.fill('5.5'); await page.getByRole('button', { name: 'Guardar datos clínicos' }).click();
  ok(!(await cnt.evaluate((el) => el.validity.valid)), 'decimal 5.5 rechazado por el navegador (step=1) antes de enviar');
  await cnt.fill('0'); await page.getByRole('button', { name: 'Guardar datos clínicos' }).click();
  ok(!(await cnt.evaluate((el) => el.validity.valid)), 'cero rechazado por el navegador (min=1) antes de enviar');
  ok(!writes.some((w) => w.table === 'coag_clinical_assessments'), 'con errores de validación no se envía nada');
  await cnt.fill('7');
  // Sí → No en infección con detalle guardado: aviso y confirmación
  await page.locator('input[name="infection_from_blood_products"]').nth(1).check();
  ok(await lbl('Enfermedad o enfermedades infecciosas por hemoderivados').count() === 0, 'Sí→No: el detalle desaparece');
  ok((await main()).includes('Si guarda con esta respuesta se vaciará'), 'Sí→No: aviso de que el detalle guardado se vaciará (queda en auditoría)');
  await page.locator('input[name="infection_from_blood_products"]').nth(0).check();
  ok(await lbl('Enfermedad o enfermedades infecciosas por hemoderivados').inputValue() === 'VHC; VIH', 'volver a «Sí» antes de guardar restaura el texto (sin pérdida en pantalla)');
  await page.locator('input[name="infection_from_blood_products"]').nth(1).check();
  await page.getByRole('button', { name: 'Guardar datos clínicos' }).click();
  await page.getByText('Datos clínicos guardados.').waitFor();
  ok(dialogs.length === 1 && /infecciosas por hemoderivados/.test(dialogs[0]) && /auditor/.test(dialogs[0]), 'confirmación explícita antes de vaciar un detalle ya guardado');
  const w = writes.filter((x) => x.table === 'coag_clinical_assessments').pop();
  ok(w && w.m === 'PATCH', 'edición: PATCH (no duplica el registro)');
  ok(w.body.polypharmacy_count === 7 && w.body.polypharmacy === true, 'se guarda el nº de medicamentos entero');
  ok(w.body.hemophilic_arthropathy_joints === 'rodilla derecha; tobillo izquierdo', 'texto saneado y con varias articulaciones');
  ok(w.body.infection_from_blood_products === false && w.body.infection_from_blood_products_detail === null, 'Sí→No: detalle enviado vacío, variable principal en «No»');
  // Persistencia tras recargar
  await page.reload(); await page.getByRole('heading', { name: /Datos clínicos/ }).waitFor();
  ok(await lbl('Número de medicamentos').inputValue() === '7' && await lbl('Articulación o articulaciones afectadas').inputValue() === 'rodilla derecha; tobillo izquierdo', 'persistencia tras guardar y recargar');
  ok(await lbl('Enfermedad o enfermedades infecciosas por hemoderivados').count() === 0, 'tras recargar: infección «No» → sin detalle activo');
  // Sin registrar en la principal no se convierte en No
  const e1 = writes.filter((x) => x.table === 'coag_clinical_assessments').pop().body;
  ok(e1.mucocutaneous_bleeding_sites === null, 'hemofilia: la localización mucocutánea (solo EVW) se envía vacía, nunca con valor');
  await page.screenshot({ path: `${process.env.SHOTS || '/tmp'}/clinical-ha.png`, fullPage: true });

  // EVW: localización mucocutánea; sin artropatía
  await page.goto('http://127.0.0.1:4181/COAMO/#/visits/ve/clinical');
  await page.getByRole('heading', { name: /Datos clínicos/ }).waitFor();
  ok(await lbl('Localización o localizaciones de los sangrados mucocutáneos').inputValue() === 'epistaxis; menorragia', 'EVW: localización mucocutánea recuperada');
  ok(await lbl('Articulación o articulaciones afectadas').count() === 0, 'EVW: sin detalle de artropatía');
  ok(await lbl('Número de medicamentos').count() === 0 && (await main()).includes('Polifarmacia'), 'polifarmacia sin responder: contador oculto');
  await page.screenshot({ path: `${process.env.SHOTS || '/tmp'}/clinical-evw.png`, fullPage: true });
  ok(errs.length === 0, 'sin errores de consola/ejecución' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  await browser.close(); server.close();
  console.log(results.join('\n'));
})().catch((e) => { console.error(e); process.exit(1); });
