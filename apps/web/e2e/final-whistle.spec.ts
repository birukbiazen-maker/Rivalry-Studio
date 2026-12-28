import type { FixtureDto, FixturesResponse } from '@sceneai/shared';
import { expect, type Page, test } from '@playwright/test';
import { audit, chooseLanguage, freshFan } from './helpers';

/** A finished sample match that somebody won, and the two clubs from the winner's side. */
async function decided(page: Page) {
  const { fixtures } = (await (await page.request.get('/api/football/fixtures?window=recent&limit=60')).json()) as FixturesResponse;
  const f = fixtures.find((x) => x.homeClub && x.awayClub && x.homeScore !== x.awayScore)!;
  const [winner, loser] = f.homeScore! > f.awayScore! ? [f.homeClub!, f.awayClub!] : [f.awayClub!, f.homeClub!];
  return { f, winner, loser, score: `${f.homeScore}–${f.awayScore}` };
}
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

test('a finished match becomes a video with its real score', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const { f, winner, loser, score } = await decided(page);
  await freshFan(page, { club: winner.slug, rival: loser.slug, language: 'en' });
  await page.goto(`/studio/video/new?fixture=${f.id}`);

  // The score, an idea that fits a win, and both clubs are filled in.
  const line = `${f.homeClub!.name} ${score} ${f.awayClub!.name}`;
  await expect(page.getByText(`Full time: ${line} · sample data`, { exact: true })).toBeVisible();
  const idea = page.getByRole('textbox', { name: 'Your idea' });
  await expect(idea).toHaveValue(new RegExp(`^Full time: ${line}! Our whole street dances`));
  await expect(page.getByRole('button', { name: /^Derby roast/ })).toHaveAttribute('aria-pressed', 'true');
  await audit(page, 'a video about a finished match');
  await noSideScroll(page);

  // Another idea brings its own format.
  await page.getByRole('button', { name: /our stand sings it all the way home/ }).click();
  await expect(page.getByRole('button', { name: /^Fan chant/ })).toHaveAttribute('aria-pressed', 'true');

  // From the other side the same match is a defeat, and in Amharic the idea is Amharic.
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByLabel('Your side')).toHaveValue(winner.id);
  await expect(page.getByLabel('Rival')).toHaveValue(loser.id);
  await page.getByLabel('Rival').selectOption(winner.id);
  await page.getByLabel('Your side').selectOption(loser.id);
  await page.getByRole('button', { name: 'አማርኛ' }).or(page.getByRole('radio', { name: 'አማርኛ' })).first().click();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(idea).toHaveValue(new RegExp(`${score}.*ተሸነፍን`));
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Your side').selectOption(winner.id);
  await page.getByLabel('Rival').selectOption(loser.id);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: /^Write my script/ }).click();
  await expect(page).toHaveURL(/\/studio\/video\/(?!new)/, { timeout: 60_000 });

  // The script opens with that score.
  const id = page.url().split('/').pop()!;
  const project = await (await page.request.get(`/api/video/projects/${id}`)).json();
  expect(project.scenes[0].caption).toContain(score);
  expect(project.scenes[0].narration).toContain(`${f.homeScore} ለ ${f.awayScore}`);
});

test('what they wrote themselves is kept when they change sides', async ({ page }) => {
  const { f, winner, loser } = await decided(page);
  await freshFan(page, { club: winner.slug, rival: loser.slug, language: 'en' });
  await page.goto(`/studio/video/new?fixture=${f.id}`);
  const idea = page.getByRole('textbox', { name: 'Your idea' });
  await expect(idea).toHaveValue(/Our whole street/);
  await idea.fill('My grandmother predicted all of this');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Your side').selectOption(loser.id);
  await page.getByLabel('Rival').selectOption(winner.id);
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(idea).toHaveValue('My grandmother predicted all of this');
});

test('the home page leads with the result for a day', async ({ page }) => {
  const { f, winner, loser, score } = await decided(page);
  await freshFan(page, { club: winner.slug, rival: loser.slug, language: 'en' });
  // As if it had just ended, with nothing else today.
  await page.route('**/api/football/fixtures?window=recent**', (route) => route.fulfill({ json: { fixtures: [{ ...f, kickoffAt: new Date(Date.now() - 2 * 3600_000).toISOString() } satisfies FixtureDto], availability: 'available', message: null, source: f.source } }));
  await page.route('**/api/football/fixtures?window=upcoming**', (route) => route.fulfill({ json: { fixtures: [], availability: 'available', message: null, source: f.source } }));
  for (const [lang, title, body, make] of [
    ['en', 'Full time', /^Your club won!/, 'Make your video'],
    ['am', 'ጨዋታው አልቋል', /^ክለብዎ አሸነፈ!/, 'ቪዲዮዎን ይስሩ'],
  ] as const) {
    await chooseLanguage(page, lang);
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/home');
    await expect(page.getByText(title, { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(score);
    await expect(page.getByText(body)).toBeVisible();
    await noSideScroll(page);
    if (lang === 'en') await audit(page, 'home after the final whistle');
    await page.getByRole('link', { name: make }).click();
    await expect(page).toHaveURL(new RegExp(`/studio/video/new\\?fixture=${f.id}$`));
  }
});
