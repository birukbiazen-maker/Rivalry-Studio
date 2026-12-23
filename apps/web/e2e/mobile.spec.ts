import { expect, test } from '@playwright/test';
import { chooseLanguage, freshFan, signIn } from './helpers';

test('mobile: bottom navigation and create sheet', async ({ page }) => {
  await signIn(page, 'miki@sceneai.local'.replace('miki', 'mikiyas'));
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav).toBeVisible();
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('dialog', { name: 'What are we making?' })).toBeVisible();
  await page.getByRole('button', { name: /Meme editor/ }).click();
  await expect(page).toHaveURL(/\/studio\/meme/);
  // No horizontal overflow on key screens.
  for (const path of ['/home', '/studio', '/battles', '/billing']) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `${path} overflows horizontally`).toBeLessThanOrEqual(1);
  }
});

test('mobile: the video editor fits a 360 px phone', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 360, height: 800 });
  await freshFan(page, { club: 'arsenal', rival: 'tottenham-hotspur', language: 'en' });
  const created = await page.request.post('/api/video/projects', {
    headers: { 'X-Requested-With': 'sceneai', 'Idempotency-Key': `mobile-${Date.now()}` },
    data: { idea: 'Our fans sing all the way home after the derby', format: 'derby_roast', durationSec: 15, language: 'en', humorStyle: 'savage_friendly', aspectRatio: '9:16', clubId: null, rivalClubId: null, fixtureId: null },
  });
  expect(created.status(), await created.text()).toBe(201);
  const id = (await created.json()).project.id as string;
  const project = async () => (await page.request.get(`/api/video/projects/${id}`)).json();
  await expect.poll(async () => (await project()).scenes.length, { timeout: 60_000 }).toBe(4);
  // Shown as already rendered, without waiting for a render: only the layout is under test.
  await page.route(`**/api/video/projects/${id}`, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    const output = { id: 'x', kind: 'VIDEO', url: '/x.mp4', width: 720, height: 1280, durationMs: 15000, mime: 'video/mp4' };
    await route.fulfill({ response: res, json: { ...body, latestRender: { id: 'r', status: 'SUCCEEDED', progress: 100, stage: 'done', message: null, error: null, output } } });
  });

  for (const lang of ['en', 'am'] as const) {
    await chooseLanguage(page, lang);
    await page.goto(`/studio/video/${id}`);
    // "Your last render is ready…" reads as a sentence, not a column of single words.
    const ready = page.getByText(lang === 'en' ? /^Your last render is ready/ : /^የመጨረሻው ቪዲዮዎ ዝግጁ ነው/);
    await expect(ready).toBeVisible();
    const lines = await ready.evaluate((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)));
    expect(lines, `${lang}: lines of text`).toBeLessThanOrEqual(3);
    // Nothing is wider than the phone.
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${lang}: page width`).toBeLessThanOrEqual(360);
    // A scene's "Animated" mark leaves its length readable.
    const marks = await page.locator('ol button[aria-current="step"] span.absolute').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [r.left, r.right, r.top, r.bottom]));
    for (const [i, a] of marks.entries()) for (const b of marks.slice(i + 1)) expect(a[0]! < b[1]! && b[0]! < a[1]! && a[2]! < b[3]! && b[2]! < a[3]!, `${lang}: labels overlap`).toBe(false);
  }
  // The logo is clipped to a ball by its own shape, not by a copy in the hidden sidebar.
  const own = await page.locator('header svg g[clip-path]').first().evaluate((g) => g.closest('svg')!.contains(document.querySelector(g.getAttribute('clip-path')!.slice(4, -1))));
  expect(own).toBe(true);
});
