import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { forbidden, unauthorized } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';
import type { Role } from '../../generated/prisma/client';
import { type AuthedRequest, IS_PUBLIC, ROLES, SKIP_CSRF } from './auth.decorators';
import { ACCESS_COOKIE, verifyAccessToken } from './tokens';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Global guard: resolves the session from the access cookie (or Bearer header),
 * enforces CSRF header on mutations, checks account state and role.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const meta = <T>(key: string) => this.reflector.getAllAndOverride<T>(key, [ctx.getHandler(), ctx.getClass()]);
    const isPublic = meta<boolean>(IS_PUBLIC) ?? false;
    const roles = meta<Role[]>(ROLES);

    // CSRF: browsers cannot attach custom headers cross-site without CORS approval.
    if (!SAFE_METHODS.has(req.method) && !meta<boolean>(SKIP_CSRF) && req.headers['x-requested-with'] !== 'rivalry') {
      throw forbidden('Missing request verification header.');
    }

    const header = req.headers.authorization;
    const token = (req.cookies?.[ACCESS_COOKIE] as string | undefined) ?? (header?.startsWith('Bearer ') ? header.slice(7) : undefined);
    if (token) {
      try {
        const claims = await verifyAccessToken(token);
        const [user, session] = await Promise.all([
          this.prisma.user.findUnique({ where: { id: claims.sub }, select: { id: true, role: true, suspendedAt: true, deletedAt: true } }),
          this.prisma.session.findUnique({ where: { id: claims.sid }, select: { revokedAt: true, replacedById: true, userId: true } }),
        ]);
        // Security revocations (logout everywhere, password reset, suspension) kill access tokens immediately.
        // Sessions retired by normal refresh rotation (replacedById set) keep their short-lived tokens valid.
        const sessionLive = !!session && session.userId === claims.sub && (!session.revokedAt || !!session.replacedById);
        if (user && !user.deletedAt && sessionLive) {
          if (user.suspendedAt && !isPublic) throw forbidden('This account is suspended. Contact support if you think this is a mistake.');
          if (!user.suspendedAt) req.user = { id: user.id, role: user.role, sessionId: claims.sid };
        }
      } catch (err) {
        if (err instanceof Error && 'status' in err) throw err;
        // Expired/invalid token: treat as anonymous; client will refresh.
      }
    }

    if (isPublic) return true;
    if (!req.user) throw unauthorized();
    if (roles?.length && !roles.includes(req.user.role)) throw forbidden();
    return true;
  }
}
