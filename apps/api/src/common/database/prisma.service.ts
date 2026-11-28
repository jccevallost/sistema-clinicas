import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client';
import { currentTenant, tenantStorage } from '../tenancy/tenant-context';

export type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

/**
 * Acceso a datos con el rol dental_app (sujeto a RLS).
 * - tenant(): transacción con app.clinic_id y app.user_id → única forma de tocar datos de negocio.
 * - asUser(): solo app.user_id (login y selector de clínicas: lee las membresías propias).
 * Sin contexto, RLS no devuelve filas (falla cerrada).
 */
@Injectable()
export class PrismaService implements OnModuleDestroy {
  readonly client: PrismaClient;

  constructor(config: ConfigService) {
    this.client = new PrismaClient({
      adapter: new PrismaPg({ connectionString: config.getOrThrow<string>('DATABASE_URL') }),
    });
  }

  tenant<T>(
    run: (tx: Tx) => Promise<T>,
    ctx: { clinicId: string; userId: string; siteScope?: string } = currentTenant(),
  ): Promise<T> {
    return this.client.$transaction(async (tx) => {
      const actor = tenantStorage.getStore();
      const scope = actor?.clinicId === ctx.clinicId ? actor.branches?.scope : ctx.siteScope;
      await tx.$executeRaw`SELECT set_config('app.clinic_id', ${ctx.clinicId}, true), set_config('app.user_id', ${ctx.userId}, true), set_config('app.site_scope', ${scope ?? 'all'}, true)`;
      return run(tx);
    });
  }

  asUser<T>(userId: string, run: (tx: Tx) => Promise<T>): Promise<T> {
    return this.client.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.user_id', ${userId}, true)`;
      return run(tx);
    });
  }

  async onModuleDestroy() {
    await this.client.$disconnect();
  }
}
