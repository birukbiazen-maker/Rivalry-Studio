import { DEFAULT_MEME_SPEC } from '@sceneai/shared';
import { expect, type Page, test } from '@playwright/test';
import { audit, freshFan, lastMailLink, uniq } from './helpers';

const H = { 'X-Requested-With': 'sceneai' };
/** A signed-in fan's meme about Arsenal v Chelsea, posted. */
async function postedMeme(page: Page, title: string) {
  const clubs = (await (await page.request.get('/api/football/clubs')).json()) as { id: string; slug: string }[];
  const club = (slug: string) => clubs.find((c) => c.slug === slug)!.id;
  const made = await page.request.post('/api/studio/projects', {
    headers: H,
    data: { title, body: '', contentType: 'meme', language: 'en', humorStyle: null, clubId: club('arsenal'), rivalClubId: club('chelsea'), fixtureId: null, sourceGenerationId: null, meme: { ...DEFAULT_MEME_SPEC, topText: 'CHELSEA FANS IN AUGUST', bottomText: 'THIS IS OUR YEAR' } },
  });
  expect(made.ok(), await made.text()).toBe(true);
  const projectId = (await made.json()).id as string;
  const posted = await page.request.post('/api/posts', { headers: H, data: { body: 'Every single August. 😂', projectId, communityId: null, fixtureId: null, language: 'en' } });
  expect(posted.status(), await posted.text()).toBe(201);
  return { projectId, postId: (await posted.json()).id as string };
}

/** What an app that reads links gets: the raw page, no scripts run. */
async function tags(page: Page, path: string) {
  const res = await page.context().browser()!.newContext().then(async (c) => {
    const r = await c.request.get(path, { headers: { 'User-Agent': 'ViberBot/1.0 link reader' } });
    const html = await r.text();
    await c.close();
    return html;
  });
  const head = res.slice(0, res.indexOf('</head>'));
  const get = (name: string) => new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)"`).exec(head)?.[1];
  return { title: /<title>([^<]*)<\/title>/.exec(head)?.[1], get };
}

test('a shared post shows its own title and picture in other apps, until it is removed', async ({ page }) => {
  await freshFan(page, { club: 'arsenal', rival: 'chelsea', language: 'en' });
  const { postId } = await postedMeme(page, 'August again');
  const t = await tags(page, `/p/${postId}`);
  expect(t.title).toBe('August again · SceneAi');
  expect(t.get('og:title')).toBe('August again');
  expect(t.get('og:description')).toBe('Every single August. 😂');
  expect(t.get('og:site_name')).toBe('SceneAi');
  expect(t.get('twitter:card')).toBe('summary_large_image');
  expect([t.get('og:image:width'), t.get('og:image:height')]).toEqual(['1200', '630']);
  // The picture's address is complete, needs no session and is a real JPEG.
  const image = t.get('og:image')!.replaceAll('&amp;', '&');
  expect(image).toMatch(/^https?:\/\//);
  const jpeg = await page.request.get(new URL(image).pathname + new URL(image).search);
  expect(jpeg.headers()['content-type']).toBe('image/jpeg');
  expect((await jpeg.body()).subarray(0, 2).toString('hex')).toBe('ffd8');

  expect((await page.request.delete(`/api/posts/${postId}`, { headers: H })).ok()).toBe(true);
  const gone = await tags(page, `/p/${postId}`);
  expect(gone.title).toContain('This post isn’t available');
  expect(gone.get('og:image')).toBeUndefined();
  expect(gone.get('robots')).toContain('noindex');
});

test('the meme itself goes to other apps through the phone’s share sheet', async ({ page }) => {
  // A phone's share sheet: refuses the first time, as when a slow download outlives the tap.
  await page.addInitScript(() => {
    const w = window as unknown as { shared: { name: string; type: string; size: number; title?: string }[]; refusals: number };
    w.shared = [];
    w.refusals = 1;
    navigator.canShare = (d) => !!d?.files?.length;
    navigator.share = async (d) => {
      if (w.refusals-- > 0) throw new DOMException('expired', 'NotAllowedError');
      const f = d!.files![0]!;
      w.shared.push({ name: f.name, type: f.type, size: f.size, title: d!.title });
    };
  });
  await freshFan(page, { club: 'arsenal', rival: 'chelsea', language: 'en' });
  const { projectId } = await postedMeme(page, 'August again');
  await page.goto('/creations');
  await page.getByRole('button', { name: 'Creation options' }).first().click();
  await page.getByRole('menuitem', { name: 'Share' }).click();
  const dialog = page.getByRole('dialog', { name: 'Share' });
  let downloads = 0;
  page.on('request', (r) => r.url().includes(`/studio/projects/${projectId}/export`) && downloads++);
  await dialog.getByRole('button', { name: 'Share the picture' }).click();
  await dialog.getByRole('button', { name: 'Ready. Tap to share' }).click();
  const shared = await page.evaluate(() => (window as unknown as { shared: { name: string; type: string; size: number; title: string }[] }).shared);
  expect(shared).toEqual([{ name: `sceneai-${projectId}.png`, type: 'image/png', size: expect.any(Number), title: 'August again' }]);
  expect(shared[0]!.size).toBeGreaterThan(5_000);
  expect(downloads).toBe(1); // the second tap shares what the first one fetched
  await audit(page, 'share dialog');
});

test('without a share sheet there is no Share button, only Download', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'canShare', { value: undefined }));
  await freshFan(page, { club: 'arsenal', rival: 'chelsea', language: 'en' });
  await postedMeme(page, 'August again');
  await page.goto('/creations');
  await page.getByRole('button', { name: 'Creation options' }).first().click();
  await expect(page.getByRole('menuitem', { name: 'Download' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Share' })).toHaveCount(0);
});

test('someone sent a post can answer it from the other side, even when the email opens in another browser', async ({ page, browser }) => {
  test.setTimeout(90_000);
  await freshFan(page, { club: 'arsenal', rival: 'chelsea', language: 'en' });
  const { postId } = await postedMeme(page, 'August again');

  // A stranger opens the link inside a chat app.
  const chat = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await chat.goto(`/p/${postId}`);
  await chat.getByRole('link', { name: 'Make your own reply' }).click();
  await expect(chat).toHaveURL(/\/signup\?next=/);
  const name = uniq('reply');
  await chat.getByLabel('Display name').fill('Selam Tadesse');
  await chat.getByLabel('Username').fill(name);
  await chat.getByLabel('Email').fill(`${name}@example.test`);
  await chat.getByLabel('Password').fill('Derby-day-2026');
  // The start of the line: on a phone its middle is the link to the rules.
  await chat.getByText('I’ll keep it to football banter').click({ position: { x: 8, y: 8 } });
  await chat.getByRole('button', { name: 'Create account' }).click();
  await expect(chat.getByRole('heading', { name: 'Check your inbox.' })).toBeVisible();

  // The email opens in the phone's own browser: nothing stored in the first one is there.
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const link = await lastMailLink(`${name}@example.test`, '/verify-email?token=');
  await phone.goto(link.slice(link.indexOf('/verify-email')));
  await phone.getByRole('link', { name: 'Continue' }).click();
  await expect(phone).toHaveURL(/\/onboarding\?next=/);
  await phone.getByRole('button', { name: /Chelsea/ }).first().click();
  await phone.getByRole('button', { name: 'Continue' }).click();
  await phone.getByRole('button', { name: /Arsenal/ }).first().click();
  await phone.getByRole('button', { name: 'Continue' }).click();
  await phone.getByRole('button', { name: 'Continue' }).click();
  await phone.getByRole('button', { name: /Let’s go|Let's go/ }).click();

  // The Studio, on Chelsea's side against Arsenal, with something to answer.
  await expect(phone).toHaveURL(new RegExp(`/studio\\?reply=${postId}$`), { timeout: 15_000 });
  await expect(phone.getByRole('link', { name: 'Your reply to “August again” by Fresh Fan' })).toBeVisible();
  await expect(phone.getByRole('button', { name: /Your side.*Chelsea/ })).toBeVisible();
  await expect(phone.getByRole('button', { name: /Target.*Arsenal/ })).toBeVisible();
  await expect(phone.locator('textarea').first()).toHaveValue('Our reply to “August again”');
  expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await chat.context().close();
  await phone.context().close();
});

test('a sign-in link can’t send people to another site', async ({ page }) => {
  await page.goto('/login?next=/\\evil.example');
  await page.getByLabel('Email').fill('yonas@sceneai.local');
  await page.getByLabel('Password').fill('SceneAi-demo-2026');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/home$/);
});

test('a shared video can be answered without an account', async ({ page, browser }) => {
  await freshFan(page, { club: 'arsenal', rival: 'chelsea', language: 'en' });
  const { postId } = await postedMeme(page, 'August again');
  const chat = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  // The page as it is for a video: only the kind of post differs.
  await chat.route(`**/api/posts/${postId}`, async (r) => {
    const res = await r.fetch();
    const post = (await res.json()) as { project: { kind: string } };
    post.project.kind = 'VIDEO';
    await r.fulfill({ response: res, json: post });
  });
  await chat.goto(`/p/${postId}`);
  await chat.getByRole('link', { name: 'Make your own reply' }).click();
  await expect(chat).toHaveURL(new RegExp(`/studio/video/new\\?reply=${postId}$`));
  await expect(chat.getByLabel('Your idea')).toHaveValue('Our reply to “August again”');
  await chat.context().close();
});
