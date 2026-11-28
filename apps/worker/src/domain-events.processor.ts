import { InjectQueue, OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { queueKey } from '@dental/domain';
import type { Job, Queue } from 'bullmq';

/**
 * Consumidor base de `domain.events`. En la Fase 0 solo registra; las fases siguientes agregan
 * consumidores por dominio (tareas, protocolos, mensajería). Al agotar reintentos, el job pasa a
 * `dead_letter` y se emite una alerta (log de error → observabilidad).
 */
@Processor(queueKey('domain.events'))
export class DomainEventsProcessor extends WorkerHost {
  private readonly log = new Logger(DomainEventsProcessor.name);

  constructor(@InjectQueue(queueKey('dead_letter')) private readonly deadLetter: Queue) {
    super();
  }

  async process(job: Job<{ type: string; clinicId: string }>) {
    this.log.log(
      JSON.stringify({
        msg: 'evento recibido',
        type: job.data.type,
        clinicId: job.data.clinicId,
        jobId: job.id,
      }),
    );
    return { handled: true };
  }

  @OnWorkerEvent('failed')
  async onFailed(job: Job | undefined, error: Error) {
    if (!job || job.attemptsMade < (job.opts.attempts ?? 1)) return;
    await this.deadLetter.add(
      'dead',
      { queue: job.queueName, jobId: job.id, data: job.data, error: error.message },
      { jobId: `${job.queueName}:${job.id}` },
    );
    this.log.error(
      JSON.stringify({
        msg: 'ALERTA: job agotó reintentos → dead_letter',
        queue: job.queueName,
        jobId: job.id,
        error: error.message,
      }),
    );
  }
}
