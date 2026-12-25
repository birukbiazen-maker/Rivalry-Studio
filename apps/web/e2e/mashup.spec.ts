import type { MashupDto, RenderJobDto } from '@sceneai/shared';
import { type Browser, expect, type Locator, type Page, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { matchFootage } from '../../api/test/footage';
import { audit, chooseLanguage, freshFan } from './helpers';

const H = { 'X-Requested-With': 'sceneai' };
let dir: string;
let youtube: Server;

test.beforeAll(async () => {
  // Real videos, made here: a green pitch whose close-ups have one colour each, so the finished video can be checked.
  dir = mkdtempSync(path.join(os.tmpdir(), 'sceneai-e2e-mashup-'));
  matchFootage(`${dir}/derby.mp4`, { seconds: 14, roars: [3, 8.5], face: '0xd02020' });
  matchFootage(`${dir}/training.mov`, { seconds: 10, roars: [3], face: '0x2030d0' });
  matchFootage(`${dir}/old.avi`, { seconds: 8, roars: [2] });
  writeFileSync(`${dir}/fake.mp4`, 'not a video at all');
  writeFileSync(`${dir}/notes.txt`, 'nor this');
  // The API must run with YOUTUBE_OEMBED_URL=http://localhost:4019/oembed: this server, not YouTube.
  youtube = createServer((req, res) => {
    const id = new URL(req.url!, 'http://x').searchParams.get('url')?.split('v=')[1];
    if (id === 'privateVid0') return void res.writeHead(403).end();
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ title: 'Training ground secrets', author_name: 'Abel’s channel' }));
  });
  await new Promise<void>((done, failed) => youtube.once('error', failed).listen(Number(new URL(process.env.YOUTUBE_OEMBED_URL ?? 'http://localhost:4019/oembed').port), done));
});
test.afterAll(async () => {
  await new Promise((done) => youtube.close(done));
  rmSync(dir, { recursive: true, force: true });
});

const checked = async (page: Page, name: string) => {
  await audit(page, name);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name}: wider than the screen`).toBeLessThanOrEqual(0);
};
const read = async (page: Page) => (await (await page.request.get(`/api/mashups/${/mashup\/([^/?]+)/.exec(page.url())![1]}`)).json()) as MashupDto;
const source = (page: Page, title: string) => page.getByTestId('source').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
const ready = (card: Locator) => expect(card).toHaveAttribute('data-status', 'ready', { timeout: 60_000 });
const saved = (page: Page) => expect(page.getByTestId('save-state')).toHaveAttribute('data-state', 'saved');
const files = (page: Page) => page.locator('input[type=file][multiple]');
const clips = (page: Page) => page.getByTestId('clip');

/** The colour of the picture's upper middle, clear of captions. */
function colourAt(file: string, seconds: number) {
  const px = execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-ss', seconds.toFixed(3), '-i', file, '-frames:v', '1', '-vf', 'crop=iw/12:ih/8:iw*0.42:ih*0.12,scale=1:1:flags=area,format=rgb24', '-f', 'rawvideo', 'pipe:1']);
  const [r, g, b] = [px[0]!, px[1]!, px[2]!];
  return r > 150 && g < 90 && b < 90 ? 'red' : b > 130 && r < 100 && g < 100 ? 'blue' : g > r * 1.4 && g > b * 1.2 ? 'green' : `rgb(${r},${g},${b})`;
}

test('a YouTube link, a file and a recording become one video, cut the way its maker wants', async ({ page }) => {
  test.setTimeout(240_000);
  page.setDefaultTimeout(20_000);
  await freshFan(page, { language: 'en' });

  // From the Create menu.
  await page.goto('/home');
  await page.getByRole('button', { name: /^Create/ }).first().click();
  await page.getByRole('dialog').getByRole('button', { name: /^Clip mashup/ }).click();
  await expect(page.getByRole('heading', { name: 'Mash up your clips', level: 1 })).toBeVisible();
  await page.getByLabel('Name').fill('Derby day, honestly');
  await page.getByRole('button', { name: /Square 1:1/ }).click();
  await checked(page, 'new mashup');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByText('No videos yet')).toBeVisible();

  // Nothing is taken before they say they may use it, and only videos are.
  await files(page).setInputFiles(`${dir}/derby.mp4`);
  await expect(page.getByRole('alert').filter({ hasText: 'only videos you may use' })).toBeVisible();
  await expect(page.getByTestId('source')).toHaveCount(0);
  await page.getByText('I made these videos, or I have permission to use them.').click();
  await files(page).setInputFiles(`${dir}/notes.txt`);
  await expect(page.getByText('notes.txt isn’t a video we can take', { exact: false }).first()).toBeVisible();
  await files(page).setInputFiles(`${dir}/derby.mp4`);
  await ready(source(page, 'derby'));

  // YouTube: its title comes along, the video itself doesn't.
  await page.getByLabel('YouTube link').fill('https://youtu.be/privateVid0');
  await page.getByRole('button', { name: 'Add link' }).click();
  await expect(page.getByText('That didn’t work').first()).toBeVisible();
  await page.getByLabel('YouTube link').fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  await page.getByRole('button', { name: 'Add link' }).click();
  const linked = source(page, 'Training ground secrets');
  await expect(linked).toHaveAttribute('data-status', 'needs_file');
  await expect(linked).toContainText('We don’t download from YouTube.');
  await expect(linked.getByRole('link', { name: /Open on YouTube/ })).toHaveAttribute('href', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), linked.getByRole('button', { name: 'Add its file' }).click()]);
  await chooser.setFiles(`${dir}/training.mov`);

  // Themselves, on camera, with a pause in the middle; the first take is thrown away.
  await page.getByRole('button', { name: 'Record yourself' }).click();
  const camera = page.getByRole('dialog', { name: 'Record yourself' });
  await camera.getByRole('button', { name: 'Turn on the camera' }).click();
  await camera.getByRole('button', { name: 'Start recording' }).click();
  await page.waitForTimeout(1300);
  await camera.getByRole('button', { name: 'Stop' }).click();
  await camera.getByRole('button', { name: 'Record again' }).click();
  await camera.getByRole('button', { name: 'Start recording' }).click();
  await expect(camera.getByText('Recording', { exact: true })).toBeVisible();
  await page.waitForTimeout(1500);
  await camera.getByRole('button', { name: 'Pause' }).click();
  await expect(camera.getByText('Paused', { exact: true })).toBeVisible();
  await camera.getByRole('button', { name: 'Go on' }).click();
  await page.waitForTimeout(1500);
  await camera.getByRole('button', { name: 'Stop' }).click();
  await expect(camera.getByTestId('take')).toBeVisible();
  await checked(page, 'the take');
  await camera.getByRole('button', { name: 'Use this take' }).click();
  await Promise.all([ready(linked), ready(source(page, 'Reaction'))]);
  await expect(page.getByTestId('source')).toHaveCount(3);
  await checked(page, 'three videos');

  // What a moment is, in the maker's words.
  await source(page, 'derby').getByTestId('moment').first().getByRole('button').nth(1).click();
  const moment = page.getByRole('dialog', { name: 'This moment' });
  await moment.getByLabel('What happens?').selectOption('miss');
  await moment.getByLabel('In your words').fill('Open goal, over the bar');
  await checked(page, 'a moment');
  await page.keyboard.press('Escape');
  await expect(source(page, 'derby').getByTestId('moment').first()).toContainText('Miss');

  // The first cut: every video is in it.
  await page.getByRole('button', { name: 'Next: Direction' }).click();
  await page.getByRole('button', { name: /^Opposite moments/ }).click();
  await page.getByRole('radio', { name: '10 s', exact: true }).click();
  await checked(page, 'direction');
  await page.getByRole('button', { name: /^Make my mashup/ }).click();
  await expect(clips(page).first()).toBeVisible({ timeout: 60_000 });
  const first = await read(page);
  expect(new Set(first.clips.map((c) => c.sourceId)).size).toBe(3);
  expect(first.choices).toMatchObject({ mode: 'opposite', targetSec: 10 });
  await checked(page, 'timeline');

  // The preview plays it, clip after clip.
  await page.getByRole('button', { name: 'Play the preview' }).click();
  await expect(page.getByTestId('mashup-preview')).toHaveAttribute('data-clip', '1', { timeout: 20_000 });
  await page.getByRole('button', { name: 'Pause the preview' }).click();

  // Another way of joking over the same videos: nothing is uploaded or looked through again.
  await page.getByRole('radio', { name: '2. Direction' }).click();
  await page.getByRole('button', { name: /^Chaotic mashup/ }).click();
  await page.getByRole('button', { name: /^Make a new cut/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Make a new cut/ }).click();
  await expect(clips(page).first()).toBeVisible({ timeout: 60_000 });
  await expect(async () => {
    const now = await read(page);
    expect(now.clips.map((c) => `${c.momentId} ${c.fromMs} ${c.durationMs}`)).not.toEqual(first.clips.map((c) => `${c.momentId} ${c.fromMs} ${c.durationMs}`));
  }).toPass({ timeout: 30_000 });

  // Down to two, then built up by hand: the red close-up, the blue one, then themselves.
  const cut = await read(page);
  for (let left = cut.clips.length; left > 2; left--) {
    await clips(page).nth(left - 1).getByRole('button').first().click();
    await page.getByRole('button', { name: 'Delete clip' }).click();
    await expect(clips(page)).toHaveCount(left - 1);
  }
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(clips(page)).toHaveCount(3);
  await page.getByRole('button', { name: 'Redo' }).click();
  await expect(clips(page)).toHaveCount(2);
  // By keyboard: from the start, a second at a time and then a tenth.
  const slide = async (label: string, ms: number) => {
    const thumb = page.getByRole('slider', { name: label, exact: true });
    await thumb.press('Home');
    const steps = (ms - Number(await thumb.getAttribute('aria-valuemin'))) / 100;
    for (let i = 0; i < Math.floor(steps / 10); i++) await thumb.press('Shift+ArrowRight');
    for (let i = 0; i < steps % 10; i++) await thumb.press('ArrowRight');
    await expect(thumb).toHaveAttribute('aria-valuenow', String(ms));
  };
  const add = async (title: string) => {
    await page.getByRole('button', { name: 'Add a clip' }).click();
    const picker = page.getByRole('dialog', { name: 'Add a clip' });
    await picker.getByRole('button', { name: new RegExp(title) }).last().click();
    await expect(picker).toBeHidden();
  };
  await clips(page).nth(1).getByRole('button').first().click();
  for (const [i, title] of ['derby', 'Training ground secrets', 'Reaction'].entries()) {
    await add(title);
    await expect(clips(page)).toHaveCount(3 + i);
  }
  for (let i = 0; i < 2; i++) {
    await clips(page).first().getByRole('button').first().click();
    await page.getByRole('button', { name: 'Delete clip' }).click();
    await expect(clips(page)).toHaveCount(4 - i);
  }
  // Close-ups are from two seconds after each roar.
  await clips(page).nth(0).getByRole('button').first().click();
  await slide('Lasts', 2000);
  await slide('Starts at', 5200);
  await page.getByRole('radio', { name: '1×', exact: true }).click();
  await page.getByLabel('Caption', { exact: true }).fill('The plan');
  await clips(page).nth(1).getByRole('button').first().click();
  await slide('Lasts', 2000);
  await slide('Starts at', 5200);
  await page.getByLabel('Caption', { exact: true }).fill('The reality');
  await page.getByLabel('Effect', { exact: true }).selectOption('zoom');
  await page.getByLabel('Comes in with').selectOption('fade');
  // Themselves first, by keyboard, then back by the button.
  await clips(page).nth(2).getByRole('button').first().click();
  await slide('Lasts', 1500);
  await page.keyboard.press('Escape');
  await clips(page).nth(2).getByRole('button').first().press('Alt+ArrowLeft');
  await expect(async () => expect((await read(page)).clips.map((c) => c.caption).indexOf('The reality')).toBe(2)).toPass({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Later' }).click();
  await saved(page);
  await checked(page, 'the cut');

  // It is all there after coming back.
  const mine = await read(page);
  expect(mine.clips.map((c) => [mine.sources.find((s) => s.id === c.sourceId)!.title, c.durationMs])).toEqual([
    ['derby', 2000],
    ['Training ground secrets', 2000],
    ['Reaction', 1500],
  ]);
  expect(mine.clips[1]).toMatchObject({ fromMs: 5200, effect: 'zoom', transition: 'fade', caption: 'The reality' });
  await page.reload();
  await expect(clips(page)).toHaveCount(3);
  await expect(clips(page).nth(0)).toContainText('The plan');

  // The finished video is that cut: its length, its shape, and each clip in its place.
  await page.getByRole('button', { name: /^Make the video/ }).click();
  await expect(page).toHaveURL(/\/render\//);
  // Square, at the free plan's sharpness.
  await expect(page.getByText('720×720', { exact: false })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('The footage is yours', { exact: false })).toBeVisible();
  await checked(page, 'finished mashup');
  const job = (await (await page.request.get(`/api/jobs/${page.url().split('/render/')[1]!.split('?')[0]}`)).json()) as RenderJobDto;
  const out = `${dir}/finished.mp4`;
  writeFileSync(out, await (await page.request.get(job.output!.url)).body());
  const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out]).toString());
  expect(seconds).toBeGreaterThan(4.6);
  expect(seconds).toBeLessThan(5.6);
  expect(colourAt(out, 0.8)).toBe('red');
  expect(colourAt(out, 2.8)).toBe('blue');
  expect(colourAt(out, seconds - 0.5)).not.toMatch(/red|blue/);

  // It is with the rest of their work, and opens in this editor.
  await page.goto('/creations');
  await page.getByRole('button', { name: /Derby day, honestly/ }).first().click();
  await expect(page).toHaveURL(new RegExp(`/studio/mashup/${mine.id}`));
});

/** A small phone, in Amharic. */
const phone = async (browser: Browser) => {
  const page = await (await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true })).newPage();
  page.setDefaultTimeout(20_000);
  await chooseLanguage(page, 'en');
  return page;
};

test('on a small phone in Amharic: an upload that stops goes on, a bad file says why, and it all fits', async ({ browser }) => {
  test.setTimeout(180_000);
  const page = await phone(browser);
  await freshFan(page);
  await chooseLanguage(page, 'am');
  const { id } = (await (await page.request.post('/api/mashups', { headers: H, data: { aspectRatio: '9:16', language: 'am' } })).json()) as MashupDto;
  await page.goto(`/studio/mashup/${id}?step=videos`);
  await page.getByText('እነዚህን ቪዲዮዎች የሠራሁት እኔ ነኝ', { exact: false }).click();

  // Something that only calls itself a video.
  await files(page).setInputFiles(`${dir}/fake.mp4`);
  const fake = source(page, 'fake');
  await expect(fake).toHaveAttribute('data-status', 'failed', { timeout: 60_000 });
  await expect(fake.getByRole('alert')).toContainText('ፋይል');
  await checked(page, 'a file that failed');
  await fake.getByRole('button', { name: 'የfake አማራጮች' }).click();
  await page.getByRole('menuitem', { name: 'አስወግድ' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'አስወግድ' }).click();
  await expect(page.getByTestId('source')).toHaveCount(0);

  // The page closes halfway through a big file. Back again, only the rest of it is sent.
  const big = `${dir}/big.mp4`;
  matchFootage(big, { seconds: 8, roars: [2], face: '0xd02020', codec: ['-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '12M', '-minrate', '12M', '-maxrate', '12M', '-bufsize', '2M', '-x264-params', 'nal-hrd=cbr:force-cfr=1', '-pix_fmt', 'yuv420p', '-c:a', 'aac'] });
  expect(readFileSync(big).length).toBeGreaterThan(9 * 1024 * 1024);
  const sent: string[] = [];
  await page.route('**/api/mashups/*/sources/*/parts/*', async (route) => {
    const part = route.request().url().split('/parts/')[1]!;
    // The first part arrives; the others never do.
    if (part === '0') await route.continue();
  });
  await files(page).setInputFiles(big);
  const card = source(page, 'big');
  await expect(async () => expect((await read(page)).sources[0]?.upload?.received).toEqual([0])).toPass({ timeout: 20_000 });
  // Closed first: parts that are held back would be let go otherwise.
  const here = page.url();
  await page.goto('about:blank');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.goto(here);
  await expect(card).toContainText('33%');
  await checked(page, 'an unfinished upload');
  page.on('request', (r) => r.url().includes('/parts/') && sent.push(r.url().split('/parts/')[1]!));
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), card.getByRole('button', { name: 'ፋይሉን እንደገና ምረጥ' }).tap()]);
  await chooser.setFiles(big);
  await ready(card);
  expect(sent.sort()).toEqual(['1', '2']);
  await page.getByText('እነዚህን ቪዲዮዎች የሠራሁት እኔ ነኝ', { exact: false }).click();
  await files(page).setInputFiles(`${dir}/old.avi`);
  await ready(source(page, 'old'));
  await checked(page, 'videos on a phone');

  await page.getByRole('button', { name: 'ቀጥል፦ አቅጣጫ' }).or(page.getByRole('button', { name: /አቅጣጫ$/ })).last().tap();
  await checked(page, 'direction on a phone');
  await page.getByRole('button', { name: /^ቅንብሩን ሥራ/ }).tap();
  await expect(clips(page).first()).toBeVisible({ timeout: 60_000 });
  await clips(page).nth(1).getByRole('button').first().tap();
  await checked(page, 'editing on a phone');
  // Captions come in the mashup's language.
  expect((await read(page)).clips.filter((c) => c.caption).every((c) => /[ሀ-፼]/.test(c.caption))).toBe(true);

  // Removing a video takes its clips along.
  const before = await read(page);
  await page.getByRole('radio', { name: '1. ቪዲዮዎች' }).tap();
  await source(page, 'old').getByRole('button', { name: 'የold አማራጮች' }).tap();
  await page.getByRole('menuitem', { name: 'አስወግድ' }).tap();
  await page.getByRole('dialog').getByRole('button', { name: 'አስወግድ' }).tap();
  await expect(page.getByTestId('source')).toHaveCount(1);
  const after = await read(page);
  const old = before.sources.find((s) => s.title === 'old')!.id;
  expect(before.clips.some((c) => c.sourceId === old)).toBe(true);
  expect(after.clips).toHaveLength(before.clips.filter((c) => c.sourceId !== old).length);
});
