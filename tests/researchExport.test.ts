import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';

import { buildExportBundle, readAllTables, runResearchExport, WORKBOOK_INDEX, type ExportOptions } from '../src/services/researchExport/bundle';
import { guardCsvText, parseCsv, SPANISH_EXCEL_DIALECT, STANDARD_DIALECT, unguardCsvText, writeCsv, type CsvDialect } from '../src/services/researchExport/csv';
import { TABLE_REQUESTS, type RawData } from '../src/services/researchExport/datasets';
import { ExportIntegrityError, MissingColumnError, readWholeTable } from '../src/services/researchExport/reader';
import { escapeForSpss, unescapeFromSpss } from '../src/services/researchExport/spss';
import { readZip } from '../src/services/researchExport/zip';
import { memorySource, syntheticData, TRICKY_TEXTS } from './helpers/exportFixture';

const NOW = new Date('2026-10-28T12:00:00');
const options = (dialect: CsvDialect = STANDARD_DIALECT): ExportOptions => ({ dialect, bom: true, appVersion: 'test', userId: null, now: NOW });

async function exportAll(data: RawData, dialect: CsvDialect = STANDARD_DIALECT, serverMaxRows = 1000) {
  const bundle = await runResearchExport(memorySource(data, { serverMaxRows }), options(dialect));
  const files = new Map(readZip(bundle.zip).map((e) => [e.path, e.data]));
  const text = (path: string) => {
    const content = files.get(path);
    if (!content) throw new Error(`Falta ${path}`);
    return new TextDecoder().decode(content);
  };
  const table = (path: string) => {
    const [header, ...rows] = parseCsv(text(path), dialect.delimiter);
    return rows.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));
  };
  return { bundle, files, text, table };
}

/** Celda CSV → valor tipado para comparar con el origen. */
function decode(cell: string, sourceValue: unknown, dialect: CsvDialect): unknown {
  if (cell === '') return null;
  if (typeof sourceValue === 'number') return Number(dialect.decimal === ',' ? cell.replace(',', '.') : cell);
  if (typeof sourceValue === 'boolean') return cell === '1';
  if (sourceValue !== null && typeof sourceValue === 'object') return JSON.parse(cell);
  return unguardCsvText(cell, dialect);
}

describe('protección frente a inyección de fórmulas (dialecto Excel España)', () => {
  it('antepone apóstrofo a textos que empiezan por = + - @ tab o CR (y a los que ya empiezan por apóstrofo); es reversible', () => {
    for (const t of ['=SUMA(A1:A2)', '+34 600', '-dosis', '@cmd', '\tx', "'ya", '=HYPERLINK("http://x")']) {
      expect(guardCsvText(t, SPANISH_EXCEL_DIALECT)).toBe(`'${t}`);
      expect(unguardCsvText(guardCsvText(t, SPANISH_EXCEL_DIALECT), SPANISH_EXCEL_DIALECT)).toBe(t);
      expect(guardCsvText(t, STANDARD_DIALECT)).toBe(t); // SPSS/R: valor exacto
    }
    for (const t of ['Factor VIII', '007', '2026-01-15', 'rodilla']) expect(guardCsvText(t, SPANISH_EXCEL_DIALECT)).toBe(t);
  });
  it('no afecta a números negativos ni a fechas (solo columnas de texto)', async () => {
    const { serializeCell } = await import('../src/services/researchExport/spec');
    expect(serializeCell(-1.5, 'decimal', SPANISH_EXCEL_DIALECT)).toBe('-1,5');
    expect(serializeCell('2026-01-15', 'date', SPANISH_EXCEL_DIALECT)).toBe('2026-01-15');
    expect(serializeCell('=1+1', 'string', SPANISH_EXCEL_DIALECT)).toBe("'=1+1");
    expect(serializeCell('=1+1', 'string', STANDARD_DIALECT)).toBe('=1+1');
  });
});

describe('CSV RFC 4180', () => {
  it('conserva exactamente textos difíciles (separadores, comillas, saltos de línea, ñ, emoji, espacios, ceros)', () => {
    for (const dialect of [STANDARD_DIALECT, SPANISH_EXCEL_DIALECT]) {
      const rows = TRICKY_TEXTS.map((t) => [t, null, '0']);
      const csv = writeCsv(['texto', 'vacio', 'cero'], rows, dialect);
      const [header, ...body] = parseCsv(csv, dialect.delimiter);
      expect(header).toEqual(['texto', 'vacio', 'cero']);
      expect(body.map((r) => r[0])).toEqual(TRICKY_TEXTS);
      expect(body.every((r) => r[1] === '' && r[2] === '0')).toBe(true);
    }
  });
});

describe('Lectura paginada y conciliada', () => {
  const big = { ...syntheticData({ patients: 2 }), visits: Array.from({ length: 5003 }, (_, i) => ({ id: `id-${String(i).padStart(6, '0')}`, patient_id: 'x' })) } as RawData;

  it('lee las 5003 filas aunque el servidor corte a 1000 por petición', async () => {
    const result = await readWholeTable(memorySource(big, { serverMaxRows: 1000 }), TABLE_REQUESTS.visits, 500);
    expect(result.rows).toHaveLength(5003);
    expect(result.dbCount).toBe(5003);
  });

  it('no se salta filas si el límite del servidor es menor que el tamaño de página', async () => {
    const result = await readWholeTable(memorySource(big, { serverMaxRows: 100 }), TABLE_REQUESTS.visits, 500);
    expect(new Set(result.rows.map((r) => (r as { id: string }).id)).size).toBe(5003);
  });

  it('falla (no entrega) si la base de datos devuelve menos filas que su recuento', async () => {
    const source = memorySource(big, { truncateTable: { table: 'coag_visits', maxTotal: 1000 } });
    await expect(readWholeTable(source, TABLE_REQUESTS.visits, 500)).rejects.toThrow(ExportIntegrityError);
  });

  it('falla si los datos cambian durante la exportación', async () => {
    const source = memorySource(big, { mutateTable: 'coag_visits' });
    await expect(readWholeTable(source, TABLE_REQUESTS.visits, 500)).rejects.toThrow(/cambió durante la exportación/);
  });

  it('falla si la paginación devuelve registros repetidos (orden inestable)', async () => {
    const source = memorySource(big, { unstableOrderTable: 'coag_visits' });
    await expect(readWholeTable(source, TABLE_REQUESTS.visits, 500)).rejects.toThrow(ExportIntegrityError);
  });
});

describe('Paquete de exportación COAMO (datos sintéticos)', () => {
  const data = syntheticData({ patients: 60 });

  it('cada tabla raw reproduce fielmente la base de datos (recuento y valor a valor)', async () => {
    for (const dialect of [STANDARD_DIALECT, SPANISH_EXCEL_DIALECT]) {
      const { table, bundle } = await exportAll(data, dialect);
      const map: Array<[string, keyof RawData, string]> = [
        ['raw/centros.csv', 'centers', 'id'], ['raw/pacientes.csv', 'patients', 'id'], ['raw/inclusion.csv', 'inclusions', 'patient_id'],
        ['raw/visitas.csv', 'visits', 'id'], ['raw/datos_clinicos.csv', 'clinical', 'visit_id'], ['raw/cuestionarios_registros.csv', 'questionnaires', 'id'],
        ['raw/estratificaciones.csv', 'stratifications', 'id'], ['raw/calendario_final.csv', 'schedule', 'patient_id'],
      ];
      for (const [path, key, idKey] of map) {
        const rows = table(path);
        expect(rows, path).toHaveLength(data[key].length);
        const byId = new Map(rows.map((r) => [r[idKey], r]));
        for (const src of data[key]) {
          const out = byId.get(String(src[idKey]));
          expect(out, `${path} ${String(src[idKey])}`).toBeDefined();
          for (const [col, value] of Object.entries(src)) {
            if (!(col in out!)) continue; // columnas excluidas a propósito (documentadas)
            expect(decode(out![col], value, dialect), `${path}.${col}`).toEqual(value ?? null);
          }
        }
      }
      for (const t of bundle.manifest.source_tables) expect(t.exported_rows, t.table).toBe(t.db_count);
    }
  });

  it('LONG: una fila por visita; WIDE: una por paciente con V0/VF y cambio IEXPAC solo en pares completos', async () => {
    const { table } = await exportAll(data);
    const long = table('analisis/long_visitas.csv');
    const wide = table('analisis/wide_pacientes.csv');
    expect(long).toHaveLength(data.visits.length);
    expect(wide).toHaveLength(data.patients.length);
    let pairs = 0;
    for (const row of wide) {
      const a = row.iexpac_global_v0;
      const b = row.iexpac_global_vf;
      if (a !== '' && b !== '') {
        pairs += 1;
        expect(Number(row.iexpac_global_cambio_vf_v0)).toBeCloseTo(Number(b) - Number(a), 4);
      } else {
        expect(row.iexpac_global_cambio_vf_v0).toBe('');
      }
    }
    expect(pairs).toBeGreaterThan(0);
    // Nulo ≠ cero: visitas sin IEXPAC tienen la puntuación vacía, nunca 0.
    expect(long.filter((r) => r.iexpac_estado === '').every((r) => r.iexpac_global === '')).toBe(true);
    // La IEXPAC global exportada es la guardada por la BD (scores.global_0_10), sin recalcular.
    for (const q of data.questionnaires.filter((x) => x.instrument_code === 'IEXPAC')) {
      const row = long.find((l) => l.visit_id === q.visit_id)!;
      const stored = (q.scores as { global_0_10?: number | null }).global_0_10 ?? null;
      expect(row.iexpac_global === '' ? null : Number(row.iexpac_global)).toEqual(stored);
    }
  });

  it('una final anulada no ocupa el hueco VF de un paciente sin final activa', async () => {
    const { table } = await exportAll(data);
    const wide = table('analisis/wide_pacientes.csv');
    const cancelledOnly = data.patients.filter((p) => {
      const finals = data.visits.filter((v) => v.patient_id === p.id && v.visit_type === 'final');
      return finals.length > 0 && finals.every((v) => v.status === 'cancelled');
    });
    expect(cancelledOnly.length).toBeGreaterThan(0);
    for (const p of cancelledOnly) {
      const row = wide.find((w) => w.study_code === p.study_code)!;
      expect(row.estado_vf).toBe('cancelled');
      expect(row.fecha_vf).toBe('');
    }
  });

  it('exporta todas las respuestas individuales y la aplicabilidad de los ítems condicionados', async () => {
    const { table } = await exportAll(data);
    const items = table('analisis/cuestionarios_items.csv');
    const expected = data.questionnaires.reduce(
      (sum, q) => sum + new Set([...Object.keys(q.responses as object), ...Object.keys(q.item_applicability as object)]).size, 0);
    expect(items).toHaveLength(expected);
    const byKey = new Map(items.map((i) => [`${i.administration_id}|${i.item}`, i]));
    for (const q of data.questionnaires) {
      for (const [item, value] of Object.entries(q.responses as Record<string, number>)) expect(byKey.get(`${String(q.id)}|${item}`)!.valor).toBe(String(value));
      for (const [item, applies] of Object.entries(q.item_applicability as Record<string, boolean>)) expect(byKey.get(`${String(q.id)}|${item}`)!.aplica).toBe(applies ? '1' : '0');
    }
  });

  it('desglosa las respuestas de la estratificación con puntos del modelo y comparación con la propuesta', async () => {
    const { table } = await exportAll(data);
    const rows = table('analisis/estratificaciones_respuestas.csv');
    const expected = data.stratifications.reduce(
      (sum, s) => sum + new Set([...Object.keys(s.answers as object), ...Object.keys(s.suggestions as object)]).size, 0);
    expect(rows).toHaveLength(expected);
    // Suma de puntos de una estratificación completa = puntuación guardada.
    const complete = data.stratifications.find((s) => s.status === 'completed' && s.score !== null && (s.answers as Record<string, string>).advanced_therapy !== 'yes')!;
    const points = rows.filter((r) => r.stratification_id === complete.id && r.puntos !== '').reduce((sum, r) => sum + Number(r.puntos), 0);
    expect(points).toBe(complete.score);
    // Regresión: la edad (pregunta con excepción pediátrica) puntúa cuando no la activa (> 50 = 2).
    const gt50 = rows.find((r) => r.pregunta === 'age' && r.respuesta === 'gt50');
    if (gt50) expect(gt50.puntos).toBe('2');
    for (const r of rows.filter((x) => (x.pregunta === 'age' && x.respuesta === 'lt18') || (x.pregunta === 'advanced_therapy' && x.respuesta === 'yes'))) expect(r.puntos).toBe('');
  });

  it('señala incidencias (cita vencida, final fuera de ventana) sin bloquear la exportación', async () => {
    const { table, bundle } = await exportAll(data);
    const issues = table('analisis/incidencias_integridad.csv');
    expect(issues.length).toBe(bundle.manifest.integrity.errors + bundle.manifest.integrity.to_review);
    expect(issues.some((i) => i.tipo === 'cita_vencida')).toBe(true);
    expect(issues.some((i) => i.tipo === 'fuera_de_ventana')).toBe(true);
    expect(bundle.manifest.integrity.errors).toBe(0);
  });

  it('el manifiesto contiene huellas SHA-256 correctas, la referencia del CEIm y los ficheros esperados', async () => {
    const { bundle, files } = await exportAll(data);
    for (const f of bundle.manifest.files) {
      const content = files.get(f.path)!;
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', content));
      expect([...digest].map((b) => b.toString(16).padStart(2, '0')).join(''), f.path).toBe(f.sha256);
    }
    expect(bundle.manifest.study.ethics_registry).toBe('2026-0810-1');
    for (const path of ['manifest.json', 'LEEME.txt', 'diccionario_variables.csv', 'coamo_export.xlsx', 'coamo_export.json', 'analisis/wide_pacientes.sps']) {
      expect(files.has(path), path).toBe(true);
    }
    expect(bundle.fileName).toMatch(/^coamo_export_\d{8}_\d{6}\.zip$/);
  });

  it('el diccionario documenta todas las variables de todos los ficheros', async () => {
    const { table, bundle, text } = await exportAll(data);
    const dict = table('diccionario_variables.csv');
    for (const ds of bundle.manifest.datasets) {
      const header = parseCsv(text(`${ds.folder}/${ds.id}.csv`), ',')[0];
      for (const variable of header) expect(dict.some((d) => d.conjunto === ds.id && d.variable === variable), `${ds.id}.${variable}`).toBe(true);
    }
  });

  it('no exporta columnas de texto libre ni identificadores de profesionales', async () => {
    const { text } = await exportAll(data);
    for (const path of ['raw/cuestionarios_registros.csv', 'raw/estratificaciones.csv', 'raw/inclusion.csv', 'raw/datos_clinicos.csv', 'raw/evolucion_farmaceutica.csv', 'analisis/long_visitas.csv']) {
      const header = parseCsv(text(path), ',')[0];
      for (const banned of ['status_reason_detail', 'last_correction_reason', 'raised_reason', 'restratification_reason', 'created_by', 'updated_by', 'assessed_by']) {
        expect(header, `${path}.${banned}`).not.toContain(banned);
      }
    }
  });

  it('evolución farmacéutica: texto, revisión y fechas por visita (texto libre íntegro, con saltos de línea y comillas)', async () => {
    const { text } = await exportAll(data);
    const raw = parseCsv(text('raw/evolucion_farmaceutica.csv'), ',');
    expect(raw[0]).toEqual(['visit_id', 'evolution_text', 'revision', 'created_at', 'updated_at']);
    expect(raw.length - 1).toBe(data.evolutions.length);
    const byId = new Map(data.evolutions.map((e) => [e.visit_id as string, e.evolution_text as string]));
    for (const row of raw.slice(1)) expect(row[1]).toBe(byId.get(row[0]));
    expect(text('LEEME.txt')).toMatch(/TEXTO LIBRE/);
    const long = parseCsv(text('analisis/long_visitas.csv'), ',');
    const col = long[0].indexOf('evolucion_farmaceutica_registrada');
    expect(col).toBeGreaterThan(-1);
    expect(long.slice(1).filter((r) => r[col] === '1' || r[col] === 'true').length).toBe(data.evolutions.length);
  });

  it('actuaciones: catálogo y registros íntegros; LONG solo cuenta las realizadas (no previstas ni anuladas)', async () => {
    const { text } = await exportAll(data);
    const raw = parseCsv(text('raw/actuaciones.csv'), ',');
    expect(raw.length - 1).toBe(data.interventions.length);
    expect(parseCsv(text('raw/catalogo_actuaciones.csv'), ',').length - 1).toBe(data.intervention_catalog.length);
    const long = parseCsv(text('analisis/long_visitas.csv'), ',');
    const ci = long[0].indexOf('actuaciones_realizadas');
    const total = long.slice(1).reduce((s, r) => s + Number(r[ci] || 0), 0);
    expect(total).toBe(data.interventions.filter((r) => r.status === 'performed').length);
  });

  it('EVASAF: comentarios íntegros en raw y en WIDE (V0/VF); vacío si no hay', async () => {
    const { text } = await exportAll(data);
    const raw = parseCsv(text('raw/cuestionarios_registros.csv'), ',');
    const ci = raw[0].indexOf('comments');
    const withComments = data.questionnaires.filter((q) => typeof q.comments === 'string');
    expect(withComments.length).toBeGreaterThan(0);
    const byId = new Map(raw.slice(1).map((r) => [r[0], r[ci]]));
    for (const q of withComments) expect(byId.get(q.id as string)).toBe(q.comments);
    expect(raw.slice(1).filter((r) => r[ci] !== '').length).toBe(withComments.length);
    const wide = parseCsv(text('analisis/wide_pacientes.csv'), ',');
    expect(wide[0]).toEqual(expect.arrayContaining(['evasaf_comentarios_v0', 'evasaf_comentarios_vf']));
  });

  it('Excel y JSON contienen todas las filas y los valores originales', async () => {
    const { files, bundle } = await exportAll(data);
    const wb = XLSX.read(files.get('coamo_export.xlsx')!, { type: 'array' });
    for (const ds of bundle.manifest.datasets) {
      const sheet = wb.Sheets[ds.id.slice(0, 31)];
      expect(sheet, ds.id).toBeDefined();
      expect(XLSX.utils.sheet_to_json(sheet, { defval: null }), ds.id).toHaveLength(ds.rows);
    }
    const clinicos = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets.datos_clinicos, { defval: null });
    for (const row of data.clinical) {
      const out = clinicos.find((r) => r.visit_id === row.visit_id)!;
      expect(out.hemostatic_agent ?? null).toEqual(row.hemostatic_agent ?? null); // saltos de línea y comillas intactos
    }
    const json = JSON.parse(new TextDecoder().decode(files.get('coamo_export.json')!));
    expect(json.datasets.visitas.rows).toHaveLength(data.visits.length);
  });

  it('el escape para SPSS es reversible', () => {
    for (const t of [...TRICKY_TEXTS, 'a\\nb', '\\', 'fin\\']) expect(unescapeFromSpss(escapeForSpss(t)!)).toBe(t);
  });

  it('aborta si una fila trae una columna no definida (no se pierde en silencio)', async () => {
    const small = syntheticData({ patients: 3 });
    const { raw, results } = await readAllTables(memorySource(small));
    raw.visits[0] = { ...raw.visits[0], columna_nueva: 'x' };
    await expect(buildExportBundle(raw, results, options())).rejects.toThrow(/columnas no definidas/);
  });

  it('escenario de alto volumen: 600 pacientes y más de 1000 visitas', async () => {
    const vol = syntheticData({ patients: 600, seed: 7, followupsPerPatient: 3 });
    expect(vol.visits.length).toBeGreaterThan(1000);
    const { bundle } = await exportAll(vol);
    expect(bundle.manifest.scope.patients).toBe(600);
    expect(bundle.manifest.source_tables.every((t) => t.ok)).toBe(true);
    expect(bundle.manifest.source_tables.find((t) => t.table === 'coag_visits')!.pages).toBeGreaterThan(2);
  }, 60000);

  it('escribe un paquete de muestra para la validación con PSPP si se pide (EXPORT_FIXTURE_DIR)', async () => {
    const dir = process.env.EXPORT_FIXTURE_DIR;
    if (!dir) return;
    for (const [name, dialect] of [['standard', STANDARD_DIALECT], ['spanish', SPANISH_EXCEL_DIALECT]] as const) {
      const { files } = await exportAll(data, dialect);
      for (const [path, content] of files) {
        const target = join(dir, name, path);
        mkdirSync(join(target, '..'), { recursive: true });
        writeFileSync(target, content);
      }
    }
  });
});

// ── Fase 8.3: exportación → reimportación con planificación de actuaciones, evolución e integridad referencial ──
type Row = Record<string, unknown>;

function withPlanning(base: RawData): { data: RawData; originId: string; resolutionId: string } {
  const data: RawData = JSON.parse(JSON.stringify(base));
  const visits = data.visits as Array<Record<string, unknown>>;
  const interventions = data.interventions as Array<Record<string, unknown>>;
  for (const r of interventions) { r.planned_date = null; r.origin_intervention_id = null; }
  (data.clinical as Array<Record<string, unknown>>)[0].hemostatic_agent = '=SUMA(A1:A2)'; // intento de fórmula en un texto libre
  const origin = interventions.find((r) => {
    if (r.status !== 'planned') return false;
    const v = visits.find((x) => x.id === r.visit_id)!;
    return visits.some((x) => x.patient_id === v.patient_id && x.status === 'completed' && String(x.visit_date) > String(v.visit_date));
  })!;
  const v1 = visits.find((x) => x.id === origin.visit_id)!;
  const v2 = visits.filter((x) => x.patient_id === v1.patient_id && x.status === 'completed' && String(x.visit_date) > String(v1.visit_date))
    .sort((a, b) => String(a.visit_date).localeCompare(String(b.visit_date)))[0];
  origin.planned_date = v1.visit_date;
  const resolutionId = 'eeeeeeee-0000-4000-8000-000000000001';
  interventions.push({ ...origin, id: resolutionId, visit_id: v2.id, status: 'performed', performed_date: v2.visit_date, origin_intervention_id: origin.id, revision: 1,
    catalog_code: null, custom_text: 'Realización sintética de la prevista', domain: 'care_coordination' });
  return { data, originId: origin.id as string, resolutionId };
}

describe('Exportación completa (fase 8.3): reimportación, relaciones y ausencia de duplicados', () => {
  const { data, originId, resolutionId } = withPlanning(syntheticData({ patients: 40 }));

  it('actuaciones: fecha prevista, vínculo con la visita de origen y estado de seguimiento; sin duplicados', async () => {
    const { table } = await exportAll(data);
    const rows = table('raw/actuaciones.csv');
    expect(rows).toHaveLength(data.interventions.length);
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
    const origin = rows.find((r) => r.id === originId)!;
    const resolution = rows.find((r) => r.id === resolutionId)!;
    expect(origin.status).toBe('planned'); // el registro de origen se exporta tal cual (no se reescribe)
    expect(origin.planned_date).not.toBe('');
    expect(origin.estado_seguimiento).toBe('performed_later');
    expect(origin.realizada_en_registro_id).toBe(resolutionId);
    expect(resolution.origin_intervention_id).toBe(originId);
    expect(resolution.estado_seguimiento).toBe('performed_same_visit');
    // Integridad referencial: toda actuación apunta a una visita exportada y todo origen a una actuación exportada.
    const visitIds = new Set(table('raw/visitas.csv').map((v) => v.id));
    const ids = new Set(rows.map((r) => r.id));
    for (const r of rows) {
      expect(visitIds.has(r.visit_id), r.id).toBe(true);
      if (r.origin_intervention_id) expect(ids.has(r.origin_intervention_id)).toBe(true);
    }
  });

  it('evolución: una fila por visita × indicador con registro; diferencia solo con basal de la misma versión; dirección correcta', async () => {
    const { table } = await exportAll(data);
    const rows = table('analisis/evolucion.csv');
    const keys = rows.map((r) => `${r.visit_id}|${r.indicador}`);
    expect(new Set(keys).size).toBe(rows.length);
    const expectedQ = data.questionnaires.filter((q) => (data.visits as Row[]).find((v) => v.id === q.visit_id)?.status !== 'cancelled').length;
    const expectedS = data.stratifications.filter((s) => (data.visits as Row[]).find((v) => v.id === s.visit_id)?.status !== 'cancelled').length;
    expect(rows.filter((r) => r.instrumento !== '')).toHaveLength(expectedQ);
    expect(rows.filter((r) => r.indicador === 'cmo_puntuacion')).toHaveLength(expectedS);
    for (const r of rows) {
      if (r.diferencia_basal !== '') {
        expect(Number(r.diferencia_basal)).toBeCloseTo(Number(r.valor) - Number(r.valor_basal), 4);
      }
      if (r.valor === '') expect(r.motivo_ausencia).not.toBe('');
      if (r.indicador === 'vprn_total' || r.indicador === 'vpro_total') expect(r.direccion).toBe('menor_mejor');
      if (r.indicador === 'evasaf_suma_descriptiva' && r.valor !== '') expect(Number(r.valor)).toBeGreaterThanOrEqual(10);
    }
    // Coherencia con la BD: el valor VERITAS exportado es el total guardado por la BD.
    for (const q of data.questionnaires.filter((x) => x.instrument_code === 'VERITAS_PRN' && x.status === 'completed')) {
      const row = rows.find((r) => r.visit_id === q.visit_id && r.indicador === 'vprn_total');
      const total = (q.scores as { total?: number | null }).total ?? null;
      expect(row?.valor === '' ? null : Number(row?.valor)).toBe(total);
    }
  });

  it('Excel: índice de bloques, hojas de evolución y actuaciones con todas las filas; textos sin apóstrofo de protección', async () => {
    const { files } = await exportAll(data, SPANISH_EXCEL_DIALECT);
    const wb = XLSX.read(files.get('coamo_export.xlsx')!, { type: 'array' });
    expect(wb.SheetNames.slice(0, 3)).toEqual(['metadatos', 'indice', 'diccionario']);
    for (const sheet of ['evolucion', 'actuaciones', 'pacientes', 'visitas', 'estratificaciones', 'cuestionarios_registros']) expect(wb.SheetNames).toContain(sheet);
    const indice = XLSX.utils.sheet_to_json<Record<string, string>>(wb.Sheets.indice);
    expect(indice.map((r) => r.bloque)).toEqual(WORKBOOK_INDEX.map((r) => r[0]));
    const act = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets.actuaciones);
    expect(act).toHaveLength(data.interventions.length);
    const pacientes = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets.pacientes);
    expect(pacientes).toHaveLength(data.patients.length);
    const visitas = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets.visitas);
    expect(visitas).toHaveLength(data.visits.length);
    const tricky = (data.clinical as Row[]).find((r) => typeof r.hemostatic_agent === 'string' && String(r.hemostatic_agent).startsWith('='));
    expect(tricky).toBeDefined();
    {
      const clin = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets.datos_clinicos);
      const cell = wb.Sheets.datos_clinicos;
      expect(clin.find((r) => r.visit_id === tricky!.visit_id)?.hemostatic_agent).toBe(tricky!.hemostatic_agent);
      expect(Object.values(cell).some((c) => typeof c === 'object' && c !== null && 'f' in (c as object))).toBe(false); // ninguna fórmula
    }
  });

  it('cero registros: exportación válida con cabeceras y sin filas', async () => {
    const empty: RawData = Object.fromEntries(Object.keys(data).map((k) => [k, []])) as unknown as RawData;
    const { table, bundle } = await exportAll(empty);
    expect(table('raw/actuaciones.csv')).toHaveLength(0);
    expect(table('analisis/evolucion.csv')).toHaveLength(0);
    expect(bundle.manifest.scope.patients).toBe(0);
  });

  it('BD sin la migración de planificación: se exporta igual, con aviso y columnas vacías (nunca se oculta un error de permisos)', async () => {
    const base = memorySource(data);
    const legacy = {
      count: base.count,
      async page(request: Parameters<typeof base.page>[0], from: number, to: number) {
        if (request.table === 'coag_interventions' && request.columns.includes('planned_date')) throw new MissingColumnError('column coag_interventions.planned_date does not exist');
        return base.page(request, from, to);
      },
    };
    const bundle = await runResearchExport(legacy, options(STANDARD_DIALECT));
    expect(bundle.manifest.warnings.join(' ')).toMatch(/migración pendiente/);
    const files = new Map(readZip(bundle.zip).map((e) => [e.path, e.data]));
    const [header, ...rows] = parseCsv(new TextDecoder().decode(files.get('raw/actuaciones.csv')!), ',');
    expect(rows).toHaveLength(data.interventions.length);
    expect(rows.every((r) => r[header.indexOf('planned_date')] === '')).toBe(true);
    // Un error que no es de columna (p. ej., permisos) cancela la exportación.
    const denied = { count: base.count, async page(request: Parameters<typeof base.page>[0], from: number, to: number) {
      if (request.table === 'coag_interventions') throw new Error('permission denied for table coag_interventions');
      return base.page(request, from, to);
    } };
    await expect(runResearchExport(denied, options(STANDARD_DIALECT))).rejects.toThrow(/permission denied/);
  });

  it('BD con la migración EVW pero sin la de campos complementarios: las columnas EVW se conservan y los detalles salen vacíos (fallback de dos niveles)', async () => {
    const base = memorySource(data);
    const complement = ['infection_from_blood_products_detail', 'hemophilic_arthropathy_joints', 'polypharmacy_count', 'mucocutaneous_bleeding_sites'];
    const partial = {
      count: base.count,
      async page(request: Parameters<typeof base.page>[0], from: number, to: number) {
        if (request.table === 'coag_clinical_assessments') {
          if (request.columns.includes('polypharmacy_count')) throw new MissingColumnError('column coag_clinical_assessments.polypharmacy_count does not exist');
          const rows = (await base.page(request, from, to)) as Record<string, unknown>[];
          return rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !complement.includes(k))));
        }
        return base.page(request, from, to);
      },
    };
    const bundle = await runResearchExport(partial, options(STANDARD_DIALECT));
    const files = new Map(readZip(bundle.zip).map((e) => [e.path, e.data]));
    const [header, ...rows] = parseCsv(new TextDecoder().decode(files.get('raw/datos_clinicos.csv')!), ',');
    expect(header).toEqual(expect.arrayContaining(complement));
    expect(rows.every((r) => complement.every((c) => r[header.indexOf(c)] === ''))).toBe(true);
    expect(rows.some((r) => r[header.indexOf('mucocutaneous_bleeding')] !== '')).toBe(true); // EVW conservada
  });

  it('BD sin la migración de variables EVW: la lectura de respaldo NO trae esas columnas y se exportan vacías (no ausentes)', async () => {
    const base = memorySource(data);
    const pending = ['mucocutaneous_bleeding', 'anemia_iron_deficiency'];
    const legacy = {
      count: base.count,
      async page(request: Parameters<typeof base.page>[0], from: number, to: number) {
        if (request.table === 'coag_clinical_assessments') {
          if (request.columns.includes('mucocutaneous_bleeding')) throw new MissingColumnError('column coag_clinical_assessments.mucocutaneous_bleeding does not exist');
          const rows = (await base.page(request, from, to)) as Record<string, unknown>[];
          return rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !pending.includes(k))));
        }
        return base.page(request, from, to);
      },
    };
    const bundle = await runResearchExport(legacy, options(STANDARD_DIALECT));
    expect(bundle.manifest.warnings.join(' ')).toMatch(/migración pendiente/);
    const files = new Map(readZip(bundle.zip).map((e) => [e.path, e.data]));
    const [header, ...rows] = parseCsv(new TextDecoder().decode(files.get('raw/datos_clinicos.csv')!), ',');
    expect(header).toEqual(expect.arrayContaining(pending));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => pending.every((c) => r[header.indexOf(c)] === ''))).toBe(true);
  });
});

describe('Exportación estadística COAMO 1.1', () => {
  it('solo permite comparaciones con elegibilidad, temporalidad, puntuación y versión verificadas', async () => {
    const { eligibility, pairIndicators } = await import('../src/services/researchExport/statistical');
    const inclusion = { inc_age_18:true, inc_diagnosis:true, inc_written_consent:true, inc_no_limiting_condition:true,
      inc_hospital_pharmacy_followup:true, exc_unable_without_support:false, exc_unable_visits:false, exc_interfering_trial:false, consent_date:'2026-01-01' };
    const patient = { age_at_inclusion:30, sex:'male', diagnosis:'HA', status:'included' };
    expect(eligibility(patient, inclusion).cohorte_analitica).toBe(true);
    expect(eligibility({...patient, age_at_inclusion:17}, inclusion).elegibilidad_estado).toBe('no_cumple');
    expect(eligibility(patient, {...inclusion, exc_unable_visits:null}).elegibilidad_estado).toBe('indeterminada');
    const visits = [{visit_type:'baseline',status:'completed'}, {visit_type:'final',status:'completed'}];
    const row = {...eligibility(patient, inclusion), estado_v0:'completed', estado_vf:'completed', fecha_v0:'2026-01-01', fecha_vf:'2027-01-01',
      final_in_window:true, iexpac_estado_v0:'completed', iexpac_estado_vf:'completed', iexpac_global_v0:4, iexpac_global_vf:7, iexpac_n_respondidos_v0:11, iexpac_n_respondidos_vf:11,
      iexpac_version_v0:'IEXPAC-COAMO-2026-10-14', iexpac_version_vf:'IEXPAC-COAMO-2026-10-14', iexpac_version_calculo_v0:'coamo-q-1', iexpac_version_calculo_vf:'coamo-q-1'};
    const check = (r: Record<string,unknown>) => pairIndicators(r,visits,'2027-02-01');
    expect(check(row).delta_iexpac_valido).toBe(3);
    for (const change of [{final_in_window:false}, {final_in_window:null}, {iexpac_version_vf:'otra'}, {iexpac_version_vf:null}, {iexpac_global_vf:11}, {cohorte_analitica:false}, {estado_vf:'scheduled'}]) {
      expect(check({...row,...change}).par_iexpac_valido).toBe(false);
      expect(check({...row,...change}).delta_iexpac_valido).toBeNull();
    }
  });
  it('ZIP estadístico minimizado y muestra para PSPP: sin raw, UUID, fechas clínicas, comentarios ni diferencias brutas', async () => {
    const data = syntheticData({patients:12});
    const sch = data.schedule.find(r => r.final_date)!;
    const pat = data.patients.find(r => r.id === sch.patient_id)!;
    const inc = data.inclusions.find(r => r.patient_id === pat.id)!;
    Object.assign(pat, {status:'included', age_at_inclusion:30, sex:'male', diagnosis:'HA'});
    Object.assign(inc, {inc_age_18:true, inc_diagnosis:true, inc_written_consent:true, inc_no_limiting_condition:true, inc_hospital_pharmacy_followup:true, exc_unable_without_support:false, exc_unable_visits:false, exc_interfering_trial:false});
    const v0 = data.visits.find(r => r.patient_id === pat.id && r.visit_type === 'baseline')!;
    const vf = data.visits.find(r => r.patient_id === pat.id && r.visit_type === 'final' && r.status === 'completed')!;
    vf.visit_date = sch.final_due_date;
    Object.assign(sch, {final_date:vf.visit_date, final_in_window:true, final_deviation_days:0});
    for (const [v, score] of [[v0,4], [vf,7]] as const) {
      const q = data.questionnaires.find(r => r.visit_id === v.id && r.instrument_code === 'IEXPAC')!;
      Object.assign(q, {status:'completed', instrument_version:'IEXPAC-COAMO-2026-10-14', scoring_version:'coamo-q-1', scores:{global_0_10:score,items_answered:11}});
    }
    const opt = {...options(), now:new Date('2028-01-01'), mode:'statistical' as const, userId:'test-professional-id'};
    const bundle = await runResearchExport(memorySource(data), opt);
    const files = new Map(readZip(bundle.zip).map(e => [e.path, e.data]));
    expect(bundle.manifest.export_mode).toBe('statistical');
    expect(bundle.manifest.generated_by_user_id).toBeNull();
    expect(bundle.manifest.observed_versions.stratifications.length).toBeGreaterThan(0);
    expect([...files.keys()].some(path => path.startsWith('raw/'))).toBe(false);
    const json = JSON.parse(new TextDecoder().decode(files.get('coamo_export.json')!));
    const wide = json.datasets.wide_pacientes;
    expect(wide.rows.find((r:Record<string,unknown>)=>r.study_code===pat.study_code).delta_iexpac_valido).toBe(3);
    expect(wide.columns).toEqual(expect.arrayContaining(['elegibilidad_estado','par_iexpac_valido','delta_iexpac_valido','iexpac_version_v0','cmo_version_v0']));
    expect(wide.columns.some((c:string) => /comentarios|fecha|consent_date|^hemostatic_agent_v[0f]$|_cambio_vf_v0/.test(c))).toBe(false);
    expect(json.datasets.long_visitas.columns).not.toContain('visit_id');
    expect(json.datasets.cuestionarios_items.columns).not.toContain('valor_original');
    expect(json.datasets.cuestionarios_items.columns).toContain('visita_numero');
    for (const name of ['analisis_descriptivo','analisis_datos_perdidos','analisis_basal_final']) expect(files.has('analisis/'+name+'.sps')).toBe(true);
    const dir = process.env.EXPORT_FIXTURE_DIR;
    if (dir) for (const [path, content] of files) {
      const target = join(dir,'statistical',path);
      mkdirSync(join(target,'..'), {recursive:true});
      writeFileSync(target,content);
    }
  });
});
