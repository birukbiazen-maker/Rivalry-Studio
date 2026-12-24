import { expect, test } from '@playwright/test';
import { audit, freshFan } from './helpers';

test('fan chants: added, written, shouted by a crowd and lighting up in the preview', async ({ page }) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(15_000);
  await page.setViewportSize({ width: 360, height: 800 }); // on a phone, where creators are
  await freshFan(page, { club: 'arsenal', rival: 'tottenham-hotspur', language: 'en' });
  const created = await page.request.post('/api/video/projects', {
    headers: { 'X-Requested-With': 'sceneai', 'Idempotency-Key': `chant-${Date.now()}` },
    data: { idea: 'The whole stand sings before kick-off', format: 'fan_chant', durationSec: 15, language: 'en', humorStyle: 'savage_friendly', aspectRatio: '9:16', clubId: null, rivalClubId: null, fixtureId: null },
  });
  const id = (await created.json()).project.id as string;
  type SceneJson = { id: string; durationMs: number; chant: { lines: { by: string; text: string }[]; pace: string; times: number } | null; lines: unknown; voice: { durationMs: number } | null; simulation: { moment: string } | null; narration: string };
  const scenes = async (): Promise<SceneJson[]> => (await (await page.request.get(`/api/video/projects/${id}`)).json()).scenes;
  await expect.poll(async () => (await scenes()).length, { timeout: 60_000 }).toBe(3);
  // The script itself ends with a chant.
  expect((await scenes())[2]!.chant!.lines.map((l) => l.by)).toEqual(['leader', 'crowd']);

  await page.goto(`/studio/video/${id}`);
  const frame = page.getByTestId('preview-frame');
  const lines = page.getByRole('list', { name: 'Chant', exact: true });

  // One tap adds a ready-made chant, with its words to change.
  await page.getByRole('button', { name: 'Animated scene', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Add an animated scene' });
  await audit(page, 'add an animated scene');
  await dialog.getByRole('button', { name: /^Chant in the street/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Scene 2' })).toBeVisible();
  await expect(lines.getByRole('listitem')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Chant', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await audit(page, 'chant editor');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  // Change what they shout, add a line, make it faster and twice.
  await page.getByLabel('Line 1: what they shout').fill('Who brought the drum?');
  await page.getByLabel('Line 2: what they shout').fill('We did! We did!');
  await page.getByLabel('On-screen caption').click();
  await expect.poll(async () => (await scenes())[1]!.chant!.lines).toEqual([{ by: 'leader', text: 'Who brought the drum?' }, { by: 'crowd', text: 'We did! We did!' }]);
  const once = (await scenes())[1]!.durationMs;
  // Two changes right after each other, on a slow connection: the first one's late answer must not undo the second on screen.
  let answered = false;
  await page.route(`**/api/video/projects/${id}/scenes/*`, async (route) => {
    const chant = route.request().postDataJSON()?.chant;
    if (chant?.pace !== 'fast' || chant.times !== 1) return route.continue();
    const response = await route.fetch();
    await new Promise((r) => setTimeout(r, 1_000));
    await route.fulfill({ response });
    answered = true;
  });
  await page.getByLabel('Drum', { exact: true }).selectOption({ label: 'Fast' });
  await page.getByLabel('Repeat').selectOption({ label: 'Twice' });
  await expect.poll(async () => (await scenes())[1]!.chant!.times).toBe(2);
  const twice = (await scenes())[1]!;
  expect(twice).toMatchObject({ narration: 'Who brought the drum? We did! We did!', chant: { pace: 'fast' } });
  expect(twice.durationMs).toBeGreaterThan(once);
  await expect.poll(() => answered).toBe(true);
  await page.waitForTimeout(300); // time to show it, if it is going to
  await expect(page.getByText(/^Takes .*with the drum’s start and the cheer\.$/)).toBeVisible();
  await expect(page.getByText('Not shown: the chant’s words light up here.')).toBeVisible();

  // Too long for a scene: said, and not saved.
  await page.getByRole('button', { name: 'Add a line' }).click();
  await expect(page.getByLabel('Line 3: what they shout')).toBeFocused();
  await page.keyboard.type('Everybody everywhere remember tomorrow');
  await expect(page.getByText(/^Too long for one scene/)).toBeVisible();
  await page.getByLabel('On-screen caption').click();
  await lines.getByRole('button', { name: 'Remove line 3' }).click();
  await expect(page.getByText(/^Too long for one scene/)).toHaveCount(0);
  expect((await scenes())[1]!.chant!.lines).toHaveLength(2);

  // Shouted: one voice-over, its words on the beat.
  await page.getByRole('button', { name: /^Generate/ }).click();
  await expect.poll(async () => (await scenes())[1]!.voice?.durationMs, { timeout: 45_000 }).toBe(twice.durationMs - 1600);

  // Seen: the words light up one after another as the preview plays.
  await expect(page.getByText(/^Voiceover · /)).toBeVisible();
  await page.getByRole('button', { name: 'Play preview' }).click();
  await expect(frame.locator('[data-chant="leader"]')).toBeVisible();
  await expect(frame.locator('[data-chant="crowd"]')).toBeVisible();
  await page.getByRole('button', { name: 'Pause preview' }).click();

  // A narrator's words become a chant where they can, heard first and then moved to be seen; and back.
  await page.getByRole('button', { name: 'Previous scene' }).click();
  await expect(page.getByRole('heading', { name: 'Scene 1' })).toBeVisible();
  await page.getByLabel('Voiceover script').fill('Are we loud? Yes we are! Yes we are!');
  await page.getByLabel('On-screen caption').click();
  await expect.poll(async () => (await scenes())[0]!.narration).toBe('Are we loud? Yes we are! Yes we are!');
  await page.getByRole('button', { name: 'Chant', exact: true }).click();
  await expect.poll(async () => (await scenes())[0]!.chant?.lines).toEqual([{ by: 'leader', text: 'Are we loud?' }, { by: 'crowd', text: 'Yes we are! Yes we are!' }]);
  await page.getByLabel('Show the crowd in').selectOption({ label: 'Chant in the stand' });
  await expect.poll(async () => (await scenes())[0]!.simulation?.moment).toBe('terrace_drums');
  await expect(page.getByLabel('Show the crowd in')).toHaveCount(0);
  await page.getByRole('button', { name: 'Conversation' }).click();
  await expect.poll(async () => { const s = (await scenes())[0]!; return [!!s.chant, !!s.lines]; }).toEqual([false, true]);
  await page.getByRole('button', { name: 'Chant', exact: true }).click();
  await expect.poll(async () => { const s = (await scenes())[0]!; return [!!s.chant, !!s.lines]; }).toEqual([true, false]);
  await page.getByRole('button', { name: 'Narrator', exact: true }).click();
  await expect.poll(async () => (await scenes())[0]!.chant).toBeNull();
  await expect(page.getByLabel('Voiceover script')).toHaveValue('Are we loud? Yes we are! Yes we are!');
});
