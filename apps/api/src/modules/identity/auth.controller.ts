import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { LoginDto, SwitchClinicDto, TotpVerifyDto } from '@dental/shared';
import { z } from 'zod';
import type { Env } from '../../common/config/env';
import { ApiZodBody, ZodPipe } from '../../common/http/zod';
import type { TenantContext } from '../../common/tenancy/tenant-context';
import { AuthService, type ClientInfo, type IssuedSession } from './auth.service';
import { AllowMfaPending, Ctx, Public } from './decorators';

type Req = {
  cookies?: Record<string, string>;
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
  requestId?: string;
};
type Res = {
  cookie: (name: string, value: string, opts: Record<string, unknown>) => void;
  clearCookie: (name: string, opts: Record<string, unknown>) => void;
};

export const REFRESH_COOKIE = 'rt';
const COOKIE_PATH = '/api/v1/auth';
const refreshCookie = z.string().regex(/^[a-zA-Z0-9_-]{43}$/);

@ApiTags('autenticación')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  private client(req: Req): ClientInfo {
    const ua = req.headers['user-agent'];
    return {
      ip: req.ip,
      userAgent: typeof ua === 'string' ? ua : undefined,
      requestId: req.requestId,
    };
  }

  /** El refresh viaja solo en cookie httpOnly (nunca en el cuerpo ni en localStorage). */
  private respond(res: Res, s: IssuedSession) {
    res.cookie(REFRESH_COOKIE, s.refreshToken, {
      httpOnly: true,
      secure: this.config.get('COOKIE_SECURE', { infer: true }),
      sameSite: 'strict',
      path: COOKIE_PATH,
      maxAge: this.config.get('REFRESH_TTL_DAYS', { infer: true }) * 86_400_000,
    });
    const { refreshToken: _omit, ...body } = s;
    return body;
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Iniciar sesión (contraseña + TOTP si el rol es Dueño)' })
  @ApiZodBody(LoginDto)
  async login(
    @Body(new ZodPipe(LoginDto)) dto: LoginDto,
    @Req() req: Req,
    @Res({ passthrough: true }) res: Res,
  ) {
    return this.respond(res, await this.auth.login(dto, this.client(req)));
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'Rotar el refresh token (cookie) y obtener un access token nuevo' })
  async refresh(@Req() req: Req, @Res({ passthrough: true }) res: Res) {
    return this.respond(
      res,
      await this.auth.refresh(
        refreshCookie.safeParse(req.cookies?.[REFRESH_COOKIE]).data,
        this.client(req),
      ),
    );
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async logout(@Req() req: Req, @Res({ passthrough: true }) res: Res) {
    await this.auth.logout(
      refreshCookie.safeParse(req.cookies?.[REFRESH_COOKIE]).data,
      this.client(req),
    );
    res.clearCookie(REFRESH_COOKIE, { path: COOKIE_PATH });
  }

  @ApiBearerAuth()
  @AllowMfaPending()
  @Get('me')
  @ApiOperation({ summary: 'Usuario, clínica activa, clínicas disponibles y permisos efectivos' })
  me(@Ctx() ctx: TenantContext) {
    return this.auth.me(ctx);
  }

  @ApiBearerAuth()
  @Post('switch-clinic')
  @HttpCode(200)
  @ApiOperation({ summary: 'Cambiar la clínica activa (emite un token nuevo)' })
  @ApiZodBody(SwitchClinicDto)
  async switchClinic(
    @Ctx() ctx: TenantContext,
    @Body(new ZodPipe(SwitchClinicDto)) dto: { clinicId: string },
    @Req() req: Req,
    @Res({ passthrough: true }) res: Res,
  ) {
    return this.respond(res, await this.auth.switchClinic(ctx, dto.clinicId, this.client(req)));
  }

  @ApiBearerAuth()
  @AllowMfaPending()
  @Post('2fa/setup')
  @HttpCode(200)
  @ApiOperation({ summary: 'Generar el secreto TOTP (QR) para la verificación en dos pasos' })
  setup(@Ctx() ctx: TenantContext) {
    return this.auth.setupTotp(ctx);
  }

  @ApiBearerAuth()
  @AllowMfaPending()
  @Post('2fa/verify')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Confirmar el primer código y activar la verificación en dos pasos' })
  @ApiZodBody(TotpVerifyDto)
  async verify(
    @Ctx() ctx: TenantContext,
    @Body(new ZodPipe(TotpVerifyDto)) dto: { code: string },
    @Req() req: Req,
    @Res({ passthrough: true }) res: Res,
  ) {
    return this.respond(res, await this.auth.verifyTotp(ctx, dto.code, this.client(req)));
  }
}
