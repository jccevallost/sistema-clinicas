import { createHmac, timingSafeEqual } from 'node:crypto';

import { z } from 'zod';
import type { Tx } from '../../common/database/prisma.service';
import { AppError } from '../../common/http/app-error';

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const Hours = z
  .object({
    enabled: z.boolean(),
    days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
    start: hhmm,
    end: hhmm,
    chairId: z.uuid(),
    minutes: z.enum(['15', '30', '45', '60']).default('30'),
  })
  .refine((v) => v.start < v.end, 'La hora de cierre debe ser posterior a la apertura.');
export type Hours = z.infer<typeof Hours>;
export type Slot = {
  memberId: string;
  chairId: string;
  doctor: string;
  site: string;
  siteId: string;
  timezone: string;
  startsAt: string;
  minutes: number;
};
const proof = z.object({
  clinicId: z.uuid(),
  id: z.uuid(),
  kind: z.enum(['appointment', 'invitation', 'touch', 'phone']),
  exp: z.number(),
});
type Proof = z.infer<typeof proof>;
export const publicContext = (clinicId: string) => ({
  clinicId,
  userId: '00000000-0000-0000-0000-000000000000',
});
export async function activeClinic(tx: Tx, clinicId: string) {
  const c = await tx.clinic.findFirst({
    where: { id: clinicId, status: 'ACTIVE' },
    select: { id: true, name: true, settings: true, timezone: true },
  });
  if (!c) throw new AppError(404, 'CLINIC_UNAVAILABLE', 'Esta clínica no está disponible.');
  return c;
}
export function signBooking(secret: string, payload: Proof) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return (
    body +
    '.' +
    createHmac('sha256', secret)
      .update('booking-v1:' + body)
      .digest('base64url')
  );
}
export function managementToken(secret: string, clinicId: string, id: string, startsAt: string) {
  return signBooking(secret, {
    clinicId,
    id,
    kind: 'appointment',
    exp: Date.parse(startsAt) + 86400000,
  });
}
export function readBooking(secret: string, token: string, clinicId: string, kind: Proof['kind']) {
  const [body, mac, extra] = token.split('.');
  if (body && mac && !extra) {
    const expected = createHmac('sha256', secret)
      .update('booking-v1:' + body)
      .digest('base64url');
    if (
      mac.length === expected.length &&
      /^[\w-]+$/.test(mac) &&
      timingSafeEqual(Buffer.from(mac), Buffer.from(expected))
    ) {
      try {
        const p = proof.parse(JSON.parse(Buffer.from(body, 'base64url').toString()));
        if (p.clinicId === clinicId && p.kind === kind && p.exp > Date.now()) return p.id;
      } catch {
        /* Unrecognized or expired link. */
      }
    }
  }
  throw new AppError(
    403,
    'INVALID_LINK',
    'Este enlace venció o es inválido. Contacte a recepción.',
  );
}
