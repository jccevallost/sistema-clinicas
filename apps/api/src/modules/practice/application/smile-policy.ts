import { ClinicConfig } from '../../../common/config/clinic-config';
import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Tx } from '../../../common/database/prisma.service';
import { AppError } from '../../../common/http/app-error';
import type { AuditService } from '../../../common/audit/audit.service';
import { currentTenant } from '../../../common/tenancy/tenant-context';

export const lockSmile = (tx: Tx, patientId: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'smile:' + patientId},0))`;
@Injectable()
export class SmilePolicy {
  constructor(private readonly config: ClinicConfig) {}
  get terms() {
    const agreement = this.config.get<string>('AI_IMAGE_CLINICAL_AGREEMENT_REF');
    return {
      provider: 'Google Cloud · Gemini',
      version: '2026-11-28',
      purpose:
        'Ilustrar opciones estéticas mediante el envío de una fotografía recortada de la boca.',
      region: this.config.get<string>('GEMINI_VERTEX_REGION') ?? '',
      country: this.config.get<string>('AI_IMAGE_DESTINATION_COUNTRY') ?? '',
      regionNote: this.config.get<string>('AI_IMAGE_REGION_NOTE') ?? '',
      agreementDigest: agreement ? createHash('sha256').update(agreement).digest('hex') : '',
    };
  }
  get model() {
    return this.config.get<string>('GEMINI_IMAGE_MODEL') || 'gemini-3.1-flash-image';
  }
  get project() {
    return this.config.get<string>('GEMINI_VERTEX_PROJECT');
  }
  get enabled() {
    const { region, country, regionNote, agreementDigest } = this.terms;
    return !!(this.project && region && country && regionNote && agreementDigest);
  }
  async status(tx: Tx, patientId: string) {
    const row = await tx.dataConsent.findFirst({
      where: { patientId, kind: 'AI_SMILE_SIMULATION', granted: true, revokedAt: null },
      orderBy: { grantedAt: 'desc' },
    });
    const scope = row?.scope as Record<string, string> | null;
    const valid =
      !!scope &&
      this.enabled &&
      Object.entries(this.terms).every(([key, value]) => scope[key] === value);
    return {
      smileConsent: row && valid ? { id: row.id, grantedAt: row.grantedAt } : null,
      canRevokeConsent: !!row,
    };
  }
  async record(tx: Tx, patientId: string, grant: boolean, audit: AuditService) {
    const ctx = currentTenant();
    await lockSmile(tx, patientId);
    await tx.dataConsent.updateMany({
      where: { patientId, kind: 'AI_SMILE_SIMULATION', revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (grant && !this.enabled)
      throw new AppError(
        409,
        'REGION_REQUIRED',
        'Se requieren el acuerdo clínico con el proveedor y el destino de los datos.',
      );
    let id: string | undefined;
    if (grant)
      id = (
        await tx.dataConsent.create({
          data: {
            clinicId: ctx.clinicId,
            patientId,
            kind: 'AI_SMILE_SIMULATION',
            granted: true,
            scope: this.terms,
            createdBy: ctx.userId,
          },
          select: { id: true },
        })
      ).id;
    await audit.record(tx, {
      action: grant ? 'CREATE' : 'UPDATE',
      entity: 'smile.consent',
      entityId: id,
      patientId,
      diff: { granted: grant, version: this.terms.version },
    });
    return { granted: grant, id };
  }
}
