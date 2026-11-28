import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ClinicConfig, IntegrationRegistry } from '../../common/config/clinic-config';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService, type Tx } from '../../common/database/prisma.service';
import { activeClinic, managementToken, publicContext, signBooking } from './booking';
import { candidates } from './reactivation';

type OutreachSite = {
  id: string;
  timezone: string;
  whatsappPhoneId: string | null;
  openingHours: unknown;
};
type Purpose = 'reactivation' | 'appointment';
type Message = {
  patientId: string;
  phone: string;
  key: string;
  template: string;
  parameters: string[];
  appointmentId?: string;
};
type Upcoming = {
  id: string;
  patientId: string;
  phone: string;
  firstName: string;
  timezone: string;
  startsAt: string;
};

/** Each scheduled time has its own receipt, including appointments moved since the last reminder. */
async function nextAppointment(tx: Tx, clinicId: string) {
  const rows = await tx.$queryRaw<Upcoming[]>`
    SELECT r.id, p.id AS "patientId", p.phone_e164 AS phone, p.first_name AS "firstName",
           to_char(r.starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "startsAt",s.timezone
    FROM appointments r
    JOIN sites s ON s.id=r.site_id AND s.clinic_id=r.clinic_id
    JOIN patients p ON p.id = r.patient_id AND p.clinic_id = r.clinic_id
    WHERE r.clinic_id = ${clinicId}::uuid AND r.deleted_at IS NULL
      AND p.status = 'ACTIVE' AND p.deleted_at IS NULL AND p.whatsapp_opt_in AND p.phone_e164 IS NOT NULL
      AND r.status IN ('SCHEDULED', 'CONFIRMED')
      AND r.starts_at BETWEEN now() + interval '15 minutes' AND now() + interval '24 hours'
      AND NOT EXISTS (SELECT 1 FROM engagement_entries e WHERE e.clinic_id = r.clinic_id
                      AND e.kind = 'APPOINTMENT_REMINDER' AND split_part(e.key,':',1) = r.id::text AND substring(e.key from 38)::timestamptz=r.starts_at)
    ORDER BY r.starts_at, r.id LIMIT 1`;
  return rows[0];
}

@Injectable()
export class OutreachService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private busy = false;
  private readonly log = new Logger('Mensajería');

  constructor(
    private readonly db: PrismaService,
    private readonly config: ClinicConfig,
    private readonly audit: AuditService,
    private readonly registry: IntegrationRegistry,
  ) {}

  status(clinicId: string) {
    const connected = this.config.get('CHANNEL_CLINIC_ID') === clinicId;
    const whatsapp = connected && this.config.get('WHATSAPP_PROVIDER') === 'cloud';
    return {
      manychat:
        connected &&
        !!this.config.get('MANYCHAT_BRIDGE_SECRET') &&
        !!this.config.get('PATIENT_BOOKING_ORIGIN'),
      whatsapp,
      automatic: whatsapp && this.config.get('REACTIVATION_AUTOSEND') === 'true',
      reminders: whatsapp && this.config.get('APPOINTMENT_REMINDERS_AUTOSEND') === 'true',
    };
  }
  onModuleInit() {
    this.timer = setInterval(() => {
      void this.registry
        .configured()
        .then(async (ids) => {
          for (const id of ids) await this.tick(id);
        })
        .catch(() => this.log.warn('Revisar configuración de mensajería.'));
    }, 60000);
    this.timer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async nextMessage(
    tx: Tx,
    clinicId: string,
    purpose: Purpose,
    multipleSites: boolean,
  ): Promise<Message | undefined> {
    const portal =
      this.config.getOrThrow<string>('PATIENT_BOOKING_ORIGIN') + '/reservar/' + clinicId;
    const secret = this.config.getOrThrow<string>('BOOKING_LINK_SECRET');
    if (purpose === 'appointment') {
      const row = await nextAppointment(tx, clinicId);
      if (!row) return;
      const when = new Intl.DateTimeFormat('es-EC', {
        timeZone: row.timezone,
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(row.startsAt));
      const link = portal + '#c=' + managementToken(secret, clinicId, row.id, row.startsAt);
      return {
        patientId: row.patientId,
        appointmentId: row.id,
        phone: row.phone,
        key: row.id + ':' + row.startsAt,
        template: this.config.getOrThrow('META_APPOINTMENT_TEMPLATE'),
        parameters: [row.firstName, when, link],
      };
    }
    if (
      !(await tx.engagementEntry.count({
        where: { kind: 'HOURS', data: { path: ['enabled'], equals: true } },
      }))
    )
      return;
    const person = (await candidates(tx, multipleSites)).find(
      (r) => r.eligible && r.delivery === 'NONE' && r.phone,
    );
    if (!person?.phone) return;
    const token = signBooking(secret, {
      clinicId,
      id: person.patientId,
      kind: 'invitation',
      exp: Date.now() + 14 * 86400000,
    });
    return {
      patientId: person.patientId,
      phone: person.phone,
      key: person.campaignKey,
      template: this.config.getOrThrow('META_REACTIVATION_TEMPLATE'),
      parameters: [person.firstName, portal + '#i=' + token],
    };
  }

  private async dispatch(
    clinicId: string,
    purpose: Purpose,
    site: OutreachSite,
    multipleSites: boolean,
  ) {
    const ctx = { ...publicContext(clinicId), siteScope: site.id };
    const entity = purpose + '.dispatch';
    const job = await this.db.tenant(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'outreach:' + clinicId},0))`;
      const clinic = await activeClinic(tx, clinicId);
      const window = (clinic.settings as { messagingWindow?: { start: string; end: string } })
        .messagingWindow ?? { start: '08:00', end: '19:00' };
      const now = new Intl.DateTimeFormat('en-GB', {
        timeZone: site.timezone,
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date());
      if (now < window.start || now >= window.end) return;
      const day = new Intl.DateTimeFormat('en-US', { timeZone: site.timezone, weekday: 'short' })
        .format(new Date())
        .toLowerCase();
      const hours = site.openingHours as Record<string, [string, string][]>;
      if (
        Object.keys(hours).length &&
        !hours[day]?.some(([open, close]) => open <= now && now < close)
      )
        return;
      const message = await this.nextMessage(tx, clinicId, purpose, multipleSites);
      if (!message) return;
      const details = {
        patientId: message.patientId,
        ...(message.appointmentId ? { appointmentId: message.appointmentId } : {}),
      };
      const kind = purpose === 'appointment' ? 'APPOINTMENT_REMINDER' : 'SEND';
      const row = await tx.engagementEntry.create({
        data: { clinicId, kind, key: message.key, data: { ...details, state: 'CLAIMED' } },
      });
      await this.audit.record(tx, {
        action: 'CREATE',
        entity,
        entityId: row.id,
        patientId: message.patientId,
        override: { clinicId },
      });
      return { id: row.id, message, details };
    }, ctx);
    if (!job) return;
    // Commit the claim before network I/O. An uncertain provider response must be reconciled before retrying.
    let state = 'CHECK',
      providerId = '';
    try {
      const response = await fetch(
        'https://graph.facebook.com/' +
          this.config.get('META_GRAPH_VERSION') +
          '/' +
          (site.whatsappPhoneId ?? this.config.get('META_PHONE_ID')) +
          '/messages',
        {
          method: 'POST',
          signal: AbortSignal.timeout(10000),
          headers: {
            Authorization: 'Bearer ' + this.config.get('META_ACCESS_TOKEN'),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: job.message.phone.replace(/^\+/, ''),
            type: 'template',
            template: {
              name: job.message.template,
              language: { code: this.config.get('META_TEMPLATE_LANGUAGE') },
              components: [
                {
                  type: 'body',
                  parameters: job.message.parameters.map((text) => ({ type: 'text', text })),
                },
              ],
            },
          }),
        },
      );
      const payload = (await response.json()) as { messages?: { id: string }[] };
      providerId = payload.messages?.[0]?.id ?? '';
      state =
        response.ok && providerId
          ? 'ACCEPTED'
          : response.status >= 400 && response.status < 500
            ? 'REJECTED'
            : 'CHECK';
    } catch {
      /* Retain an uncertain receipt for reception. */
    }
    await this.db.tenant(async (tx) => {
      await tx.engagementEntry.update({
        where: { id: job.id },
        data: { data: { ...job.details, state, providerId } },
      });
      await this.audit.record(tx, {
        action: 'UPDATE',
        entity,
        entityId: job.id,
        patientId: job.message.patientId,
        override: { clinicId },
        diff: { state },
      });
    }, ctx);
  }

  async tick(clinicId: string) {
    return this.registry.run(clinicId, () => this.processClinic(clinicId));
  }
  private async processClinic(clinicId: string) {
    if (this.busy) return;
    const status = this.status(clinicId);
    this.busy = true;
    try {
      if (!status.reminders && !status.automatic) return;
      const sites = await this.db.tenant(
        (tx) =>
          tx.site.findMany({
            where: { status: 'ACTIVE' },
            select: { id: true, timezone: true, openingHours: true, whatsappPhoneId: true },
          }),
        publicContext(clinicId),
      );
      for (const site of sites) {
        if (status.reminders) await this.dispatch(clinicId, 'appointment', site, sites.length > 1);
        if (status.automatic) await this.dispatch(clinicId, 'reactivation', site, sites.length > 1);
      }
    } finally {
      this.busy = false;
    }
  }
}
