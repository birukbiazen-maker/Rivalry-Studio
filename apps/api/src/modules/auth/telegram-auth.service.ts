import { Injectable } from '@nestjs/common';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { appLanguage, type TelegramConfirm, type TelegramNewcomerDto, type TelegramProblem } from '@sceneai/shared';
import { env } from '../../config/env';
import { AuditService } from '../../common/audit.service';
import { AppError, conflict, serviceUnavailable, tooManyRequests } from '../../common/errors';
import { logger } from '../../common/logger';
import { metrics } from '../../common/observability';
import { PrismaService } from '../../common/prisma.service';
import { hitLimit } from '../../common/rate-limit';
import { RedisService } from '../../common/redis.service';
import { Prisma } from '../../generated/prisma/client';
import { AUTH_EMAILS } from '../mail/auth-emails';
import { Mailer } from '../mail/mailer';
import { transactional } from '../mail/templates';
import { newPkce, telegramEnabled, type TelegramPerson } from '../telegram/telegram.gateway';
import { TelegramService } from '../telegram/telegram.service';
import { AuthService, type IssuedTokens, type SessionMeta } from './auth.service';
import { GuestsService } from './guests.service';
import { ReauthService } from './reauth.service';
import { hashRefreshToken } from './tokens';

/** How long someone may take in Telegram, and how long a newcomer may take to choose a name. */
export const TRIP_SEC = 10 * 60;
export const NEWCOMER_SEC = 30 * 60;

/** A trip to Telegram: what it is for, and the half of the proof that never leaves the server. */
type Trip = { verifier: string } & ({ purpose: 'login'; next: string | null } | { purpose: 'connect'; userId: string } | { purpose: 'confirm'; userId: string; confirm: TelegramConfirm });
interface Newcomer {
  person: TelegramPerson;
  next: string | null;
}

export interface TripResult {
  /** Where the browser goes, inside this site. */
  to: string;
  /** Signed in. */
  tokens?: IssuedTokens;
  /** Someone new: the key to finish signing up with. */
  newcomer?: string;
}

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
/** Redis never holds the browser's half of a proof, only its hash. */
const tripKey = (state: string) => `telegram:trip:${sha256(state)}`;
const newcomerKey = (token: string) => `telegram:newcomer:${sha256(token)}`;
const secret = () => randomBytes(32).toString('base64url');

const callbackUrl = () => `${env.APP_URL}/api/auth/telegram/callback`;
const back = (path: string, params: Record<string, string>, hash = '') => `${path}?${new URLSearchParams(params)}${hash}`;

class Problem extends Error {
  constructor(readonly reason: TelegramProblem) {
    super(reason);
  }
}

/**
 * Sign in with Telegram (OpenID Connect, with the code flow and PKCE). The browser goes to
 * Telegram and comes back with a one-time code; the server alone turns it into a person. The
 * trip must end in the browser it began in, so nobody can be signed in to someone else's
 * account by a link. An account is only made once a newcomer has chosen their name.
 */
@Injectable()
export class TelegramAuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
    private readonly guests: GuestsService,
    private readonly reauth: ReauthService,
    private readonly telegram: TelegramService,
    private readonly mailer: Mailer,
  ) {}

  /* ---------------------------------------------------------- setting off */

  async startLogin(next: string | undefined) {
    return this.start({ purpose: 'login', next: next ?? null });
  }

  /** Adds Telegram to an account that has a password, which is asked for: it becomes another way in. */
  async startConnect(userId: string, sessionId: string, password: string) {
    if (await hitLimit(this.redis, `telegram-connect:${userId}`, 10, 3600)) throw tooManyRequests(3600);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { telegram: true } });
    if (user.telegram) throw conflict('Telegram is already connected to your account.', 'telegram_already_connected');
    await this.reauth.assert(user, sessionId, password, () => new AppError(400, 'invalid_password', 'Your current password is not correct.'));
    return this.start({ purpose: 'connect', userId });
  }

  /** "Is it really you?" for someone without a password. */
  async startConfirm(userId: string, confirm: TelegramConfirm) {
    if (!(await this.prisma.telegramAccount.findUnique({ where: { userId } }))) throw conflict('Connect Telegram first.', 'telegram_not_connected');
    return this.start({ purpose: 'confirm', userId, confirm });
  }

  private async start(trip: DistributiveOmit<Trip, 'verifier'>) {
    if (!telegramEnabled()) throw serviceUnavailable('Telegram is not enabled on this server.', 'telegram_unavailable');
    const state = secret();
    const pkce = newPkce();
    await this.redis.client.set(tripKey(state), JSON.stringify({ ...trip, verifier: pkce.verifier }), 'EX', TRIP_SEC);
    return { state, url: this.telegram.gateway.authorizeUrl({ state, codeChallenge: pkce.challenge, redirectUri: callbackUrl() }) };
  }

  /* --------------------------------------------------------- coming back */

  /** The browser is back from Telegram. Never throws: whatever happened, the person ends on a page that explains it. */
  async finish(query: { code?: string; state?: string }, browserState: string | undefined, meta: SessionMeta, refreshToken: string | undefined): Promise<TripResult> {
    let trip: Trip | null = null;
    try {
      // Only the browser that set off holds the cookie, and each trip counts once.
      if (!query.state || query.state !== browserState) throw new Problem('expired');
      const kept = await this.redis.client.getdel(tripKey(query.state));
      if (!kept) throw new Problem('expired');
      trip = JSON.parse(kept) as Trip;
      if (!query.code) throw new Problem('cancelled');
      if (meta.ip && (await hitLimit(this.redis, `telegram-back:${meta.ip}`, 600, 3600))) throw new Problem('busy');
      const person = await this.telegram.gateway.identify({ code: query.code, codeVerifier: trip.verifier, redirectUri: callbackUrl() });
      const result = trip.purpose === 'login' ? await this.login(person, trip.next, meta, refreshToken) : trip.purpose === 'connect' ? await this.connected(person, trip.userId, meta, refreshToken) : await this.confirmed(person, trip, refreshToken);
      metrics.inc('telegram_sign_ins_total', { result: result.newcomer ? 'new' : trip.purpose });
      return result;
    } catch (err) {
      const reason = err instanceof Problem ? err.reason : 'failed';
      metrics.inc('telegram_sign_ins_total', { result: reason });
      if (reason === 'failed') logger.error({ err }, 'telegram sign-in failed');
      if (trip?.purpose === 'confirm' && trip.confirm === 'second-step') return { to: back('/admin', { telegram: reason }) };
      if (trip && trip.purpose !== 'login') return { to: back('/settings', { telegram: reason }, trip.purpose === 'connect' ? '#telegram' : trip.confirm === 'email' ? '#email' : '#danger') };
      // Pressing Back after signing in lands here again.
      if (reason === 'expired' && (await this.guests.signedIn(refreshToken))) return { to: '/home' };
      return { to: back('/login', { telegram: reason, ...(trip?.next ? { next: trip.next } : {}) }) };
    }
  }

  private async login(person: TelegramPerson, next: string | null, meta: SessionMeta, refreshToken: string | undefined): Promise<TripResult> {
    const account = await this.prisma.telegramAccount.findUnique({ where: { telegramId: person.id }, include: { user: true } });
    if (!account) {
      const token = secret();
      await this.redis.client.set(newcomerKey(token), JSON.stringify({ person, next } satisfies Newcomer), 'EX', NEWCOMER_SEC);
      return { to: '/signup/telegram', newcomer: token };
    }
    if (account.user.suspendedAt) throw new Problem('suspended');
    const { user } = account;
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: user.id }, data: { lastSeenAt: new Date() } }),
      // Names change; Settings shows the current one.
      this.prisma.telegramAccount.update({ where: { userId: user.id }, data: { name: person.name, username: person.username } }),
    ]);
    await this.audit.log({ actorId: user.id, action: 'auth.login', targetType: 'user', targetId: user.id, ip: meta.ip, metadata: { via: 'telegram' } });
    await this.bringVideo(refreshToken, user.id);
    return { to: user.onboardedAt ? (next ?? '/home') : `/onboarding${next ? `?next=${encodeURIComponent(next)}` : ''}`, tokens: await this.auth.issue(user.id, user.role, meta) };
  }

  private async connected(person: TelegramPerson, userId: string, meta: SessionMeta, refreshToken: string | undefined): Promise<TripResult> {
    await this.stillSignedIn(userId, refreshToken);
    await this.connect(userId, person, meta).catch((err) => {
      throw err instanceof AppError && err.code === 'telegram_taken' ? new Problem('taken') : err;
    });
    return { to: back('/settings', { telegram: 'connected' }, '#telegram') };
  }

  private async confirmed(person: TelegramPerson, trip: Extract<Trip, { purpose: 'confirm' }>, refreshToken: string | undefined): Promise<TripResult> {
    const familyId = await this.stillSignedIn(trip.userId, refreshToken);
    const account = await this.prisma.telegramAccount.findUnique({ where: { userId: trip.userId } });
    if (account?.telegramId !== person.id) throw new Problem('other');
    await this.reauth.confirmed(trip.userId, familyId);
    if (trip.confirm === 'second-step') return { to: back('/admin', { confirmed: trip.confirm }) };
    return { to: back('/settings', { confirmed: trip.confirm }, trip.confirm === 'email' ? '#email' : '#danger') };
  }

  /** The session of the person who set off; its family lasts as long as they stay signed in here. */
  private async stillSignedIn(userId: string, refreshToken: string | undefined): Promise<string> {
    const s = refreshToken ? await this.prisma.session.findUnique({ where: { refreshTokenHash: hashRefreshToken(refreshToken) }, include: { user: { select: { suspendedAt: true, deletedAt: true } } } }) : null;
    if (!s || s.userId !== userId || s.revokedAt || s.expiresAt < new Date() || s.user.suspendedAt || s.user.deletedAt) throw new Problem('expired');
    return s.familyId;
  }

  /* ------------------------------------------------------------ newcomers */

  /** Who is about to sign up, for the page where they choose their name. */
  async newcomer(token: string | undefined): Promise<TelegramNewcomerDto> {
    const { person, next } = await this.arrived(token);
    const displayName = (person.firstName ?? person.name ?? '').slice(0, 40);
    return { displayName, username: await this.freeUsername(displayName), next };
  }

  /** Makes the account. Their video, if they made one first, is in it. */
  async signUp(token: string | undefined, input: { displayName: string; username: string; messages: boolean }, meta: SessionMeta, refreshToken: string | undefined): Promise<IssuedTokens & { next: string | null }> {
    const { person, next } = await this.arrived(token);
    // More than for email: Telegram has checked a phone number for each, and mobile networks share addresses.
    if (meta.ip && (await hitLimit(this.redis, `telegram-register:${meta.ip}`, 100, 3600))) throw tooManyRequests(3600);
    await this.auth.assertNames(input);
    let user;
    try {
      user = await this.prisma.$transaction(async (tx) => {
        const u = await this.auth.createAccount(tx, { email: null, username: input.username, displayName: input.displayName, passwordHash: null }, meta);
        await tx.telegramAccount.create({ data: { userId: u.id, telegramId: person.id, name: person.name, username: person.username, messages: input.messages } });
        await this.audit.log({ actorId: u.id, action: 'auth.register', targetType: 'user', targetId: u.id, ip: meta.ip, metadata: { via: 'telegram' } }, tx);
        return u;
      });
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
      if (JSON.stringify(err.meta ?? {}).includes('telegramId')) throw conflict('That Telegram account already has a SceneAi account. Continue with Telegram again to sign in.', 'telegram_taken');
      throw conflict('That username is already taken.', 'username_taken');
    }
    await this.redis.client.del(newcomerKey(token!));
    await this.bringVideo(refreshToken, user.id);
    // Also finds out whether Telegram lets us write to them. Not worth waiting for.
    if (input.messages) void this.telegram.hello(user.id).catch((err) => logger.warn({ err }, 'telegram hello failed'));
    return { ...(await this.auth.issue(user.id, user.role, meta)), next };
  }

  /** They have an account already, and have just signed in to it with their password: Telegram becomes another way in. */
  async connectNewcomer(token: string | undefined, userId: string, meta: SessionMeta): Promise<boolean> {
    try {
      const { person } = await this.arrived(token);
      await this.connect(userId, person, meta);
      await this.redis.client.del(newcomerKey(token!));
      return true;
    } catch (err) {
      // They are signed in either way; Settings can still connect it.
      if (!(err instanceof AppError)) logger.error({ err }, 'could not connect telegram at sign-in');
      return false;
    }
  }

  private async arrived(token: string | undefined): Promise<Newcomer> {
    const kept = token ? await this.redis.client.get(newcomerKey(token)) : null;
    if (!kept) throw new AppError(410, 'telegram_expired', 'That took a little too long. Continue with Telegram again.');
    return JSON.parse(kept) as Newcomer;
  }

  /* ------------------------------------------------- the connection itself */

  private async connect(userId: string, person: TelegramPerson, meta: SessionMeta) {
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.telegramAccount.create({ data: { userId, telegramId: person.id, name: person.name, username: person.username } });
        await this.audit.log({ actorId: userId, action: 'auth.telegram_connected', targetType: 'user', targetId: userId, ip: meta.ip }, tx);
      });
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
      if (JSON.stringify(err.meta ?? {}).includes('telegramId')) throw conflict('That Telegram account is already connected to another SceneAi account.', 'telegram_taken');
      throw conflict('Telegram is already connected to your account.', 'telegram_already_connected');
    }
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { preference: { select: { language: true } } } });
    const lang = appLanguage(user.preference?.language ?? 'en');
    if (user.email) {
      const mail = AUTH_EMAILS.telegramConnected(lang, person.name);
      await this.mailer.send(transactional({ to: user.email, subject: mail.subject, name: user.displayName, lines: mail.lines, lang, action: { label: mail.action!, url: `${env.APP_URL}/settings` } })).catch((err) => logger.error({ err }, 'telegram connected notice failed'));
    }
    void this.telegram.hello(userId).catch((err) => logger.warn({ err }, 'telegram hello failed'));
  }

  /** Never the only way in: whoever has no confirmed email couldn't sign in again. */
  async disconnect(userId: string, meta: SessionMeta) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.email || !user.emailVerifiedAt) throw conflict('Add your email address first, so you can still sign in.', 'telegram_only_way_in');
    const { count } = await this.prisma.telegramAccount.deleteMany({ where: { userId } });
    if (count) await this.audit.log({ actorId: userId, action: 'auth.telegram_disconnected', targetType: 'user', targetId: userId, ip: meta.ip });
    return { ok: true as const };
  }

  private async bringVideo(refreshToken: string | undefined, userId: string) {
    const guestId = await this.guests.of(refreshToken);
    if (guestId) await this.guests.claim(guestId, userId);
  }

  /** A username nobody has, from their name when it is in Latin letters. Never their Telegram one: that would lead strangers to them. */
  private async freeUsername(displayName: string): Promise<string> {
    const word = displayName.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14);
    for (let i = 0; i < 5; i++) {
      const username = `${word.length >= 3 ? word : 'fan'}_${randomInt(1000, i < 3 ? 10_000 : 10_000_000)}`;
      if (!(await this.prisma.user.findUnique({ where: { username }, select: { id: true } }))) return username;
    }
    return `fan_${randomBytes(6).toString('hex')}`;
  }
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
