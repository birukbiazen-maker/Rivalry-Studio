import { expect, type Page } from '@playwright/test';

export const DEMO_PASSWORD = 'Rivalry-demo-2026';

export async function signIn(page: Page, email: string, password = DEMO_PASSWORD) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/home/);
}

export function uniq(prefix: string) {
  return `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
}

/**
 * Finds the newest link sent to `to` by the API's development mailer
 * (MAIL_PROVIDER=log writes each message to the API log). Needs E2E_API_LOG
 * to point at that log file; returns null when it isn't set.
 */
export async function lastMailLink(to: string, contains: string): Promise<string | null> {
  const file = process.env.E2E_API_LOG;
  if (!file) return null;
  const { readFile } = await import('node:fs/promises');
  for (let i = 0; i < 20; i++) {
    const lines = (await readFile(file, 'utf8')).split('\n').reverse();
    for (const line of lines) {
      if (!line.includes('DEV MAIL') || !line.includes(to)) continue;
      const text = (JSON.parse(line) as { text?: string }).text ?? '';
      const url = text.split(/\s+/).find((w) => w.includes(contains));
      if (url) return url;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no email to ${to} containing ${contains} in ${file}`);
}

/**
 * Registers and onboards a brand-new fan through the API and leaves the page
 * signed in. Journeys that save or publish use this so they never depend on
 * what earlier runs left behind (plan limits, daily quotas).
 */
export async function freshFan(page: Page, opts: { club?: string; rival?: string; language?: 'en' | 'am' } = {}) {
  const name = uniq('fan');
  const headers = { 'X-Requested-With': 'rivalry' };
  const reg = await page.request.post('/api/auth/register', { headers, data: { email: `${name}@example.test`, username: name, displayName: 'Fresh Fan', password: 'Derby-day-2026', acceptTerms: true } });
  expect(reg.status(), await reg.text()).toBe(201);
  const clubs = (await (await page.request.get('/api/football/clubs')).json()) as { id: string; slug: string }[];
  const id = (slug: string) => clubs.find((c) => c.slug === slug)!.id;
  const onboard = await page.request.post('/api/me/onboarding', {
    headers,
    data: { favoriteClubId: id(opts.club ?? 'saint-george'), rivalClubIds: [id(opts.rival ?? 'ethiopian-coffee')], language: opts.language ?? 'am', country: 'ET', humorStyles: ['funny'], contentPreferences: ['memes'] },
  });
  expect(onboard.status(), await onboard.text()).toBe(201);
  return { username: name };
}
