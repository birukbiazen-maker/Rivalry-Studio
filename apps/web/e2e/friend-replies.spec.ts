import { DEFAULT_MEME_SPEC, type PostDto, type VideoProjectDto } from '@sceneai/shared';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { audit, chooseLanguage, freshFan, uniq } from './helpers';

const H = { 'X-Requested-With': 'sceneai' };
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

/** A fan on a phone of their own. */
async function someone(browser: Browser, displayName: string, club: string, rival: string) {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const { username } = await freshFan(page, { club, rival, language: 'en' });
  expect((await page.request.patch('/api/me/profile', { headers: H, data: { displayName } })).ok()).toBe(true);
  return { page, username };
}
const clubsOf = async (page: Page) => {
  const clubs = (await (await page.request.get('/api/football/clubs')).json()) as { id: string; slug: string }[];
  return (slug: string) => clubs.find((c) => c.slug === slug)!.id;
};
/** Renders a cut of two scenes: a real video, made sooner. Leaves the page on the finished video. */
async function render(page: Page, id: string) {
  const get = async () => (await (await page.request.get(`/api/video/projects/${id}`)).json()) as VideoProjectDto;
  await expect.poll(async () => (await get()).status, { timeout: 60_000 }).toBe('READY');
  for (const s of (await get()).scenes.slice(2)) expect((await page.request.delete(`/api/video/projects/${id}/scenes/${s.id}`, { headers: H })).ok()).toBe(true);
  const job = await page.request.post(`/api/video/projects/${id}/render`, { headers: { ...H, 'Idempotency-Key': uniq('render') } });
  expect(job.status(), await job.text()).toBe(201);
  await page.goto(`/studio/video/${id}/render/${(await job.json()).id}`);
  await expect(page.locator('video')).toBeVisible({ timeout: 90_000 });
}
async function meme(page: Page, title: string, top: string, bottom: string, replyToId: string | null = null, post = true) {
  const club = await clubsOf(page);
  const made = await page.request.post('/api/studio/projects', {
    headers: H,
    data: { title, body: '', contentType: 'meme', language: 'en', humorStyle: null, clubId: club('arsenal'), rivalClubId: club('chelsea'), fixtureId: null, sourceGenerationId: null, meme: { ...DEFAULT_MEME_SPEC, topText: top, bottomText: bottom }, replyToId },
  });
  expect(made.ok(), await made.text()).toBe(true);
  const projectId = (await made.json()).id as string;
  if (!post) return { projectId, post: null as unknown as PostDto };
  const posted = await page.request.post('/api/posts', { headers: H, data: { body: '', projectId, language: 'en' } });
  expect(posted.status(), await posted.text()).toBe(201);
  return { projectId, post: (await posted.json()) as PostDto };
}

test('a video for a friend, their video back, and the two played as one', async ({ browser }) => {
  test.setTimeout(240_000);
  const [abel, sara] = await Promise.all([someone(browser, 'Abel Gunner', 'arsenal', 'chelsea'), someone(browser, 'Sara Blue', 'chelsea', 'arsenal')]);
  expect((await sara.page.request.post(`/api/users/${abel.username}/follow`, { headers: H })).ok()).toBe(true);

  // Abel makes a video and posts it for Sara, who follows him.
  const club = await clubsOf(abel.page);
  const made = await abel.page.request.post('/api/video/projects', {
    headers: { ...H, 'Idempotency-Key': uniq('video') },
    data: { idea: 'Our rival misses a penalty and blames the grass', format: 'derby_roast', durationSec: 15, language: 'en', humorStyle: 'funny', aspectRatio: '9:16', clubId: club('arsenal'), rivalClubId: club('chelsea'), fixtureId: null },
  });
  expect(made.status(), await made.text()).toBe(201);
  const first = (await made.json()).project.id as string;
  await render(abel.page, first);
  expect((await abel.page.request.patch(`/api/video/projects/${first}`, { headers: H, data: { title: 'Blame the grass' } })).ok()).toBe(true);
  await abel.page.reload();
  await abel.page.getByRole('button', { name: 'Publish', exact: false }).first().click();
  const dialog = abel.page.getByRole('dialog');
  await expect(dialog.getByText('Is it for a friend?')).toBeVisible();
  await dialog.getByRole('button', { name: 'Sara Blue' }).click();
  await expect(dialog.getByText('For Sara Blue')).toBeVisible();
  await audit(abel.page, 'posting for a friend');
  await noSideScroll(abel.page);
  await dialog.getByRole('button', { name: 'Publish' }).click();
  await expect(abel.page.getByText('It’s Sara Blue’s turn now.', { exact: true })).toBeVisible();
  await abel.page.getByRole('button', { name: 'View' }).click();
  await expect(abel.page.getByText('Made for Sara Blue. Only the two of you see this.')).toBeVisible();
  await expect(abel.page.getByRole('link', { name: 'Make your own reply' })).toHaveCount(0);

  // Sara finds it on her home page and answers.
  await sara.page.goto('/home');
  const turn = sara.page.getByRole('region', { name: 'Your turn' });
  await expect(turn.getByText('Abel Gunner made this for you')).toBeVisible();
  await audit(sara.page, 'home with a turn waiting');
  await noSideScroll(sara.page);
  await turn.getByRole('link', { name: 'Answer', exact: true }).click();
  await expect(sara.page.getByRole('link', { name: 'Your reply to “Blame the grass” by Abel Gunner' })).toBeVisible();
  await sara.page.getByRole('button', { name: 'Continue' }).click();
  await expect(sara.page.getByLabel('Your side')).toHaveValue(club('chelsea'));
  await sara.page.getByRole('button', { name: 'Continue' }).click();
  await sara.page.getByRole('button', { name: /^Write my script/ }).click();
  await expect(sara.page).toHaveURL(/\/studio\/video\/(?!new)/, { timeout: 60_000 });
  const second = sara.page.url().split('/').pop()!;
  const script = (await (await sara.page.request.get(`/api/video/projects/${second}`)).json()) as VideoProjectDto;
  expect(script.scenes[0]!.narration).toBe('They said “Blame the grass”. Cute. Here is our answer.');
  await render(sara.page, second);
  await sara.page.getByRole('button', { name: 'Publish', exact: false }).first().click();
  const answer = sara.page.getByRole('dialog');
  await expect(answer.getByRole('checkbox', { name: 'Post it as your answer to “Blame the grass” by Abel Gunner' })).toBeChecked();
  await expect(answer.getByText('Is it for a friend?')).toHaveCount(0);
  await answer.getByRole('button', { name: 'Publish' }).click();
  await expect(sara.page.getByText('It now plays right after Abel Gunner’s.', { exact: true })).toBeVisible();
  await sara.page.getByRole('button', { name: 'View' }).click();

  // Both parts are there, and play one after the other.
  const strip = sara.page.getByRole('region', { name: 'The back-and-forth' });
  await expect(strip.getByRole('listitem')).toHaveCount(2);
  await expect(strip.getByRole('link', { name: '1 Abel Gunner Blame the grass' })).toBeVisible();
  await expect(strip.getByRole('link', { name: /^2 Sara Blue/ })).toHaveAttribute('aria-current', 'page');
  await audit(sara.page, 'a post in a back-and-forth');
  await noSideScroll(sara.page);
  await strip.getByRole('button', { name: 'Play it all' }).click();
  const player = sara.page.getByRole('dialog');
  await expect(player.getByText('1 of 2 · Abel Gunner')).toBeVisible();
  const video = player.locator('video');
  const playing = () => video.evaluate((v: HTMLVideoElement) => !v.paused && v.currentTime > 0.2);
  await expect.poll(playing, { timeout: 15_000 }).toBe(true);
  await audit(sara.page, 'the player');
  // To the last moment of the first video: the second starts by itself, and ends with whose turn it is.
  await video.evaluate((v: HTMLVideoElement) => void (v.currentTime = v.duration - 0.3));
  await expect(player.getByText('2 of 2 · Sara Blue')).toBeVisible({ timeout: 15_000 });
  await expect.poll(playing, { timeout: 15_000 }).toBe(true);
  await video.evaluate((v: HTMLVideoElement) => void (v.currentTime = v.duration - 0.3));
  await expect(player.getByText('Who won that one?')).toBeVisible({ timeout: 15_000 });
  await expect(player.getByRole('link', { name: 'Make your answer' })).toHaveCount(0); // hers is the last word
  await player.getByRole('button', { name: 'Close' }).click();
  await sara.page.goto('/home');
  await expect(sara.page.getByRole('tablist').or(sara.page.getByRole('radiogroup')).first()).toBeVisible();
  await expect(sara.page.getByRole('region', { name: 'Your turn' })).toHaveCount(0);

  // Abel hears of it, and it is his turn.
  await abel.page.goto('/notifications');
  await abel.page.getByRole('button', { name: /Sara Blue answered you with a video/ }).click();
  await expect(abel.page.getByText('Sara Blue answered you', { exact: true })).toBeVisible();
  await expect(abel.page.getByRole('link', { name: 'Make your answer' })).toHaveAttribute('href', /\/studio\/video\/new\?reply=/);
  await abel.page.goto('/home');
  const his = abel.page.getByRole('region', { name: 'Your turn' });
  await his.getByRole('button', { name: /^Not now: / }).click();
  await expect(his).toHaveCount(0);
  await abel.page.reload();
  await expect(abel.page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(his).toHaveCount(0);
});

test('memes answer each other too; a visitor sees it all, in Amharic', async ({ browser }) => {
  test.setTimeout(120_000);
  const [abel, sara, other] = await Promise.all([someone(browser, 'Abel Gunner', 'arsenal', 'chelsea'), someone(browser, 'Sara Blue', 'chelsea', 'arsenal'), someone(browser, 'Third Fan', 'chelsea', 'arsenal')]);
  const one = (await meme(abel.page, 'August again', 'CHELSEA IN AUGUST', 'THIS IS OUR YEAR')).post;
  // Sara posts hers from her saved creations: it still knows what it answers. This time she posts it on its own first.
  const saved = await meme(sara.page, 'May again', 'ARSENAL IN MAY', 'NEXT YEAR, TRUST ME', one.id, false);
  await sara.page.goto(`/studio/meme?project=${saved.projectId}`);
  await sara.page.getByRole('button', { name: 'Publish' }).first().click();
  const box = sara.page.getByRole('dialog').getByRole('checkbox', { name: 'Post it as your answer to “August again” by Abel Gunner' });
  await expect(box).toBeChecked();
  await sara.page.getByRole('dialog').getByText('Post it as your answer to').click();
  await expect(box).not.toBeChecked();
  await expect(sara.page.getByRole('dialog').getByText('Nobody follows you yet.', { exact: false })).toBeVisible();
  await sara.page.getByRole('dialog').getByText('Post it as your answer to').click();
  await sara.page.getByRole('dialog').getByRole('button', { name: 'Publish' }).click();
  await expect(sara.page.getByText('It now plays right after Abel Gunner’s.', { exact: true })).toBeVisible();
  const three = (await meme(other.page, 'Me too', 'ME', 'TOO', one.id)).post;

  await abel.page.goto('/home');
  await expect(abel.page.getByRole('region', { name: 'Your turn' }).getByRole('listitem')).toHaveCount(2);

  // A visitor opens the first one from a link.
  const visitor = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await chooseLanguage(visitor, 'am');
  await visitor.goto(`/p/${one.id}`);
  const strip = visitor.getByRole('region', { name: 'ምልልሱ' });
  await expect(strip.getByRole('listitem')).toHaveCount(2);
  await expect(visitor.getByRole('region', { name: 'ሌሎች መልሶች' }).getByRole('listitem')).toHaveCount(1);
  await expect(visitor.getByRole('link', { name: '2 መልሶች' })).toBeVisible();
  await audit(visitor, 'a back-and-forth in Amharic');
  await noSideScroll(visitor);

  // Pictures go by on their own, unless held.
  await strip.getByRole('button', { name: 'ሁሉንም አጫውት' }).click();
  const player = visitor.getByRole('dialog');
  await expect(player.getByText('1 ከ2 · Abel Gunner')).toBeVisible();
  await player.getByRole('button', { name: 'አቁም' }).click();
  await visitor.waitForTimeout(6500);
  await expect(player.getByText('1 ከ2 · Abel Gunner')).toBeVisible();
  await player.getByRole('button', { name: 'ቀጥል' }).click();
  await expect(player.getByText('2 ከ2 · ', { exact: false })).toBeVisible({ timeout: 9000 });
  await player.getByRole('button', { name: 'ቀጣይ' }).click();
  await expect(player.getByText('ማን አሸነፈ?')).toBeVisible();
  await audit(visitor, 'the end of the player in Amharic');
  await player.getByRole('button', { name: 'እንደገና ተመልከት' }).click();
  await expect(player.getByText('1 ከ2 · Abel Gunner')).toBeVisible();
  await visitor.keyboard.press('Escape');
  await expect(player).toHaveCount(0);

  // The third fan's answer has its own line, back to the first.
  await visitor.goto(`/p/${three.id}`);
  await visitor.getByRole('link', { name: 'ለAbel Gunner መልስ፦ “August again”' }).click();
  await expect(visitor).toHaveURL(new RegExp(`/p/${one.id}$`));
});

test('answers can be switched off in Settings', async ({ page }) => {
  await freshFan(page, { language: 'en' });
  await page.goto('/settings#notifications');
  const toggle = page.getByRole('switch', { name: /^Your turn/ });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect.poll(async () => (await (await page.request.get('/api/me')).json()).notifications.replies).toBe(false);
});
