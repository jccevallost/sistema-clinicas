import { ClinicConfigModule } from './common/config/clinic-config';
import { LocalStorageModule } from './modules/files/local-storage';
import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { CommonModule } from './common/common.module';
import { validateEnv } from './common/config/env';
import { DatabaseModule } from './common/database/database.module';
import { ErrorFilter } from './common/http/error.filter';
import { requestId } from './common/http/request-id.middleware';
import { QuickConsultModule } from './modules/quick-consult/quick-consult.controller';
import { OperationsModule } from './modules/operations/operations.controller';
import { EngagementModule } from './modules/engagement/contact.controller';
import { AuditModule } from './modules/audit/audit.module';
import { HealthController } from './modules/health/health.controller';
import { IdentityModule } from './modules/identity/identity.module';
import { PracticeModule } from './modules/practice/practice.controller';
import { PatientsModule } from './modules/patients/patients.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { TenancyModule } from './modules/tenancy/tenancy.module';

/**
 * Monolito modular (§3.1): identidad, tenancy, pacientes, auditoría, pagos QR y operación clínica de demo.
 * Cada fase registra aquí sus bounded contexts (§3.3).
 */
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, skipProcessEnv: true, validate: validateEnv }),
    ClinicConfigModule,
    LocalStorageModule,
    DatabaseModule,
    CommonModule,
    IdentityModule,
    TenancyModule,
    PatientsModule,
    PracticeModule,
    EngagementModule,
    QuickConsultModule,
    OperationsModule,
    AuditModule,
    PaymentsModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_FILTER, useClass: ErrorFilter }],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(requestId).forRoutes('*path');
  }
}
