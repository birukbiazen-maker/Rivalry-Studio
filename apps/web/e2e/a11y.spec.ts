import AxeBuilder from '@axe-core/playwright';
import { devices, expect, type Page, test } from '@playwright/test';
import { freshFan, lastMailLink, signIn, uniq } from './helpers';

/** Fails with the rule, count and first elements of every WCAG 2.1 A/AA violation. */
async function audit(page: Page, name: string) {
  await page.waitForLoadState('networkidle');
  // Measure settled colours: mid-fade elements would read as low contrast.
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity),
  );
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const summary = violations.map((v) => `${v.id} ×${v.nodes.length}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
  expect(summary, `accessibility violations on ${name}`).toEqual([]);
}

const api = (page: Page, path: string) => page.evaluate(async (p) => (await fetch(p)).json(), path);
/** First item of a list endpoint (plain array or `{ items }`). */
const first = async <T>(page: Page, path: string) => {
  const body = (await api(page, path)) as T[] | { items?: T[] };
  return (Array.isArray(body) ? body : (body.items ?? []))[0];
};

test.describe('accessibility (axe, WCAG 2.1 AA)', () => {
  test('public pages', async ({ page }) => {
    for (const path of ['/', '/login', '/signup', '/forgot-password', `/reset-password?token=${'x'.repeat(43)}`, `/verify-email?token=${'x'.repeat(43)}`, '/terms', '/privacy', '/community-rules']) {
      await page.goto(path);
      await audit(page, path);
    }
  });

  test('signed-in screens and dialogs', async ({ page }) => {
    await signIn(page, 'admin@rivalry.local');
    const me = (await api(page, '/api/me')) as { username: string };
    const battle = (await first<{ slug: string }>(page, '/api/challenges?phase=active'))?.slug;
    const community = (await first<{ slug: string }>(page, '/api/communities'))?.slug;
    const video = (await first<{ id: string }>(page, '/api/studio/projects?kind=VIDEO'))?.id;
    // Prefer a post with a comment thread so nested comment markup is audited too.
    const feed = ((await api(page, '/api/feed?tab=latest')) as { items: { id: string; commentCount: number }[] }).items;
    const post = (feed.find((p) => p.commentCount > 0) ?? feed[0])?.id;
    const paths = ['/home', '/explore', '/studio', '/studio/meme', '/studio/video/new', '/creations', '/battles', '/communities', `/u/${me.username}`, '/notifications', '/settings', '/billing', '/admin'];
    if (battle) paths.push(`/battles/${battle}`);
    if (community) paths.push(`/c/${community}`);
    if (video) paths.push(`/studio/video/${video}`);
    if (post) paths.push(`/p/${post}`);
    for (const path of paths) {
      await page.goto(path);
      await expect(page.locator('main')).toBeVisible();
      await audit(page, path);
    }

    await page.goto('/home');
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await audit(page, 'create sheet');
    await page.keyboard.press('Escape');

    // Generate as a brand-new fan: the demo admin's daily AI quota runs out over repeated local runs.
    await page.context().clearCookies();
    await freshFan(page);
    await page.goto('/studio');
    await page.getByRole('button', { name: 'Generate ideas' }).first().click();
    await expect(page.getByRole('button', { name: 'Customise' }).first()).toBeVisible();
    await audit(page, 'studio with ideas');
  });

  test('report dialog', async ({ page }) => {
    await signIn(page, 'yonas@rivalry.local');
    const feed = (await api(page, '/api/feed?tab=latest')) as { items: { id: string; isMine: boolean }[] };
    const theirs = feed.items.find((p) => !p.isMine);
    expect(theirs, 'a post by someone else in the feed').toBeTruthy();
    await page.goto(`/p/${theirs!.id}`);
    await page.getByRole('button', { name: 'Post options' }).first().click();
    await page.getByRole('menuitem', { name: 'Report' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await audit(page, 'report dialog');
  });

  test('sign-up flow: check inbox, unconfirmed sign-in, confirmed, onboarding', async ({ page }) => {
    const name = uniq('a11y');
    const email = `${name}@example.test`;
    await page.goto('/signup');
    await page.getByLabel('Display name').fill('Access Check');
    await page.getByLabel('Username').fill(name);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('Derby-day-2026');
    await page.getByText('I’ll keep it to football banter').click();
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('heading', { name: 'Check your inbox.' })).toBeVisible();
    await audit(page, 'check inbox');

    await page.goto('/login');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('Derby-day-2026');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Confirm your email to sign in.')).toBeVisible();
    await audit(page, 'sign-in before confirming');

    const link = await lastMailLink(email, '/verify-email?token=');
    await page.goto(link.slice(link.indexOf('/verify-email')));
    await expect(page.getByText('Your email is confirmed.')).toBeVisible();
    await audit(page, 'email confirmed');

    await page.goto('/onboarding');
    await expect(page.getByRole('button', { name: 'Continue' })).toBeVisible();
    await audit(page, '/onboarding');
  });

  test('email change: pending state and link pages', async ({ page }) => {
    await freshFan(page);
    const res = await page.request.post('/api/auth/email-change', { headers: { 'X-Requested-With': 'rivalry' }, data: { newEmail: `${uniq('a11y')}@example.test`, password: 'Derby-day-2026' } });
    expect(res.status()).toBe(202);
    await page.goto('/settings#email');
    await expect(page.getByText(/Waiting for .* to confirm/)).toBeVisible();
    await audit(page, 'settings with a pending email change');
    for (const path of [`/email-change/confirm?token=${'x'.repeat(43)}`, `/email-change/cancel?token=${'x'.repeat(43)}`]) {
      await page.goto(path);
      await expect(page.getByRole('alert').filter({ hasText: /link/i })).toBeVisible();
      await audit(page, path);
    }
  });

  test('mobile screens', async ({ browser }) => {
    const ctx = await browser.newContext({ ...devices['Pixel 7'] });
    const page = await ctx.newPage();
    await signIn(page, 'admin@rivalry.local');
    for (const path of ['/home', '/studio', '/studio/meme', '/battles', '/billing', '/settings']) {
      await page.goto(path);
      await audit(page, `mobile ${path}`);
    }
    await ctx.close();
  });
});
