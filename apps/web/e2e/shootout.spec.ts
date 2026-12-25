import type { ShootoutDto, UserSummaryDto } from '@sceneai/shared';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { audit, chooseLanguage, freshFan } from './helpers';

const H = { 'X-Requested-With': 'sceneai' };
const checked = async (page: Page, name: string) => {
  await audit(page, name);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name}: wider than the phone`).toBeLessThanOrEqual(0);
};
/** A small phone; `calm` for someone who asked for less motion. */
const phone = async (browser: Browser, calm = false) => {
  const page = await (await browser.newContext({ viewport: { width: 360, height: 740 }, reducedMotion: calm ? 'reduce' : 'no-preference' })).newPage();
  page.setDefaultTimeout(30_000);
  return page;
};
const called = async (page: Page, displayName: string) => expect((await page.request.patch('/api/me/profile', { headers: H, data: { displayName } })).ok()).toBe(true);
const target = (page: Page, name: string) => page.getByTestId('shootout-stage').getByRole('button', { name, exact: true });
const told = (page: Page) => page.getByRole('main').getByRole('status');
const pickAll = async (page: Page, names: string[]) => {
  for (const name of names) await target(page, name).click();
};
const fiveOf = (name: string) => Array<string>(5).fill(name);

test('a visitor takes up a shootout from its link, wins it, and makes the video once they sign up', async ({ browser }) => {
  test.setTimeout(240_000);
  const [abel, visitor] = await Promise.all([phone(browser), phone(browser)]);
  await freshFan(abel, { club: 'arsenal', rival: 'chelsea', language: 'en' });
  await called(abel, 'Abel Gunner');

  // From Battles to ten hidden picks.
  await abel.goto('/battles');
  await abel.getByRole('link', { name: /^Penalty shootout/ }).first().click();
  await expect(abel.getByRole('heading', { name: 'Penalty shootout', level: 1 })).toBeVisible();
  await checked(abel, 'no shootouts yet');
  await abel.getByRole('link', { name: 'Start a shootout' }).click();
  await expect(abel.getByRole('heading', { name: 'Where do you shoot?' })).toBeVisible();
  await checked(abel, 'picking');
  await pickAll(abel, ['Shoot low left', 'Shoot top right', 'Shoot low left', 'Shoot low left', 'Shoot low left']);
  await expect(abel.getByRole('heading', { name: 'You’re in goal. Where do you dive?' })).toBeVisible();
  await pickAll(abel, fiveOf('Stay in the middle'));
  await expect(abel.getByRole('heading', { name: 'All ten picked' })).toBeVisible();
  // One of them changed, until they are sent.
  await abel.getByRole('button', { name: 'You shoot 2: top right. Change it' }).click();
  await target(abel, 'Shoot low right').click();
  await expect(abel.getByRole('button', { name: 'You shoot 2: low right. Change it' })).toBeVisible();
  await checked(abel, 'all picked');
  await abel.getByRole('button', { name: 'Lock them and get my link' }).click();
  await expect(abel.getByRole('heading', { name: 'Your corners are locked. Now send it!' })).toBeVisible();
  const link = await abel.getByLabel('Shootout link').inputValue();
  expect(link).toMatch(/\/shootout\/[\w-]{24}$/);
  await checked(abel, 'the link');

  // What a friend sees, in Amharic too, and what other apps show for the link.
  const passer = await phone(browser);
  await chooseLanguage(passer, 'am');
  await passer.goto(link);
  await expect(passer.getByRole('heading', { name: 'Abel Gunner ይፈትኑዎታል!' })).toBeVisible();
  await checked(passer, 'the challenge in Amharic');
  await expect(passer.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  const image = await passer.request.get(new URL((await passer.locator('meta[property="og:image"]').first().getAttribute('content'))!).pathname);
  expect(image.headers()['content-type']).toBe('image/jpeg');

  // No account: a name is enough.
  await chooseLanguage(visitor, 'en');
  await visitor.goto(link);
  await expect(visitor.getByText('Either of you can make a video of it, with both your fans and names in it.')).toBeVisible();
  await visitor.getByLabel('Your name').fill('Kebede');
  await visitor.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(visitor.getByRole('heading', { name: 'Abel Gunner shoots. Where do you dive?' })).toBeVisible();
  await checked(visitor, 'playing');
  // It's taken now.
  await passer.reload();
  await expect(passer.getByRole('heading', { name: 'ይህ ጨዋታ አብቅቷል' })).toBeVisible();

  await target(visitor, 'Dive low left').click();
  await expect(visitor.getByTestId('shootout-stage')).toHaveAttribute('data-playing', 'kick');
  await expect(told(visitor)).toContainText('You saved it! They went low left.');
  await expect(visitor.getByRole('heading', { name: 'Your kick. Where do you shoot?' })).toBeVisible();
  await target(visitor, 'Shoot top right').click();
  await expect(told(visitor)).toContainText('Goal! You shot top right, they stayed in the middle.');
  // Left half-way, and back: the board and the turn are where they were.
  await expect(visitor.getByRole('heading', { name: 'Abel Gunner shoots. Where do you dive?' })).toBeVisible();
  await visitor.reload();
  await expect(told(visitor)).toContainText('Goal! You shot top right');
  // He hears that it is being played, and nothing else.
  await abel.reload();
  await expect(abel.getByRole('heading', { name: 'Kebede is taking the kicks' })).toBeVisible();
  await checked(abel, 'waiting');
  for (const [dive, shot] of [['Dive low right', 'Shoot low left'], ['Dive low left', 'Shoot low left']] as const) {
    await target(visitor, dive).click();
    await expect(visitor.getByRole('heading', { name: 'Your kick. Where do you shoot?' })).toBeVisible();
    await target(visitor, shot).click();
    await expect(visitor.getByRole('heading', { name: /Where do you dive\?|You won/ })).toBeVisible();
  }
  await expect(visitor.getByRole('heading', { name: 'You won 3–0!' })).toBeVisible();
  await expect(visitor.getByRole('link', { name: 'Sign up free' })).toHaveAttribute('href', `/signup?next=${encodeURIComponent(new URL(link).pathname)}`);
  await checked(visitor, 'won, without an account');

  // The challenger is told on the home page, without the score, and watches it first.
  await abel.goto('/home');
  const turn = abel.getByRole('region', { name: 'Your turn' }).getByRole('link', { name: /Against Kebede/ });
  await expect(turn).toContainText('Watch what happened');
  await expect(turn).not.toContainText('3');
  await turn.click();
  await expect(abel.getByRole('heading', { name: 'Kebede is done. Ready?' })).toBeVisible();
  await expect(abel.getByText('You lost')).toHaveCount(0);
  await checked(abel, 'ready to watch');
  await abel.getByRole('button', { name: 'Watch the kicks' }).last().click();
  await expect(told(abel)).toContainText('Saved. They knew you’d go low left.');
  await abel.getByRole('button', { name: 'Skip to the end' }).click();
  await expect(abel.getByRole('heading', { name: 'You lost 0–3' })).toBeVisible();
  await checked(abel, 'lost');

  // Signed up in the same browser, it is in their account, and the video is one tap away.
  await freshFan(visitor, { club: 'chelsea', rival: 'arsenal', language: 'en' });
  await visitor.goto(link);
  // Exactly: screen readers get it too, as "Notification …", for a moment.
  await expect(visitor.getByText('This shootout is in your account now', { exact: true })).toBeVisible();
  await visitor.getByRole('button', { name: 'Make the video' }).click();
  await expect(visitor).toHaveURL(/\/studio\/video\/\w+$/);
  await expect(visitor.getByLabel('Video title')).toHaveValue('Penalty shootout 3–0');
  await expect(visitor.getByLabel('Animation')).toHaveValue('shootout');
  await expect(visitor.getByRole('button', { name: 'Rewrite script' })).toHaveCount(0);
  await expect(visitor.getByTestId('scene-thumb').first()).toBeVisible();
  await checked(visitor, 'the video of a shootout');
  await visitor.getByRole('tab', { name: 'Video settings' }).or(visitor.getByRole('button', { name: 'Video settings' })).first().click();
  await expect(visitor.getByRole('link', { name: /Abel Gunner/ }).first()).toBeVisible();
  await visitor.goto('/shootout');
  await expect(visitor.getByRole('link', { name: /Against Abel Gunner/ })).toContainText('Won 3–0');
});

test('sent to a follower: level, sudden death, a rematch, by keyboard and with less motion', async ({ browser }) => {
  test.setTimeout(240_000);
  const [abel, sara] = await Promise.all([phone(browser, true), phone(browser, true)]);
  const him = await freshFan(abel, { club: 'arsenal', rival: 'chelsea', language: 'en' });
  await freshFan(sara, { club: 'chelsea', rival: 'arsenal', language: 'en' });
  await Promise.all([called(abel, 'Abel Gunner'), called(sara, 'Sara Blue')]);
  expect((await sara.request.post(`/api/users/${him.username}/follow`, { headers: H })).ok()).toBe(true);
  expect(((await (await abel.request.get('/api/me/followers')).json()) as UserSummaryDto[]).map((u) => u.displayName)).toEqual(['Sara Blue']);

  await abel.goto('/shootout?new=1');
  await pickAll(abel, [...fiveOf('Shoot down the middle'), ...fiveOf('Stay in the middle')]);
  await abel.getByRole('button', { name: 'Sara Blue' }).click();
  await abel.getByRole('button', { name: 'Lock them and send to Sara Blue' }).click();
  await expect(abel.getByRole('heading', { name: 'Sent to Sara Blue' })).toBeVisible();
  const { pathname } = new URL(abel.url());
  const token = pathname.split('/').pop()!;

  // Nobody else can take it, with or without the link.
  const other = await phone(browser);
  await chooseLanguage(other, 'en');
  await other.goto(pathname);
  await expect(other.getByRole('heading', { name: 'This one is for someone else' })).toBeVisible();
  await checked(other, 'for someone else');

  // She finds it at home. Everybody stays in the middle: nobody scores.
  await sara.goto('/home');
  const challenge = sara.getByRole('region', { name: 'Your turn' }).getByRole('link', { name: /Against Abel Gunner/ });
  await expect(challenge).toContainText('They challenge you');
  await challenge.click();
  await sara.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(sara.getByRole('heading', { name: 'Abel Gunner shoots. Where do you dive?' })).toBeVisible();
  for (let n = 0; n < 8; n++) expect((await sara.request.post(`/api/shootouts/${token}/kicks`, { headers: H, data: { n, spot: 'middle' } })).ok()).toBe(true);
  await sara.reload();
  await expect(sara.getByRole('heading', { name: 'Abel Gunner shoots. Where do you dive?' })).toBeVisible();
  // By keyboard: the focus stays where it is, ready for the next one.
  await target(sara, 'Stay in the middle').focus();
  await sara.keyboard.press('Enter');
  await expect(told(sara)).toContainText('You saved it! They went down the middle.');
  await expect(sara.getByRole('heading', { name: 'Your kick. Where do you shoot?' })).toBeVisible();
  await expect(target(sara, 'Shoot down the middle')).toBeFocused();
  await sara.keyboard.press('Enter');

  await expect(sara.getByRole('heading', { name: 'All level after five!' })).toBeVisible();
  await checked(sara, 'level');
  await pickAll(sara, [...fiveOf('Shoot low left'), ...fiveOf('Dive low right')]);
  await sara.getByRole('button', { name: 'Lock them and send' }).click();
  await expect(sara.getByRole('heading', { name: 'Abel Gunner is taking the kicks' })).toBeVisible();

  // He watches the first five each, then it is up to him.
  await abel.reload();
  await abel.getByRole('button', { name: 'Watch the kicks' }).last().click();
  await abel.getByRole('button', { name: 'Skip to the end' }).click();
  await expect(abel.getByText('Sudden death.')).toBeVisible();
  await checked(abel, 'sudden death');
  await target(abel, 'Shoot top left').click();
  await expect(told(abel)).toContainText('Goal! You shot top left, they dived low right.');
  await target(abel, 'Dive low left').click();
  await expect(abel.getByRole('heading', { name: 'You won 1–0!' })).toBeVisible();

  // What was hidden from her until now, she sees by watching.
  const hers = (await (await sara.request.get(`/api/shootouts/${token}`)).json()) as ShootoutDto;
  expect(hers).toMatchObject({ move: 'watch', seen: 10 });

  await abel.getByRole('link', { name: 'Rematch' }).click();
  await expect(abel.getByRole('heading', { name: 'Rematch against Sara Blue' })).toBeVisible();
  await abel.getByRole('button', { name: 'Pick for me' }).click();
  await expect(abel.getByRole('heading', { name: 'All ten picked' })).toBeVisible();
  await abel.getByRole('button', { name: 'Lock them and send to Sara Blue' }).click();
  await expect(abel.getByRole('heading', { name: 'Sent to Sara Blue' })).toBeVisible();
  // Called off again.
  await abel.getByRole('button', { name: 'Call it off' }).click();
  await abel.getByRole('dialog').getByRole('button', { name: 'Call it off' }).click();
  await expect(abel).toHaveURL(/\/shootout$/);
  await expect(abel.getByRole('link', { name: /Against Sara Blue/ })).toHaveCount(1);
});
