import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/** The codes of authenticator apps (RFC 6238): SHA-1, six digits, a new one every 30 seconds. Every app knows these settings. */
export const PERIOD_SEC = 30;
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export const newTotpKey = () => randomBytes(20);

/** The key as the app takes it, in the QR code or typed by hand. */
export function base32(bytes: Buffer): string {
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  return (bits.match(/.{1,5}/g) ?? []).map((five) => BASE32[parseInt(five.padEnd(5, '0'), 2)]).join('');
}

export const periodAt = (ms: number) => Math.floor(ms / 1000 / PERIOD_SEC);

export function codeFor(key: Buffer, period: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(period));
  const mac = createHmac('sha1', key).update(counter).digest();
  const at = mac[mac.length - 1]! & 0xf;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** The period a code belongs to: now, or one either side for a slow hand or a clock slightly off. Null when it is wrong. */
export function periodOf(key: Buffer, code: string, now = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const given = Buffer.from(code);
  let found: number | null = null;
  for (const p of [-1, 0, 1].map((d) => periodAt(now) + d)) if (timingSafeEqual(given, Buffer.from(codeFor(key, p)))) found = p;
  return found;
}

/** What the QR code says. */
export function otpauthUri(key: Buffer, username: string): string {
  return `otpauth://totp/${encodeURIComponent(`SceneAi:${username}`)}?${new URLSearchParams({ secret: base32(key), issuer: 'SceneAi', algorithm: 'SHA1', digits: '6', period: String(PERIOD_SEC) })}`;
}
