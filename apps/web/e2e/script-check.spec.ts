import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import type { VideoProjectDto } from '@sceneai/shared';
import { expect, type Page, test } from '@playwright/test';
import { audit, chooseLanguage, freshFan, signIn, uniq } from './helpers';

const H = { 'X-Requested-With': 'sceneai' };
const noSideScroll = async (page: Page, name: string) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name}: wider than the phone`).toBeLessThanOrEqual(1);

const video = async (page: Page, id: string) => (await (await page.request.get(`/api/video/projects/${id}`)).json()) as VideoProjectDto;
/** A new fan's video; its script is written a moment later. */
async function newVideo(page: Page) {
  await freshFan(page, { club: 'arsenal', rival: 'chelsea', language: 'en' });
  const made = await page.request.post('/api/video/projects', { headers: { ...H, 'Idempotency-Key': uniq('rate') }, data: { idea: 'Their trophy cabinet now stores potatoes', format: 'derby_roast', durationSec: 15, language: 'en', humorStyle: 'funny', aspectRatio: '9:16', clubId: null, rivalClubId: null, fixtureId: null } });
  expect(made.status(), await made.text()).toBe(201);
  return ((await made.json()).project as { id: string }).id;
}

test('a fan rates the script the AI wrote, and changes their mind', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 360, height: 780 } })).newPage();
  const id = await newVideo(page);
  const script = async () => (await video(page, id)).script;
  await page.goto(`/studio/video/${id}`);

  const card = page.getByRole('region', { name: 'How is this script?' });
  await expect(card).toBeVisible({ timeout: 60_000 });
  await expect(card.getByText('We only count the answers.')).toBeVisible();
  await card.getByRole('button', { name: 'Good', exact: true }).click();
  await expect(card.getByText('Thank you.')).toBeVisible();
  await expect.poll(async () => (await script())?.rating).toEqual({ liked: true, reasons: [] });
  await card.getByRole('button', { name: 'Not good' }).click();
  await card.getByRole('button', { name: 'Not funny' }).click();
  await card.getByRole('button', { name: 'Too long' }).click();
  await expect.poll(async () => (await script())?.rating).toEqual({ liked: false, reasons: ['not_funny', 'too_long'] });
  await audit(page, 'rating a script');
  await noSideScroll(page, 'rating a script');

  // Kept, and in Amharic too. The same tap again takes it back.
  await chooseLanguage(page, 'am');
  await page.reload();
  const am = page.getByRole('region', { name: 'ስክሪፕቱ እንዴት ነው?' });
  await expect(am.getByRole('button', { name: 'አያስቅም' })).toHaveAttribute('aria-pressed', 'true');
  await expect(am.getByRole('button', { name: 'ሰው ይጎዳል' })).toHaveAttribute('aria-pressed', 'false');
  await noSideScroll(page, 'rating a script in Amharic');
  await am.getByRole('button', { name: 'ጥሩ አይደለም' }).click();
  await expect(am.getByRole('button', { name: 'አያስቅም' })).toHaveCount(0);
  await expect.poll(async () => (await script())?.rating).toBeNull();
});

test('the admin compares script checks and reads the scripts', async ({ page, browser }) => {
  const fan = await (await browser.newContext()).newPage();
  const id = await newVideo(fan);
  await expect.poll(async () => (await video(fan, id)).script?.jobId, { timeout: 60_000 }).toBeTruthy();
  const rated = await fan.request.put(`/api/video/projects/${id}/scripts/${(await video(fan, id)).script!.jobId}/rating`, { headers: H, data: { liked: false, reasons: ['not_funny'] } });
  expect(rated.status(), await rated.text()).toBe(200);

  // The command an owner types on the server, with the stand-in that CI has instead of an AI.
  const label = uniq('check ');
  const { stdout } = await promisify(execFile)('node', ['dist/scripts/script-check.js', '--limit', '10', '--label', label], { cwd: path.resolve(process.cwd(), '../api'), timeout: 60_000 });
  expect(stdout).toContain('Its scores in this language say nothing.');
  expect(stdout).toContain('Not ready for fans: these were written by the stand-in');

  await signIn(page, 'admin@sceneai.local');
  await page.goto('/admin');
  await page.getByRole('tab', { name: 'Scripts' }).click();
  const row = page.getByRole('region', { name: 'Models compared' }).getByRole('row').filter({ hasText: label });
  await expect(row.getByText('Stand-in, not an AI')).toBeVisible();
  await expect(page.getByRole('region', { name: 'What fans say' }).getByRole('row').filter({ hasText: 'English' }).first()).toContainText(/not funny \d/);
  await expect(page.getByRole('list', { name: 'Requests' }).getByRole('listitem')).toHaveCount(60);
  await audit(page, 'comparing script checks');

  // A script, next to what was asked for.
  await page.getByRole('combobox', { name: 'Language' }).selectOption('am');
  await page.getByRole('combobox', { name: 'Kind of request' }).selectOption('result');
  await expect(page.getByRole('list', { name: 'Requests' }).getByRole('listitem')).toHaveCount(5);
  await page.getByRole('list', { name: 'Requests' }).getByRole('button').filter({ hasText: label }).first().click();
  const reading = page.getByRole('dialog');
  await expect(reading.getByText('Made up for this check.')).toBeVisible();
  await expect(reading.getByText(/^F2: Full time: /)).toBeVisible();
  await expect(reading.getByRole('region', { name: label }).getByRole('listitem').first()).toBeVisible();
  await audit(page, 'reading a script');
  await page.keyboard.press('Escape');

  await row.getByRole('button', { name: label }).click();
  const run = page.getByRole('dialog', { name: label });
  await expect(run.getByText('these were written by the stand-in for development, not by an AI')).toBeVisible();
  await audit(page, 'one script check');
  await run.getByRole('button', { name: 'Delete' }).click();
  await run.getByRole('button', { name: 'Delete this run' }).click();
  await expect(row).toHaveCount(0);
});
