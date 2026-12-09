import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { EQ5D3L_OFFICIAL_PAPER, INSTRUMENT_LIBRARY, officialPaperUrl } from '../src/constants/documents';
import { INSTRUMENTS } from '../src/domain/questionnaires/instruments';

describe('EQ-5D-3L en papel (documento oficial)', () => {
  const entry = INSTRUMENT_LIBRARY.find((e) => e.code === 'EQ5D3L')!;

  it('es la versión 3L (no 5L) y no se genera versión propia', () => {
    expect(INSTRUMENTS.EQ5D3L.shortName).toMatch(/3L/);
    expect(JSON.stringify(entry)).not.toMatch(/5L/);
    expect(entry.printable).toBe(false);
  });

  it('sin documento autorizado no hay enlace de descarga', () => {
    expect(EQ5D3L_OFFICIAL_PAPER.available).toBe(false);
    expect(officialPaperUrl(entry.officialPaper)).toBeNull();
    expect(EQ5D3L_OFFICIAL_PAPER.pendingNote).toMatch(/pendiente/i);
  });

  it('available:true exige que el archivo exista en public/ (coherencia)', () => {
    const file = resolve(__dirname, '..', 'public', EQ5D3L_OFFICIAL_PAPER.file);
    if (EQ5D3L_OFFICIAL_PAPER.available) expect(existsSync(file)).toBe(true);
    else expect(existsSync(file)).toBe(false); // no se redistribuye ningún sucedáneo
  });

  it('con documento disponible, la URL respeta la ruta base', () => {
    const url = officialPaperUrl({ ...EQ5D3L_OFFICIAL_PAPER, available: true }, '/COAMO/');
    expect(url).toBe('/COAMO/documents/eq-5d-3l-paper-official.pdf');
  });
});
