import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Env } from '../../common/config/env';

/** Claims del access token. El rol NO se confía al token: se relee de la membresía en cada petición. */
export type AccessClaims = {
  sub: string;
  cid: string;
  mid: string;
  mfa_pending: boolean;
  sid: string;
};

@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  sign(claims: AccessClaims) {
    return this.jwt.signAsync(claims, {
      expiresIn: this.config.get('JWT_ACCESS_TTL_SECONDS', { infer: true }),
      algorithm: 'HS256',
      issuer: 'dental-api',
      audience: 'dental-panel',
    });
  }

  verify(token: string): Promise<AccessClaims> {
    return this.jwt.verifyAsync<AccessClaims>(token, {
      algorithms: ['HS256'],
      issuer: 'dental-api',
      audience: 'dental-panel',
    });
  }
}
