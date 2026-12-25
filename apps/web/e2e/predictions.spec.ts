import type { FixturesResponse, PredictionLeagueDto, PredictionsOverviewDto, VideoProjectDto } from '@sceneai/shared';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { audit, chooseLanguage, freshFan, signIn, uniq } from './helpers';

const H = { 'X-Requested-With': 'sceneai' };
const PHONE = { width: 360, height: 780 };
const noSideScroll = async (page: Page, name: string) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name}: wider than the phone`).toBeLessThanOrEqual(1);
const checked = async (page: Page, name: string) => {
  await audit(page, name);
  await noSideScroll(page, name);
};
const phone = async (browser: Browser) => {
  const page = await (await browser.newContext({ viewport: PHONE })).newPage();
  page.setDefaultTimeout(30_000);
  return page;
};
const get = async <T>(page: Page, path: string) => (await (await page.request.get(`/api${path}`)).json()) as T;

test('a league: start it, a friend joins by its link, and both guess', async ({ browser }) => {
  test.setTimeout(240_000);
  const [abel, sara] = await Promise.all([phone(browser), phone(browser)]);
  await freshFan(abel, { club: 'arsenal', rival: 'chelsea', language: 'en' });
  expect((await abel.request.patch('/api/me/profile', { headers: H, data: { displayName: 'Abel Gunner' } })).ok()).toBe(true);

  // From the home page, which offers it to whoever is in none.
  await abel.goto('/home');
  const card = abel.getByRole('region', { name: 'Prediction leagues' });
  await expect(card.getByText('Who knows football best?')).toBeVisible();
  await noSideScroll(abel, 'home');
  await card.getByRole('link', { name: 'Start a league' }).click();
  await expect(abel.getByRole('heading', { name: 'Prediction leagues', level: 1 })).toBeVisible();
  await checked(abel, 'no leagues yet');
  await abel.getByRole('button', { name: 'Start a league' }).click();
  const starting = abel.getByRole('dialog');
  await expect(starting.getByRole('button', { name: 'Start a league' })).toBeDisabled();
  await starting.getByLabel('Name').fill('Office experts');
  await starting.getByLabel('Football league').selectOption({ label: 'Premier League' });
  await checked(abel, 'starting a league');
  await starting.getByRole('button', { name: 'Start a league' }).click();
  await expect(abel.getByRole('heading', { name: 'Office experts', level: 1 })).toBeVisible();

  // Alone in it, the link is what the page asks for.
  const link = await abel.getByLabel('Invitation link').inputValue();
  expect(link).toMatch(/\/league\/[\w-]{24}$/);
  await checked(abel, 'a new league');

  // A visitor sees who asks and what it means, and what other apps show for the link.
  const visitor = await phone(browser);
  await chooseLanguage(visitor, 'am');
  await visitor.goto(link);
  await expect(visitor.getByRole('heading', { level: 1 })).toContainText('Abel Gunner');
  await expect(visitor.getByText('ገንዘብም ሆነ ሽልማት የለም', { exact: false })).toBeVisible();
  await expect(visitor.getByRole('link', { name: 'በነጻ ይቀላቀሉ' })).toHaveAttribute('href', `/signup?next=${encodeURIComponent(new URL(link).pathname)}`);
  await checked(visitor, 'the invitation in Amharic');
  await expect(visitor.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  const image = await visitor.request.get(new URL((await visitor.locator('meta[property="og:image"]').first().getAttribute('content'))!).pathname);
  expect(image.headers()['content-type']).toBe('image/jpeg');
  await visitor.goto('/league/aaaaaaaaaaaaaaaaaaaaaaaa');
  await expect(visitor.getByRole('heading', { name: 'ይህ ግብዣ ክፍት አይደለም' })).toBeVisible();

  // Sara joins, and guesses: saved without a button, and still there after a reload.
  await freshFan(sara, { club: 'chelsea', rival: 'arsenal', language: 'en' });
  expect((await sara.request.patch('/api/me/profile', { headers: H, data: { displayName: 'Sara Blue' } })).ok()).toBe(true);
  await sara.goto(link);
  await checked(sara, 'the invitation');
  await sara.getByRole('button', { name: 'Join the league' }).click();
  await expect(sara).toHaveURL(/\/predictions\/\w+$/);
  const id = sara.url().split('/').pop()!;
  const soon = (await get<PredictionsOverviewDto>(sara, '/predictions')).nextKickoffAt;
  expect(soon, 'the sample season always has a next match').toBeTruthy();
  const { fixtures } = await get<FixturesResponse>(sara, '/football/fixtures?window=upcoming&limit=60');
  const first = fixtures.filter((f) => f.leagueName === 'Premier League').sort((a, b) => a.kickoffAt.localeCompare(b.kickoffAt))[0]!;
  // This week may have none left to guess: then they are in the next.
  const start = sara.getByRole('button', { name: `One more goal for ${first.homeName}`, exact: true }).first();
  await expect(sara.getByRole('heading', { name: 'Office experts', level: 1 })).toBeVisible();
  if (!(await start.count())) await sara.getByRole('button', { name: 'The next week' }).click();
  await start.click();
  await start.click();
  const match = sara.getByRole('listitem').filter({ has: start }).first();
  await expect(match.getByRole('group', { name: `Goals for ${first.homeName}` })).toContainText('2');
  await expect(match.getByRole('group', { name: `Goals for ${first.awayName}` })).toContainText('0');
  await expect(match.getByText('Saved')).toBeVisible();
  await checked(sara, 'guessing');
  // One more tap, and away at once: it is saved all the same.
  await match.getByRole('button', { name: `One more goal for ${first.awayName}` }).click();
  await sara.getByRole('link', { name: 'My leagues' }).click();
  await sara.getByRole('link', { name: /^Office experts/ }).click();
  await expect(sara.getByRole('heading', { name: 'Office experts', level: 1 })).toBeVisible();
  if (!(await start.count())) await sara.getByRole('button', { name: 'The next week' }).click();
  await expect(match.getByRole('group', { name: `Goals for ${first.awayName}` })).toContainText('1');
  await expect(match.getByRole('group', { name: `Goals for ${first.homeName}` })).toContainText('2');
  const mine = async () => (await get<PredictionLeagueDto>(sara, `/predictions/leagues/${id}?week=${encodeURIComponent(week)}`)).matches.find((m) => m.fixture.id === first.id)!.guess;
  const week = (await get<PredictionLeagueDto>(sara, `/predictions/leagues/${id}`)).matches.some((m) => m.fixture.id === first.id) ? (await get<PredictionLeagueDto>(sara, `/predictions/leagues/${id}`)).week.week : (await get<PredictionLeagueDto>(sara, `/predictions/leagues/${id}`)).week.next!;
  await expect.poll(mine).toEqual({ homeScore: 2, awayScore: 1 });
  await sara.goto('/predictions');
  await expect(sara.getByRole('link', { name: /^Office experts/ })).toBeVisible();
  await checked(sara, 'my leagues');

  // Abel hears of it. He sees that they are two, but not what she guessed.
  await abel.goto('/notifications');
  await abel.getByRole('button', { name: /Sara Blue/ }).first().click();
  await expect(abel.getByText('2 members')).toBeVisible();
  const his = await get<PredictionLeagueDto>(abel, `/predictions/leagues/${id}?week=${week}`);
  expect(his.matches.find((m) => m.fixture.id === first.id)).toMatchObject({ guess: null, guesses: null });
  await abel.getByRole('radio', { name: 'Table' }).or(abel.getByRole('tab', { name: 'Table' })).click();
  await expect(abel.getByRole('list', { name: /Dec|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov/ }).getByRole('listitem')).toHaveCount(2);
  await checked(abel, 'the table');

  // He looks after it: a name, a new link, and she is taken out.
  await abel.getByRole('button', { name: 'League settings' }).click();
  const settings = abel.getByRole('dialog');
  await settings.getByRole('textbox', { name: 'Name' }).fill('Office legends');
  await settings.getByRole('button', { name: 'Save' }).click();
  await expect(abel.getByRole('heading', { name: 'Office legends', level: 1, includeHidden: true })).toBeAttached();
  await checked(abel, 'league settings');
  await settings.getByRole('button', { name: 'Remove Sara Blue' }).click();
  await abel.getByRole('dialog', { name: 'Remove Sara Blue from the league?' }).getByRole('button', { name: 'Remove Sara Blue' }).click();
  await expect(abel.getByText('Only you so far')).toBeAttached();
  await sara.goto(`/predictions/${id}`);
  await expect(sara.getByRole('heading', { name: 'This league isn’t there' })).toBeVisible();
  await sara.goto(link);
  await expect(sara.getByRole('heading', { name: 'This invitation isn’t open' })).toBeVisible();
  await settings.getByRole('button', { name: 'Delete the league' }).click();
  await abel.getByRole('dialog', { name: 'Delete this league?' }).getByRole('button', { name: 'Delete the league' }).click();
  await expect(abel).toHaveURL(/\/predictions$/);
  await expect(abel.getByRole('heading', { name: 'Start a league' })).toBeVisible();
});

test('whoever came last gets a video about their guess', async ({ browser }) => {
  test.setTimeout(240_000);
  // The demo fans' league has a finished week of sample matches; one of them always picks the wrong side.
  const page = await phone(browser);
  await signIn(page, 'selam@sceneai.local');
  const { leagues } = await get<PredictionsOverviewDto>(page, '/predictions');
  const { id } = leagues.find((l) => l.name === 'Bole Café Experts')!;
  const { result } = await get<PredictionLeagueDto>(page, `/predictions/leagues/${id}`);
  test.skip(!result && !process.env.CI, 'Seed the demo content again: its last guesses are too old.');
  const last = result!.last[0]!;
  expect(last.user.displayName).toBe('Hanna Girma');
  // Enough credits, however often this has run; and over a thousand, which is shown with a comma.
  const me = await get<{ id: string }>(page, '/me');
  const admin = await phone(browser);
  await signIn(admin, 'admin@sceneai.local');
  const topUp = await admin.request.post('/api/admin/credits', { headers: H, data: { userId: me.id, amount: 1000, reason: 'End-to-end test of the prediction league' } });
  expect(topUp.ok(), await topUp.text()).toBe(true);

  await page.goto(`/predictions/${id}`);
  const card = page.getByRole('region', { name: /^The result, / });
  await expect(card.getByText('Hanna Girma came last with 0 points')).toBeVisible();
  await page.getByText(/What everyone said/).first().click();
  await checked(page, 'a league with a result');
  await card.getByRole('link', { name: 'Make Hanna Girma a video' }).click();
  await expect(page.getByText('For Hanna Girma, who came last in Bole Café Experts')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Your idea' })).toHaveValue(/Hanna Girma/);
  await checked(page, 'the video for whoever came last');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'English' }).or(page.getByRole('radio', { name: 'English' })).last().click();
  await page.getByRole('button', { name: /^15/ }).or(page.getByRole('radio', { name: /^15/ })).first().click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: /^Write my script/ }).click();
  await expect(page).toHaveURL(/\/studio\/video\/(?!new)/, { timeout: 60_000 });

  // The script is about her, with the guess she really made; the finished video goes to her and nobody else is asked.
  const project = page.url().split('/').pop()!;
  const video = () => get<VideoProjectDto>(page, `/video/projects/${project}`);
  await expect.poll(async () => (await video()).status, { timeout: 60_000 }).toBe('READY');
  const made = await video();
  expect(made.about?.displayName).toBe('Hanna Girma');
  expect(made.scenes.map((s) => s.narration).join(' ')).toContain('Hanna');
  for (const s of made.scenes.slice(2)) expect((await page.request.delete(`/api/video/projects/${project}/scenes/${s.id}`, { headers: H })).ok()).toBe(true);
  const job = await page.request.post(`/api/video/projects/${project}/render`, { headers: { ...H, 'Idempotency-Key': uniq('render') } });
  expect(job.status(), await job.text()).toBe(201);
  await page.goto(`/studio/video/${project}/render/${(await job.json()).id}`);
  await expect(page.locator('video')).toBeVisible({ timeout: 90_000 });
  await page.getByRole('button', { name: 'Publish', exact: false }).first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('It goes to Hanna Girma')).toBeVisible();
  await expect(dialog.getByText('Is it for a friend?')).toHaveCount(0);
  await checked(page, 'posting it');
  await dialog.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText('It’s Hanna Girma’s turn now.', { exact: true })).toBeVisible();

  // She finds it, and can put an end to it.
  const hanna = await phone(browser);
  await signIn(hanna, 'hanna@sceneai.local');
  await hanna.goto('/home');
  await expect(hanna.getByRole('region', { name: 'Your turn' }).getByText('Selam Tadesse made this for you').first()).toBeVisible();
  const teasing = async (on: boolean) => {
    await hanna.goto(`/predictions/${id}`);
    await hanna.getByRole('button', { name: 'League settings' }).click();
    const toggle = hanna.getByRole('switch', { name: /^Videos about me/ });
    await expect(toggle).toBeChecked({ checked: !on });
    await toggle.click();
    await expect(toggle).toBeChecked({ checked: on });
    await expect.poll(async () => (await get<PredictionLeagueDto>(hanna, `/predictions/leagues/${id}`)).teasing).toBe(on);
  };
  await teasing(false);
  try {
    await page.goto(`/predictions/${id}`);
    await expect(card).toBeVisible();
    await expect(card.getByRole('link')).toHaveCount(0);
    await page.goto(`/studio/video/new?tease=${id}&week=${result!.week}&friend=${last.user.id}`);
    await expect(page.getByRole('heading', { name: 'This video can’t be made' })).toBeVisible();
    await checked(page, 'a video that can’t be made');
  } finally {
    await teasing(true);
  }
});

test('everything in Amharic, and the reminders can be switched off', async ({ browser }) => {
  const page = await phone(browser);
  await signIn(page, 'dawit@sceneai.local', undefined, 'am');
  const { leagues } = await get<PredictionsOverviewDto>(page, '/predictions');
  await page.goto('/battles');
  await page.getByRole('main').getByRole('link', { name: /የግምት ሊጎች/ }).click();
  await expect(page.getByRole('heading', { name: 'የግምት ሊጎች', level: 1 })).toBeVisible();
  await checked(page, 'my leagues in Amharic');
  await page.goto(`/predictions/${leagues.find((l) => l.name === 'Bole Café Experts')!.id}`);
  await expect(page.getByRole('button', { name: 'የሊጉ ቅንብሮች' })).toBeVisible();
  await checked(page, 'a league in Amharic');

  await freshFan(page, { language: 'en' });
  await page.goto('/settings#notifications');
  const toggle = page.getByRole('switch', { name: /^Prediction leagues|^የግምት ሊጎች/ });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect.poll(async () => (await get<{ notifications: { predictions: boolean } }>(page, '/me')).notifications.predictions).toBe(false);
});
