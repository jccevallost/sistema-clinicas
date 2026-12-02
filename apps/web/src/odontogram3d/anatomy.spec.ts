import { describe, expect, it } from 'vitest';
import { archLayout, toothSpec } from './anatomy';
import { toothName } from './marks';

describe('odontograma 3D: anatomía y disposición', () => {
  it('coloca 32 piezas permanentes y 20 temporales', () => {
    expect(archLayout('permanent')).toHaveLength(32);
    expect(archLayout('primary')).toHaveLength(20);
  });

  it('la derecha del paciente (cuadrantes 1 y 4) queda a la izquierda de quien mira de frente', () => {
    const at = (t: number) => archLayout('permanent').find((p) => p.tooth === t)!;
    expect(at(16).x).toBeLessThan(0);
    expect(at(46).x).toBeLessThan(0);
    expect(at(26).x).toBeGreaterThan(0);
    expect(at(36).x).toBeGreaterThan(0);
  });

  it('la arcada es simétrica y va de incisivos (adelante) a molares (atrás)', () => {
    const layout = archLayout('permanent');
    const at = (t: number) => layout.find((p) => p.tooth === t)!;
    expect(at(11).x).toBeCloseTo(-at(21).x, 5);
    expect(at(16).z).toBeCloseTo(at(26).z, 5);
    expect(at(11).z).toBeGreaterThan(at(13).z);
    expect(at(13).z).toBeGreaterThan(at(16).z);
    // Ancho entre primeros molares superiores dentro del rango clínico (45–60 mm).
    expect(at(26).x - at(16).x).toBeGreaterThan(45);
    expect(at(26).x - at(16).x).toBeLessThan(60);
  });

  it('usa la anatomía de cada pieza', () => {
    expect(toothSpec(16)).toMatchObject({ kind: 'molar', roots: 3, upper: true });
    expect(toothSpec(46)).toMatchObject({ kind: 'molar', roots: 2, upper: false });
    expect(toothSpec(13)?.root).toBeGreaterThan(toothSpec(11)!.root);
    expect(toothSpec(55)).toMatchObject({ kind: 'molar', upper: true });
    expect(toothSpec(19)).toBeUndefined();
  });

  it('nombra la pieza como en la clínica', () => {
    expect(toothName(36)).toBe('Primer molar inferior izquierdo');
    expect(toothName(11)).toBe('Incisivo central superior derecho');
    expect(toothName(84)).toBe('Primer molar temporal inferior derecho');
  });
});
