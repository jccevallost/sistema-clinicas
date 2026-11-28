import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { hash, verify, Algorithm } from '@node-rs/argon2';
import { PERMISSIONS, effectiveGrant, type PermissionOverride, type Role } from '@dental/domain';
import { VENDOR, type LoginDto } from '@dental/shared';
import { AuditService } from '../../common/audit/audit.service';
import type { Env } from '../../common/config/env';
import { PrismaService } from '../../common/database/prisma.service';
import { AppError } from '../../common/http/app-error';
import {
  decryptField,
  encryptField,
  newTotpSecret,
  otpauthUri,
  randomToken,
  sha256,
  verifyTotp,
} from '../../common/security/tokens';
import type { TenantContext } from '../../common/tenancy/tenant-context';
import { TokenService } from './token.service';

/** argon2id con parámetros de OWASP (m=19 MiB, t=2, p=1). */
const ARGON = { algorithm: Algorithm.Argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 };
export const hashPassword = (password: string) => hash(password, ARGON);

/** Hash ficticio para igualar el tiempo de respuesta cuando el correo no existe. */
let dummyHash: Promise<string> | null = null;
const getDummy = () => (dummyHash ??= hashPassword(randomToken()));

export type ClientInfo = { ip?: string; userAgent?: string; requestId?: string };
export type IssuedSession = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  mfaPending: boolean;
  clinic: { id: string; name: string };
  role: Role;
  clinics: Array<{ id: string; name: string; role: Role }>;
};

type MembershipRow = { id: string; clinicId: string; role: string; clinic: { name: string } };

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  private ownerMfaRequired(): boolean {
    return this.config.get('OWNER_2FA_REQUIRED', { infer: true });
  }

  private listMemberships(userId: string) {
    return this.prisma.asUser(userId, (tx) =>
      tx.clinicMembership.findMany({
        where: { userId, active: true, clinic: { status: 'ACTIVE' } },
        select: {
          id: true,
          clinicId: true,
          role: true,
          lastUsedAt: true,
          clinic: { select: { name: true } },
        },
        orderBy: [{ lastUsedAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'asc' }],
      }),
    );
  }

  /** Login con contraseña (+ TOTP para el Dueño). Bloqueo tras LOGIN_MAX_ATTEMPTS fallos. */
  async login(dto: LoginDto, client: ClientInfo): Promise<IssuedSession> {
    const user = await this.prisma.client.user.findUnique({ where: { email: dto.email } });
    const failed = async (reason: string) => {
      if (user) {
        const max = this.config.get('LOGIN_MAX_ATTEMPTS', { infer: true });
        const count = user.failedLoginCount + 1;
        await this.prisma.client.user.update({
          where: { id: user.id },
          data:
            count >= max
              ? {
                  failedLoginCount: 0,
                  lockedUntil: new Date(
                    Date.now() + this.config.get('LOGIN_LOCK_MINUTES', { infer: true }) * 60_000,
                  ),
                }
              : { failedLoginCount: count },
        });
      }
      await this.prisma.client.$transaction((tx) =>
        this.audit.record(tx, {
          action: 'LOGIN_FAILED',
          entity: 'user',
          entityId: user?.id ?? null,
          diff: { reason },
          override: { clinicId: null, userId: user?.id ?? null, ...client },
        }),
      );
    };

    if (user?.lockedUntil && user.lockedUntil > new Date()) {
      throw new AppError(
        423,
        'ACCOUNT_LOCKED',
        'Cuenta bloqueada temporalmente por intentos fallidos. Intente más tarde o pida al Dueño que la desbloquee.',
      );
    }
    const ok =
      user?.passwordHash && user.status !== 'DISABLED'
        ? await verify(user.passwordHash, dto.password)
        : (await verify(await getDummy(), dto.password), false);
    if (!user || !ok) {
      await failed('credenciales');
      throw new AppError(401, 'INVALID_CREDENTIALS', 'El correo o la contraseña no son correctos.');
    }

    const memberships = await this.listMemberships(user.id);
    if (!memberships.length)
      throw new AppError(403, 'NO_CLINIC', 'Su usuario no tiene acceso activo a ninguna clínica.');
    const chosen = dto.clinicId
      ? memberships.find((m) => m.clinicId === dto.clinicId)
      : memberships[0];
    if (!chosen) throw new AppError(403, 'NO_CLINIC', 'No tiene acceso a la clínica solicitada.');

    // 2FA: si el usuario lo activó, siempre se pide el código. Si es Dueño, no lo activó y la clínica lo exige
    // (OWNER_2FA_REQUIRED), la sesión queda limitada al enrolamiento.
    let mfaPending = false;
    if (user.totpEnabled && user.totpSecretEnc) {
      if (!dto.totp)
        throw new AppError(
          401,
          'TOTP_REQUIRED',
          'Ingrese el código de su aplicación de autenticación.',
        );
      if (
        !verifyTotp(
          decryptField(
            user.totpSecretEnc,
            this.config.get('FIELD_ENCRYPTION_KEY', { infer: true }),
          ),
          dto.totp,
        )
      ) {
        await failed('totp');
        throw new AppError(401, 'INVALID_TOTP', 'El código de verificación no es correcto.');
      }
    } else if (chosen.role === 'OWNER' && this.ownerMfaRequired()) {
      mfaPending = true;
    }

    await this.prisma.client.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
    return this.issue(
      user.id,
      chosen,
      memberships,
      { mfa: !mfaPending, familyId: randomUUID() },
      client,
      'LOGIN',
    );
  }

  /** Emite access + refresh para una membresía. Audita y marca la clínica como la última usada. */
  private async issue(
    userId: string,
    m: MembershipRow,
    all: MembershipRow[],
    opts: { mfa: boolean; familyId: string },
    client: ClientInfo,
    action: 'LOGIN' | 'SWITCH_CLINIC' | 'TOTP_ENABLED' | null,
  ): Promise<IssuedSession> {
    const refreshToken = randomToken();
    const ttlDays = this.config.get('REFRESH_TTL_DAYS', { infer: true });
    await this.prisma.tenant(
      async (tx) => {
        await tx.refreshToken.create({
          data: {
            userId,
            clinicId: m.clinicId,
            membershipId: m.id,
            tokenHash: sha256(refreshToken),
            familyId: opts.familyId,
            mfa: opts.mfa,
            expiresAt: new Date(Date.now() + ttlDays * 86_400_000),
            ip: client.ip,
            userAgent: client.userAgent?.slice(0, 300),
          },
        });
        await tx.clinicMembership.update({ where: { id: m.id }, data: { lastUsedAt: new Date() } });
        if (action)
          await this.audit.record(tx, {
            action,
            entity: 'session',
            entityId: opts.familyId,
            override: {
              clinicId: m.clinicId,
              userId,
              membershipId: m.id,
              role: m.role as Role,
              ...client,
            },
          });
      },
      { clinicId: m.clinicId, userId },
    );
    const mfaPending = !opts.mfa && m.role === 'OWNER' && this.ownerMfaRequired();
    const accessToken = await this.tokens.sign({
      sub: userId,
      cid: m.clinicId,
      mid: m.id,
      mfa_pending: mfaPending,
      sid: opts.familyId,
    });
    return {
      accessToken,
      refreshToken,
      expiresIn: this.config.get('JWT_ACCESS_TTL_SECONDS', { infer: true }),
      mfaPending,
      clinic: { id: m.clinicId, name: m.clinic.name },
      role: m.role as Role,
      clinics: all.map((x) => ({ id: x.clinicId, name: x.clinic.name, role: x.role as Role })),
    };
  }

  /**
   * Rotación del refresh. Reutilizar un token ya rotado o revocado = posible robo → se revoca la familia.
   * Inactividad mayor a la configurada (30 min por defecto) → la sesión se cierra.
   */
  async refresh(refreshToken: string | undefined, client: ClientInfo): Promise<IssuedSession> {
    if (!refreshToken) throw new AppError(401, 'NO_SESSION', 'Inicie sesión para continuar.');
    const row = await this.prisma.client.refreshToken.findUnique({
      where: { tokenHash: sha256(refreshToken) },
    });
    if (!row) throw new AppError(401, 'NO_SESSION', 'Inicie sesión para continuar.');
    if (row.revokedAt) {
      await this.prisma.client.refreshToken.updateMany({
        where: { familyId: row.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new AppError(
        401,
        'SESSION_REVOKED',
        'Su sesión se cerró por seguridad. Vuelva a iniciar sesión.',
      );
    }
    if (row.expiresAt < new Date())
      throw new AppError(401, 'SESSION_EXPIRED', 'Su sesión venció. Vuelva a iniciar sesión.');
    const idleMinutes = await this.idleMinutes(row.clinicId, row.userId);
    if (Date.now() - row.lastUsedAt.getTime() > idleMinutes * 60_000) {
      await this.prisma.client.refreshToken.updateMany({
        where: { familyId: row.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new AppError(401, 'SESSION_IDLE', 'Su sesión se cerró por inactividad.');
    }
    const memberships = await this.listMemberships(row.userId);
    const m = memberships.find((x) => x.id === row.membershipId);
    if (!m)
      throw new AppError(401, 'MEMBERSHIP_INACTIVE', 'Su acceso a esta clínica ya no está activo.');
    const next = await this.issue(
      row.userId,
      m,
      memberships,
      { mfa: row.mfa, familyId: row.familyId },
      client,
      null,
    );
    const created = await this.prisma.client.refreshToken.findUnique({
      where: { tokenHash: sha256(next.refreshToken) },
      select: { id: true },
    });
    // Solo el primero que rota gana: un segundo uso concurrente del mismo token ve revokedAt y revoca la familia.
    const rotated = await this.prisma.client.refreshToken.updateMany({
      where: { id: row.id, revokedAt: null },
      data: { revokedAt: new Date(), replacedById: created?.id },
    });
    if (rotated.count === 0) {
      await this.prisma.client.refreshToken.updateMany({
        where: { familyId: row.familyId },
        data: { revokedAt: new Date() },
      });
      throw new AppError(
        401,
        'SESSION_REVOKED',
        'Su sesión se cerró por seguridad. Vuelva a iniciar sesión.',
      );
    }
    return next;
  }

  private async idleMinutes(clinicId: string, userId: string): Promise<number> {
    const clinic = await this.prisma.tenant(
      (tx) => tx.clinic.findUnique({ where: { id: clinicId }, select: { settings: true } }),
      { clinicId, userId },
    );
    const v = (clinic?.settings as { sessionIdleMinutes?: unknown } | null)?.sessionIdleMinutes;
    return typeof v === 'number' && v >= 5 && v <= 480
      ? v
      : this.config.get('SESSION_IDLE_MINUTES', { infer: true });
  }

  /** Cambia la clínica activa: token nuevo para esa membresía (el especialista itinerante). */
  async switchClinic(
    ctx: TenantContext,
    clinicId: string,
    client: ClientInfo,
  ): Promise<IssuedSession> {
    const memberships = await this.listMemberships(ctx.userId);
    const target = memberships.find((m) => m.clinicId === clinicId);
    if (!target) throw new AppError(403, 'NO_CLINIC', 'No tiene acceso a esa clínica.');
    const current = await this.prisma.client.refreshToken.findFirst({
      where: { familyId: ctx.sessionId, revokedAt: null },
    });
    const user = await this.prisma.client.user.findUniqueOrThrow({
      where: { id: ctx.userId },
      select: { totpEnabled: true },
    });
    // El 2FA es por usuario: si ya lo validó en esta sesión, vale para la otra clínica.
    const mfa = current?.mfa ?? false;
    if (user.totpEnabled && !mfa)
      throw new AppError(
        401,
        'TOTP_REQUIRED',
        'Inicie sesión con su código de verificación para entrar como Dueño.',
      );
    const familyId = randomUUID();
    if (current)
      await this.prisma.client.refreshToken.updateMany({
        where: { familyId: current.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    return this.issue(ctx.userId, target, memberships, { mfa, familyId }, client, 'SWITCH_CLINIC');
  }

  async logout(refreshToken: string | undefined, client: ClientInfo) {
    if (!refreshToken) return;
    const row = await this.prisma.client.refreshToken.findUnique({
      where: { tokenHash: sha256(refreshToken) },
    });
    if (!row) return;
    await this.prisma.client.refreshToken.updateMany({
      where: { familyId: row.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.prisma.tenant(
      async (tx) => {
        const m = await tx.clinicMembership.findUnique({
          where: { id: row.membershipId },
          select: { role: true },
        });
        await this.audit.record(tx, {
          action: 'LOGOUT',
          entity: 'session',
          entityId: row.familyId,
          override: {
            clinicId: row.clinicId,
            userId: row.userId,
            membershipId: row.membershipId,
            role: m?.role,
            ...client,
          },
        });
      },
      { clinicId: row.clinicId, userId: row.userId },
    );
  }

  async me(ctx: TenantContext) {
    const [user, memberships, clinic] = await Promise.all([
      this.prisma.client.user.findUniqueOrThrow({
        where: { id: ctx.userId },
        select: { fullName: true, email: true, totpEnabled: true },
      }),
      this.listMemberships(ctx.userId),
      this.prisma.tenant((tx) =>
        tx.clinic.findUniqueOrThrow({
          where: { id: ctx.clinicId },
          select: { id: true, name: true, brandColors: true, logoKey: true },
        }),
      ),
    ]);
    return {
      user,
      membershipId: ctx.membershipId,
      role: ctx.role,
      mfaPending: ctx.mfaPending,
      activeClinic: clinic,
      branches: ctx.branches,
      clinics: memberships.map((m) => ({
        id: m.clinicId,
        name: m.clinic.name,
        role: m.role as Role,
      })),
      grants: Object.fromEntries(
        PERMISSIONS.map((permission) => [
          permission,
          effectiveGrant(ctx.role, permission, ctx.permissionsOverride)?.scope,
        ]).filter(([, scope]) => !!scope),
      ),
      permissions: PERMISSIONS.filter((p) =>
        effectiveGrant(ctx.role, p, ctx.permissionsOverride as PermissionOverride | null),
      ),
    };
  }

  /** Paso 1 del enrolamiento TOTP: genera el secreto (cifrado) y devuelve el URI para la app. */
  async setupTotp(ctx: TenantContext) {
    const user = await this.prisma.client.user.findUniqueOrThrow({ where: { id: ctx.userId } });
    if (user.totpEnabled)
      throw new AppError(
        409,
        'TOTP_ALREADY_ENABLED',
        'La verificación en dos pasos ya está activa.',
      );
    const secret = newTotpSecret();
    await this.prisma.client.user.update({
      where: { id: user.id },
      data: {
        totpSecretEnc: encryptField(
          secret,
          this.config.get('FIELD_ENCRYPTION_KEY', { infer: true }),
        ),
      },
    });
    return { otpauthUri: otpauthUri(secret, user.email, VENDOR.product), secret };
  }

  /** Paso 2: verifica el primer código, activa el 2FA y emite una sesión completa (sin restricción). */
  async verifyTotp(ctx: TenantContext, code: string, client: ClientInfo): Promise<IssuedSession> {
    const user = await this.prisma.client.user.findUniqueOrThrow({ where: { id: ctx.userId } });
    if (!user.totpSecretEnc)
      throw new AppError(409, 'TOTP_NOT_STARTED', 'Primero genere el código QR de enrolamiento.');
    if (
      !verifyTotp(
        decryptField(user.totpSecretEnc, this.config.get('FIELD_ENCRYPTION_KEY', { infer: true })),
        code,
      )
    ) {
      throw new AppError(401, 'INVALID_TOTP', 'El código de verificación no es correcto.');
    }
    await this.prisma.client.user.update({ where: { id: user.id }, data: { totpEnabled: true } });
    await this.prisma.client.refreshToken.updateMany({
      where: { familyId: ctx.sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    const memberships = await this.listMemberships(ctx.userId);
    const m = memberships.find((x) => x.id === ctx.membershipId);
    if (!m)
      throw new AppError(401, 'MEMBERSHIP_INACTIVE', 'Su acceso a esta clínica ya no está activo.');
    return this.issue(
      ctx.userId,
      m,
      memberships,
      { mfa: true, familyId: randomUUID() },
      client,
      'TOTP_ENABLED',
    );
  }
}
