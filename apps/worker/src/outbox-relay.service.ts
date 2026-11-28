import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import {
  DEFAULT_JOB_OPTIONS,
  isDomainEvent,
  queueKey,
  routeEvent,
  type QueueName,
} from '@dental/domain';
import { OutboxStore } from '@dental/api/outbox';
import type { Queue } from 'bullmq';

/**
 * Pasa los eventos del outbox a BullMQ. Reclama un lote con FOR UPDATE SKIP LOCKED (vía función
 * SECURITY DEFINER, sin saltarse RLS en el resto de la base), publica con jobId = id del evento
 * (BullMQ descarta duplicados) y marca procesado. Si Redis cae, los eventos esperan en PostgreSQL.
 */
@Injectable()
export class OutboxRelayService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger(OutboxRelayService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly store: OutboxStore,
    @InjectQueue(queueKey('domain.events')) private readonly domainEvents: Queue,
    @InjectQueue(queueKey('protocols.schedule')) private readonly protocolsSchedule: Queue,
    @InjectQueue(queueKey('tasks.rules')) private readonly tasksRules: Queue,
    @InjectQueue(queueKey('messaging.send')) private readonly messagingSend: Queue,
  ) {}

  private queueFor(name: QueueName): Queue {
    const map: Partial<Record<QueueName, Queue>> = {
      'domain.events': this.domainEvents,
      'protocols.schedule': this.protocolsSchedule,
      'tasks.rules': this.tasksRules,
      'messaging.send': this.messagingSend,
    };
    return map[name] ?? this.domainEvents;
  }

  onApplicationBootstrap() {
    const every = Number(process.env.OUTBOX_POLL_MS ?? 1000);
    this.timer = setInterval(() => void this.tick(), every);
  }

  onApplicationShutdown() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Un ciclo: devuelve cuántos eventos publicó (útil en pruebas). */
  async tick(batch = 100): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const events = await this.store.claim(batch, 60);
      const done: string[] = [];
      for (const ev of events) {
        try {
          if (!isDomainEvent(ev.type)) throw new Error(`Evento fuera del catálogo: ${ev.type}`);
          for (const q of routeEvent(ev.type)) {
            await this.queueFor(q).add(
              ev.type,
              {
                eventId: ev.id,
                clinicId: ev.clinicId,
                type: ev.type,
                payload: ev.payload,
                occurredAt: ev.occurredAt,
              },
              { ...DEFAULT_JOB_OPTIONS, jobId: ev.id },
            );
          }
          done.push(ev.id);
        } catch (error) {
          this.log.error(`No se pudo publicar ${ev.id} (${ev.type}): ${(error as Error).message}`);
          await this.store.fail(
            ev.id,
            (error as Error).message,
            Math.min(300, 5 * 2 ** ev.attempts),
          );
        }
      }
      if (done.length) await this.store.markProcessed(done);
      return done.length;
    } finally {
      this.running = false;
    }
  }
}
