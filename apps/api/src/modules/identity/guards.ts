import {
  CallHandler,
  CanActivate,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  effectiveGrant,
  type ModuleCode,
  type Permission,
  type PermissionOverride,
  type Role,
} from '@dental/domain';
import { siteAccess } from '../../common/tenancy/site-access';
import { z } from 'zod';
import { IntegrationRegistry, ClinicConfig } from '../../common/config/clinic-config';
import { Observable } from 'rxjs';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/database/prisma.service';
import { AppError } from '../../common/http/app-error';
import { tenantStorage, type TenantContext } from '../../common/tenancy/tenant-context';
import { ALLOW_MFA_PENDING, IS_PUBLIC, REQUIRED_MODULE, REQUIRED_PERMISSION } from './decorators';
import { TokenService } from './token.service';

type Req = {
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
  requestId?: string;
  tenant?: TenantContext;
};

/**
 * Autenticación global. Verifica el JWT, relee la membresía VIGENTE (activa, rol, sobrescrituras)
 * bajo RLS de esa clínica y arma el contexto de tenant. Una membresía desactivada pierde el acceso
 * en la siguiente petición, sin esperar a que venza el token.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;
    const req = context.switchToHttp().getRequest<Req>();
    const header = req.headers.authorization;
    const token =
      typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw new AppError(401, 'UNAUTHENTICATED', 'Inicie sesión para continuar.');
    let claims;
    try {
      claims = await this.tokens.verify(token);
    } catch {
      throw new AppError(401, 'TOKEN_EXPIRED', 'Su sesión venció. Vuelva a iniciar sesión.');
    }
    const m = await this.prisma.tenant(
      async (tx) => {
        const member = await tx.clinicMembership.findFirst({
          where: { id: claims.mid, userId: claims.sub, active: true, clinic: { status: 'ACTIVE' } },
          select: { id: true, role: true, permissionsOverride: true },
        });
        return (
          member && {
            ...member,
            branches: await siteAccess(
              tx,
              member,
              req.headers['x-site-id'],
              this.reflector.getAllAndOverride<Permission>(REQUIRED_PERMISSION, targets),
            ),
          }
        );
      },
      { clinicId: claims.cid, userId: claims.sub },
    );
    if (!m)
      throw new AppError(401, 'MEMBERSHIP_INACTIVE', 'Su acceso a esta clínica ya no está activo.');
    if (
      claims.mfa_pending &&
      !this.reflector.getAllAndOverride<boolean>(ALLOW_MFA_PENDING, targets)
    ) {
      throw new AppError(
        403,
        'MFA_ENROLLMENT_REQUIRED',
        'Active la verificación en dos pasos para continuar.',
      );
    }
    const ua = req.headers['user-agent'];
    req.tenant = {
      clinicId: claims.cid,
      userId: claims.sub,
      membershipId: claims.mid,
      branches: m.branches,
      role: m.role as Role,
      permissionsOverride: (m.permissionsOverride as PermissionOverride | null) ?? null,
      mfaPending: claims.mfa_pending,
      sessionId: claims.sid,
      requestId: req.requestId ?? '',
      ip: req.ip,
      userAgent: typeof ua === 'string' ? ua.slice(0, 300) : undefined,
    };
    return true;
  }
}

/** Ejecuta el handler dentro del contexto de tenant (AsyncLocalStorage). */
@Injectable()
export class TenantInterceptor implements NestInterceptor {
  constructor(
    private registry: IntegrationRegistry,
    private config: ClinicConfig,
  ) {}
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context
      .switchToHttp()
      .getRequest<
        Req & { path: string; params: Record<string, string>; query: Record<string, string> }
      >();
    const ctx = req.tenant;
    return new Observable((sub) => {
      let subscription: ReturnType<Observable<unknown>['subscribe']> | undefined;
      const execute = () => {
        if (!sub.closed) subscription = next.handle().subscribe(sub);
      };
      const run = async () => {
        let clinicId = ctx?.clinicId ?? z.uuid().safeParse(req.params.clinicId).data;
        if (!clinicId && /\/(manychat|import-spend|webhooks\/deuna)$/.test(req.path)) {
          clinicId =
            z.uuid().optional().parse(req.query.clinicId) ?? this.config.get('CHANNEL_CLINIC_ID');
          if (!clinicId) {
            const ids = await this.registry.configured();
            if (ids.length === 1) clinicId = ids[0];
          }
        }
        if (clinicId && !req.path.includes('/auth/')) await this.registry.run(clinicId, execute);
        else execute();
      };
      const task = ctx ? tenantStorage.run(ctx, run) : run();
      void task.catch((err) => sub.error(err));
      return () => subscription?.unsubscribe();
    });
  }
}

/** Permisos por rol y recurso (§6). La denegación queda en la auditoría. */
@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const permission = this.reflector.getAllAndOverride<Permission | undefined>(
      REQUIRED_PERMISSION,
      [context.getHandler(), context.getClass()],
    );
    if (!permission) return true;
    const ctx = context.switchToHttp().getRequest<Req>().tenant;
    if (!ctx) throw new AppError(401, 'UNAUTHENTICATED', 'Inicie sesión para continuar.');
    if (effectiveGrant(ctx.role, permission, ctx.permissionsOverride)) return true;
    await tenantStorage.run(ctx, () =>
      this.prisma.tenant((tx) =>
        this.audit.record(tx, {
          action: 'PERMISSION_DENIED',
          entity: 'permission',
          entityId: permission,
        }),
      ),
    );
    throw new AppError(403, 'FORBIDDEN', 'Su rol no tiene permiso para esta acción.', undefined, {
      permission,
    });
  }
}

/** Módulos activos por clínica (§15): @RequiresModule('TRACE'). BASE siempre está activo. */
@Injectable()
export class ModuleGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const module = this.reflector.getAllAndOverride<ModuleCode | undefined>(REQUIRED_MODULE, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!module || module === 'BASE') return true;
    const ctx = context.switchToHttp().getRequest<Req>().tenant;
    if (!ctx) throw new AppError(401, 'UNAUTHENTICATED', 'Inicie sesión para continuar.');
    const row = await this.prisma.tenant(
      (tx) =>
        tx.clinicModule.findUnique({
          where: { clinicId_moduleCode: { clinicId: ctx.clinicId, moduleCode: module } },
        }),
      ctx,
    );
    if (row?.enabled) return true;
    throw new AppError(
      403,
      'MODULE_DISABLED',
      'Este módulo no está activo para su clínica.',
      undefined,
      { module },
    );
  }
}
