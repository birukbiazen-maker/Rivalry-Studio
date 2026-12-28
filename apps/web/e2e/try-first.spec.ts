import { expect, type Page, test } from '@playwright/test';
import { audit, chooseLanguage, freshFan, lastMailLink, uniq } from './helpers';

/** Making a first video without an account; signing up only to download or publish it. */

// A step that can't be done should say so quickly, not wait for the whole test's time.
test.beforeEach(({ page }) => page.setDefaultTimeout(20_000));

const noSideScroll = async (page: Page, width: number) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

async function signUp(page: Page, name: string) {
  await page.getByLabel('Display name').fill('Selam Tadesse');
  await page.getByLabel('Username').fill(name);
  await page.getByLabel('Email').fill(`${name}@example.test`);
  await page.getByLabel('Password').fill('Derby-day-2026');
  await page.getByText('I’ll keep it to football banter').click({ position: { x: 8, y: 8 } });
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your inbox.' })).toBeVisible();
}

async function onboard(page: Page) {
  await page.getByRole('button', { name: /Chelsea/ }).first().click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: /Arsenal/ }).first().click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: /Let’s go|Let's go/ }).click();
}

/** From the first step to the storyboard, as someone nobody knows. */
async function writeScript(page: Page, idea: string) {
  await page.getByLabel('Your idea').fill(idea);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Write my script' }).click();
  await expect(page).toHaveURL(/\/studio\/video\/(?!new)[a-z0-9]{20,}$/, { timeout: 60_000 });
}

test('a visitor makes and watches a video, and signs up only to download or publish it', async ({ page, browser }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 360, height: 800 });
  await chooseLanguage(page, 'en');
  const refreshes: string[] = [];
  page.on('request', (r) => r.url().endsWith('/api/auth/refresh') && refreshes.push(r.url()));

  // From the front page straight into the wizard.
  await page.goto('/');
  await page.getByRole('link', { name: 'Make your first video' }).click();
  await expect(page).toHaveURL(/\/studio\/video\/new$/);
  await expect(page.getByRole('link', { name: 'Sign up free' })).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0); // nowhere else to go yet
  await audit(page, 'wizard without an account');
  await noSideScroll(page, 360);
  await page.getByLabel('Your idea').fill('Our keeper saves a penalty with his hat');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Your free video is up to 15 seconds.')).toBeVisible();

  // Nothing is lost by looking away.
  await page.reload();
  await expect(page.getByText('Your free video is up to 15 seconds.')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Your first video is free' })).toBeVisible();
  await expect(page.getByText(/credits/i)).toHaveCount(0);
  await audit(page, 'review without an account');
  expect(refreshes, 'a visitor has no session to refresh').toEqual([]);
  expect((await page.context().cookies()).filter((c) => /^rv_(at|rt)$/.test(c.name)), 'no session before they ask for a video').toEqual([]);
  await page.getByRole('button', { name: 'Write my script' }).click();
  await expect(page).toHaveURL(/\/studio\/video\/(?!new)[a-z0-9]{20,}$/, { timeout: 60_000 });
  const id = page.url().split('/').pop()!;

  // The editor: what an account adds is said, not shown broken.
  await expect(page.getByText(/Your first video is free\. You have \d+ credits/)).toBeVisible();
  await page.getByRole('tab').nth(1).click();
  await expect(page.getByRole('heading', { name: 'With a free account' })).toBeVisible();
  await audit(page, 'editor without an account');
  await noSideScroll(page, 360);

  // The rest of the app asks them to sign up.
  const elsewhere = await page.context().newPage();
  await elsewhere.goto('/creations');
  await expect(elsewhere).toHaveURL(/\/signup\?next=%2Fcreations/);
  await elsewhere.goto('/studio/video/new');
  await expect(elsewhere.getByRole('heading', { name: 'Your free video is here' })).toBeVisible();
  await expect(elsewhere.getByRole('link', { name: 'Open my video' })).toHaveAttribute('href', `/studio/video/${id}`);
  await elsewhere.close();

  // Made, and watched.
  await page.getByRole('button', { name: /^Render/ }).first().click();
  await expect(page).toHaveURL(/\/render\//);
  const video = page.locator('video');
  await expect(video).toBeVisible({ timeout: 150_000 });
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.duration)).toBeGreaterThan(10);
  await expect(video).toHaveAttribute('controlslist', 'nodownload');
  const done = page.url();
  // Taking it to other platforms comes with the account.
  await expect(page.locator('#post-kit')).toHaveCount(0);
  await audit(page, 'finished video without an account');
  await noSideScroll(page, 360);

  // To take it anywhere, an account.
  await page.getByRole('button', { name: 'Publish', exact: false }).first().click();
  const ask = page.getByRole('dialog');
  await expect(ask).toContainText('Sign up to publish your video');
  await ask.getByRole('button', { name: 'Not now' }).click();
  await page.getByRole('button', { name: /^Download/ }).click();
  await expect(ask).toContainText('Sign up to download your video');
  await audit(page, 'sign-up dialog');
  await noSideScroll(page, 360);
  const blocked = await page.request.get(`/api/studio/projects/${id}/export`);
  expect(blocked.status()).toBe(403);
  await ask.getByRole('link', { name: 'Sign up with email' }).click();
  await expect(page).toHaveURL(/\/signup\?next=/);
  await expect(page.getByText('Your video is saved.')).toBeVisible();
  const name = uniq('try');
  await signUp(page, name);

  // The email opens in another browser, which knows nothing of the video.
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const link = await lastMailLink(`${name}@example.test`, '/verify-email?token=');
  await phone.goto(link.slice(link.indexOf('/verify-email')));
  await phone.getByRole('link', { name: 'Continue' }).click();
  await expect(phone).toHaveURL(/\/onboarding\?next=/);
  await onboard(phone);
  await expect(phone).toHaveURL(new RegExp(`${new URL(done).pathname}$`), { timeout: 20_000 });

  // Now it is theirs: downloaded, and published.
  await expect(phone.locator('video')).toBeVisible();
  const file = await phone.request.get(`/api/studio/projects/${id}/export`);
  expect(file.status()).toBe(200);
  expect(file.headers()['content-type']).toContain('video/mp4');
  expect((await file.body()).length).toBeGreaterThan(100_000);
  await expect(phone.getByRole('link', { name: 'Download MP4' })).toBeVisible();
  // With the account comes taking it to other platforms.
  await expect(phone.locator('#post-kit').getByRole('link', { name: 'Download for YouTube' })).toBeVisible();
  await phone.getByRole('button', { name: /^Publish/ }).click();
  const publish = phone.getByRole('dialog');
  await publish.getByRole('button', { name: /^(Post|Publish)/ }).last().click();
  await expect(publish).toHaveCount(0);
  await phone.getByRole('button', { name: 'View' }).click();
  await expect(phone).toHaveURL(/\/p\//);
  await phone.getByRole('button', { name: /^Play video/ }).click();
  await expect(phone.locator('video').first()).toBeVisible();

  // The first browser is no longer in the video: it isn't theirs there.
  await page.goto(`/studio/video/${id}`);
  await expect(page).toHaveURL(/\/login\?next=/);
  await phone.context().close();
});

test('someone with an account signs in, and the video they started comes along', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const owner = await (await browser.newContext()).newPage();
  const fan = await freshFan(owner, { club: 'arsenal', rival: 'chelsea', language: 'en' });
  await owner.context().close();

  await chooseLanguage(page, 'en');
  await page.goto('/studio/video/new');
  await writeScript(page, 'The bus driver explains offside');
  const id = page.url().split('/').pop()!;
  await page.getByRole('link', { name: 'Sign in' }).click();
  await expect(page.getByText('Your video is saved.')).toBeVisible();
  await page.getByLabel('Email').fill(fan.email);
  await page.getByLabel('Password').fill('Derby-day-2026');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(new RegExp(`/studio/video/${id}$`));
  await expect(page.getByRole('link', { name: '← My creations' })).toBeVisible(); // the full app now
  await page.goto('/creations');
  await expect(page.getByText('Ready', { exact: true })).toHaveCount(1);
  const mine = (await (await page.request.get('/api/studio/projects')).json()) as { items: { id: string }[] };
  expect(mine.items.map((p) => p.id)).toEqual([id]);
});

test('works in Amharic without an account', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await chooseLanguage(page, 'am');
  await page.goto('/');
  await page.getByRole('link', { name: 'የመጀመሪያ ቪዲዮዎን ይሥሩ' }).click();
  await page.getByLabel('የእርስዎ ሃሳብ').fill('በረኛችን በኮፍያው ፍጹም ቅጣት ምት ያድናል');
  await page.getByRole('button', { name: 'ቀጥል' }).click();
  await expect(page.getByText('ነጻ ቪዲዮዎ እስከ 15 ሰከንድ ነው።')).toBeVisible();
  await page.getByRole('button', { name: 'ቀጥል' }).click();
  await expect(page.getByRole('heading', { name: 'የመጀመሪያ ቪዲዮዎ ነጻ ነው' })).toBeVisible();
  await noSideScroll(page, 360);
  await audit(page, 'review in Amharic without an account');
});

test('when the day’s free videos are taken, the idea waits for the account', async ({ page }) => {
  await chooseLanguage(page, 'en');
  await page.route('**/api/auth/guest', (r) => r.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ statusCode: 429, code: 'guest_limit', message: 'Sign up free to make your video.' }) }));
  await page.goto('/studio/video/new');
  await page.getByLabel('Your idea').fill('A goat eats the corner flag');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Write my script' }).click();
  await expect(page.getByRole('dialog')).toContainText('Sign up to make your video');
  // In the same browser, signed in: what they wrote is still there.
  await freshFan(page, { club: 'arsenal', rival: 'chelsea', language: 'en' });
  await page.goto('/studio/video/new');
  await expect(page.getByRole('button', { name: /^Write my script · / })).toBeVisible();
  await expect(page.getByText('A goat eats the corner flag')).toBeVisible();
});
