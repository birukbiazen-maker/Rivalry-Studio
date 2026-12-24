import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppError, forbidden, signupRequired, unauthorized } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';
import type { Role } from '../../generated/prisma/client';
import { ALLOW_GUEST, type AuthedRequest, IS_PUBLIC, ROLES, SKIP_CSRF } from './auth.decorators';
import { ACCESS_COOKIE, SESSION_HINT_COOKIE, verifyAccessToken } from './tokens';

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
    if (!SAFE_METHODS.has(req.method) && !meta<boolean>(SKIP_CSRF) && req.headers['x-requested-with'] !== 'sceneai') {
      throw forbidden('Missing request verification header.');
    }

    const header = req.headers.authorization;
    const token = (req.cookies?.[ACCESS_COOKIE] as string | undefined) ?? (header?.startsWith('Bearer ') ? header.slice(7) : undefined);
    let tokenAccepted = false;
    if (token) {
      try {
        const claims = await verifyAccessToken(token);
        const [user, session] = await Promise.all([
          this.prisma.user.findUnique({ where: { id: claims.sub }, select: { id: true, role: true, guest: true, suspendedAt: true, deletedAt: true } }),
          this.prisma.session.findUnique({ where: { id: claims.sid }, select: { revokedAt: true, replacedById: true, userId: true } }),
        ]);
        // Security revocations (logout everywhere, password reset, suspension) kill access tokens immediately.
        // Sessions retired by normal refresh rotation (replacedById set) keep their short-lived tokens valid.
        const sessionLive = !!session && session.userId === claims.sub && (!session.revokedAt || !!session.replacedById);
        if (user && !user.deletedAt && sessionLive) {
          tokenAccepted = true;
          if (user.suspendedAt && !isPublic) throw forbidden('This account is suspended. Contact support if you think this is a mistake.');
          // On public pages a guest is a visitor like any other.
          if (!user.suspendedAt && !(user.guest && isPublic)) req.user = { id: user.id, role: user.role, sessionId: claims.sid, guest: user.guest };
        }
      } catch (err) {
        if (err instanceof Error && 'status' in err) throw err;
        // Expired/invalid token: treat as anonymous; client will refresh.
      }
    }

    // A fan signed in on this browser whose access token has expired (the browser drops the
    // cookie after 15 minutes): ask the app to refresh rather than answer as if they were
    // signed out. Someone with no session gets a plain answer, so the app doesn't try to
    // refresh one for every visitor. Only the app's own requests (they carry the CSRF
    // header), not images, audio or server-side fetches.
    const expired = !tokenAccepted && !!req.cookies?.[SESSION_HINT_COOKIE] && req.headers['x-requested-with'] === 'sceneai';
    const sessionExpired = () => new AppError(401, 'session_expired', 'Your session needs refreshing.');

    if (isPublic) {
      // Never the auth routes themselves: they are how a session is refreshed.
      if (expired && !(req.originalUrl ?? req.url).startsWith('/api/auth/')) throw sessionExpired();
      return true;
    }
    if (!req.user) throw expired ? sessionExpired() : unauthorized();
    if (req.user.guest && !meta<boolean>(ALLOW_GUEST)) throw signupRequired();
    if (roles?.length && !roles.includes(req.user.role)) throw forbidden();
    return true;
  }
}
