import { randomUUID } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { readBooking, signBooking } from './booking';
import { interest } from './contact.controller';
import { signals } from './reactivation';

describe('recepción digital', () => {
  it('limita el enlace a su clínica, finalidad y vencimiento', () => {
    const clinicId = randomUUID(),
      id = randomUUID(),
      p = { clinicId, id, kind: 'appointment' as const, exp: Date.now() + 60000 };
    const token = signBooking('secret', p);
    expect(readBooking('secret', token, clinicId, 'appointment')).toBe(id);
    expect(() => readBooking('secret', token, randomUUID(), 'appointment')).toThrow();
    expect(() => readBooking('secret', token, clinicId, 'invitation')).toThrow();
    expect(() =>
      readBooking('secret', signBooking('secret', { ...p, exp: 1 }), clinicId, 'appointment'),
    ).toThrow();
  });
  it('lleva prioridades y peticiones humanas a recepción', () => {
    expect(interest('Necesito agendar por un golpe')).toBe('urgent');
    expect(interest('Háblame con una persona')).toBe('human');
    expect(interest('No me escriban por favor')).toBe('stop');
    expect(interest('Hay turnos por la tarde')).toBe('book');
  });
  it('detecta profilaxis por mes calendario, rechazos y ausencias; suspende con nueva cita', () => {
    const appointment = (id: string, reason: string, day: string, status: string) => ({
      id,
      kind: 'APPOINTMENT',
      updatedAt: new Date(day),
      data: { reason, startsAt: day + 'T10:00:00-05:00', status },
    });
    const cleaning = appointment('a', 'Profilaxis', '2026-03-31', 'COMPLETED');
    const ortho = appointment('o', 'Control de ortodoncia', '2026-08-20', 'NO_SHOW');
    const quote = {
      id: 'q',
      kind: 'QUOTE',
      updatedAt: new Date('2026-08-10T12:00:00Z'),
      data: { status: 'REJECTED', lines: [{ quantity: 1, unitCents: 51000 }] },
    };
    expect(signals([cleaning], null, '2026-09-29').some((s) => s.key === 'clean:a')).toBe(false);
    expect(signals([cleaning, ortho, quote], null, '2026-09-30')).toHaveLength(3);
    expect(
      signals(
        [cleaning, ortho, quote, appointment('next', 'Control', '2026-10-02', 'SCHEDULED')],
        null,
        '2026-09-30',
      ),
    ).toHaveLength(0);
  });
});
