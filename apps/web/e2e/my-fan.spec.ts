import { expect, type Page, test } from '@playwright/test';
import { audit, chooseLanguage, freshFan } from './helpers';

const noSideScroll = async (page: Page, width = 360) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
/** A colour's use inside an inline drawing. */
const has = (page: Page, testId: string, colour: string) => page.getByTestId(testId).first().evaluate((el, c) => el.innerHTML.includes(c), colour);
const TEAL = '#1F8A8A';

test('my fan: designed on a phone from the new-video steps, stars in the video, can sit one out, becomes the profile picture, then is deleted', async ({ page }) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(15_000);
  await page.setViewportSize({ width: 360, height: 780 });
  await freshFan(page, { club: 'arsenal', rival: 'tottenham-hotspur', language: 'en' });

  // From the second step of a new video: what was typed is kept while designing.
  await page.goto('/studio/video/new');
  await page.getByLabel('Your idea').fill('A last-minute winner and the whole street hears about it');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: '1:1' }).click();
  await expect(page.getByText('Star in it yourself')).toBeVisible();
  await page.getByRole('link', { name: 'Design my fan' }).click();

  await expect(page.getByRole('heading', { name: 'My fan', level: 1 })).toBeVisible();
  await expect(page.getByTestId('fan-preview')).toBeVisible();
  await audit(page, 'my fan');
  await noSideScroll(page);
  // Real radio buttons: pressed by label, moved with the arrow keys.
  await page.getByText('Tone 7', { exact: true }).locator('..').click();
  await expect(page.getByRole('radio', { name: 'Tone 7' })).toBeChecked();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Tone 8' })).toBeChecked();
  await page.getByText('Shuruba').click();
  await page.getByText('Headscarf', { exact: true }).click();
  await expect(page.getByText('The headscarf covers the hair.')).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Shuruba' })).toHaveCount(0);
  await page.getByText('Teal', { exact: true }).locator('..').click();
  await expect.poll(() => has(page, 'fan-preview', TEAL)).toBe(true);
  await page.getByText('A woman’s voice').click();
  // The picture stays in sight while choosing further down, and can be stopped.
  await expect(page.getByTestId('fan-preview')).toBeInViewport({ ratio: 0.9 });
  await page.getByRole('radio', { name: 'On the pitch' }).click();
  await expect.poll(() => has(page, 'fan-preview', TEAL)).toBe(true);
  await page.getByRole('button', { name: 'Pause the preview' }).click();
  await expect(page.getByRole('button', { name: 'Play the preview' })).toBeVisible();
  const still = await page.getByTestId('fan-preview').innerHTML();
  await page.waitForTimeout(300);
  expect(await page.getByTestId('fan-preview').innerHTML()).toBe(still);
  // Someone's own voice can't be picked before there is one.
  await expect(page.getByRole('radio', { name: 'My own voice' })).toBeDisabled();
  await page.getByRole('button', { name: 'Save my fan' }).click();

  // Back at the same step of the same video.
  await expect(page).toHaveURL(/\/studio\/video\/new$/);
  await expect(page.getByText('Starring your fan')).toBeVisible();
  await expect(page.getByRole('button', { name: '1:1' })).toHaveAttribute('aria-pressed', 'true');
  await audit(page, 'new video with my fan');
  await noSideScroll(page);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('A last-minute winner and the whole street hears about it')).toBeVisible();
  await page.getByRole('button', { name: /^Write my script/ }).click();
  await expect(page).toHaveURL(/\/studio\/video\/[^/]+$/, { timeout: 60_000 });
  await expect(page).not.toHaveURL(/\/new$/);

  // In the editor: the timeline and settings show them; the fan's voice narrates.
  await expect.poll(() => has(page, 'scene-thumb', TEAL)).toBe(true);
  await page.getByRole('tab', { name: 'Video settings' }).click();
  await expect(page.getByLabel('Narrator')).toHaveValue('storyteller_en');
  const star = page.getByRole('switch', { name: /^My fan stars in this video/ });
  await expect(star).toBeChecked();
  await audit(page, 'video settings with my fan');
  await noSideScroll(page);
  await star.click();
  await expect.poll(() => has(page, 'scene-thumb', TEAL)).toBe(false);
  await star.click();
  await expect.poll(() => has(page, 'scene-thumb', TEAL)).toBe(true);

  // A new look from the editor comes back to it, already in the scenes.
  const editor = page.url();
  await page.getByRole('link', { name: 'Change their look' }).click();
  await expect(page.getByRole('button', { name: 'Your fan is saved' })).toBeDisabled();
  await page.getByText('Rose', { exact: true }).locator('..').click();
  await page.getByRole('button', { name: 'Save my fan' }).click();
  await expect(page).toHaveURL(editor);
  await expect.poll(() => has(page, 'scene-thumb', '#D9798F')).toBe(true);

  // From Settings: the profile picture, then deletion.
  await page.goto('/settings#my-fan');
  await page.locator('#my-fan').getByRole('link', { name: 'Change their look' }).click();
  await page.getByRole('button', { name: 'Use as profile picture' }).click();
  await expect(page.getByText('Your fan is your profile picture', { exact: true })).toBeVisible();
  const me = async () => (await page.request.get('/api/me')).json();
  expect((await me()).avatarUrl).toBeTruthy();
  await page.getByRole('button', { name: 'Delete my fan' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete your fan?' });
  await audit(page, 'delete my fan');
  await dialog.getByRole('button', { name: 'Delete my fan' }).click();
  await expect(page.getByText('Your fan is deleted', { exact: true })).toBeVisible();
  expect(await me()).toMatchObject({ fan: null, avatarUrl: expect.any(String) });
});

test('my fan in Amharic, on a computer, with less motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await freshFan(page);
  await chooseLanguage(page, 'am');
  await page.goto('/home');
  await page.getByRole('button', { name: 'ፍጠር' }).first().click();
  await page.getByRole('button', { name: /^የእኔ ደጋፊ/ }).click();
  await expect(page).toHaveURL(/\/studio\/fan$/);
  await expect(page.getByRole('heading', { name: 'የእኔ ደጋፊ', level: 1 })).toBeVisible();
  // It waits to be played.
  await expect(page.getByRole('button', { name: 'ቅድመ እይታውን አጫውት' })).toBeVisible();
  await page.getByRole('button', { name: 'በዘፈቀደ ምረጥ' }).click();
  await audit(page, 'my fan in Amharic');
  await page.getByRole('button', { name: 'ደጋፊዬን አስቀምጥ' }).click();
  await expect(page.getByText('ደጋፊዎ ተቀምጧል', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'ቪዲዮ ሥራ' }).click();
  await expect(page).toHaveURL(/\/studio\/video\/new$/);
});
