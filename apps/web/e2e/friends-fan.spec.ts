import type { VideoProjectDto } from '@sceneai/shared';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { audit, chooseLanguage, freshFan, lastMailLink, uniq } from './helpers';

const H = { 'X-Requested-With': 'sceneai' };
const TEAL = '#1F8A8A';
/** In any of them: the writer picks the match moment, and one (the VAR check) has nobody from the rival's side in it. */
const has = (page: Page, testId: string, colour: string) => page.getByTestId(testId).evaluateAll((els, c) => els.some((el) => el.innerHTML.includes(c)), colour);
const noSideScroll = async (page: Page, width = 360) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
const phone = async (browser: Browser) => {
  const page = await (await browser.newContext({ viewport: { width: 360, height: 780 }, permissions: ['clipboard-read', 'clipboard-write'] })).newPage();
  page.setDefaultTimeout(15_000);
  return page;
};

/** A signed-in creator's finished script, Arsenal's side against Tottenham's. */
async function script(page: Page, language: 'en' | 'am') {
  const clubs = (await (await page.request.get('/api/football/clubs')).json()) as { id: string; slug: string }[];
  const club = (slug: string) => clubs.find((c) => c.slug === slug)!.id;
  const made = await page.request.post('/api/video/projects', {
    headers: { ...H, 'Idempotency-Key': `friend-${Date.now()}` },
    data: { idea: 'Two fans argue all the way to the derby', format: 'derby_roast', durationSec: 15, language, humorStyle: 'savage_friendly', aspectRatio: '9:16', clubId: club('arsenal'), rivalClubId: club('tottenham-hotspur'), fixtureId: null },
  });
  expect(made.status(), await made.text()).toBe(201);
  const id = (await made.json()).project.id as string;
  const read = async () => (await (await page.request.get(`/api/video/projects/${id}`)).json()) as VideoProjectDto;
  await expect.poll(async () => (await read()).scenes.length, { timeout: 60_000 }).toBeGreaterThanOrEqual(3);
  return { id, read };
}

test('a friend who isn’t on SceneAi yet: invited by link, signs up, designs a fan, says yes, argues back in the video, and leaves', async ({ page, browser }) => {
  test.setTimeout(150_000);
  page.setDefaultTimeout(15_000);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 360, height: 780 });
  await freshFan(page, { club: 'arsenal', rival: 'tottenham-hotspur', language: 'en' });
  const { id, read } = await script(page, 'en');

  // The creator makes the link in the video's settings and copies it.
  await page.goto(`/studio/video/${id}`);
  await page.getByRole('tab', { name: 'Video settings' }).click();
  await page.getByRole('button', { name: 'Invite a friend' }).click();
  const link = await page.getByLabel('Invitation link').inputValue();
  expect(link).toMatch(/\/invite\/[\w-]{24}$/);
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByText('Link copied', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
  await audit(page, 'inviting a friend');
  await noSideScroll(page);
  const path = new URL(link).pathname;

  // Other apps show who asks, with a picture; search engines are told to stay away.
  const html = await (await page.request.get(path, { headers: { 'User-Agent': 'ViberBot/1.0 link reader' } })).text();
  expect(html).toContain('Fresh Fan wants your fan as the rival in their video');
  expect(html).toMatch(/<meta name="robots" content="noindex"/);
  const picture = /property="og:image" content="([^"]+)"/.exec(html)![1]!;
  expect((await page.request.get(new URL(picture).pathname)).headers()['content-type']).toBe('image/jpeg');

  // The friend reads everything before being asked to join.
  const friend = await phone(browser);
  await chooseLanguage(friend, 'en');
  await friend.goto(path);
  await expect(friend.getByRole('heading', { name: 'Fresh Fan wants your fan in a video' })).toBeVisible();
  await expect(friend.getByText(/in Tottenham Hotspur colours/)).toBeVisible();
  const words = (await read()).scenes.flatMap((s) => s.lines?.map((l) => l.text) ?? [s.narration]);
  for (const w of words) await expect(friend.getByText(w).first()).toBeVisible();
  await expect(friend.getByText('You can leave at any time.', { exact: false })).toBeVisible();
  await expect(friend.getByTestId('duel-preview')).toBeVisible();
  await audit(friend, 'an invitation, signed out');
  await noSideScroll(friend);

  // Signing up and confirming lead back to it.
  await friend.getByRole('link', { name: 'Join free to say yes' }).click();
  const name = uniq('rival');
  await friend.getByLabel('Display name').fill('Selam Tadesse');
  await friend.getByLabel('Username').fill(name);
  await friend.getByLabel('Email').fill(`${name}@example.test`);
  await friend.getByLabel('Password').fill('Derby-day-2026');
  await friend.getByText('I’ll keep it to football banter').click({ position: { x: 8, y: 8 } });
  await friend.getByRole('button', { name: 'Create account' }).click();
  await expect(friend.getByRole('heading', { name: 'Check your inbox.' })).toBeVisible();
  const mail = await lastMailLink(`${name}@example.test`, '/verify-email?token=');
  await friend.goto(mail.slice(mail.indexOf('/verify-email')));
  await friend.getByRole('link', { name: 'Continue' }).click();
  await expect(friend).toHaveURL(new RegExp(`${path}$`));

  // A fan of their own first (a new person picks their club on the way), then the yes. Nothing joins by itself.
  await friend.getByRole('link', { name: 'Design my fan first' }).click();
  await expect(friend).toHaveURL(/\/onboarding\?next=/);
  await friend.getByRole('button', { name: /Tottenham/ }).first().click();
  await friend.getByRole('button', { name: 'Continue' }).click();
  await friend.getByRole('button', { name: /Arsenal/ }).first().click();
  await friend.getByRole('button', { name: 'Continue' }).click();
  await friend.getByRole('button', { name: 'Continue' }).click();
  await friend.getByRole('button', { name: /Let’s go|Let's go/ }).click();
  await expect(friend).toHaveURL(/\/studio\/fan\?next=/);
  await friend.getByText('Headscarf', { exact: true }).click();
  await friend.getByText('Teal', { exact: true }).locator('..').click();
  await friend.getByText('A woman’s voice').click();
  await friend.getByRole('button', { name: 'Save my fan' }).click();
  await expect(friend).toHaveURL(new RegExp(`${path}$`));
  await expect.poll(() => has(friend, 'duel-preview', TEAL)).toBe(true);
  expect((await read()).friend).toMatchObject({ status: 'invited', fan: null });
  await audit(friend, 'an invitation, ready to say yes');
  await friend.getByRole('button', { name: 'Yes, put my fan in' }).click();
  await expect(friend.getByRole('heading', { name: 'Your fan is in!' })).toBeVisible();
  await audit(friend, 'an accepted invitation');
  await noSideScroll(friend);

  // The creator hears of it, and sees the friend's fan in the scenes.
  await page.goto('/notifications');
  await page.getByText('Selam Tadesse’s fan is now the rival in your video').click();
  await expect(page).toHaveURL(new RegExp(`/studio/video/${id}$`));
  await expect.poll(() => has(page, 'scene-thumb', TEAL)).toBe(true);
  await page.getByRole('tab', { name: 'Video settings' }).click();
  await expect(page.getByText('Selam Tadesse’s fan plays the rival')).toBeVisible();
  await expect(page.getByLabel('Rival fan’s voice')).toHaveValue('storyteller_en');
  await audit(page, 'video settings with a friend’s fan');
  await noSideScroll(page);

  // Someone else with the link finds it closed.
  const late = await phone(browser);
  await chooseLanguage(late, 'en');
  await late.goto(path);
  await expect(late.getByRole('heading', { name: 'This invitation isn’t open' })).toBeVisible();
  await audit(late, 'a closed invitation');

  // The friend finds the video under My fan, and leaves.
  await friend.goto('/studio/fan');
  await expect(friend.getByRole('heading', { name: 'In friends’ videos' })).toBeVisible();
  await audit(friend, 'my fan with a friend’s video');
  await noSideScroll(friend);
  await friend.getByRole('button', { name: /^Leave the video: / }).click();
  const sure = friend.getByRole('dialog', { name: 'Take your fan out?' });
  await expect(sure).toContainText('Copies already made or posted still show it.');
  await sure.getByRole('button', { name: 'Leave the video' }).click();
  await expect(friend.getByText('Your fan is out of the video', { exact: true })).toBeVisible();
  await expect(friend.getByRole('heading', { name: 'In friends’ videos' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('scene-thumb').first()).toBeVisible();
  await expect.poll(() => has(page, 'scene-thumb', TEAL)).toBe(false);
  await page.getByRole('tab', { name: 'Video settings' }).click();
  await expect(page.getByRole('button', { name: 'Invite a friend' })).toBeVisible();
});

test('inviting in Amharic: withdrawn, invited again, accepted, then taken out by the creator', async ({ page, browser }) => {
  test.setTimeout(90_000);
  page.setDefaultTimeout(15_000);
  await freshFan(page, { club: 'arsenal', rival: 'tottenham-hotspur' });
  await chooseLanguage(page, 'am');
  const { id, read } = await script(page, 'am');
  await page.goto(`/studio/video/${id}`);
  await page.getByRole('tab', { name: 'የቪዲዮ ቅንብሮች' }).click();
  await page.getByRole('button', { name: 'ጓደኛ ጋብዝ' }).click();
  const first = await page.getByLabel('የግብዣ ማስፈንጠሪያ').inputValue();
  await page.getByRole('button', { name: 'ግብዣውን አንሳ' }).click();
  await page.getByRole('button', { name: 'ጓደኛ ጋብዝ' }).click();
  await expect(page.getByLabel('የግብዣ ማስፈንጠሪያ')).not.toHaveValue(first);
  const second = new URL(await page.getByLabel('የግብዣ ማስፈንጠሪያ').inputValue()).pathname;
  await audit(page, 'inviting a friend in Amharic');

  // Their own invitation tells them so.
  await page.goto(second);
  await expect(page.getByRole('heading', { name: 'ይህ የእርስዎ ግብዣ ነው' })).toBeVisible();
  await audit(page, 'my own invitation in Amharic');

  const friend = await phone(browser);
  await freshFan(friend, { club: 'tottenham-hotspur', rival: 'arsenal' });
  await chooseLanguage(friend, 'am');
  await friend.request.put('/api/me/fan', { headers: H, data: { skin: 'tone4', hair: 'short', hairColour: 'black', beard: 'none', glasses: 'none', headwear: 'headscarf', headwearColour: 'teal', top: 'habesha', bottoms: 'skirt', scarf: true, voice: 'female' } });
  await friend.goto(new URL(first).pathname);
  await expect(friend.getByRole('heading', { name: 'ይህ ግብዣ ክፍት አይደለም' })).toBeVisible();
  await friend.goto(second);
  await expect(friend.getByRole('heading', { name: 'Fresh Fan ደጋፊዎን በቪዲዮ ውስጥ ይፈልጋሉ' })).toBeVisible();
  await audit(friend, 'an invitation in Amharic');
  await noSideScroll(friend);
  await friend.getByRole('button', { name: 'እሺ፣ ደጋፊዬን አስገባ' }).click();
  await expect(friend.getByRole('heading', { name: 'ደጋፊዎ ገብቷል!' })).toBeVisible();

  await page.goto(`/studio/video/${id}`);
  await page.getByRole('tab', { name: 'የቪዲዮ ቅንብሮች' }).click();
  await page.getByRole('button', { name: 'አውጣቸው' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'አውጣቸው' }).click();
  await expect(page.getByRole('button', { name: 'ጓደኛ ጋብዝ' })).toBeVisible();
  expect((await read()).friend).toBeNull();
  await friend.reload();
  await expect(friend.getByRole('heading', { name: 'ይህ ግብዣ ክፍት አይደለም' })).toBeVisible();
});
