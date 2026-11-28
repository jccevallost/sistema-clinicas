import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import { QUEUES, queueKey } from '@dental/domain';
import { DatabaseModule } from '@dental/api/database';
import { OutboxStore } from '@dental/api/outbox';
import { validateWorkerEnv } from './env';
import { DomainEventsProcessor } from './domain-events.processor';
import { OutboxRelayService } from './outbox-relay.service';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../api/.env'],
      validate: validateWorkerEnv,
    }),
    DatabaseModule,
    BullModule.forRootAsync({
      inject: [ConfigService],
      // Cliente ya construido (BullMQ en ESM no resuelve ioredis por su cuenta). maxRetriesPerRequest: null lo exige BullMQ.
      useFactory: (config: ConfigService) => ({
        connection: new Redis(config.getOrThrow<string>('REDIS_URL'), {
          maxRetriesPerRequest: null,
        }),
        prefix: 'dental',
      }),
    }),
    // Todas las colas del catálogo (§3.6) quedan registradas desde la Fase 0.
    BullModule.registerQueue(...QUEUES.map((q) => ({ name: queueKey(q) }))),
  ],
  providers: [OutboxStore, OutboxRelayService, DomainEventsProcessor],
})
export class WorkerModule {}
