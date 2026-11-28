import { createHash, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ClinicConfig } from '../../../common/config/clinic-config';
import { GoogleAuth } from 'google-auth-library';
import { localDay } from '@dental/shared';
import { PrismaService, type Tx } from '../../../common/database/prisma.service';
import { AuditService } from '../../../common/audit/audit.service';
import { AppError } from '../../../common/http/app-error';
import { currentTenant } from '../../../common/tenancy/tenant-context';
import { StoragePort, fileMetadata } from '../../files/local-storage';
import { clinicalPatient } from './clinical-patient';
import { markIllustration, mouthImage, type SmileInput } from './smile-images';
import { lockSmile, SmilePolicy } from './smile-policy';
import { generateSmile } from '../smile-image';

@Injectable()
export class SmileCloud {
  private readonly auth = new GoogleAuth({
    scopes: ['https://www.googleapis.com/auth/cloud-platform'],
  });
  async render(
    policy: SmilePolicy,
    bytes: Buffer,
    appearance: SmileInput['appearance'],
    confirmConsent: () => Promise<void>,
  ) {
    const token = await this.auth.getAccessToken().catch(() => null);
    if (!token)
      throw new AppError(
        503,
        'CLOUD_AUTH',
        'Verifique las credenciales del proveedor de imágenes.',
      );
    await confirmConsent();
    return generateSmile(
      { project: policy.project!, region: policy.terms.region, model: policy.model, token },
      { bytes, mediaType: 'image/jpeg' },
      appearance,
    );
  }
}
@Injectable()
export class SmileService {
  constructor(
    private readonly db: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StoragePort,
    private readonly config: ClinicConfig,
    private readonly policy: SmilePolicy,
    private readonly cloud: SmileCloud,
  ) {}
  async state(tx: Tx, patientId: string) {
    return {
      smileEnabled: this.policy.enabled,
      ...(await this.policy.status(tx, patientId)),
      terms: this.policy.terms,
    };
  }
  consent(patientId: string, grant: boolean) {
    return this.db.tenant(async (tx) => {
      await clinicalPatient(tx, patientId, 'clinical:write');
      return this.policy.record(tx, patientId, grant, this.audit);
    });
  }
  private async authorization(tx: Tx, patientId: string, consentId: string) {
    await clinicalPatient(tx, patientId, 'clinical:write');
    if (!this.policy.enabled)
      throw new AppError(503, 'SMILE_DISABLED', 'El proveedor regional no está configurado.');
    if ((await this.policy.status(tx, patientId)).smileConsent?.id !== consentId)
      throw new AppError(403, 'CONSENT_REQUIRED', 'Se requiere autorización específica y vigente.');
  }
  private async claim(patientId: string, sourceId: string, input: SmileInput, cacheKey: string) {
    const { clinicId } = currentTenant(),
      day = localDay();
    return this.db.tenant(async (tx) => {
      await lockSmile(tx, patientId);
      await this.authorization(tx, patientId, input.consentId);
      const cached = await tx.clinicalArtifact.findFirst({
        where: { kind: 'SIMULATION', patientId, details: { path: ['cacheKey'], equals: cacheKey } },
        select: fileMetadata,
      });
      if (cached) return { cached };
      const recent = await tx.engagementEntry.findFirst({
        where: {
          kind: 'SMILE_USE',
          createdAt: { gt: new Date(Date.now() - 120000) },
          AND: [
            { data: { path: ['cacheKey'], equals: cacheKey } },
            { data: { path: ['state'], equals: 'STARTED' } },
          ],
        },
      });
      if (recent) throw new AppError(409, 'SMILE_BUSY', 'Esta variante se está generando.');
      const attempts = await tx.engagementEntry.count({
        where: {
          kind: 'SMILE_USE',
          AND: [
            { data: { path: ['patientId'], equals: patientId } },
            { data: { path: ['day'], equals: day } },
          ],
        },
      });
      if (attempts >= this.config.getOrThrow<number>('SMILE_DAILY_LIMIT'))
        throw new AppError(
          429,
          'SMILE_LIMIT',
          'Se alcanzó el límite diario de simulaciones del paciente.',
        );
      const data = {
        patientId,
        sourceId,
        consentId: input.consentId,
        cacheKey,
        day,
        model: this.policy.model,
        state: 'STARTED',
        estimate: 0,
      };
      const row = await tx.engagementEntry.create({
        data: { clinicId, kind: 'SMILE_USE', key: randomUUID(), data },
      });
      return { id: row.id, data };
    });
  }
  async generate(patientId: string, sourceId: string, input: SmileInput) {
    const ctx = currentTenant();
    const source = await this.db.tenant(async (tx) => {
      await this.authorization(tx, patientId, input.consentId);
      const photo = await tx.clinicalArtifact.findFirst({
        where: { id: sourceId, patientId, kind: 'PHOTO' },
        select: { details: true, sha256: true },
      });
      if (!photo || (photo.details as { stage: string }).stage === 'XRAY')
        throw new AppError(400, 'PHOTO_REQUIRED', 'Seleccione una fotografía de sonrisa.');
      return { file: await this.storage.read(tx, patientId, sourceId), sha: photo.sha256 };
    });
    const bytes = await mouthImage(source.file.bytes, input.crop);
    const cacheKey = createHash('sha256')
      .update(JSON.stringify([patientId, source.sha, input.appearance, this.policy.model]))
      .update(bytes)
      .digest('hex');
    const job = await this.claim(patientId, sourceId, input, cacheKey);
    if (job.cached) return job.cached;
    let estimate = 0;
    try {
      const response = await this.cloud.render(this.policy, bytes, input.appearance, () =>
        this.db.tenant(async (tx) => {
          await lockSmile(tx, patientId);
          await this.authorization(tx, patientId, input.consentId);
          await this.audit.record(tx, {
            action: 'SHARE',
            entity: 'smile.request',
            entityId: sourceId,
            patientId,
            diff: {
              model: this.policy.model,
              provider: this.policy.terms.provider,
              consentId: input.consentId,
              region: this.policy.terms.region,
            },
          });
        }),
      );
      estimate = this.config.getOrThrow<number>('SMILE_IMAGE_USD');
      const file = await this.storage.prepare(await markIllustration(response.bytes), 'image/jpeg');
      return await this.db.tenant(async (tx) => {
        await lockSmile(tx, patientId);
        await this.authorization(tx, patientId, input.consentId);
        const result = await this.storage.write(
          tx,
          {
            clinicId: ctx.clinicId,
            patientId,
            kind: 'SIMULATION',
            createdBy: ctx.userId,
            title: 'Simulación ilustrativa de sonrisa',
            details: {
              sourceId,
              consentId: input.consentId,
              appearance: input.appearance,
              model: this.policy.model,
              cacheKey,
              crop: input.crop,
            },
          },
          file,
        );
        await tx.engagementEntry.update({
          where: { id: job.id },
          data: { data: { ...job.data, state: 'COMPLETED', estimate } },
        });
        await this.audit.record(tx, {
          action: 'CREATE',
          entity: 'smile.simulation',
          entityId: result.id,
          patientId,
          diff: { sourceId, consentId: input.consentId, model: this.policy.model },
        });
        return result;
      });
    } catch (error) {
      await this.db.tenant((tx) =>
        tx.engagementEntry.update({
          where: { id: job.id },
          data: { data: { ...job.data, state: 'FAILED', estimate } },
        }),
      );
      throw error;
    }
  }
  usage() {
    return this.db.tenant(async (tx) => {
      const result = await tx.$queryRaw<
        { attempts: number; generated: number; estimated: number }[]
      >`SELECT count(*)::int AS attempts,count(*) FILTER(WHERE data->>'state'='COMPLETED')::int AS generated,coalesce(sum((data->>'estimate')::numeric),0)::float AS estimated FROM engagement_entries WHERE kind='SMILE_USE' AND created_at >= now()- interval '30 days'`;
      return {
        ...result[0],
        enabled: this.policy.enabled,
        terms: this.policy.terms,
        model: this.policy.model,
        limit: this.config.get('SMILE_DAILY_LIMIT'),
      };
    });
  }
}
