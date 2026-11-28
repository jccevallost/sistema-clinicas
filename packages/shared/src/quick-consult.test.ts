import { describe, expect, it } from 'vitest';
import { QuickConsultDto } from './quick-consult.js';
const id = '0858a152-b650-4ceb-bc34-b13744090b2a';
const base = {
  operationId: id,
  clinicId: id,
  memberId: id,
  capturedAt: '2026-11-27T13:40:00.000Z',
  patient: { mode: 'existing', id },
};
describe('consulta rápida', () => {
  it('exige una operación en fichas existentes y normaliza la nota', () => {
    expect(QuickConsultDto.safeParse(base).success).toBe(false);
    expect(QuickConsultDto.parse({ ...base, note: '  Evolución  ' }).note).toBe('Evolución');
  });
  it('admite el alta sin crear presupuestos ni citas ficticias', () => {
    expect(
      QuickConsultDto.parse({
        ...base,
        patient: {
          mode: 'new',
          details: {
            firstName: 'Eva',
            lastName: 'Prueba',
            idNumber: 'DEMO123',
            idType: 'PASAPORTE',
          },
        },
      }).patient.mode,
    ).toBe('new');
  });
});
