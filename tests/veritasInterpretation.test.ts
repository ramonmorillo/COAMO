import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { SERIES_SPECS } from '../src/domain/questionnaires/evolutionSeries';
import { INSTRUMENTS, VERITAS_INTERPRETATION_TEXT } from '../src/domain/questionnaires/instruments';
import { veritasPrnScores, veritasProScores } from '../src/domain/questionnaires/scoring';

const TEXT = 'Rango: 24–120 puntos. Una mayor puntuación indica una menor adherencia al tratamiento.';

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sources(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe('texto interpretativo definitivo de VERITAS-PRN y VERITAS-Pro (09/12/2026)', () => {
  it('es exactamente el texto acordado', () => {
    expect(VERITAS_INTERPRETATION_TEXT).toBe(TEXT);
  });

  it('el catálogo de ambos instrumentos lo incluye', () => {
    for (const code of ['VERITAS_PRN', 'VERITAS_PRO'] as const) expect(INSTRUMENTS[code].directionNote.startsWith(TEXT)).toBe(true);
  });

  it('las series de evolución (gráficos) lo muestran para ambos instrumentos', () => {
    for (const code of ['VERITAS_PRN', 'VERITAS_PRO']) {
      const def = SERIES_SPECS.find((i) => i.code === code)!;
      expect(def.directionText).toBe(TEXT);
      expect(def.higherIsBetter).toBe(false);
    }
  });

  it('no queda en el código ninguna formulación anterior de la interpretación («menor = mayor/más adherencia»)', () => {
    const offenders = sources(join(__dirname, '..', 'src'))
      .filter((f) => /menor\s*=\s*(mayor|más)\s+adherencia|24-120;\s*menor/i.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('el cálculo no cambia con el texto: 24 = máxima adherencia, 120 = mínima, y rango 24–120 en ambos', () => {
    const all = (n: number) => Object.fromEntries(Array.from({ length: 24 }, (_, i) => [`q${i + 1}`, n]));
    for (const fn of [veritasPrnScores, veritasProScores]) {
      for (const n of [1, 2, 3, 4, 5]) {
        const t = (fn(all(n)) as { total: number }).total;
        expect(t).toBeGreaterThanOrEqual(24);
        expect(t).toBeLessThanOrEqual(120);
      }
    }
    // Todo «Siempre» (1): los 8 ítems invertidos del PRN puntúan 5 → 16 × 1 + 8 × 5 = 56; Pro (11 invertidos): 13 × 1 + 11 × 5 = 68.
    expect((veritasPrnScores(all(1)) as { total: number }).total).toBe(56);
    expect((veritasProScores(all(1)) as { total: number }).total).toBe(68);
  });
});
