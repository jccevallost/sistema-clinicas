import { it, expect } from 'vitest';
import { overlaps } from './scheduling.js';
it('acepta citas consecutivas y detecta cruces y contención en ambas direcciones', () => {
  const a = { start: 0, end: 30 };
  expect(overlaps(a, { start: 30, end: 60 })).toBe(false);
  for (const b of [{ start: 15, end: 45 }, { start: 10, end: 20 }, a]) {
    expect(overlaps(a, b)).toBe(true);
    expect(overlaps(b, a)).toBe(true);
  }
});
