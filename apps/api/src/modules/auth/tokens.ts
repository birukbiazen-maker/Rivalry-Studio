import { createHash, randomBytes } from 'node:crypto';
import { jwtVerify, SignJWT } from 'jose';
import { env } from '../../config/env';
import type { Role } from '../../generated/prisma/client';

const accessKey = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
export const ACCESS_TTL_SEC = 15 * 60;
export const REFRESH_TTL_SEC = 30 * 24 * 60 * 60;
export const ACCESS_COOKIE = 'rv_at';
export const REFRESH_COOKIE = 'rv_rt';
/**
 * "Signed in on this browser" marker, sent with every request (unlike the refresh
 * cookie, which only goes to /api/auth). It lets a public route tell a signed-out
 * visitor from a fan whose 15-minute access token has expired, and ask the app
 * to refresh instead of quietly answering as if the fan were signed out.
 */
export const SESSION_HINT_COOKIE = 'rv_sess';

export async function signAccessToken(payload: { sub: string; role: Role; sid: string }) {
  return new SignJWT({ role: payload.role, sid: payload.sid })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setIssuer('sceneai')
    .setAudience('sceneai-web')
    .setExpirationTime(`${ACCESS_TTL_SEC}s`)
    .sign(accessKey);
}

export async function verifyAccessToken(token: string) {
  const { payload } = await jwtVerify(token, accessKey, { issuer: 'sceneai', audience: 'sceneai-web', algorithms: ['HS256'] });
  if (!payload.sub || typeof payload.sid !== 'string' || typeof payload.role !== 'string') throw new Error('malformed token');
  return { sub: payload.sub, sid: payload.sid, role: payload.role as Role };
}

export function newRefreshToken() {
  return randomBytes(32).toString('base64url');
}

/** Refresh tokens are stored only as keyed hashes. */
export function hashRefreshToken(token: string) {
  return createHash('sha256').update(`${env.JWT_REFRESH_SECRET}:${token}`).digest('hex');
}
