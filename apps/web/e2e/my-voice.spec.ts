import { expect, type Page, test } from '@playwright/test';
import { audit, freshFan } from './helpers';

/** Chromium's fake microphone stands in for the creator; the server's stand-in for the voice service. */
async function record(page: Page, section: string, seconds: number) {
  const part = page.getByRole('region', { name: section });
  await part.getByRole('button', { name: 'Record' }).click();
  await expect(part.getByRole('button', { name: 'Stop' })).toBeVisible();
  await page.waitForTimeout(seconds * 1000);
  await part.getByRole('button', { name: 'Stop' }).click();
  await expect(part.getByLabel(/^Your recording/)).toBeVisible();
}

test('my voice: saved once in Settings, heard, used as a video’s narrator with an AI VOICE label, then deleted', async ({ page }) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(15_000);
  await page.setViewportSize({ width: 360, height: 800 }); // on a phone, where creators are
  await freshFan(page, { club: 'arsenal', rival: 'tottenham-hotspur', language: 'en' });
  const created = await page.request.post('/api/video/projects', {
    headers: { 'X-Requested-With': 'sceneai', 'Idempotency-Key': `my-voice-${Date.now()}` },
    data: { idea: 'Our fans sing all the way home after the derby', format: 'derby_roast', durationSec: 15, language: 'en', humorStyle: 'savage_friendly', aspectRatio: '9:16', clubId: null, rivalClubId: null, fixtureId: null },
  });
  const id = (await created.json()).project.id as string;
  await expect.poll(async () => (await (await page.request.get(`/api/video/projects/${id}`)).json()).scenes.length, { timeout: 60_000 }).toBe(4);

  // Before it is saved, the editor offers it but sends the creator to Settings.
  await page.goto(`/studio/video/${id}`);
  await page.getByRole('tab', { name: 'Video settings' }).click();
  await expect(page.getByLabel('Narrator').locator('option', { hasText: 'My voice' })).toBeDisabled();
  await page.getByRole('link', { name: 'Save your own voice to use it here' }).click();
  await expect(page).toHaveURL(/\/settings#my-voice$/);

  const section = page.locator('#my-voice');
  await expect(section.getByText(/a robot voice stands in/)).toBeVisible();
  await section.getByRole('button', { name: 'Save my voice' }).click();
  const dialog = page.getByRole('dialog', { name: 'Save your voice' });
  // Nothing to read or record until the creator gives their name and agrees.
  await expect(dialog.getByRole('button', { name: 'Record' })).toHaveCount(0);
  await dialog.getByLabel('Your first and last name').fill('Abebe Kebede');
  await dialog.getByText(/^This is my own voice/).click();
  await expect(dialog.getByRole('checkbox')).toBeChecked();
  await expect(dialog.getByText('I Abebe Kebede am aware that recordings of my voice will be used by SceneAi to create and use a synthetic version of my voice.')).toBeVisible();
  await expect(dialog.locator('input[type=file]')).toHaveCount(0); // live only: no one else's recording
  await audit(page, 'save my voice');
  expect(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true);
  // A take that is too short says so and can't be sent.
  await record(page, '1. Say that you agree', 1);
  await expect(dialog.getByRole('alert')).toHaveText('That was too short. Read the whole text.');
  await dialog.getByRole('button', { name: 'Record again' }).click();
  await record(page, '1. Say that you agree', 4);
  await expect(dialog.getByRole('button', { name: 'Save my voice' })).toBeDisabled();
  await record(page, '2. Read this, with feeling', 12.5);
  await dialog.getByRole('button', { name: 'Save my voice' }).click();
  await expect(dialog).toHaveCount(0, { timeout: 20_000 });
  await expect(section.getByText('Ready', { exact: true })).toBeVisible({ timeout: 30_000 });
  const heard = page.waitForResponse((r) => r.url().includes('/api/me/voice/test?language=am'));
  await section.getByRole('button', { name: 'In Amharic' }).click();
  expect((await heard).headers()['content-type']).toContain('audio/wav');
  await audit(page, 'settings with a saved voice');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  // Now it can narrate, and the preview carries the label the video will.
  await page.goto(`/studio/video/${id}`);
  await page.getByRole('tab', { name: 'Video settings' }).click();
  const frame = page.getByTestId('preview-frame');
  await expect(frame.getByText('AI VOICE')).toHaveCount(0);
  await page.getByLabel('Narrator').selectOption({ label: 'My voice' });
  await expect(frame.getByText('AI VOICE')).toBeVisible();

  // Even with the feature switched off on the server, a saved voice can still be deleted.
  await page.route('**/api/me/voice', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), available: false } });
  });
  await page.goto('/settings#my-voice');
  await expect(section.getByText(/switched off for now/)).toBeVisible();
  await expect(section.getByRole('button')).toHaveCount(1);
  await page.unroute('**/api/me/voice');
  await section.getByRole('button', { name: 'Delete my voice' }).click();
  await page.getByRole('dialog', { name: 'Delete your saved voice?' }).getByRole('button', { name: 'Delete my voice' }).click();
  await expect(section.getByRole('button', { name: 'Save my voice' })).toBeVisible();
  expect((await (await page.request.get('/api/me/voice')).json()).voice).toBeNull();
});
