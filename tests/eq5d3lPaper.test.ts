import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EQ5D3L_OFFICIAL_PAPERS, INSTRUMENT_LIBRARY, officialPaperUrl } from '../src/constants/documents';
import { INSTRUMENTS } from '../src/domain/questionnaires/instruments';

describe('EQ-5D-3L en papel (documento oficial)', () => {
  const entry = INSTRUMENT_LIBRARY.find((e) => e.code === 'EQ5D3L')!;

  it('es la versión 3L (no 5L) y no se genera versión propia', () => {
    expect(INSTRUMENTS.EQ5D3L.shortName).toMatch(/3L/);
    expect(JSON.stringify(entry)).not.toMatch(/5L/);
    expect(entry.printable).toBe(false);
  });

  it('ofrece las dos modalidades, con PDF originales distintos y enlaces bajo la ruta base', () => {
    expect(entry.officialPapers).toBe(EQ5D3L_OFFICIAL_PAPERS);
    expect(entry.officialPapers?.map((doc) => officialPaperUrl(doc, '/COAMO/'))).toEqual([
      '/COAMO/documents/eq-5d-3l-autoadministrado.pdf',
      '/COAMO/documents/eq-5d-3l-entrevista.pdf',
    ]);
    const pdfs = EQ5D3L_OFFICIAL_PAPERS.map((doc) => readFileSync(resolve(__dirname, '..', 'public', doc.file)));
    for (const pdf of pdfs) expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdfs[0].equals(pdfs[1])).toBe(false);
  });

  it('no enlaza un documento desactivado o no configurado', () => {
    expect(officialPaperUrl({ ...EQ5D3L_OFFICIAL_PAPERS[0], available: false })).toBeNull();
    expect(officialPaperUrl(undefined)).toBeNull();
  });
});
