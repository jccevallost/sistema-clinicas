import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';

export type ClaimedEvent = {
  id: string;
  clinicId: string;
  type: string;
  payload: unknown;
  occurredAt: Date;
  attempts: number;
};

/**
 * Lado del worker. Usa funciones SECURITY DEFINER (migración security) para reclamar eventos de
 * todas las clínicas sin dar al rol de la aplicación acceso general por encima de RLS.
 */
@Injectable()
export class OutboxStore {
  constructor(private readonly prisma: PrismaService) {}

  async claim(limit: number, leaseSeconds: number): Promise<ClaimedEvent[]> {
    const rows = await this.prisma.client.$queryRaw<
      Array<{
        id: string;
        clinic_id: string;
        type: string;
        payload: unknown;
        occurred_at: Date;
        attempts: number;
      }>
    >`
      SELECT id, clinic_id, type, payload, occurred_at, attempts FROM outbox_claim(${limit}::int, ${leaseSeconds}::int)`;
    return rows.map((r) => ({
      id: r.id,
      clinicId: r.clinic_id,
      type: r.type,
      payload: r.payload,
      occurredAt: r.occurred_at,
      attempts: r.attempts,
    }));
  }

  async markProcessed(ids: string[]) {
    await this.prisma.client.$executeRaw`SELECT outbox_mark_processed(${ids}::uuid[])`;
  }

  async fail(id: string, error: string, retrySeconds: number) {
    await this.prisma.client
      .$executeRaw`SELECT outbox_mark_failed(${id}::uuid, ${error.slice(0, 500)}, ${retrySeconds}::int)`;
  }
}
