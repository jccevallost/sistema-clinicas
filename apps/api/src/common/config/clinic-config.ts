import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable, Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../database/prisma.service';
import { AppError } from '../http/app-error';
import { encryptField, decryptField } from '../security/tokens';
import { currentTenant } from '../tenancy/tenant-context';
import { AuditService } from '../audit/audit.service';
import { integrationFields, integrationKeys, secretField } from './integration-fields';
type Settings = Record<string, string>;
type Scope = { clinicId: string; values: Record<string, unknown>; stored: boolean };
const active = new AsyncLocalStorage<Scope>();
const defaults: Record<string, unknown> = integrationFields.parse({});
// Keep the familiar ConfigService read API for adapters. Infrastructure stays process-wide.
@Injectable()
export class ClinicConfig {
  constructor(private readonly base: ConfigService) {}
  get<T = string>(key: string): T | undefined {
    const scope = active.getStore();
    if (key === 'CHANNEL_CLINIC_ID')
      return (scope?.clinicId ??
        (process.env.NODE_ENV === 'test' ? this.base.get(key) : undefined)) as T | undefined;
    if (!integrationKeys.includes(key)) return this.base.get<T>(key);
    if (scope?.stored) return scope.values[key] as T | undefined;
    const fallback = process.env.NODE_ENV === 'test' ? this.base.get(key) : undefined;
    return (fallback ?? defaults[key]) as T | undefined;
  }
  getOrThrow<T = string>(key: string): T {
    const value = this.get<T>(key);
    if (value === undefined)
      throw new AppError(503, 'INTEGRATION_INCOMPLETE', 'Falta configurar la integración.');
    return value;
  }
}
@Injectable()
export class IntegrationRegistry {
  constructor(
    private db: PrismaService,
    private config: ConfigService,
    private audit: AuditService,
  ) {}
  private decode(encrypted: string): Settings {
    return JSON.parse(decryptField(encrypted, this.config.getOrThrow('FIELD_ENCRYPTION_KEY')));
  }
  async configured() {
    return (
      await this.db.client.$queryRaw<{ id: string }[]>`SELECT configured_clinics() AS id`
    ).map((r) => r.id);
  }
  async load(clinicId: string): Promise<Scope> {
    const row = await this.db.tenant(
      (tx) => tx.integrationSettings.findUnique({ where: { clinicId } }),
      { clinicId, userId: '00000000-0000-0000-0000-000000000000' },
    );
    return {
      clinicId,
      values: row ? integrationFields.parse(this.decode(row.encrypted)) : defaults,
      stored: !!row,
    };
  }
  async run<T>(clinicId: string, work: () => T): Promise<Awaited<T>> {
    return await active.run(await this.load(clinicId), work);
  }
  async describe() {
    const { clinicId } = currentTenant();
    const row = await this.db.tenant((tx) =>
      tx.integrationSettings.findUnique({ where: { clinicId } }),
    );
    const values = row ? this.decode(row.encrypted) : {};
    return {
      version: row?.version ?? 0,
      fields: integrationKeys.map((key) => ({
        key,
        secret: secretField(key),
        configured: !!values[key],
        value: secretField(key)
          ? undefined
          : (values[key] ?? (defaults[key] === undefined ? '' : String(defaults[key]))),
      })),
    };
  }
  async update(version: number, changes: Record<string, string | null>) {
    if (Object.keys(changes).some((key) => !integrationKeys.includes(key)))
      throw new AppError(400, 'FIELD_INVALID', 'Parámetro de integración desconocido.');
    const { clinicId } = currentTenant();
    await this.db.tenant(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'integrations:' + clinicId},0))`;
      const row = await tx.integrationSettings.findUnique({ where: { clinicId } });
      if ((row?.version ?? 0) !== version)
        throw new AppError(409, 'VERSION_CONFLICT', 'La configuración cambió. Vuelva a cargarla.');
      const values = row ? this.decode(row.encrypted) : {};
      for (const [key, value] of Object.entries(changes)) {
        if (value === null || value === '') delete values[key];
        else values[key] = value;
      }
      integrationFields.parse(values);
      const encrypted = encryptField(
        JSON.stringify(values),
        this.config.getOrThrow('FIELD_ENCRYPTION_KEY'),
      );
      await tx.integrationSettings.upsert({
        where: { clinicId },
        create: { clinicId, encrypted },
        update: { encrypted, version: { increment: 1 } },
      });
      await this.audit.record(tx, {
        action: 'UPDATE',
        entity: 'integration_settings',
        diff: { fields: Object.keys(changes) },
      });
    });
    return this.describe();
  }
}
@Global()
@Module({
  providers: [ClinicConfig, IntegrationRegistry],
  exports: [ClinicConfig, IntegrationRegistry],
})
export class ClinicConfigModule {}
