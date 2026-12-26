import { type MashupDto, type PostDto, type RenderJobDto } from '@sceneai/shared';
import { expect, type Page, test } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { matchFootage } from '../../api/test/footage';
import { audit, chooseLanguage, freshFan } from './helpers';

/** One cut in several languages: chosen at the start, changed in the editor, asked for in words, and posted. */
const H = { 'X-Requested-With': 'sceneai' };
const ARABIC = /[\u0600-\u06FF]/;
let dir: string;
test.beforeAll(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'sceneai-e2e-languages-'));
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
const cut = (m: MashupDto) => m.clips.map((c) => [c.sourceId, c.fromMs, c.durationMs, c.effect, c.transition, !!c.caption, !!c.say]);
async function addFootage(page: Page, rights: string) {
  await page.getByText(rights, { exact: false }).click();
  await page.locator('input[type=file][multiple]').setInputFiles([`${dir}/derby.mp4`, `${dir}/training.mov`]);
  await expect(page.locator('[data-testid=source][data-status=ready]')).toHaveCount(2, { timeout: 60_000 });
}

test('one cut in Arabic, French and Afaan Oromo: the jokes change, nothing else, and it is posted in its language', async ({ page }) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(20_000);
  await freshFan(page, { language: 'en' });
  await page.goto('/studio/mashup/new');
  await expect(page.getByLabel('Video language')).toHaveValue('en');
  await expect(page.getByLabel('Video language').locator('option')).toHaveText(['English', 'አማርኛ · Amharic', 'Afaan Oromoo', 'العربية · Arabic', 'Français · French', 'Español · Spanish']);
  await page.getByLabel('Video language').selectOption('ar');
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page).toHaveURL(/step=videos/);
  await addFootage(page, 'I made these videos');
  await page.goto(page.url().replace('step=videos', 'step=direction'));
  await expect(page.getByLabel('Video language')).toHaveValue('ar');
  await page.getByRole('button', { name: /^Roast battle/ }).click();
  await page.getByRole('button', { name: /^Make/ }).last().click();
  await expect(page.getByTestId('clip').first()).toBeVisible();
  const arabic = await read(page);
  expect(arabic).toMatchObject({ language: 'ar', settings: { voiceId: 'commentator_ar', captionFont: 'dejavu' } });
  expect(arabic.clips.every((c) => !c.caption || ARABIC.test(c.caption))).toBe(true);

  // The preview writes it from right to left, in the font the video is made with.
  await page.getByTestId('clip').first().getByRole('button').first().click();
  const caption = page.locator('div[dir=auto]', { hasText: arabic.clips[0]!.caption }).last();
  await expect(caption).toBeVisible();
  expect(await caption.evaluate((el) => [getComputedStyle(el).direction, getComputedStyle(el.querySelector('span')!).fontFamily])).toEqual(['rtl', '"DejaVu Sans"']);
  expect(await page.evaluate(() => document.fonts.check('700 20px "DejaVu Sans"', 'لا'))).toBe(true);
  await expect(page.locator('#clip-caption')).toHaveAttribute('lang', 'ar');
  await checked(page, 'a clip in Arabic');

  // In French: at once and for nothing, the same cut with other words.
  const had = await credits(page);
  await page.getByRole('radio', { name: 'Whole video' }).click();
  await expect(page.getByText('Changing it is free: the same cut, with its jokes in the new language.')).toBeVisible();
  await page.getByLabel('Video language').selectOption('fr');
  await expect(page.getByTestId('copilot-answer').last()).toContainText('The video is in French now');
  const french = await read(page);
  expect(french).toMatchObject({ language: 'fr', settings: { voiceId: 'commentator_fr', captionFont: 'anton' } });
  expect(french.clips.some((c) => ARABIC.test(c.caption + c.say))).toBe(false);
  expect(cut(french)).toEqual(cut(arabic));
  expect(french.sources.map((s) => [s.id, s.moments.length])).toEqual(arabic.sources.map((s) => [s.id, s.moments.length]));
  await expect(page.getByTestId('clip').first()).toContainText(french.clips[0]!.caption);

  // In words, in a language with no natural voice yet, which it says; and taken back.
  await page.getByTestId('copilot').getByRole('textbox').fill('Make it in Afaan Oromo');
  await page.getByTestId('copilot').getByRole('textbox').press('Enter');
  await expect(page.getByTestId('copilot-answer').last()).toContainText('The video is in Afaan Oromo now');
  await expect(page.getByLabel('Video language')).toHaveValue('om');
  await expect(page.getByText('Afaan Oromo has no natural voice here yet, so the commentator sounds like a computer.')).toBeVisible();
  await checked(page, 'the settings of a video in Afaan Oromo');
  await page.getByTestId('copilot-answer').last().getByRole('button', { name: 'Take back' }).click();
  await expect(page.getByLabel('Video language')).toHaveValue('fr');
  expect((await read(page)).clips.map((c) => c.caption)).toEqual(french.clips.map((c) => c.caption));
  expect(await credits(page)).toBe(had);

  // Made and posted: whoever reads it, and whatever reads it out, knows it is French.
  await page.getByRole('button', { name: /^Make the video/ }).first().click();
  await expect(page).toHaveURL(/\/render\//);
  await expect(page.getByText('720×1280', { exact: false })).toBeVisible({ timeout: 90_000 });
  const job = (await (await page.request.get(`/api/jobs/${page.url().split('/render/')[1]!.split('?')[0]}`)).json()) as RenderJobDto;
  expect(job.status).toBe('SUCCEEDED');
  const sent = page.waitForResponse((r) => r.url().endsWith('/api/posts') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Publish' }).first().click();
  await page.locator('#publish-body').fill('Personne ne l’avait vu venir.');
  await expect(page.locator('#publish-body')).toHaveAttribute('lang', 'fr');
  await page.getByRole('dialog').getByRole('button', { name: 'Publish' }).click();
  const post = (await (await sent).json()) as PostDto;
  expect(post.language).toBe('fr');
  await page.goto(`/p/${post.id}`);
  await expect(page.getByText('Personne ne l’avait vu venir.').first()).toHaveAttribute('lang', 'fr');
  await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute('content', 'fr_FR');
});

test('in Amharic on a small phone: words of one’s own stay, and an AI’s price for them is said before', async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await (await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true })).newPage();
  page.setDefaultTimeout(20_000);
  await chooseLanguage(page, 'en');
  await freshFan(page);
  await chooseLanguage(page, 'am');
  const { id } = (await (await page.request.post('/api/mashups', { headers: H, data: { aspectRatio: '9:16', language: 'am' } })).json()) as MashupDto;
  await page.goto(`/studio/mashup/${id}?step=videos`);
  await addFootage(page, 'እነዚህን ቪዲዮዎች የሠራሁት እኔ ነኝ');
  await page.goto(`/studio/mashup/${id}?step=direction`);
  await expect(page.getByLabel('የቪዲዮው ቋንቋ')).toHaveValue('am');
  await page.getByRole('button', { name: /^ቪዲዮውን ሥራ|^ቅንብሩን ሥራ|ሥራ ·/ }).last().tap();
  await expect(page.getByTestId('clip').first()).toBeVisible();
  await page.getByTestId('clip').first().getByRole('button').first().tap();
  await page.locator('#clip-caption').fill('ጎረቤቴ አበበ ነግሮኝ ነበር');
  await expect(async () => expect((await read(page)).clips[0]!.caption).toBe('ጎረቤቴ አበበ ነግሮኝ ነበር')).toPass();
  await page.getByRole('radio', { name: 'ሙሉ ቪዲዮ' }).tap();
  await expect(page.getByText('ራስዎ የጻፏቸው ቃላት እንዳሉ ይቀራሉ።', { exact: false })).toBeVisible();
  await page.getByLabel('የቪዲዮው ቋንቋ').selectOption('es');
  await expect(page.getByTestId('copilot-answer').last()).toContainText('ቪዲዮው አሁን በስፓኒሽ ነው');
  await expect(page.getByTestId('copilot-answer').last()).toContainText('በ1 ቁራጭ ላይ የጻፏቸው የራስዎ ቃላት እንዳሉ ቀርተዋል');
  const m = await read(page);
  expect(m.clips[0]!.caption).toBe('ጎረቤቴ አበበ ነግሮኝ ነበር');
  expect(m.clips.slice(1).some((c) => /[ሀ-፼]/.test(c.caption))).toBe(false);
  await checked(page, 'the language on a phone');

  // As it looks where an AI writes (made up here, there is none).
  await page.route(`**/api/mashups/${id}`, async (route) => {
    const res = await route.fetch();
    const now = (await res.json()) as MashupDto;
    await route.fulfill({ response: res, json: { ...now, copilot: { ...now.copilot, cost: 1 } } });
  });
  await page.reload();
  await page.getByRole('radio', { name: 'ሙሉ ቪዲዮ' }).tap();
  await expect(page.getByText('የራስዎ ቃላት እንደ አዲስ ይጻፋሉ፦ 1 ክሬዲት።', { exact: false })).toBeVisible();
});
