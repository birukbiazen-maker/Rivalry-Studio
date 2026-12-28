import { createHash, randomBytes } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { Redis } from 'ioredis';
import { env } from '../../config/env';

/** Who Telegram says someone is. */
export interface TelegramPerson {
  /** Telegram's number for them, as text: it can be larger than a safe integer in other languages, and is never calculated with. */
  id: string;
  firstName: string | null;
  name: string | null;
  username: string | null;
}

export interface TelegramMessage {
  title: string;
  body: string;
  button?: { text: string; url: string };
  /** Show this link's picture large under the text. Without it, links stay plain. */
  preview?: string;
}

/** Why a message did not arrive. */
export class TelegramSendError extends Error {
  constructor(
    /** refused: this person doesn't get messages from the bot. busy: too many at once. invalid: the message itself is wrong. unavailable: try later. */
    readonly kind: 'refused' | 'busy' | 'invalid' | 'unavailable',
    message: string,
    readonly retryAfterSec = 0,
  ) {
    super(message);
  }
}

/** What SceneAi needs from Telegram: who is signing in, and a way to write to them. */
export interface TelegramGateway {
  /** Where the browser goes to sign in. */
  authorizeUrl(req: { state: string; codeChallenge: string; redirectUri: string }): string;
  /** Turns the code Telegram sent back into a person. Throws unless Telegram itself vouches for it. */
  identify(req: { code: string; codeVerifier: string; redirectUri: string }): Promise<TelegramPerson>;
  send(telegramId: string, message: TelegramMessage): Promise<void>;
  /** The bot's own page, where someone can allow its messages again. */
  botUrl(): Promise<string>;
}

export const telegramEnabled = () => env.TELEGRAM_PROVIDER !== 'none';

export function newPkce() {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

/** Sign in, name and permission to write. Not the phone number: SceneAi has no use for it. */
const SCOPE = 'openid profile telegram:bot_access';
const TIMEOUT_MS = 10_000;

const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const escapeHtml = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** Telegram's rules for a message: 4096 characters, of which ours never come close. */
export function messageBody(telegramId: string, m: TelegramMessage) {
  return {
    chat_id: telegramId,
    text: [`<b>${escapeHtml(m.title.slice(0, 200))}</b>`, ...(m.body ? [escapeHtml(m.body.slice(0, 1000))] : [])].join('\n'),
    parse_mode: 'HTML',
    link_preview_options: m.preview ? { url: m.preview, prefer_large_media: true } : { is_disabled: true },
    ...(m.button ? { reply_markup: { inline_keyboard: [[m.button]] } } : {}),
  };
}

/** Telegram itself: OpenID Connect for signing in, the Bot API for messages. https://core.telegram.org/bots/telegram-login */
export class RealTelegram implements TelegramGateway {
  private keys: { from: string; set: ReturnType<typeof createRemoteJWKSet> } | null = null;
  private bot: { url: string; at: number } | null = null;

  private get issuer() {
    return env.TELEGRAM_OAUTH_URL.replace(/\/+$/, '');
  }

  authorizeUrl({ state, codeChallenge, redirectUri }: { state: string; codeChallenge: string; redirectUri: string }) {
    const url = new URL(`${this.issuer}/auth`);
    url.search = new URLSearchParams({
      client_id: env.TELEGRAM_CLIENT_ID!,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: SCOPE,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    }).toString();
    return url.toString();
  }

  async identify({ code, codeVerifier, redirectUri }: { code: string; codeVerifier: string; redirectUri: string }): Promise<TelegramPerson> {
    const res = await fetch(`${this.issuer}/token`, {
      method: 'POST',
      headers: { Authorization: `Basic ${Buffer.from(`${env.TELEGRAM_CLIENT_ID}:${env.TELEGRAM_CLIENT_SECRET}`).toString('base64')}` },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: env.TELEGRAM_CLIENT_ID!, code_verifier: codeVerifier }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = (await res.json().catch(() => ({}))) as { id_token?: unknown; error?: unknown };
    if (!res.ok || typeof body.id_token !== 'string') throw new Error(`telegram sign-in answered ${res.status} ${text(body.error, 60) ?? ''}`.trim());
    // Only what Telegram signed, for this site, just now. Its keys change now and then; jose fetches new ones when needed.
    if (this.keys?.from !== this.issuer) this.keys = { from: this.issuer, set: createRemoteJWKSet(new URL(`${this.issuer}/.well-known/jwks.json`), { timeoutDuration: TIMEOUT_MS }) };
    const { payload } = await jwtVerify(body.id_token, this.keys.set, {
      issuer: this.issuer,
      audience: env.TELEGRAM_CLIENT_ID!,
      algorithms: ['RS256', 'ES256'],
      requiredClaims: ['sub', 'iat', 'exp'],
      maxTokenAge: '10m',
      clockTolerance: 60,
    });
    const id = typeof payload.id === 'number' && Number.isSafeInteger(payload.id) ? String(payload.id) : typeof payload.id === 'string' ? payload.id : '';
    if (!/^[1-9]\d{0,19}$/.test(id)) throw new Error('telegram sign-in answered without a user id');
    return { id, firstName: text(payload.given_name, 64), name: text(payload.name, 128), username: text(payload.preferred_username, 64) };
  }

  /** One call to the Bot API. The address holds the bot's key, so it never appears in an error. */
  private async call<T>(method: string, body: object): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${env.TELEGRAM_API_URL.replace(/\/+$/, '')}/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      throw new TelegramSendError('unavailable', err instanceof Error && err.name === 'TimeoutError' ? 'telegram did not answer in time' : 'telegram could not be reached');
    }
    const answer = (await res.json().catch(() => null)) as { ok?: boolean; result?: T; description?: string; parameters?: { retry_after?: number } } | null;
    if (answer?.ok) return answer.result as T;
    const why = `telegram answered ${res.status}: ${String(answer?.description ?? '').slice(0, 200)}`;
    if (res.status === 429) throw new TelegramSendError('busy', why, Math.min(3600, Math.max(1, Number(answer?.parameters?.retry_after) || 1)));
    // Blocked the bot, never allowed it, left Telegram, or a chat it doesn't know: this person gets nothing from us.
    if (res.status === 403 || (res.status === 400 && /chat not found|user not found|PEER_ID_INVALID/i.test(answer?.description ?? ''))) throw new TelegramSendError('refused', why);
    if (res.status === 400) throw new TelegramSendError('invalid', why);
    throw new TelegramSendError('unavailable', why);
  }

  async send(telegramId: string, message: TelegramMessage) {
    await this.call('sendMessage', messageBody(telegramId, message));
  }

  async botUrl() {
    if (!this.bot || Date.now() - this.bot.at > 6 * 3600_000) {
      const { username } = await this.call<{ username: string }>('getMe', {});
      this.bot = { url: `https://t.me/${encodeURIComponent(username)}`, at: Date.now() };
    }
    return this.bot.url;
  }
}

const DEV = 'dev-telegram';
export const devTelegram = {
  code: (code: string) => `${DEV}:code:${code}`,
  messages: (id: string) => `${DEV}:messages:${id}`,
  refuses: (id: string) => `${DEV}:refuses:${id}`,
};

/**
 * A stand-in for a computer without a bot (Telegram only signs people in on a public
 * https address). Its "sign in" page is ours (DevTelegramController), and messages are kept
 * to look at instead of sent. Never in production.
 */
export class DevTelegram implements TelegramGateway {
  constructor(private readonly redis: Redis) {}

  authorizeUrl({ state, codeChallenge, redirectUri }: { state: string; codeChallenge: string; redirectUri: string }) {
    return `${env.APP_URL}/api/dev-telegram/auth?${new URLSearchParams({ state, code_challenge: codeChallenge, redirect_uri: redirectUri })}`;
  }

  async identify({ code, codeVerifier, redirectUri }: { code: string; codeVerifier: string; redirectUri: string }): Promise<TelegramPerson> {
    const found = await this.redis.getdel(devTelegram.code(code));
    const entry = found ? (JSON.parse(found) as { person: TelegramPerson; challenge: string; redirectUri: string }) : null;
    if (!entry || entry.redirectUri !== redirectUri || entry.challenge !== createHash('sha256').update(codeVerifier).digest('base64url')) throw new Error('unknown code');
    return entry.person;
  }

  async send(telegramId: string, message: TelegramMessage) {
    if (await this.redis.exists(devTelegram.refuses(telegramId))) throw new TelegramSendError('refused', 'telegram answered 403: Forbidden: bot was blocked by the user');
    const key = devTelegram.messages(telegramId);
    await this.redis.multi().rpush(key, JSON.stringify(messageBody(telegramId, message))).ltrim(key, -50, -1).expire(key, 86_400).exec();
  }

  async botUrl() {
    return `${env.APP_URL}/api/dev-telegram/bot`;
  }
}
