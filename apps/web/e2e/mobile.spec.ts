import { expect, test } from '@playwright/test';
import { signIn } from './helpers';

test('mobile: bottom navigation and create sheet', async ({ page }) => {
  await signIn(page, 'miki@rivalry.local'.replace('miki', 'mikiyas'));
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav).toBeVisible();
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('dialog', { name: 'What are we making?' })).toBeVisible();
  await page.getByRole('button', { name: /Meme editor/ }).click();
  await expect(page).toHaveURL(/\/studio\/meme/);
  // No horizontal overflow on key screens.
  for (const path of ['/home', '/studio', '/battles', '/billing']) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${path} overflows horizontally`).toBeLessThanOrEqual(1);
  }
});
