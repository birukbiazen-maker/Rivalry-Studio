import { expect, type Locator, type Page, test } from '@playwright/test';
import type { MashupDto, RenderJobDto } from '@sceneai/shared';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { matchFootage } from '../../api/test/footage';
import { audit, chooseLanguage, freshFan, uniq } from './helpers';
import { youtubeStandIn } from './youtube';

/** Finding videos: a creator's own moments from another mashup, and links on YouTube, through the real stack. */
let dir: string;
let youtube: Awaited<ReturnType<typeof youtubeStandIn>>;
const H = { 'X-Requested-With': 'sceneai' };
/** YouTube's answers are remembered for hours, so every run looks for a club of its own. */
const club = uniq('Kolfe');

test.beforeAll(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'sceneai-e2e-find-'));
  matchFootage(`${dir}/derby.mp4`, { seconds: 10, roars: [3], face: '0xd02020' });
  matchFootage(`${dir}/village.mp4`, { seconds: 10, roars: [3], face: '0x2030d0' });
  youtube = await youtubeStandIn([
    { id: 'villageCup0', title: `Village cup final, ${club} open goal`, channel: 'Village TV', creativeCommons: true, description: '0:00 Kick-off\n0:42 Open goal, over the bar\n1:10 The coach can’t believe it' },
    { id: 'fullMatch00', title: `${club} full match`, duration: 'PT1H45M' },
    { id: 'liveMatch00', title: `${club} live now`, live: true },
  ]);
});
test.afterAll(async () => {
  await youtube.stop();
  rmSync(dir, { recursive: true, force: true });
});
test.beforeEach(async ({ page }) => {
  // YouTube's pictures come from YouTube itself, which isn't there in a test.
  await page.route('https://i.ytimg.com/**', (r) => r.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect width="16" height="9" fill="#2a7a3a"/></svg>' }));
});

const checked = async (page: Page, name: string) => {
  await audit(page, name);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name}: wider than the screen`).toBeLessThanOrEqual(0);
};
const source = (page: Page, title: string) => page.getByTestId('source').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
const ready = (card: Locator) => expect(card).toHaveAttribute('data-status', 'ready', { timeout: 60_000 });
const start = async (page: Page, title: string, aspectRatio = '1:1') => ((await (await page.request.post('/api/mashups', { headers: H, data: { title, aspectRatio, language: 'en' } })).json()) as MashupDto).id;

test('a moment from an earlier mashup and a link found on YouTube become a new video', async ({ page }) => {
  test.setTimeout(240_000);
  page.setDefaultTimeout(20_000);
  await freshFan(page, { language: 'en' });
  const old = await start(page, 'Last season');
  await page.goto(`/studio/mashup/${old}?step=videos`);
  await page.getByText('I made these videos, or I have permission to use them.').click();
  await page.locator('input[type=file][multiple]').setInputFiles(`${dir}/derby.mp4`);
  await ready(source(page, 'derby'));
  await source(page, 'derby').getByTestId('moment').first().getByRole('button').nth(1).click();
  const moment = page.getByRole('dialog', { name: 'This moment' });
  await moment.getByLabel('What happens?').selectOption('miss');
  await moment.getByLabel('In your words').fill('He skies it');
  await page.keyboard.press('Escape');
  await expect(source(page, 'derby').getByTestId('moment').first()).toContainText('Miss');

  // From the page that starts a mashup: first something to cut.
  await page.goto('/studio/mashup/new');
  await page.getByRole('link', { name: 'Nothing to cut yet? Find videos first' }).click();
  await expect(page.getByRole('heading', { name: 'Find videos', level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/\/studio\/find$/);
  const own = page.getByTestId('own-moment');
  await expect(own.first()).toBeVisible();
  await page.getByRole('button', { name: 'Goalkeeper mistakes' }).click();
  await expect(page.getByText('None of your 1 video has that.')).toBeVisible();
  await page.getByRole('button', { name: 'Open goal misses' }).click();
  await expect(own).toHaveCount(1);
  await expect(own).toContainText('He skies it');
  await expect(own).toContainText('derby, in “Last season”');
  await own.getByRole('button', { name: /^Play:/ }).click();
  await expect(async () => expect(await own.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0)).toPass();
  await checked(page, 'find videos');

  // It goes into a mashup that starts with it.
  await own.getByRole('button', { name: 'Use its video' }).click();
  const which = page.getByRole('dialog', { name: 'Which mashup is it for?' });
  await expect(which.getByRole('button', { name: /Last season/ })).toBeVisible();
  await checked(page, 'which mashup');
  await which.getByRole('button', { name: 'Start a new mashup' }).click();
  await expect(page.getByText('Added to the mashup', { exact: true })).toBeVisible();
  await expect(own).toContainText('In this mashup');
  await expect(page.getByTestId('find-target')).toContainText('1 of ');

  // YouTube is asked when they say so, not while they type.
  await page.getByLabel('What are you looking for?').fill(`${club} open goal`);
  await expect(page.getByText(`YouTube is asked for: ${club} open goal`)).toBeVisible();
  await expect(page.getByText('5 of today’s 5 searches left')).toBeVisible();
  expect(youtube.searches.filter((s) => s.get('q')!.includes(club))).toHaveLength(0);
  await page.getByRole('button', { name: 'Search YouTube' }).click();
  const videos = page.getByTestId('youtube-video');
  await expect(videos).toHaveCount(3);
  await expect(page.getByText('4 of today’s 5 searches left')).toBeVisible();
  await expect(videos.nth(0)).toContainText('Village TV · ');
  await expect(videos.nth(0)).toContainText('Free to reuse');
  await expect(videos.nth(0).getByRole('link', { name: /0:42 ?Open goal, over the bar/ })).toHaveAttribute('href', 'https://www.youtube.com/watch?v=villageCup0&t=42s');
  await expect(videos.nth(1)).toContainText('Longer than your plan takes.');
  await expect(videos.nth(2)).toContainText('A live stream.');
  await expect(videos.nth(1).getByRole('button')).toHaveCount(0);
  await checked(page, 'results from YouTube');

  // The link goes in without its file, and says so. Coming back shows the same results without another search.
  await videos.nth(0).getByRole('button', { name: 'Add link' }).click();
  await expect(page.getByText('Link added. Its file comes from you.', { exact: true })).toBeVisible();
  await expect(videos.nth(0)).toContainText('In this mashup');
  await page.reload();
  await expect(videos.nth(0)).toContainText('In this mashup');
  await expect(page.getByText('4 of today’s 5 searches left')).toBeVisible();
  // Only what others may reuse.
  await page.getByText('Only free to reuse').click();
  await page.getByRole('button', { name: 'Search YouTube' }).click();
  await expect(videos).toHaveCount(1);
  expect(youtube.searches.filter((s) => s.get('q')!.includes(club)).map((s) => s.get('videoLicense'))).toEqual([null, 'creativeCommon']);

  // The old mashup goes; what was taken from it stays.
  await page.getByRole('link', { name: 'Open the mashup' }).click();
  await ready(source(page, 'derby'));
  await expect(source(page, 'derby').getByTestId('moment').first()).toContainText('Miss');
  expect((await page.request.delete(`/api/studio/projects/${old}`, { headers: H })).status()).toBe(200);
  const linked = source(page, `Village cup final, ${club} open goal`);
  await expect(linked).toHaveAttribute('data-status', 'needs_file');
  await expect(linked).toContainText('Free to reuse');
  await page.getByText('I made these videos, or I have permission to use them.').click();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), linked.getByRole('button', { name: 'Add its file' }).click()]);
  await chooser.setFiles(`${dir}/village.mp4`);
  await ready(linked);

  // Both are in the finished video, and the words it is posted with name whoever let them reuse it.
  await page.getByRole('button', { name: 'Next: Direction' }).click();
  await page.getByRole('radio', { name: '10 s', exact: true }).click();
  await page.getByRole('button', { name: /^Make my mashup/ }).click();
  await expect(page.getByTestId('clip').first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: /^Make the video/ }).click();
  await expect(page).toHaveURL(/\/render\//);
  await expect(page.getByTestId('post-text-out')).toContainText(/With clips from these videos \(Creative Commons BY, edited\):\s*“Village cup final, .+”, Village TV: https:\/\/youtu\.be\/villageCup0/, { timeout: 90_000 });
  const job = (await (await page.request.get(`/api/jobs/${page.url().split('/render/')[1]!.split('?')[0]}`)).json()) as RenderJobDto;
  const out = `${dir}/finished.mp4`;
  writeFileSync(out, await (await page.request.get(job.output!.url)).body());
  // Each video's close-ups have a colour of their own: one look at the whole finished file.
  const px = execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-i', out, '-vf', 'fps=5,crop=iw/12:ih/8:iw*0.42:ih*0.12,scale=1:1:flags=area,format=rgb24', '-f', 'rawvideo', 'pipe:1']);
  const seen = new Set(Array.from({ length: px.length / 3 }, (_, i) => [...px.subarray(i * 3, i * 3 + 3)] as [number, number, number]).map(([r, g, b]) => (r > 150 && g < 90 && b < 90 ? 'red' : b > 130 && r < 100 && g < 100 ? 'blue' : 'other')));
  expect(seen).toContain('red');
  expect(seen).toContain('blue');
});

test('on a phone, in Amharic, and where YouTube’s results can’t be shown', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await freshFan(page, { language: 'am' });
  await chooseLanguage(page, 'am');
  const id = await start(page, 'የሳምንቱ ቀልድ', '9:16');
  await page.goto(`/studio/mashup/${id}?step=videos`);
  await page.getByRole('link', { name: /^ቪዲዮ ያግኙ/ }).click();
  await expect(page.getByTestId('find-target')).toContainText('ወደ «የሳምንቱ ቀልድ» በማከል ላይ');
  await expect(page.getByText('ገና የእርስዎ ቪዲዮዎች የሉም')).toBeVisible();
  await page.getByRole('button', { name: 'የግብ ጠባቂ ስህተቶች' }).click();
  await expect(page.getByText('ዩቲዩብ የሚጠየቀው፦ goalkeeper mistake')).toBeVisible();
  await checked(page, 'find videos in Amharic');

  // Without a key for YouTube, its own page does the searching.
  await page.route('**/api/discovery/mine**', async (r) => {
    const res = await r.fetch();
    const body = (await res.json()) as { youtube: { here: boolean } };
    await r.fulfill({ response: res, json: { ...body, youtube: { ...body.youtube, here: false } } });
  });
  await page.reload();
  await page.getByRole('button', { name: 'የግብ ጠባቂ ስህተቶች' }).click();
  await expect(page.getByRole('link', { name: 'በራሱ በዩቲዩብ ላይ ፈልግ' })).toHaveAttribute('href', 'https://www.youtube.com/results?search_query=goalkeeper%20mistake');
  await expect(page.getByRole('button', { name: 'ዩቲዩብ ላይ ፈልግ' })).toHaveCount(0);
  await page.getByLabel('እዚያ አግኝተዋል? ማስፈንጠሪያውን ይለጥፉ').fill('https://youtu.be/villageCup0');
  await page.getByRole('button', { name: 'ማስፈንጠሪያ አክል' }).click();
  await expect(page.getByText('ማስፈንጠሪያው ገብቷል። ፋይሉን የሚያመጡት እርስዎ ነዎት።', { exact: true })).toBeVisible();
  await expect(page.getByTestId('find-target')).toContainText('1 ከ');
  await checked(page, 'find videos without a key');
});
