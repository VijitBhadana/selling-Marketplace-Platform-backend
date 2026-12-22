import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import type { Request } from 'express';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../../common/prisma/prisma.service';
import { requireSecret } from '../../common/env';
import { passwordVersion } from './password-version';
import { isTokenRevoked } from './token-revocation';

const bearerToken = ExtractJwt.fromAuthHeaderAsBearerToken();

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private prisma: PrismaService) {
    super({
      jwtFromRequest: bearerToken,
      ignoreExpiration: false,
      secretOrKey: requireSecret('JWT_SECRET', 'dev-secret'),
      // The raw token is needed to check it hasn't been logged out.
      passReqToCallback: true,
    });
  }

  async validate(req: Request, payload: { sub: string; email: string; role: string; pwv?: string; typ?: string }) {
    // A refresh token is signed with the same secret but only buys a new session at
    // /auth/refresh — it must never work as an access token.
    if (payload.typ === 'refresh') throw new UnauthorizedException();
    // Read the account live so an admin suspension locks the user out right away
    // (COD-suspended buyers stay signed in — they still need to see the warning).
    // The logout check runs alongside, so it adds no waiting.
    const [user, revoked] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: payload.sub },
        select: { role: true, isSuspended: true, suspendedBy: true, passwordHash: true },
      }),
      isTokenRevoked(this.prisma, bearerToken(req) ?? ''),
    ]);
    if (!user) throw new UnauthorizedException();
    if (revoked) throw new UnauthorizedException('You have logged out. Please log in again.');
    // Password changed since this token was issued (e.g. a reset) — sign in again.
    // Tokens from before `pwv` existed have none and simply run out on their own.
    if (payload.pwv && payload.pwv !== passwordVersion(user.passwordHash)) {
      throw new UnauthorizedException('Your password was changed. Please log in again.');
    }
    if (user.isSuspended && user.suspendedBy === 'ADMIN') {
      throw new ForbiddenException('Your account has been suspended by the DukanCloude admin.');
    }
    return { userId: payload.sub, email: payload.email, role: user.role };
  }
}
