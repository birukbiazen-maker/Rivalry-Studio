import { type DashboardDto, type JobDto, type MashupDto, type PostingDto, type RenderJobDto } from '@sceneai/shared';
import { expect, type Page, test } from '@playwright/test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { matchFootage } from '../../api/test/footage';
import { audit, chooseLanguage, freshFan } from './helpers';

/** A finished video on its way to YouTube, TikTok and Instagram, and the creator's dashboard. */
const H = { 'X-Requested-With': 'sceneai' };
let dir: string;
test.beforeAll(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'sceneai-e2e-posting-'));
  matchFootage(`${dir}/derby.mp4`, { seconds: 20, roars: [3, 9, 15], face: '0xd02020' });
});
test.afterAll(() => rmSync(dir, { recursive: true, force: true }));

const checked = async (page: Page, name: string) => {
  await audit(page, name);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name}: wider than the screen`).toBeLessThanOrEqual(0);
};
const get = async <T>(page: Page, url: string) => (await (await page.request.get(`/api${url}`)).json()) as T;
async function done(page: Page, id: string, timeout: number) {
  await expect(async () => {
    const j = await get<RenderJobDto | JobDto>(page, `/jobs/${id}`);
    expect(j.status, j.error ?? undefined).toBe('SUCCEEDED');
  }).toPass({ timeout, intervals: [500] });
}
/** A short mashup of real footage, cut and rendered; its finished page is open. */
async function finished(page: Page, aspectRatio: string, language: 'en' | 'am', rights: string) {
  const { id } = (await (await page.request.post('/api/mashups', { headers: H, data: { aspectRatio, language } })).json()) as MashupDto;
  await page.goto(`/studio/mashup/${id}?step=videos`);
  await page.getByText(rights, { exact: false }).click();
  await page.locator('input[type=file][multiple]').setInputFiles(`${dir}/derby.mp4`);
  await expect(page.locator('[data-testid=source][data-status=ready]')).toHaveCount(1, { timeout: 60_000 });
  const send = async (what: string) => ((await (await page.request.post(`/api/mashups/${id}/${what}`, { headers: { ...H, 'Idempotency-Key': `${what}-${id}` } })).json()) as JobDto).id;
  expect((await page.request.patch(`/api/mashups/${id}`, { headers: H, data: { choices: { format: 'fails', targetSec: 10 } } })).status()).toBe(200);
  await done(page, await send('plan'), 30_000);
  const render = await send('render');
  await done(page, render, 90_000);
  await page.goto(`/studio/mashup/${id}/render/${render}`);
  return { id, render };
}
const kit = (page: Page) => page.locator('#post-kit');

test('a wide mashup gets ready for Shorts, TikTok and Reels: upright, its words, a thumbnail, the file, the link, and the dashboard', async ({ page, context }) => {
  test.setTimeout(240_000);
  page.setDefaultTimeout(20_000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await freshFan(page, { language: 'en' });
  await page.goto('/dashboard');
  await expect(page.getByText('Nothing to count yet')).toBeVisible();
  const { id, render: wide } = await finished(page, '16:9', 'en', 'I made these videos');

  // The shape is wrong for all three, each in its own way. One button puts it right.
  await expect(kit(page)).toContainText('YouTube shows it as an ordinary video');
  await kit(page).getByRole('radio', { name: 'TikTok' }).click();
  await expect(kit(page)).toContainText('empty space above and below');
  const { uprightCredits } = await get<PostingDto>(page, `/posting/${id}`);
  await kit(page).getByRole('button', { name: `Make it upright (${uprightCredits} credit` }).click();
  await page.waitForURL((u) => /\/render\//.test(u.pathname) && !u.pathname.endsWith(wide));
  const upright = page.url().split('/').pop()!;
  await expect(kit(page)).toContainText('Fills the screen on YouTube Shorts, and it is short enough.', { timeout: 90_000 });
  await expect(page.getByRole('button', { name: /^Make it upright/ })).toHaveCount(0);
  const video = page.locator('video').first();
  await expect(async () => expect(await video.evaluate((v: HTMLVideoElement) => v.videoHeight / (v.videoWidth || 1))).toBeCloseTo(16 / 9, 1)).toPass();

  // The words: other ones, a title from the list, my own, kept.
  const title = kit(page).getByLabel('Title', { exact: true });
  const first = await title.inputValue();
  expect(first.length).toBeGreaterThan(5);
  await kit(page).getByRole('button', { name: 'Write others' }).click();
  await expect(title).not.toHaveValue(first);
  await kit(page).getByRole('group', { name: 'Other titles' }).getByRole('button').first().click();
  await title.fill('Our Sunday league, ranked by pain');
  await kit(page).getByLabel('Hashtags').fill('#sunday league, football league');
  await kit(page).getByRole('button', { name: 'Save my words' }).click();
  await expect(page.getByText('Your words are saved', { exact: true })).toBeVisible();
  await expect(kit(page).getByRole('button', { name: 'Save my words' })).toHaveCount(0);
  await expect(kit(page).getByTestId('post-title-out')).toHaveText('Our Sunday league, ranked by pain');
  await kit(page).getByRole('radio', { name: 'TikTok' }).click();
  // TikTok has no title of its own: it leads the caption.
  await expect(kit(page).getByTestId('post-title-out')).toHaveCount(0);
  await kit(page).getByRole('button', { name: 'Copy caption' }).click();
  const caption = await page.evaluate(() => navigator.clipboard.readText());
  expect(caption).toMatch(/^Our Sunday league, ranked by pain\n/);
  expect(caption).toMatch(/#sunday #league #football$/);
  // Replacing words of one's own asks first.
  await kit(page).getByRole('button', { name: 'Write others' }).click();
  await expect(page.getByRole('dialog')).toContainText('What you wrote yourself will be replaced');
  await page.keyboard.press('Escape');

  // A thumbnail from the picture on the screen, with words of one's own.
  await video.evaluate((v: HTMLVideoElement) => void (v.currentTime = 2.4));
  await kit(page).getByRole('button', { name: 'On screen now, 0:02' }).click();
  await kit(page).getByLabel('Big words').fill('PAIN');
  await kit(page).getByRole('radio', { name: 'Bottom' }).click();
  await kit(page).getByRole('button', { name: 'Make the thumbnail' }).click();
  await expect(kit(page).getByRole('img', { name: 'Your thumbnail' })).toBeVisible();
  const [jpg] = await Promise.all([page.waitForEvent('download'), kit(page).getByRole('link', { name: 'Download JPG' }).click()]);
  const bytes = readFileSync(await jpg.path());
  expect(bytes.subarray(0, 3).toString('hex')).toBe('ffd8ff');
  expect(bytes.length).toBeLessThan(2 * 1024 * 1024);
  expect((await get<PostingDto>(page, `/posting/${id}`)).cover).toMatchObject({ headline: 'PAIN', place: 'bottom', renderId: upright });

  // The file, for one platform; then the post it became.
  const [mp4] = await Promise.all([page.waitForEvent('download'), kit(page).getByRole('link', { name: 'Download for TikTok' }).click()]);
  expect(mp4.suggestedFilename()).toMatch(/\.mp4$/);
  await expect(kit(page).getByRole('link', { name: 'Open TikTok' })).toHaveAttribute('rel', /noopener/);
  await kit(page).getByLabel('Posted it?').fill('https://example.com/my-video');
  await kit(page).getByRole('button', { name: 'Add link' }).click();
  await expect(page.getByText('Couldn’t add that link', { exact: true })).toBeVisible();
  await kit(page).getByLabel('Posted it?').fill('https://www.youtube.com/shorts/dQw4w9WgXcQ?feature=share');
  await kit(page).getByRole('button', { name: 'Add link' }).click();
  await expect(kit(page).getByRole('link', { name: 'See it on YouTube' })).toHaveAttribute('href', /dQw4w9WgXcQ/);
  await checked(page, 'a finished video ready for other platforms');

  // It is all still there later, and the first version points here.
  await page.goto(`/studio/mashup/${id}/render/${wide}`);
  await page.getByRole('link', { name: 'Open the newest' }).click();
  await expect(kit(page).getByLabel('Title', { exact: true })).toHaveValue('Our Sunday league, ranked by pain');

  // The dashboard counts what was really made and taken.
  await page.goto('/creations');
  await page.getByRole('main').getByRole('link', { name: 'Dashboard' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible();
  const d = await get<DashboardDto>(page, '/posting/dashboard');
  expect(d.all).toMatchObject({ videos: 2, exports: 2 });
  expect(d.months.at(-1)).toMatchObject({ videos: 2, exports: 2 });
  await expect(page.getByText('Fails, faster and faster')).toBeVisible();
  await expect(page.getByText('Making videos')).toBeVisible();
  const chart = page.getByRole('list', { name: 'Month by month: Videos' });
  await chart.getByRole('button').last().focus();
  await expect(chart.getByRole('presentation')).toContainText('2');
  await page.getByRole('radio', { name: 'Credits' }).click();
  await page.getByText('Show as a table').click();
  await expect(page.getByRole('region', { name: 'Month by month' }).getByRole('row')).toHaveCount(7);
  const history = page.getByRole('listitem').filter({ hasText: 'Finished' });
  await expect(history).toHaveCount(2);
  await expect(history.first()).toContainText('720×1280');
  await expect(history.first()).toContainText('TikTok');
  await expect(history.first().getByRole('link', { name: 'See it on YouTube' })).toBeVisible();
  await expect(history.last()).toContainText('Not taken anywhere yet');
  await checked(page, 'the dashboard');
  await history.first().getByRole('link', { name: 'Get it ready to post' }).click();
  await expect(kit(page)).toBeVisible();
});

test('in Amharic on a phone: the words of the video, and the numbers', async ({ page }) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(20_000);
  await page.setViewportSize({ width: 360, height: 740 });
  await freshFan(page, { language: 'am' });
  await chooseLanguage(page, 'am');
  await finished(page, '9:16', 'am', 'እነዚህን ቪዲዮዎች የሠራሁት');
  await expect(kit(page).getByRole('heading', { name: 'ለሌሎች መድረኮች ዝግጁ' })).toBeVisible();
  expect(await kit(page).getByLabel('ርዕስ', { exact: true }).inputValue()).toMatch(/[ሀ-፼]/);
  await kit(page).getByRole('button', { name: 'የሽፋን ሥዕሉን ሥራ' }).click();
  await expect(kit(page).getByRole('img', { name: 'የሽፋን ሥዕልዎ' })).toBeVisible();
  await checked(page, 'a finished video ready for other platforms, Amharic phone');
  await page.goto('/dashboard');
  await expect(page.getByText('በዚህ ወር ጥቅም ላይ የዋለ')).toBeVisible();
  await expect(page.getByText('ውድቀቶች፣ እየፈጠኑ')).toBeVisible();
  await checked(page, 'the dashboard, Amharic phone');
});
