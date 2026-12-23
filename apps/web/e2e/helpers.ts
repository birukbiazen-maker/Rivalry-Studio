import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

export const DEMO_PASSWORD = 'SceneAi-demo-2026';

/**
 * Pick the interface language, as the switch does. Without a choice the app follows the
 * browser and then the profile language, and several demo fans have Amharic profiles.
 */
export async function chooseLanguage(page: Page, locale: 'en' | 'am') {
  await page.context().addCookies([{ name: 'rv_lang', value: locale, url: process.env.E2E_BASE_URL ?? 'http://localhost:3000' }]);
}

export async function signIn(page: Page, email: string, password = DEMO_PASSWORD, locale: 'en' | 'am' = 'en') {
  await chooseLanguage(page, locale);
  await page.goto('/login');
  const am = locale === 'am';
  await page.getByLabel(am ? 'ኢሜይል' : 'Email').fill(email);
  await page.getByLabel(am ? 'የይለፍ ቃል' : 'Password').fill(password);
  await page.getByRole('button', { name: am ? 'ግባ' : 'Sign in' }).click();
  await expect(page).toHaveURL(/\/home/);
}

export function uniq(prefix: string) {
  return `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
}

/**
 * Finds the newest link sent to `to` by the API's development mailer
 * (MAIL_PROVIDER=log writes each message to the API log). E2E_API_LOG must
 * point at that log file: sign-up can't finish without the emailed link.
 */
export async function lastMailLink(to: string, contains: string, since = 0): Promise<string> {
  const file = process.env.E2E_API_LOG;
  if (!file) throw new Error('Set E2E_API_LOG to the API log file (the API must run with MAIL_PROVIDER=log and output redirected to it).');
  const { readFile } = await import('node:fs/promises');
  for (let i = 0; i < 20; i++) {
    // `since` is a byte offset (Amharic text is multi-byte), so slice the bytes, not the string.
    const lines = (await readFile(file)).subarray(since).toString('utf8').split('\n').reverse();
    for (const line of lines) {
      if (!line.includes('DEV MAIL') || !line.includes(to)) continue;
      let text = '';
      try {
        text = (JSON.parse(line) as { text?: string }).text ?? '';
      } catch {
        continue; // a line still being written
      }
      const url = text.split(/\s+/).find((w) => w.includes(contains));
      if (url) return url;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no email to ${to} containing ${contains} in ${file}`);
}

/**
 * Registers a brand-new fan through the API and confirms the email with the
 * emailed link, which leaves the page signed in (not yet onboarded).
 */
export async function verifiedFan(page: Page) {
  await chooseLanguage(page, 'en');
  const name = uniq('fan');
  const email = `${name}@example.test`;
  const reg = await page.request.post('/api/auth/register', { headers: { 'X-Requested-With': 'sceneai' }, data: { email, username: name, displayName: 'Fresh Fan', password: 'Derby-day-2026', acceptTerms: true } });
  expect(reg.status(), await reg.text()).toBe(202);
  const link = await lastMailLink(email, '/verify-email?token=');
  const token = new URL(link).searchParams.get('token');
  const ok = await page.request.post('/api/auth/verify-email', { headers: { 'X-Requested-With': 'sceneai' }, data: { token } });
  expect(ok.status(), await ok.text()).toBe(200);
  return { username: name, email };
}

/**
 * Registers, confirms and onboards a brand-new fan, leaving the page signed
 * in. Journeys that save or publish use this so they never depend on what
 * earlier runs left behind (plan limits, daily quotas).
 */
export async function freshFan(page: Page, opts: { club?: string; rival?: string; language?: 'en' | 'am' } = {}) {
  const fan = await verifiedFan(page);
  const clubs = (await (await page.request.get('/api/football/clubs')).json()) as { id: string; slug: string }[];
  const id = (slug: string) => clubs.find((c) => c.slug === slug)!.id;
  const onboard = await page.request.post('/api/me/onboarding', {
    headers: { 'X-Requested-With': 'sceneai' },
    data: { favoriteClubId: id(opts.club ?? 'saint-george'), rivalClubIds: [id(opts.rival ?? 'ethiopian-coffee')], language: opts.language ?? 'am', country: 'ET', humorStyles: ['funny'], contentPreferences: ['memes'] },
  });
  expect(onboard.status(), await onboard.text()).toBe(201);
  return fan;
}

/** Current size of the API log; pass it to lastMailLink to ignore mail sent earlier. */
export async function mailMark(): Promise<number> {
  const { stat } = await import('node:fs/promises');
  return (await stat(process.env.E2E_API_LOG!)).size;
}

/** Fails with the rule, count and first elements of every WCAG 2.1 A/AA violation. */
export async function audit(page: Page, name: string) {
  await page.waitForLoadState('networkidle');
  // Measure settled colours: mid-fade elements would read as low contrast.
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity),
  );
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const summary = violations.map((v) => `${v.id} ×${v.nodes.length}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
  expect(summary, `accessibility violations on ${name}`).toEqual([]);
}
