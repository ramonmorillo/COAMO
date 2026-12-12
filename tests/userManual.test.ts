import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('manual de usuario', () => {
  const pdf = 'public/documents/coamo-manual-usuario.pdf';
  it('el PDF existe y es un PDF', () => {
    expect(existsSync(pdf)).toBe(true);
    expect(statSync(pdf).size).toBeGreaterThan(50_000);
    expect(readFileSync(pdf).subarray(0, 5).toString()).toBe('%PDF-');
  });
  it('la página Proyecto enlaza el manual', () => {
    expect(readFileSync('src/pages/ProjectPage.tsx', 'utf8')).toContain('documents/coamo-manual-usuario.pdf');
  });
});
