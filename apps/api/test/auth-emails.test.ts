import type { INestApplication } from '@nestjs/common';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { AUTH_EMAILS, requestLanguage } from '../src/modules/mail/auth-emails';
import { Mailer } from '../src/modules/mail/mailer';
import { agent, bootApp, fan, PASSWORD, shutdown } from './helpers';

let app: INestApplication;
let prisma: PrismaService;

beforeAll(async () => ({ app, prisma } = await bootApp()));
afterAll(async () => shutdown(app));
afterEach(() => vi.restoreAllMocks());

const ETHIOPIC = /[\u1200-\u137F]/;
const uniq = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
const signUp = (lang: { cookie?: string; accept?: string }, email: string, username: string) => {
  const r = agent(app).post('/api/auth/register', { email, username, displayName: 'Abebe', password: PASSWORD, acceptTerms: true });
  if (lang.cookie) r.set('Cookie', `rv_lang=${lang.cookie}`);
  if (lang.accept) r.set('Accept-Language', lang.accept);
  return r;
};
/** Sets a fan's profile language directly. */
const setLanguage = (userId: string, language: 'en' | 'am') => prisma.userPreference.update({ where: { userId }, data: { language } });

describe('account emails in the recipient’s language', () => {
  it('sign-up in Amharic: Amharic confirmation email and Amharic profile', async () => {
    const send = vi.spyOn(app.get(Mailer), 'send');
    const n = uniq();
    await signUp({ cookie: 'am' }, `am${n}@example.test`, `am_${n}`).expect(202);
    const mail = send.mock.calls[0]![0];
    expect(mail.subject).toBe(AUTH_EMAILS.verify('am').subject);
    expect(mail.text).toContain('ሰላም Abebe፣');
    expect(mail.text).toContain('ኢሜይሌን አረጋግጥ');
    expect(mail.html).toContain('lang="am"');
    const user = await prisma.user.findUniqueOrThrow({ where: { email: `am${n}@example.test` }, include: { preference: true } });
    expect(user.preference?.language).toBe('am');
  });

  it('follows the browser language without a choice, and the choice over the browser', async () => {
    const send = vi.spyOn(app.get(Mailer), 'send');
    const n = uniq();
    await signUp({ accept: 'am-ET,am;q=0.9,en;q=0.5' }, `br${n}@example.test`, `br_${n}`).expect(202);
    await signUp({ cookie: 'en', accept: 'am-ET' }, `ch${n}@example.test`, `ch_${n}`).expect(202);
    expect(send.mock.calls[0]![0].subject).toMatch(ETHIOPIC);
    expect(send.mock.calls[1]![0].subject).toBe('Confirm your email for SceneAi');
  });

  it('a sign-up with a registered email tells the owner in the owner’s language, not the requester’s', async () => {
    const owner = await fan(app, prisma);
    await setLanguage(owner.id, 'am');
    const { email } = await prisma.user.findUniqueOrThrow({ where: { id: owner.id } });
    const send = vi.spyOn(app.get(Mailer), 'send');
    await signUp({ cookie: 'en' }, email, `other_${uniq()}`).expect(202);
    const mail = send.mock.calls[0]![0];
    expect(mail.to).toBe(email);
    expect(mail.subject).toBe(AUTH_EMAILS.alreadyRegistered('am', owner.username).subject);
    expect(mail.text).toContain(`@${owner.username}`);
  });

  it('password reset uses the profile language', async () => {
    const f = await fan(app, prisma);
    await setLanguage(f.id, 'am');
    const { email } = await prisma.user.findUniqueOrThrow({ where: { id: f.id } });
    const send = vi.spyOn(app.get(Mailer), 'send');
    await agent(app).post('/api/auth/forgot', { email }).expect(200);
    const mail = send.mock.calls[0]![0];
    expect(mail.subject).toBe('የSceneAi የይለፍ ቃልዎን ይቀይሩ');
    expect(mail.text).toMatch(/reset-password\?token=/);
  });

  it('email change: the requester’s mails in their language, a taken address’s owner in theirs', async () => {
    const f = await fan(app, prisma);
    await setLanguage(f.id, 'am');
    const other = await fan(app, prisma); // English profile
    const taken = (await prisma.user.findUniqueOrThrow({ where: { id: other.id } })).email;
    const send = vi.spyOn(app.get(Mailer), 'send');
    await f.a.post('/api/auth/email-change', { newEmail: taken, password: PASSWORD }).expect(202);
    const toOld = send.mock.calls.find((c) => c[0].to !== taken)![0];
    const toTaken = send.mock.calls.find((c) => c[0].to === taken)![0];
    expect(toOld.subject).toBe('የSceneAi ኢሜይልዎ ሊቀየር ነው');
    expect(toOld.text).toContain('ይህን ለውጥ ሰርዝ');
    expect(toTaken.subject).toBe('This email already has a SceneAi account');
    expect(toTaken.text.startsWith('Hi,')).toBe(true);

    send.mockClear();
    const fresh = `new${uniq()}@example.test`;
    await f.a.post('/api/auth/email-change', { newEmail: fresh, password: PASSWORD }).expect(202);
    const confirm = send.mock.calls.find((c) => c[0].to === fresh)![0];
    expect(confirm.subject).toBe('አዲሱን የSceneAi ኢሜይልዎን ያረጋግጡ');
    const token = /email-change\/confirm\?token=([A-Za-z0-9_-]+)/.exec(confirm.text)![1]!;
    send.mockClear();
    await agent(app).post('/api/auth/email-change/confirm', { token }).expect(200);
    expect(send.mock.calls[0]![0].subject).toBe('የSceneAi ኢሜይልዎ ተቀይሯል');
  });

  it('every account email exists in both languages, Amharic in Ethiopic script', () => {
    for (const [key, make] of Object.entries(AUTH_EMAILS)) {
      const en = (make as (l: 'en' | 'am', x: string) => { subject: string; lines: string[]; action?: string })('en', 'abebe');
      const am = (make as (l: 'en' | 'am', x: string) => { subject: string; lines: string[]; action?: string })('am', 'abebe');
      expect(am.lines.length, key).toBe(en.lines.length);
      expect(!!am.action, key).toBe(!!en.action);
      for (const t of [am.subject, ...am.lines, ...(am.action ? [am.action] : [])]) expect(t, key).toMatch(ETHIOPIC);
    }
    expect(requestLanguage('am', 'en-US')).toBe('am');
    expect(requestLanguage(undefined, 'am-ET,en;q=0.5')).toBe('am');
    expect(requestLanguage('xx', 'fr')).toBe('en');
  });
});
