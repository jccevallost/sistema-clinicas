import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ClinicConfig } from '../../../common/config/clinic-config';
import { normalizeEcuadorPhone } from '@dental/shared';
import { z } from 'zod';
import { AppError } from '../../../common/http/app-error';
import { PrismaService, type Tx } from '../../../common/database/prisma.service';
import { activeClinic, publicContext, readBooking, signBooking } from '../booking';

export const mobile = z
  .string()
  .max(35)
  .transform((value, ctx) => {
    const phone = normalizeEcuadorPhone(value);
    if (phone?.type === 'MOBILE') return phone.e164;
    ctx.addIssue({ code: 'custom', message: 'Ingrese un celular válido de Ecuador.' });
    return z.NEVER;
  });
const verificationError = () =>
  new AppError(403, 'PHONE_VERIFICATION', 'Verifique el código o solicite uno nuevo.');
const lifespan = 10 * 60000;
type Receipt = {
  hash: string;
  phoneKey: string;
  expires: number;
  attempts: number;
  verified?: boolean;
  requestId?: string;
};

@Injectable()
export class PortalPhone {
  constructor(
    private readonly db: PrismaService,
    private readonly config: ClinicConfig,
  ) {}
  private get secret() {
    return this.config.getOrThrow<string>('BOOKING_LINK_SECRET');
  }
  private digest(value: string) {
    return createHmac('sha256', this.secret).update(value).digest('hex');
  }

  async issue(clinicId: string, phone: string, siteId?: string) {
    const phoneKey = this.digest('phone:' + clinicId + phone);
    const challengeId = randomUUID(),
      code = String(randomInt(0, 1000000)).padStart(6, '0');
    const sender = await this.db.tenant(async (tx) => {
      await activeClinic(tx, clinicId);
      const site = siteId
        ? await tx.site.findFirst({
            where: { id: siteId, status: 'ACTIVE' },
            select: { whatsappPhoneId: true },
          })
        : null;
      if (siteId && !site) throw new AppError(400, 'SITE_INVALID', 'Sucursal no disponible.');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${phoneKey},0))`;
      const count = await tx.engagementEntry.count({
        where: {
          kind: 'PORTAL_OTP',
          data: { path: ['phoneKey'], equals: phoneKey },
          createdAt: { gte: new Date(Date.now() - 15 * 60000) },
        },
      });
      if (count >= 3)
        throw new AppError(429, 'PHONE_LIMIT', 'Espere antes de solicitar otro código.');
      await tx.engagementEntry.create({
        data: {
          id: challengeId,
          clinicId,
          kind: 'PORTAL_OTP',
          siteId,
          key: challengeId,
          data: {
            phoneKey,
            hash: this.digest(challengeId + ':' + code),
            attempts: 0,
            expires: Date.now() + lifespan,
          },
        },
      });
      return site?.whatsappPhoneId ?? this.config.get<string>('META_PHONE_ID');
    }, publicContext(clinicId));
    await this.deliver(clinicId, phone, challengeId, code, sender);
    return { challengeId };
  }

  private async deliver(
    clinicId: string,
    phone: string,
    id: string,
    code: string,
    sender?: string,
  ) {
    if (this.config.get('WHATSAPP_PROVIDER') !== 'cloud') {
      if (this.config.get('NODE_ENV') === 'production') throw this.unavailable();
      console.info('[Portal OTP local]', id, code);
      return;
    }
    const template = this.config.get<string>('META_AUTH_TEMPLATE');
    if (!template || this.config.get('CHANNEL_CLINIC_ID') !== clinicId) throw this.unavailable();
    const parameter = { type: 'text', text: code };
    try {
      const response = await fetch(
        'https://graph.facebook.com/' +
          this.config.get('META_GRAPH_VERSION') +
          '/' +
          sender +
          '/messages',
        {
          method: 'POST',
          signal: AbortSignal.timeout(8000),
          headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer ' + this.config.get('META_ACCESS_TOKEN'),
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: phone.substring(1),
            type: 'template',
            template: {
              name: template,
              language: { code: this.config.get('META_TEMPLATE_LANGUAGE') },
              components: [
                { type: 'body', parameters: [parameter] },
                { type: 'button', sub_type: 'url', index: '0', parameters: [parameter] },
              ],
            },
          }),
        },
      );
      if (!response.ok) throw this.unavailable();
    } catch {
      throw this.unavailable();
    }
  }
  private unavailable() {
    return new AppError(
      503,
      'CODE_UNAVAILABLE',
      'No se pudo enviar el código. Contacte a recepción.',
    );
  }

  async verify(clinicId: string, challengeId: string, code: string) {
    const token = await this.db.tenant(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${challengeId},0))`;
      const row = await tx.engagementEntry.findFirst({
        where: { id: challengeId, kind: 'PORTAL_OTP' },
      });
      const receipt = row?.data as Receipt | undefined;
      if (!receipt || receipt.expires <= Date.now() || receipt.attempts >= 5 || receipt.verified)
        return;
      const verified = timingSafeEqual(
        Buffer.from(receipt.hash, 'hex'),
        Buffer.from(this.digest(challengeId + ':' + code), 'hex'),
      );
      await tx.engagementEntry.update({
        where: { id: challengeId },
        data: { data: { ...receipt, attempts: receipt.attempts + 1, verified } },
      });
      if (verified)
        return signBooking(this.secret, {
          clinicId,
          id: challengeId,
          kind: 'phone',
          exp: receipt.expires,
        });
    }, publicContext(clinicId));
    if (!token) throw verificationError();
    return { verification: token };
  }

  async claim(
    tx: Tx,
    clinicId: string,
    booking: { verification: string; phone: string; requestId: string },
  ) {
    const id = readBooking(this.secret, booking.verification, clinicId, 'phone');
    const row = await tx.engagementEntry.findFirst({ where: { id, kind: 'PORTAL_OTP' } });
    const receipt = row?.data as Receipt | undefined;
    if (
      !receipt?.verified ||
      receipt.expires <= Date.now() ||
      receipt.phoneKey !== this.digest('phone:' + clinicId + booking.phone) ||
      (receipt.requestId && receipt.requestId !== booking.requestId)
    )
      throw verificationError();
    if (!receipt.requestId)
      await tx.engagementEntry.update({
        where: { id },
        data: { data: { ...receipt, requestId: booking.requestId } },
      });
  }
}
