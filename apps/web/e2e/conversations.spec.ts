import { expect, test } from '@playwright/test';
import { audit, freshFan } from './helpers';

test('conversations: added, written, voiced in two voices and seen talking in the preview', async ({ page }) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(15_000);
  await page.setViewportSize({ width: 360, height: 800 }); // on a phone, where creators are
  await freshFan(page, { club: 'arsenal', rival: 'tottenham-hotspur', language: 'en' });
  const created = await page.request.post('/api/video/projects', {
    headers: { 'X-Requested-With': 'sceneai', 'Idempotency-Key': `talk-${Date.now()}` },
    data: { idea: 'Two fans argue all the way to the derby', format: 'derby_roast', durationSec: 15, language: 'en', humorStyle: 'savage_friendly', aspectRatio: '9:16', clubId: null, rivalClubId: null, fixtureId: null },
  });
  const id = (await created.json()).project.id as string;
  type SceneJson = { id: string; lines: { speaker: string; text: string }[] | null; voice: unknown; speech: { spans: unknown[] } | null; simulation: { moment: string } | null; narration: string };
  const scenes = async (): Promise<SceneJson[]> => (await (await page.request.get(`/api/video/projects/${id}`)).json()).scenes;
  await expect.poll(async () => (await scenes()).length, { timeout: 60_000 }).toBe(3);
  // The script itself ends with the two fans talking.
  expect((await scenes())[2]!.lines!.map((l) => l.speaker)).toEqual(['villain', 'hero']);

  await page.goto(`/studio/video/${id}`);
  const frame = page.getByTestId('preview-frame');
  const lines = page.getByRole('list', { name: 'Conversation' });

  // One tap adds a ready-made conversation, with its words to change.
  await page.getByRole('button', { name: 'Animated scene', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Add an animated scene' });
  await audit(page, 'add an animated scene');
  await dialog.getByRole('button', { name: /^Minibus banter/ }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Scene 2' })).toBeVisible();
  await expect(lines.getByRole('listitem').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Conversation' })).toHaveAttribute('aria-pressed', 'true');
  await audit(page, 'conversation editor');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  // Change what they say, who says it, and add a line.
  while ((await lines.getByRole('listitem').count()) > 1) await lines.getByRole('button', { name: /^Remove line/ }).last().click();
  await page.getByLabel('Line 1: who says it').selectOption({ label: 'Rival fan' });
  await page.getByLabel('Line 1: what they say').fill('This minibus is going to Wembley.');
  await page.getByRole('button', { name: 'Add a line' }).click();
  await expect(page.getByLabel('Line 2: what they say')).toBeFocused();
  await expect(page.getByLabel('Line 2: who says it')).toHaveValue('hero');
  await page.keyboard.type('Only as spectators, my friend!');
  await page.getByLabel('On-screen caption').click();
  await expect
    .poll(async () => (await scenes())[1]!.lines)
    .toEqual([
      { speaker: 'villain', text: 'This minibus is going to Wembley.' },
      { speaker: 'hero', text: 'Only as spectators, my friend!' },
    ]);
  await expect(page.getByText('Not shown: the words are in speech bubbles here.')).toBeVisible();

  // Voiced: each line in its speaker's voice.
  await page.getByRole('button', { name: /^Generate/ }).click();
  await expect.poll(async () => (await scenes())[1]!.speech?.spans.length, { timeout: 30_000 }).toBe(2);

  // Seen talking: the rival's bubble, then ours, as the preview plays.
  await expect(page.getByText(/^Voiceover · /)).toBeVisible();
  await page.getByRole('button', { name: 'Play preview' }).click();
  await expect(frame.locator('[data-bubble="villain"]')).toBeVisible();
  await expect(frame.locator('[data-bubble="hero"]')).toBeVisible();
  await page.getByRole('button', { name: 'Pause preview' }).click();

  // Bubbles off: the caption is back.
  await page.getByRole('tab', { name: 'Video settings' }).click();
  await page.getByText('Speech bubbles', { exact: true }).click();
  await expect(frame.locator('[data-bubble]')).toHaveCount(0);
  await expect(page.getByLabel('Rival fan’s voice').locator('option').first()).toHaveText(/^Automatic \(/);
  await audit(page, 'video settings with conversations');

  // A narrator's scene becomes a conversation with the same words, and back.
  await page.getByRole('tab', { name: 'Scene', exact: true }).click();
  await page.getByRole('button', { name: 'Previous scene' }).click();
  await expect(page.getByRole('heading', { name: 'Scene 1' })).toBeVisible();
  const narration = await page.getByLabel('Voiceover script').inputValue();
  await page.getByRole('button', { name: 'Conversation' }).click();
  await expect.poll(async () => (await scenes())[0]!.lines?.map((l) => l.text).join(' ')).toBe(narration);
  // It isn't in a place where they are seen talking: one choice moves it there.
  await page.getByLabel('Show them talking in').selectOption({ label: 'Pundits disagree' });
  await expect.poll(async () => (await scenes())[0]!.simulation?.moment).toBe('pundit_desk');
  await expect(page.getByLabel('Show them talking in')).toHaveCount(0);
  await page.getByRole('button', { name: 'Narrator', exact: true }).click();
  await expect.poll(async () => (await scenes())[0]!.lines).toBeNull();
  await expect(page.getByLabel('Voiceover script')).toHaveValue(narration);
});
