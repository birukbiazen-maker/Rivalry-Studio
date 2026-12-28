import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { Role } from '../../generated/prisma/client';
import { unauthorized } from '../../common/errors';

export interface AuthUser {
  id: string;
  /** What they may do now: someone on the team is a USER until this browser has given their second step. */
  role: Role;
  /** On the team, but without a second step here (lately). */
  staffLocked: boolean;
  sessionId: string;
  /** A visitor making one video without an account: only reaches routes marked @AllowGuest. */
  guest: boolean;
}

export type AuthedRequest = Request & { user?: AuthUser };

export const IS_PUBLIC = 'sceneai:public';
export const ROLES = 'sceneai:roles';
export const SKIP_CSRF = 'sceneai:skip-csrf';
export const ALLOW_GUEST = 'sceneai:allow-guest';
export const ALLOW_UNONBOARDED = 'sceneai:allow-unonboarded';

/** Route works without a session; `req.user` is still populated when present. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Open to guests too. Everything else answers them `signup_required`. */
export const AllowGuest = (allow = true) => SetMetadata(ALLOW_GUEST, allow);
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);
/** For machine-to-machine endpoints (payment webhooks) that authenticate by signature. */
export const SkipCsrf = () => SetMetadata(SKIP_CSRF, true);

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  const req = ctx.switchToHttp().getRequest<AuthedRequest>();
  if (!req.user) throw unauthorized();
  return req.user;
});

export const OptionalUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser | null => {
  return ctx.switchToHttp().getRequest<AuthedRequest>().user ?? null;
});

export const ClientIp = createParamDecorator((_: unknown, ctx: ExecutionContext): string | null => {
  const req = ctx.switchToHttp().getRequest<Request>();
  return req.ip ?? null;
});
