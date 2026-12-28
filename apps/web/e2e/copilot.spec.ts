import { clipsTotalMs, type MashupDto, type RenderJobDto } from '@sceneai/shared';
import { expect, type Page, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { matchFootage } from '../../api/test/footage';
import { audit, chooseLanguage, freshFan } from './helpers';

/** The copilot of a clip mashup: asked in words and with its buttons, on real footage. No AI is set up here, so the app's own rules answer. */
const H = { 'X-Requested-With': 'sceneai' };
let dir: string;
test.beforeAll(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'sceneai-e2e-copilot-'));
  matchFootage(`${dir}/derby.mp4`, { seconds: 24, roars: [3, 9, 16], face: '0xd02020' });
  matchFootage(`${dir}/training.mov`, { seconds: 18, roars: [3, 10], face: '0x2030d0' });
});
test.afterAll(() => rmSync(dir, { recursive: true, force: true }));

const read = async (page: Page) => (await (await page.request.get(`/api/mashups/${/mashup\/([^/?]+)/.exec(page.url())![1]}`)).json()) as MashupDto;
const credits = async (page: Page) => ((await (await page.request.get('/api/me')).json()) as { credits: number }).credits;
const checked = async (page: Page, name: string) => {
  await audit(page, name);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name}: wider than the screen`).toBeLessThanOrEqual(0);
};
const panel = (page: Page) => page.getByTestId('copilot');
const answer = (page: Page) => page.getByTestId('copilot-answer').last();
/** Asks, and waits for the answer to it. */
async function ask(page: Page, text: string) {
  const before = (await read(page)).copilot.messages.length;
  await panel(page).getByRole('textbox').fill(text);
  await panel(page).getByRole('textbox').press('Enter');
  await expect(async () => expect((await read(page)).copilot.messages.length).toBe(before + 2)).toPass();
  await expect(panel(page).getByRole('textbox')).toHaveValue('');
  return read(page);
}
async function withFootage(page: Page, language: 'en' | 'am', rights: string) {
  const { id } = (await (await page.request.post('/api/mashups', { headers: H, data: { aspectRatio: '9:16', language } })).json()) as MashupDto;
  await page.goto(`/studio/mashup/${id}?step=videos`);
  await page.getByText(rights, { exact: false }).click();
  await page.locator('input[type=file][multiple]').setInputFiles([`${dir}/derby.mp4`, `${dir}/training.mov`]);
  await expect(page.locator('[data-testid=source][data-status=ready]')).toHaveCount(2, { timeout: 60_000 });
  await page.goto(`/studio/mashup/${id}?step=direction`);
  return id;
}

test('a video made by asking for it: a first cut, changes, a change taken back, and the finished file', async ({ page }) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(20_000);
  await freshFan(page, { language: 'en' });
  await withFootage(page, 'en', 'I made these videos');

  // The first cut, from one sentence. It costs what a cut costs.
  const had = await credits(page);
  await expect(panel(page)).toContainText('Only a whole new cut costs 1 credit');
  await panel(page).getByRole('button', { name: /^Make a savage roast/ }).click();
  await expect(panel(page).getByRole('textbox')).toHaveValue(/^Make a savage roast from these videos/);
  await checked(page, 'the copilot before the first cut');
  await ask(page, 'Create a savage Manchester United roast using these videos. Make it 12 seconds and finish with the funniest reaction.');
  await expect(page).toHaveURL(/step=edit/);
  await expect(answer(page)).toContainText('Comedy: No mercy');
  await expect(answer(page)).toContainText('A commentator talks over it');
  const first = await read(page);
  expect(first.choices).toMatchObject({ comedy: 3, voices: 'one', targetSec: 12 });
  expect(first.clips.length).toBeGreaterThanOrEqual(3);
  expect(clipsTotalMs(first.clips)).toBeLessThan(13_000);
  await expect(page.getByTestId('clip')).toHaveCount(first.clips.length);
  expect(await credits(page)).toBe(had - 1);
  await checked(page, 'the first cut');

  // One clip, with a button; the answer leads to it. And back, from the answer.
  await page.getByTestId('clip').nth(1).getByRole('button').first().click();
  const one = panel(page).getByRole('group', { name: 'Clip 2' });
  await one.getByRole('button', { name: 'Shorter' }).click();
  await answer(page).getByRole('button', { name: 'Clip 2 is shorter' }).click();
  expect((await read(page)).clips[1]!.durationMs).toBe(Math.round(first.clips[1]!.durationMs * 0.65));
  await answer(page).getByRole('button', { name: 'Take back' }).click();
  await expect(answer(page)).toContainText('Taken back. It is as it was before.');
  expect((await read(page)).clips).toEqual(first.clips);

  // The timeline's own undo reaches past the copilot, too.
  await one.getByRole('button', { name: 'Another moment' }).click();
  await expect(answer(page)).toContainText('Clip 2 shows another moment');
  expect((await read(page)).clips[1]!.momentId).not.toBe(first.clips[1]!.momentId);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(async () => expect((await read(page)).clips[1]!.momentId).toBe(first.clips[1]!.momentId)).toPass();
  // Changed by hand since: nothing to take back any more.
  await expect(panel(page).getByRole('button', { name: 'Take back' })).toHaveCount(0);

  // What can't be done is said, with what would help.
  await one.getByRole('button', { name: 'My reaction here' }).click();
  await expect(answer(page).getByRole('button', { name: 'Record a reaction' })).toBeVisible();
  await ask(page, 'How is the weather?');
  await expect(answer(page)).toContainText('I didn’t get that.');
  await expect(panel(page).getByRole('button', { name: 'Replace clip 2 and make clip 3 shorter' })).toBeVisible();
  await checked(page, 'not understood');

  // Several things at once. It never makes the video by itself; the button does.
  const last = await ask(page, 'Write “Top of the table” on clip 1, make it louder, no music and no commentary, then render it');
  expect(last.clips[0]!.caption).toBe('Top of the table');
  expect(last.clips.some((c) => c.say)).toBe(false);
  expect(last.settings.musicTrack).toBe('none');
  expect(last.latestRender).toBeNull();
  await panel(page).getByRole('button', { name: /^Earlier/ }).click();
  await expect(panel(page).getByRole('log')).toContainText('Create a savage Manchester United roast');
  await answer(page).getByRole('button', { name: /^Make the video/ }).click();
  await expect(page).toHaveURL(/\/render\//);
  await expect(page.getByText('720×1280', { exact: false })).toBeVisible({ timeout: 90_000 });
  const job = (await (await page.request.get(`/api/jobs/${page.url().split('/render/')[1]!.split('?')[0]}`)).json()) as RenderJobDto;
  const out = `${dir}/out.mp4`;
  writeFileSync(out, await (await page.request.get(job.output!.url)).body());
  const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out]).toString());
  expect(Math.abs(seconds * 1000 - clipsTotalMs(last.clips))).toBeLessThan(70);
});

test('in Amharic on a small phone; and while an AI works on it, nothing else can be changed', async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await (await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true })).newPage();
  page.setDefaultTimeout(20_000);
  await chooseLanguage(page, 'en');
  await freshFan(page);
  await chooseLanguage(page, 'am');
  const id = await withFootage(page, 'am', 'እነዚህን ቪዲዮዎች የሠራሁት እኔ ነኝ');
  await checked(page, 'the copilot on a phone');
  const first = await ask(page, 'ያለ ምሕረት የሆነ ቀልድ ሥራ፣ 12 ሰከንድ፣ በምላሽ ጨርስ');
  await expect(page).toHaveURL(/step=edit/);
  expect(first.choices).toMatchObject({ comedy: 3, targetSec: 12 });
  await expect(answer(page)).toContainText('ቀልድ፦ ያለ ምሕረት');
  const next = await ask(page, 'ቁራጭ 1 ላይ «አንድ ሥራ ነበረው» ብለህ ጻፍ፣ ቁራጭ 2ን አሳጥር');
  expect(next.clips[0]!.caption).toBe('አንድ ሥራ ነበረው');
  expect(next.clips[1]!.durationMs).toBeLessThan(first.clips[1]!.durationMs);
  await page.getByTestId('clip').first().getByRole('button').first().tap();
  await checked(page, 'an answer on a phone');

  // As it looks where an AI answers: the page is told that a job is running (made up here, there is no AI).
  let stopped = false;
  const job = { id: 'job-e2e', type: 'MASHUP_EDIT', status: 'RUNNING', progress: 20, stage: 'edit', message: 'Working out what to change…', error: null };
  await page.route(`**/api/mashups/${id}`, async (route) => {
    const res = await route.fetch();
    const m = (await res.json()) as MashupDto;
    await route.fulfill({ response: res, json: { ...m, copilot: { ...m.copilot, cost: 1, job: stopped ? null : job } } });
  });
  await page.route('**/api/jobs/job-e2e/cancel', async (route) => {
    stopped = true;
    await route.fulfill({ json: { ...job, status: 'CANCELLED' } });
  });
  await page.reload();
  await expect(page.getByTestId('copilot-working')).toContainText('ምን እንደሚቀየር በማሰብ ላይ…');
  await expect(panel(page)).toContainText('በአንድ ጥያቄ 1 ክሬዲት');
  await expect(panel(page).getByRole('button', { name: 'ረዳቱን ጠይቅ' })).toBeDisabled();
  await expect(page.getByRole('button', { name: /^ቪዲዮውን ሥራ/ }).first()).toBeDisabled();
  await checked(page, 'an AI at work');
  await page.getByTestId('copilot-working').getByRole('button', { name: 'አቁም' }).tap();
  await expect(page.getByTestId('copilot-working')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^ቪዲዮውን ሥራ/ }).first()).toBeEnabled();
});
