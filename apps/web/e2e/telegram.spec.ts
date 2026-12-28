import { expect, type Page, test } from '@playwright/test';
import { audit, chooseLanguage, freshFan, lastMailLink, mailMark, uniq } from './helpers';

/**
 * Signing in with Telegram, and SceneAi's messages there. The API runs with
 * TELEGRAM_PROVIDER=dev: a labelled stand-in page plays Telegram's part.
 */

test.beforeEach(({ page }) => page.setDefaultTimeout(20_000));

const noSideScroll = async (page: Page, width: number) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

/** A Telegram user nobody has seen before. */
const telegramNumber = () => String(1e9 + Math.floor(Math.random() * 8e9));

/** What the person does in Telegram. */
async function inTelegram(page: Page, who: { id: string; name?: string; messages?: boolean } | 'decline') {
  await expect(page.getByRole('heading', { name: 'Telegram stand-in' })).toBeVisible();
  if (who === 'decline') return page.getByRole('button', { name: 'Decline' }).click();
  await page.getByLabel('First name').fill(who.name ?? 'Sara');
  await page.getByLabel('Telegram number').fill(who.id);
  if (who.messages === false) await page.getByLabel('Allow messages').uncheck();
  await page.getByRole('button', { name: 'Accept' }).click();
}

const messagesTo = async (page: Page, id: string) => (await (await page.request.get(`/api/dev-telegram/messages/${id}`)).json()) as { text: string }[];

async function onboard(page: Page) {
  await page.getByRole('button', { name: /Chelsea/ }).first().click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: /Arsenal/ }).first().click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: /Let’s go|Let's go/ }).click();
}

/** Someone new, from the sign-up page to their home page. */
async function joinWithTelegram(page: Page, id: string, messages = true) {
  const username = uniq('tg');
  await page.goto('/signup');
  await page.getByRole('button', { name: 'Continue with Telegram' }).click();
  await inTelegram(page, { id, messages });
  await page.getByLabel('Username').fill(username);
  await page.getByRole('button', { name: 'Create my account' }).click();
  await expect(page).toHaveURL(/\/onboarding/);
  await onboard(page);
  await expect(page).toHaveURL(/\/home/, { timeout: 20_000 });
  return username;
}

test('a visitor keeps their free video by tapping one button', async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 360, height: 800 });
  await chooseLanguage(page, 'en');
  await page.goto('/studio/video/new');
  await page.getByLabel('Your idea').fill('The coach dances after a late winner');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Write my script' }).click();
  await expect(page).toHaveURL(/\/studio\/video\/(?!new)[a-z0-9]{20,}$/, { timeout: 60_000 });
  const id = page.url().split('/').pop()!;
  await page.getByRole('button', { name: /^Render/ }).first().click();
  await expect(page.locator('video')).toBeVisible({ timeout: 150_000 });
  const done = new URL(page.url()).pathname;

  await page.getByRole('button', { name: /^Download/ }).click();
  const ask = page.getByRole('dialog');
  await expect(ask).toContainText('Sign up to download your video');
  await expect(ask.getByRole('link', { name: 'Sign up with email' })).toBeVisible();
  await audit(page, 'sign-up dialog with Telegram');
  await noSideScroll(page, 360);
  await ask.getByRole('button', { name: 'Continue with Telegram' }).click();
  const number = telegramNumber();
  await inTelegram(page, { id: number, name: 'Selam' });

  // The one page between Telegram and the account.
  await expect(page.getByRole('heading', { name: 'Almost in.' })).toBeVisible();
  await expect(page.getByText('Your video is saved.')).toBeVisible();
  await expect(page.getByLabel('Display name')).toHaveValue('Selam');
  await expect(page.getByRole('switch', { name: /Message me in Telegram/ })).toBeChecked();
  await audit(page, 'naming page after Telegram');
  await noSideScroll(page, 360);
  await page.getByLabel('Username').fill('no spaces please');
  await page.getByRole('button', { name: 'Create my account' }).click();
  await expect(page.getByLabel('Username')).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Username').fill('kidus_yonas'); // a demo fan has it
  await page.getByRole('button', { name: 'Create my account' }).click();
  await expect(page.getByText(/username is taken|already taken/i)).toBeVisible();
  await page.getByLabel('Username').fill(uniq('tg'));
  await page.getByRole('button', { name: 'Create my account' }).click();
  await expect(page).toHaveURL(/\/onboarding\?next=/);
  await onboard(page);

  // Back at the video, which is theirs: no email, no password on the way.
  await expect(page).toHaveURL(new RegExp(`${done}$`), { timeout: 20_000 });
  // With the words and files for other platforms under it, which have a download of their own.
  await expect(page.locator('#post-kit').getByRole('link', { name: 'Download for YouTube' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download MP4' })).toBeVisible();
  const file = await page.request.get(`/api/studio/projects/${id}/export`);
  expect(file.status()).toBe(200);
  expect(file.headers()['content-type']).toContain('video/mp4');
  await expect(page.getByText(/confirm your email/i)).toHaveCount(0);
  await expect.poll(async () => (await messagesTo(page, number)).length).toBeGreaterThan(0);
});

test('from then on one tap is enough, and stopping in Telegram is fine', async ({ page }) => {
  await chooseLanguage(page, 'en');
  const id = telegramNumber();
  await joinWithTelegram(page, id);
  await page.goto('/settings');
  await page.locator('#security').getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL(/:\d+\/$/);

  await page.goto('/login');
  await page.getByRole('button', { name: 'Continue with Telegram' }).click();
  await inTelegram(page, 'decline');
  await expect(page).toHaveURL(/\/login\?telegram=cancelled/);
  await expect(page.getByText('You stopped in Telegram, so nothing happened.')).toBeVisible();
  await audit(page, 'sign-in page after stopping in Telegram');

  await page.goto('/login?next=%2Fbattles');
  await page.getByRole('button', { name: 'Continue with Telegram' }).click();
  await inTelegram(page, { id });
  await expect(page).toHaveURL(/\/battles$/);

  // An answer that was not asked for here is refused, without a session.
  const stranger = await page.context().browser()!.newContext();
  const other = await stranger.newPage();
  await chooseLanguage(other, 'en');
  await other.goto('/api/auth/telegram/callback?code=abc&state=xyz');
  await expect(other.getByText('That took too long, or it was started in another browser.')).toBeVisible();
  expect((await stranger.cookies()).filter((c) => c.name === 'rv_at')).toEqual([]);
  await stranger.close();
});

test('messages, an email address and leaving, without ever having a password', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await chooseLanguage(page, 'en');
  const id = telegramNumber();
  await joinWithTelegram(page, id, false);

  // They did not let the bot write: Settings says so, and what to do.
  await page.goto('/settings#telegram');
  const telegram = page.locator('#telegram');
  await expect(telegram.getByText('Connected as Sara.')).toBeVisible();
  await expect(telegram.getByRole('switch')).not.toBeChecked();
  await expect(telegram.getByText('Telegram doesn’t let us write to you.')).toBeVisible();
  await expect(telegram.getByRole('button', { name: 'Disconnect' })).toHaveCount(0);
  await audit(page, 'settings of someone who signs in with Telegram');
  await noSideScroll(page, 390);
  await telegram.getByRole('switch').click();
  await expect(page.getByText('Not changed', { exact: true })).toBeVisible();
  await expect(telegram.getByRole('switch')).not.toBeChecked();
  expect(await messagesTo(page, id)).toEqual([]);

  // "Start" in the bot's chat, and it works.
  await page.request.get(`/api/dev-telegram/bot/start?id=${id}`);
  await telegram.getByRole('switch').click();
  await expect(page.getByText('Messages are on', { exact: true })).toBeVisible();
  await expect(telegram.getByRole('switch')).toBeChecked();
  expect(await messagesTo(page, id)).toHaveLength(1);
  await expect(telegram.getByText('Telegram doesn’t let us write to you.')).toHaveCount(0);

  // Adding an email address: Telegram confirms it is them, once.
  const email = page.locator('#email');
  await expect(page.locator('#security').getByText('there is no password to remember')).toBeVisible();
  await email.getByRole('button', { name: 'Confirm with Telegram' }).click();
  await inTelegram(page, { id: telegramNumber() });
  await expect(email.getByText('That was a different Telegram')).toBeVisible();
  await expect(page).toHaveURL(/\/settings#email$/);
  await email.getByRole('button', { name: 'Confirm with Telegram' }).click();
  await inTelegram(page, { id });
  const address = `${uniq('tg')}@example.test`;
  await email.getByLabel('Your email').fill(address);
  const mark = await mailMark();
  await email.getByRole('button', { name: 'Add email' }).click();
  await expect(email.getByText(`Waiting for you to open the link we sent to ${address}.`)).toBeVisible();
  const link = new URL(await lastMailLink(address, '/email-change/confirm?token=', mark));
  await page.goto(link.pathname + link.search);
  await expect(page.getByRole('link', { name: 'Back to settings' })).toBeVisible();
  await expect.poll(async () => ((await (await page.request.get('/api/me')).json()) as { email: string | null }).email).toBe(address);

  // Now they may choose a password, or disconnect.
  await page.goto('/settings#security');
  await expect(telegram.getByRole('button', { name: 'Disconnect' })).toBeVisible();
  await page.locator('#security').getByRole('button', { name: 'Email me a link' }).click();
  await expect(page.getByText('Link sent', { exact: true })).toBeVisible();
  await lastMailLink(address, '/reset-password?token=', mark);

  // Deleting the account asks Telegram again.
  await page.locator('#danger').getByRole('button').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Delete forever' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Confirm with Telegram' }).click();
  await inTelegram(page, { id });
  await expect(dialog.getByRole('button', { name: 'Delete forever' })).toBeDisabled();
  await audit(page, 'delete dialog after Telegram');
  await dialog.getByLabel('Type DELETE').fill('DELETE');
  await dialog.getByRole('button', { name: 'Delete forever' }).click();
  await expect(page).toHaveURL(/\/$/);
  expect((await page.request.get('/api/me')).status()).toBe(401);

  // The same Telegram may start again, as someone new.
  await page.goto('/signup');
  await page.getByRole('button', { name: 'Continue with Telegram' }).click();
  await inTelegram(page, { id });
  await expect(page.getByRole('heading', { name: 'Almost in.' })).toBeVisible();
});

test('a fan with a password connects Telegram, in Settings or on the way in', async ({ page, browser }) => {
  test.setTimeout(150_000);
  await freshFan(page, { club: 'arsenal', rival: 'chelsea', language: 'en' });
  const id = telegramNumber();
  await page.goto('/settings');
  const telegram = page.locator('#telegram');
  await telegram.getByRole('button', { name: 'Connect Telegram' }).click();
  await telegram.getByLabel('Current password').fill('not-my-password-1');
  await telegram.getByRole('button', { name: 'Continue with Telegram' }).click();
  await expect(telegram.getByRole('alert')).toBeVisible();
  await telegram.getByLabel('Current password').fill('Derby-day-2026');
  await telegram.getByRole('button', { name: 'Continue with Telegram' }).click();
  await inTelegram(page, { id, name: 'Abel' });
  await expect(page.getByText('Telegram connected', { exact: true })).toBeVisible();
  await expect(telegram.getByText('Connected as Abel.')).toBeVisible();
  await expect(telegram).toBeInViewport();

  // Someone else can't connect the same Telegram.
  const second = await (await browser.newContext()).newPage();
  const fan = await freshFan(second, { club: 'chelsea', rival: 'arsenal', language: 'en' });
  await second.goto('/settings');
  await second.locator('#telegram').getByRole('button', { name: 'Connect Telegram' }).click();
  await second.locator('#telegram').getByLabel('Current password').fill('Derby-day-2026');
  await second.locator('#telegram').getByRole('button', { name: 'Continue with Telegram' }).click();
  await inTelegram(second, { id });
  await expect(second.locator('#telegram').getByText('already connected to another SceneAi account')).toBeVisible();
  await second.context().close();

  // That second fan taps the button on a new phone, and says they have an account.
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await chooseLanguage(phone, 'en');
  const own = telegramNumber();
  await phone.goto('/login');
  await phone.getByRole('button', { name: 'Continue with Telegram' }).click();
  await inTelegram(phone, { id: own });
  await phone.getByRole('link', { name: 'Sign in to it and connect Telegram' }).click();
  await expect(phone.getByText('From then on, one tap is enough.')).toBeVisible();
  await expect(phone.getByRole('button', { name: 'Continue with Telegram' })).toHaveCount(0);
  await phone.getByLabel('Email').fill(fan.email);
  await phone.getByLabel('Password').fill('Derby-day-2026');
  await phone.getByRole('button', { name: 'Sign in' }).click();
  await expect(phone.getByText('Telegram connected', { exact: true })).toBeVisible();
  await expect(phone).toHaveURL(/\/home/);
  await phone.context().clearCookies();
  await chooseLanguage(phone, 'en');
  await phone.goto('/login');
  await phone.getByRole('button', { name: 'Continue with Telegram' }).click();
  await inTelegram(phone, { id: own });
  await expect(phone).toHaveURL(/\/home/);
  expect(((await (await phone.request.get('/api/me')).json()) as { username: string }).username).toBe(fan.username);
  await phone.context().close();
});

test('in Amharic', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await chooseLanguage(page, 'am');
  await page.goto('/signup');
  await noSideScroll(page, 360);
  await page.getByRole('button', { name: 'በቴሌግራም ይቀጥሉ' }).click();
  const id = telegramNumber();
  await inTelegram(page, { id, name: 'ሳራ' });
  await expect(page.getByRole('heading', { name: 'ሊገቡ ነው።' })).toBeVisible();
  await expect(page.getByLabel('የሚታይ ስም')).toHaveValue('ሳራ');
  await audit(page, 'naming page in Amharic');
  await noSideScroll(page, 360);
  await page.getByLabel('የተጠቃሚ ስም').fill(uniq('tg'));
  await page.getByRole('button', { name: 'መለያዬን ፍጠር' }).click();
  await expect(page).toHaveURL(/\/onboarding/);
  // The first message is in the language they signed up in.
  await expect.poll(async () => (await messagesTo(page, id))[0]?.text ?? '').toMatch(/[\u1200-\u137F]/);
});
