import { Injectable } from '@nestjs/common';
import type { DomainEventType } from '@dental/domain';
import type { Tx } from '../database/prisma.service';
import { currentTenant } from '../tenancy/tenant-context';

/**
 * Publica un evento de dominio DENTRO de la transacción del caso de uso (patrón outbox, §3.5).
 * Si la transacción se revierte, el evento no existe; si se confirma, el worker lo entregará.
 */
@Injectable()
export class OutboxService {
  async publish(
    tx: Tx,
    type: DomainEventType,
    payload: Record<string, unknown>,
    clinicId = currentTenant().clinicId,
  ) {
    // createMany: INSERT sin RETURNING (dental_app no tiene SELECT sobre outbox_events).
    await tx.outboxEvent.createMany({ data: [{ clinicId, type, payload: payload as object }] });
  }
}
