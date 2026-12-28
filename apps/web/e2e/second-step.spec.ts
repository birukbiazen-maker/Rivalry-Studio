import { devices, expect, type Page, test } from '@playwright/test';
import { audit, codeFor, freshAdmin, freshFan, makeAdmin, signIn } from './helpers';

/**
 * The second sign-in step of admins and moderators, as they meet it: set up with a phone
 * before Admin opens, a code in every new browser, backup codes, a new phone.
 */
const fits = async (page: Page, name: string) => {
  await audit(page, name);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(wide, `${name}: wider than the screen`).toBeLessThanOrEqual(0);
};
const typedKey = async (page: Page) => (await page.locator('code').innerText()).replace(/\s/g, '');
const codes = (page: Page) => page.getByRole('list', { name: 'Backup codes' }).getByRole('listitem').allInnerTexts();

test('a new admin sets up their phone, then needs a code in every browser', async ({ browser }) => {
  const context = await browser.newContext({ ...devices['Pixel 7'], viewport: { width: 360, height: 780 } });
  const page = await context.newPage();
  const fan = await freshFan(page, { language: 'en' });
  await makeAdmin(fan.email);

  // Nothing of Admin is shown or sent before.
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'Set up your second step' })).toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(0);
  await fits(page, 'setting up: the password');
  await page.getByLabel('Your password').fill('not-my-password-1');
  await page.getByRole('button', { name: 'Set it up' }).click();
  await expect(page.getByText('Your current password is not correct.')).toBeVisible();
  await page.getByLabel('Your password').fill('Derby-day-2026');
  await page.getByRole('button', { name: 'Set it up' }).click();
  await expect(page.getByRole('img', { name: 'QR code for your authenticator app' })).toBeVisible();
  await fits(page, 'setting up: the QR code');
  const key = await typedKey(page);
  expect(await page.getByRole('link', { name: 'Open it in the app' }).getAttribute('href')).toContain(`secret=${key}`);
  await page.getByLabel('Code from the app').fill(codeFor(key));
  await page.getByRole('button', { name: 'Turn it on' }).click();
  await expect(page.getByRole('list', { name: 'Backup codes' })).toBeVisible();
  const spare = await codes(page);
  expect(spare).toHaveLength(10);
  await fits(page, 'backup codes');
  const file = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download' }).click();
  expect((await file).suggestedFilename()).toBe('sceneai-backup-codes.txt');
  await page.getByRole('button', { name: 'I have saved them' }).click();
  await expect(page.getByRole('tab', { name: 'Overview' })).toBeVisible();
  await expect(page.getByText('AI cost today')).toBeVisible();
  await fits(page, 'Admin, open');

  // Another browser, the right password: a code first.
  const other = await (await browser.newContext()).newPage();
  await signIn(other, fan.email, 'Derby-day-2026');
  await other.goto('/battles');
  await expect(other.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(other.getByRole('button', { name: 'New battle' })).toHaveCount(0);
  await other.goto('/admin');
  await expect(other.getByRole('heading', { name: 'Enter your code' })).toBeVisible();
  await expect(other.getByLabel('Code')).toBeFocused();
  await fits(other, 'asking for a code');
  await other.getByLabel('Code').fill('00 00 00');
  await other.getByRole('button', { name: 'Open Admin' }).click();
  await expect(other.getByRole('alert').filter({ hasText: 'That code is not right.' })).toBeVisible();
  await other.getByLabel('Code').fill(spare[0]!);
  await other.getByRole('button', { name: 'Open Admin' }).click();
  await expect(other.getByRole('tab', { name: 'Overview' })).toBeVisible();
  await other.goto('/battles');
  await expect(other.getByRole('button', { name: 'New battle' })).toBeVisible();
  await other.context().close();
  await context.close();
});

test('an admin makes new backup codes and moves to a new phone', async ({ page }) => {
  const { key } = await freshAdmin(page);
  await page.goto('/admin');
  await page.getByRole('tab', { name: 'Second step' }).click();
  await expect(page.getByRole('heading', { name: 'Your second step' })).toBeVisible();
  await audit(page, 'Admin: second step');

  await page.getByRole('button', { name: 'New backup codes' }).click();
  await page.getByLabel('Code from the app').fill(codeFor(key, 1));
  await page.getByRole('button', { name: 'Make new codes' }).click();
  await expect(page.getByRole('list', { name: 'Backup codes' })).toBeVisible();
  const spare = await codes(page);
  await audit(page, 'Admin: new backup codes');
  await page.getByRole('button', { name: 'I have saved them' }).click();

  // The old phone is broken: a backup code stands in for it.
  await page.getByRole('button', { name: 'Move to a new phone' }).click();
  await page.getByLabel('Your password').fill('Derby-day-2026');
  await page.getByLabel('A code from the old phone').fill(spare[3]!);
  await page.getByRole('button', { name: 'Continue' }).click();
  const moved = await typedKey(page);
  expect(moved).not.toBe(key);
  await audit(page, 'Admin: a new phone');
  await page.getByLabel('Code from the app').fill(codeFor(moved));
  await page.getByRole('button', { name: 'Turn it on' }).click();
  await expect(page.getByRole('list', { name: 'Backup codes' })).toBeVisible();
  expect(await codes(page)).not.toContain(spare[4]);
  await page.getByRole('button', { name: 'I have saved them' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Overview' }).click();
  await expect(page.getByText('AI cost today')).toBeVisible();
});
