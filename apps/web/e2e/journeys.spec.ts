import { expect, test } from '@playwright/test';
import { audit, freshAdmin, freshFan, lastMailLink, mailMark, openStaffTools, signIn, uniq } from './helpers';

test.describe('core journeys', () => {
  test('sign up, confirm the email, onboard with club & rivals, land on a personalised feed', async ({ page }) => {
    const name = uniq('e2e');
    const email = `${name}@example.test`;
    await page.goto('/signup');
    await page.getByLabel('Display name').fill('Abebe Kebede');
    await page.getByLabel('Username').fill(name);
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('Derby-day-2026');
    await page.getByText('I’ll keep it to football banter').click();
    await page.getByRole('button', { name: 'Create account' }).click();

    // No session until the email is confirmed.
    await expect(page.getByRole('heading', { name: 'Check your inbox.' })).toBeVisible();
    await page.goto('/login');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('Derby-day-2026');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Confirm your email to sign in.')).toBeVisible();

    const link = await lastMailLink(email, '/verify-email?token=');
    await page.goto(link.slice(link.indexOf('/verify-email')));
    await expect(page.getByText('Your email is confirmed.')).toBeVisible();
    await page.getByRole('link', { name: 'Continue' }).click();

    await expect(page).toHaveURL(/\/onboarding/);
    await page.getByRole('button', { name: /Saint George/ }).first().click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: /Ethiopian Coffee/ }).first().click();
    await page.getByRole('button', { name: 'Continue' }).click();
    // Choosing Amharic switches the interface on the spot.
    await page.getByRole('button', { name: /አማርኛ · Amharic/ }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'am');
    await page.getByRole('button', { name: 'ቀጥል' }).click();
    await page.getByRole('button', { name: 'እንጀምር' }).click();
    await expect(page).toHaveURL(/\/home/);
    await expect(page.getByRole('navigation', { name: 'ዋና' }).first()).toContainText('መነሻ');
    // The rest of this journey checks English copy: switch back.
    await page.getByRole('button', { name: /መገናኛውን ወደ እንግሊዝኛ ቀይር/ }).first().click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('button', { name: 'Write matchday banter' }).or(page.getByRole('link', { name: /Write matchday banter|Open the Studio/ }))).toBeVisible();
    // Fresh Free-plan account gets its monthly credits; the address is already confirmed.
    await expect(page.getByRole('link', { name: /40 credits/ }).first()).toBeVisible();
    await expect(page.getByText('Confirm your email.')).toHaveCount(0);
  });

  test('signing up with a registered email looks the same and emails the owner', async ({ page }) => {
    const mark = await mailMark();
    await page.goto('/signup');
    await page.getByLabel('Display name').fill('Someone Else');
    await page.getByLabel('Username').fill(uniq('other'));
    await page.getByLabel('Email').fill('yonas@sceneai.local');
    await page.getByLabel('Password').fill('Derby-day-2026');
    await page.getByText('I’ll keep it to football banter').click();
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByRole('heading', { name: 'Check your inbox.' })).toBeVisible();
    expect(await lastMailLink('yonas@sceneai.local', '/login', mark)).toMatch(/\/login$/);
  });

  test('generate Amharic banter, customise as a meme, save and publish', async ({ page }) => {
    const fan = await freshFan(page);
    await page.goto('/studio');
    await page.getByRole('radio', { name: 'አማርኛ' }).click();
    await page.getByRole('button', { name: 'Generate ideas' }).first().click();
    const firstIdea = page.locator('article, div').filter({ has: page.getByRole('button', { name: 'Customise' }) }).first();
    await expect(page.getByRole('button', { name: 'Customise' }).first()).toBeVisible();
    await expect(page.getByText(/takes on/)).toBeVisible();
    void firstIdea;

    await page.getByRole('button', { name: 'Customise' }).first().click();
    await expect(page).toHaveURL(/\/studio\/meme\?from=idea/);
    await page.getByLabel('Bottom line', { exact: true }).fill('ፈረሰኞቹ ለዘላለም');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Saved to My creations').first()).toBeVisible();
    await expect(page).toHaveURL(/project=/);

    await page.getByRole('button', { name: 'Publish' }).first().click();
    await page.getByLabel('Caption').fill('የደርቢ ሳምንት ደረሰ!');
    await page.getByRole('dialog').getByRole('button', { name: 'Publish' }).click();
    await expect(page.getByText('Posted! +10 points').first()).toBeVisible();

    await page.goto(`/u/${fan.username}`);
    await expect(page.getByText('የደርቢ ሳምንት ደረሰ!').first()).toBeVisible();
  });

  test('video: wizard → storyboard → editor → render → watch', async ({ page }) => {
    // A phone that can hand files to other apps: remembers what it was given.
    await page.addInitScript(() => {
      navigator.canShare = (d) => !!d?.files?.length;
      navigator.share = async (d) => {
        const f = d!.files![0]!;
        (window as unknown as { shared: unknown }).shared = { name: f.name, type: f.type, big: f.size > 50_000, mp4: (await f.slice(4, 8).text()) === 'ftyp' };
      };
    });
    test.setTimeout(240_000);
    // Media blocked by the page's security policy shows as an empty player, so watch for it.
    const blocked: string[] = [];
    page.on('console', (m) => {
      if (/Content Security Policy/.test(m.text())) blocked.push(m.text().slice(0, 200));
    });
    // A fresh fan, so the journey never depends on credits earlier runs spent.
    await freshFan(page, { club: 'arsenal', rival: 'tottenham-hotspur', language: 'en' });
    await page.goto('/studio/video/new');
    await page.getByLabel('Your idea').fill('Arsenal fans sip buna calmly while Spurs fans draw up a ridiculous derby plan');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: '15s' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: /Write my script/ }).click();

    await expect(page).toHaveURL(/\/studio\/video\/[a-z0-9]+$/, { timeout: 60_000 });
    await expect(page.getByText(/Timeline · 3 scenes/)).toBeVisible();
    // Edit a caption and confirm it persists.
    await page.getByLabel('On-screen caption').fill('BUNA FIRST, PANIC LATER');
    await page.getByLabel('On-screen caption').blur();
    await expect(page.getByText('BUNA FIRST, PANIC LATER').first()).toBeVisible();

    await page.getByRole('button', { name: /^Render/ }).click();
    await expect(page).toHaveURL(/\/render\//);
    await expect(page.getByText('That’s a wrap.')).toBeVisible({ timeout: 180_000 });
    await expect(page.locator('video')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Download MP4' })).toBeVisible();
    await page.getByRole('button', { name: 'Share the video' }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { shared: unknown }).shared)).toEqual({ name: expect.stringMatching(/^sceneai-.+\.mp4$/), type: 'video/mp4', big: true, mp4: true });
    // The player really loads the file (not just an empty box): its length is known.
    await expect.poll(() => page.locator('video').evaluate((v: HTMLVideoElement) => v.readyState), { timeout: 20_000 }).toBeGreaterThanOrEqual(1);
    const seconds = await page.locator('video').evaluate((v: HTMLVideoElement) => v.duration);
    expect(seconds).toBeGreaterThan(10);
    expect(seconds).toBeLessThan(25);
    expect(blocked).toEqual([]);
  });

  test('video editor: Draw animates a scene from its words, free, and the cost line updates at once', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await freshFan(page, { club: 'arsenal', rival: 'tottenham-hotspur', language: 'en' });
    await page.goto('/studio/video/new');
    await page.getByLabel('Your idea').fill('Arsenal fans sip buna calmly while Spurs fans draw up a ridiculous derby plan');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: '15s' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: /Write my script/ }).click();
    await expect(page).toHaveURL(/\/studio\/video\/[a-z0-9]+$/, { timeout: 60_000 });

    const line = page.getByText(/still to make/);
    const read = async () => {
      const m = /(\d+) visuals .* you have (\d+)/.exec(await line.innerText());
      return { visuals: Number(m![1]), balance: Number(m![2]) };
    };
    await expect(line).toBeVisible();
    const before = await read();
    // Scene 1 has no picture yet: Draw turns it into an animation (free), one visual fewer to make.
    await page.getByRole('button', { name: /^Draw/ }).click();
    await expect(page.getByRole('button', { name: /^Redraw/ })).toBeVisible({ timeout: 60_000 });
    await expect.poll(read, { timeout: 15_000 }).toEqual({ visuals: before.visuals - 1, balance: before.balance });
    await expect(page.locator('[role="img"] svg')).toContainText('SIMULATION');

    // Redraw reads the words on screen, even ones not saved yet: a shot plays the shot.
    await page.getByLabel('Visual description').fill('Our striker shoots from thirty yards and the keeper is beaten');
    await page.getByRole('button', { name: /^Redraw/ }).click();
    await expect(page.getByText('Animated: Screamer · the moment').first()).toBeVisible();
    await expect(page.getByLabel('Animation')).toHaveValue('screamer:1');

    // The fan can pick another animation; the balance never moves.
    await page.getByLabel('Animation').selectOption('keeper_save:1');
    await expect(page.getByText('Animated: Keeper save · the moment').first()).toBeVisible();
    await expect(page.getByLabel('Animation')).toHaveValue('keeper_save:1');
    await page.getByTestId('preview-frame').screenshot({ path: testInfo.outputPath('animated.png') });
    await expect.poll(read).toEqual({ visuals: before.visuals - 1, balance: before.balance });
  });

  test('video editor: the storyboard animates the pitch action, and the preview plays it', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await freshFan(page, { club: 'arsenal', rival: 'tottenham-hotspur', language: 'en' });
    await page.goto('/studio/video/new');
    await page.getByLabel('Your idea').fill('Spurs skies a penalty in the derby while Arsenal fans sip buna');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: '15s' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: /Write my script/ }).click();
    await expect(page).toHaveURL(/\/studio\/video\/[a-z0-9]+$/, { timeout: 60_000 });
    await expect(page.getByText(/Timeline · 3 scenes/)).toBeVisible();

    // The writer put one scene on the pitch and the last one with the fans: both animated, not pictures.
    const animated = page.getByRole('list', { name: 'Scenes' }).getByRole('button', { name: /Animated/ });
    await expect(animated).toHaveCount(2);
    await animated.first().click();
    await expect(page.getByText(/animated, drawn with original cartoon people/)).toBeVisible();
    const stage = page.locator('[role="img"] svg');
    await expect(stage).toContainText('SIMULATION');
    // It fills the whole frame (the matchday look's sticker card is for pictures only).
    const frameBox = (await page.getByTestId('preview-frame').boundingBox())!;
    const stageBox = (await stage.boundingBox())!;
    expect(Math.abs(stageBox.width - frameBox.width)).toBeLessThan(2);
    expect(Math.abs(stageBox.height - frameBox.height)).toBeLessThan(2);
    await audit(page, 'animated scene');
    const shot = async (name: string) => {
      const path = testInfo.outputPath(`${name}.png`);
      await page.getByTestId('preview-frame').screenshot({ path });
      await testInfo.attach(name, { path, contentType: 'image/png' });
    };
    await shot('paused');

    // Playing, the players, ball and camera move: the drawing changes from moment to moment.
    const frames: string[] = [];
    await page.getByRole('button', { name: 'Play preview' }).click();
    for (let i = 0; i < 3; i++) {
      await page.waitForTimeout(600);
      frames.push(await stage.innerHTML());
      await shot(`playing-${i}`);
    }
    await page.getByRole('button', { name: 'Pause preview' }).click();
    expect(new Set(frames).size).toBe(3);
  });

  test('video editor: the fan picks their player’s number, celebration and camera', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await freshFan(page, { club: 'arsenal', rival: 'tottenham-hotspur', language: 'en' });
    await page.goto('/studio/video/new');
    await page.getByLabel('Your idea').fill('Arsenal win it in stoppage time while Spurs fans head for the exits');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: '15s' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: /Write my script/ }).click();
    await expect(page).toHaveURL(/\/studio\/video\/[a-z0-9]+$/, { timeout: 60_000 });

    // Your player: number 23, the airplane.
    await page.getByRole('tab', { name: 'Video settings' }).click();
    await page.getByLabel('Shirt number').fill('23');
    await page.getByLabel('Shirt number').press('Enter');
    await page.getByLabel('Celebration').selectOption('airplane');
    await expect(page.getByLabel('Celebration')).toHaveValue('airplane');

    // The animated scene's preview wears 23; a close-up changes the framing.
    await page.getByRole('tab', { name: 'Scene' }).click();
    await page.getByRole('list', { name: 'Scenes' }).getByRole('button', { name: /Animated/ }).first().click();
    const stage = page.locator('[role="img"] svg');
    await expect(stage).toContainText('23');
    const before = await stage.innerHTML();
    await page.getByLabel('Camera').selectOption('close');
    await expect(page.getByLabel('Camera')).toHaveValue('close');
    await expect.poll(() => stage.innerHTML()).not.toBe(before);
    await page.getByTestId('preview-frame').screenshot({ path: testInfo.outputPath('close-23.png') });
    await audit(page, 'fan choices');
  });

  test('video editor: a pitch moment adds three drawn scenes after the selected one, a fan scene one', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await freshFan(page, { club: 'arsenal', rival: 'tottenham-hotspur', language: 'en' });
    await page.goto('/studio/video/new');
    await page.getByLabel('Your idea').fill('Arsenal fans sip buna calmly while Spurs fans draw up a ridiculous derby plan');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: '15s' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: /Write my script/ }).click();
    await expect(page).toHaveURL(/\/studio\/video\/[a-z0-9]+$/, { timeout: 60_000 });
    await expect(page.getByText(/Timeline · 3 scenes/)).toBeVisible();

    await page.getByRole('button', { name: 'Animated scene' }).click();
    const dialog = page.getByRole('dialog', { name: 'Add an animated scene' });
    await expect(dialog.getByText('Original cartoon people only')).toBeVisible();
    const onPitch = dialog.getByRole('region', { name: 'On the pitch' });
    const offPitch = dialog.getByRole('region', { name: 'Off the pitch' });
    for (const name of ['Corner header', 'Own goal', 'Nutmeg', 'Red card', 'Last-minute winner']) await expect(onPitch.getByRole('button', { name: new RegExp(name) })).toBeVisible();
    for (const name of ['Coffee-house watch party', 'Sofa scream', 'Pundit desk', 'Terrace drums', 'Minibus to the match', 'Street party']) await expect(offPitch.getByRole('button', { name: new RegExp(name) })).toBeVisible();
    await testInfo.attach('picker', { path: await dialog.screenshot({ path: testInfo.outputPath('picker.png') }).then(() => testInfo.outputPath('picker.png')), contentType: 'image/png' });
    await onPitch.getByRole('button', { name: /Penalty miss/ }).click();
    await expect(page.getByText('Animated scene added').first()).toBeVisible();
    await expect(page.getByText(/Timeline · 6 scenes/)).toBeVisible();
    // The new scene after scene 1 is selected: its caption and its drawn picture.
    await expect(page.getByLabel('On-screen caption')).toHaveValue('Penalty. Big moment.');
    await expect(page.getByRole('button', { name: /^Redraw/ })).toBeVisible();
    await audit(page, 'pitch moment');

    // Off the pitch: one scene, after the selected one, playing in the preview.
    await page.getByRole('button', { name: 'Animated scene' }).click();
    await page.getByRole('dialog', { name: 'Add an animated scene' }).getByRole('region', { name: 'Off the pitch' }).getByRole('button', { name: /Street party/ }).click();
    await expect(page.getByText(/Timeline · 7 scenes/)).toBeVisible();
    await expect(page.getByLabel('On-screen caption')).toHaveValue('The whole street is out.');
    await expect(page.locator('[role="img"] svg')).toContainText('SIMULATION');
    await audit(page, 'fan scene');
  });

  test('video editor: the fan records their own voice for a scene, or uploads one, and it stays when the script changes', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await freshFan(page, { club: 'arsenal', rival: 'tottenham-hotspur', language: 'en' });
    await page.goto('/studio/video/new');
    await page.getByLabel('Your idea').fill('Arsenal fans sing all the way home after the derby');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: '15s' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: /Write my script/ }).click();
    await expect(page).toHaveURL(/\/studio\/video\/[a-z0-9]+$/, { timeout: 60_000 });
    await expect(page.getByText('No voiceover yet').first()).toBeVisible();
    const script = await page.getByLabel('Voiceover script').inputValue();

    // The recorder shows the line to read; nothing records until the fan says it is their own voice.
    await page.getByRole('button', { name: 'Record my voice' }).click();
    const dialog = page.getByRole('dialog', { name: 'Your voice for this scene' });
    await expect(dialog.getByText(script.trim())).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Start recording' })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Choose a recording' })).toBeDisabled();
    await dialog.getByText('This is my own voice').click();
    await audit(page, 'voice recorder');

    // Record (Chromium's fake microphone plays a tone), stop, listen, use it.
    await dialog.getByRole('button', { name: 'Start recording' }).click();
    await expect(dialog.getByText(/Recording… 0:0[1-9]/)).toBeVisible();
    await page.waitForTimeout(1500);
    await dialog.getByRole('button', { name: 'Stop' }).click();
    await expect(dialog.getByLabel('Your take')).toBeVisible();
    await testInfo.attach('recorder', { path: await dialog.screenshot({ path: testInfo.outputPath('recorder.png') }).then(() => testInfo.outputPath('recorder.png')), contentType: 'image/png' });
    await dialog.getByRole('button', { name: 'Use this take' }).click();
    await expect(page.getByText('Your voice is on scene 1').first()).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(/^Your voice · \d/)).toBeVisible();

    // A new script keeps it: the fan said it.
    await page.getByLabel('Voiceover script').fill('What I actually said on the way home');
    await page.getByLabel('On-screen caption').click();
    await expect(page.getByText(/^Your voice · \d/)).toBeVisible();

    // Or upload a recording (a 1.5 s WAV made here).
    const rate = 16000;
    const pcm = Buffer.alloc(rate * 1.5 * 2);
    for (let i = 0; i < rate * 1.5; i++) pcm.writeInt16LE(Math.round(8000 * Math.sin((2 * Math.PI * 330 * i) / rate)), i * 2);
    const header = Buffer.alloc(44);
    header.write('RIFF', 0); header.writeUInt32LE(36 + pcm.length, 4); header.write('WAVEfmt ', 8); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
    header.writeUInt32LE(rate, 24); header.writeUInt32LE(rate * 2, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34); header.write('data', 36); header.writeUInt32LE(pcm.length, 40);
    await page.getByRole('button', { name: 'Record my voice' }).click();
    await dialog.getByText('This is my own voice').click();
    await dialog.getByLabel('Choose a recording').setInputFiles({ name: 'line.wav', mimeType: 'audio/wav', buffer: Buffer.concat([header, pcm]) });
    await expect(page.getByText('Your voice is on scene 1').first()).toBeVisible();
    await expect(page.getByText(/^Your voice · 1\.\d/)).toBeVisible();

    // Take it off again.
    await page.getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByText('No voiceover yet').first()).toBeVisible();
  });

  test('video editor: the fan’s banner hangs in the animated scenes, and comes down again', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await freshFan(page, { club: 'arsenal', rival: 'tottenham-hotspur', language: 'en' });
    await page.goto('/studio/video/new');
    await page.getByLabel('Your idea').fill('Arsenal fans unveil a giant banner before the derby');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: '15s' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: /Write my script/ }).click();
    await expect(page).toHaveURL(/\/studio\/video\/[a-z0-9]+$/, { timeout: 60_000 });

    // Upload it in Video settings (a small magenta picture).
    await page.getByRole('tab', { name: 'Video settings' }).click();
    const section = page.getByRole('region', { name: 'Your banner' });
    await expect(section.getByText('Never on a person')).toBeVisible();
    await section.getByLabel('Upload a banner').setInputFiles({ name: 'banner.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAIAAAAt/+nTAAAACXBIWXMAAAABAAAAAQBPJcTWAAAAS0lEQVR4nO3PQQkAMAzAwPr3vFERexyDQARc5s75uuGCBrSgAS1oQAsa0IIGtKABLWhACxrQgga0oAEtaEALGtCCBrSgAS1oQAseW9N42OKgjBpSAAAAAElFTkSuQmCC', 'base64') });
    await expect(section.getByRole('img', { name: 'Your banner' })).toBeVisible();
    await expect(section.getByRole('button', { name: 'Change banner' })).toBeVisible();
    await audit(page, 'banner settings');

    // Every animated scene's preview hangs it: once, in the background.
    await page.getByRole('tab', { name: 'Scene' }).click();
    const animated = page.getByRole('list', { name: 'Scenes' }).getByRole('button', { name: /Animated/ });
    for (const i of [0, 1]) {
      await animated.nth(i).click();
      await expect(page.locator('[role="img"] svg image')).toHaveCount(1);
    }
    await page.getByTestId('preview-frame').screenshot({ path: testInfo.outputPath('banner.png') });
    await testInfo.attach('banner', { path: testInfo.outputPath('banner.png'), contentType: 'image/png' });

    // Taken down: gone from the scenes.
    await page.getByRole('tab', { name: 'Video settings' }).click();
    await section.getByRole('button', { name: 'Remove' }).click();
    await expect(section.getByRole('img', { name: 'Your banner' })).toBeHidden();
    await page.getByRole('tab', { name: 'Scene' }).click();
    await expect(page.locator('[role="img"] svg image')).toHaveCount(0);
  });

  test('video editor: Visuals & voice animates every scene from its words (AI pictures stay a choice)', async ({ page }) => {
    test.setTimeout(180_000);
    await freshFan(page, { club: 'arsenal', rival: 'tottenham-hotspur', language: 'en' });
    await page.goto('/studio/video/new');
    await page.getByLabel('Your idea').fill('Arsenal fans sing all the way home after the derby');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: '15s' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    // The wizard prices animated visuals as free.
    await expect(page.getByText('Scene visuals (animated)')).toBeVisible();
    await expect(page.getByText('Scene visuals (animated)').locator('..').getByText('Free')).toBeVisible();
    await page.getByRole('button', { name: /Write my script/ }).click();
    await expect(page).toHaveURL(/\/studio\/video\/[a-z0-9]+$/, { timeout: 60_000 });

    // Animated is the default; AI pictures (and their style) are a choice in Video settings.
    await page.getByRole('tab', { name: 'Video settings' }).click();
    await expect(page.getByLabel('Scene visuals')).toHaveValue('animated');
    await expect(page.getByLabel('Illustration style')).toHaveCount(0);
    await page.getByLabel('Scene visuals').selectOption('pictures');
    await expect(page.getByLabel('Illustration style')).toBeVisible();
    await page.getByLabel('Scene visuals').selectOption('animated');
    await expect(page.getByLabel('Illustration style')).toHaveCount(0);

    // Less text over the action: "Clean" keeps the captions and drops the ticker and labels.
    await expect(page.getByTestId('ticker')).toBeVisible();
    await page.getByLabel('Screen text').selectOption('clean');
    await expect(page.getByTestId('ticker')).toHaveCount(0);
    await page.getByLabel('Screen text').selectOption('full');
    await expect(page.getByTestId('ticker')).toBeVisible();

    // One click animates every scene still without a picture.
    const timeline = page.getByRole('list', { name: 'Scenes' });
    await expect(timeline.getByRole('button', { name: /^\d+ / })).toHaveCount(3);
    await expect(timeline.getByRole('button', { name: /Animated/ })).not.toHaveCount(3); // some are pictures still to make
    await page.getByRole('button', { name: /^Visuals & voice/ }).click();
    await expect(timeline.getByRole('button', { name: /Animated/ })).toHaveCount(3, { timeout: 90_000 });
  });

  test('video editor: an AI video clip of a scene, priced and confirmed, plays in the preview (development stand-in)', async ({ page }) => {
    test.setTimeout(180_000);
    await freshFan(page, { club: 'arsenal', rival: 'tottenham-hotspur', language: 'en' });
    await page.goto('/studio/video/new');
    await page.getByLabel('Your idea').fill('Our striker scores a screamer and the whole city dances');
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: '15s' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: /Write my script/ }).click();
    // The editor's address (not /new).
    await expect(page).toHaveURL(/\/studio\/video\/(?!new$)[a-z0-9]+$/, { timeout: 60_000 });
    const id = page.url().split('/').pop()!;
    // A 3.5 s first scene: a 4-second clip (a free fan's credits cover one).
    // The script is written in the background: wait for its scenes.
    const scenes = async () => ((await (await page.request.get(`/api/video/projects/${id}`)).json()).scenes ?? []) as { id: string }[];
    await expect.poll(async () => (await scenes()).length, { timeout: 60_000 }).toBe(3);
    const sceneId = (await scenes())[0]!.id;
    expect((await page.request.patch(`/api/video/projects/${id}/scenes/${sceneId}`, { data: { durationMs: 3500 }, headers: { 'X-Requested-With': 'sceneai' } })).ok()).toBe(true);
    await page.reload();
    const before = (await (await page.request.get('/api/me')).json()).credits as number;

    // The button opens a confirmation with the length, the price and the rules.
    await page.getByRole('button', { name: 'AI video clip', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Make an AI video clip of this scene?' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(/a 4-second clip that plays as the scene's footage/)).toBeVisible();
    await expect(dialog.getByText(/no real players or other real people/)).toBeVisible();
    await expect(dialog.getByText(/development stand-in/)).toBeVisible();
    await audit(page, 'AI video clip dialog');
    await dialog.getByRole('button', { name: 'Make the clip · 32 credits' }).click();

    // The clip is made, charged, and labelled in the timeline and the panel.
    const timeline = page.getByRole('list', { name: 'Scenes' });
    await expect(timeline.getByRole('button', { name: /AI clip/ })).toHaveCount(1, { timeout: 90_000 });
    expect((await (await page.request.get('/api/me')).json()).credits).toBe(before - 32);
    await expect(page.getByText(/This scene plays an AI video clip/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'New AI video clip' })).toBeVisible();
    await expect(page.getByLabel('Camera')).toHaveCount(0); // a clip plays as filmed

    // The preview plays the clip itself: it loads, and runs while the preview plays.
    const clip = page.getByTestId('clip-player');
    await expect(clip).toBeVisible();
    await expect.poll(() => clip.evaluate((v: HTMLVideoElement) => v.readyState), { timeout: 20_000 }).toBeGreaterThanOrEqual(2);
    await page.getByRole('button', { name: 'Play preview' }).click();
    await expect.poll(() => clip.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 10_000 }).toBeGreaterThan(0.5);
  });

  test('battle: vote once, second vote is refused by the server', async ({ page }) => {
    await signIn(page, 'selam@sceneai.local');
    await page.goto('/battles');
    await page.getByRole('link', { name: /Funniest North London Derby meme/ }).first().click();
    await expect(page.getByRole('heading', { name: 'Entries' })).toBeVisible();
    const slug = page.url().split('/').pop()!;
    const voteButtons = page.getByRole('button', { name: /^Vote for/ });
    // Re-runnable: vote if this fan hasn't yet, otherwise verify the existing vote is shown.
    if (await voteButtons.count()) {
      await voteButtons.first().click();
      await expect(page.getByText('Vote counted').first()).toBeVisible();
    }
    await expect(page.getByRole('button', { name: 'Your vote' })).toBeVisible();
    // Replaying a vote for a different entry straight at the API is rejected by the server.
    const entries = (await (await page.request.get(`/api/challenges/${slug}/entries`)).json()) as { id: string; isMine: boolean }[];
    const res = await page.request.post(`/api/challenges/${slug}/votes`, { headers: { 'X-Requested-With': 'sceneai' }, data: { entryId: entries[entries.length - 1]!.id } });
    expect(res.status()).toBe(409);
    expect((await res.json()).code).toBe('already_voted');
  });

  test('billing is honest when payments are not configured', async ({ page }) => {
    await signIn(page, 'hanna@sceneai.local');
    await page.goto('/billing');
    await page.getByRole('button', { name: 'Get Creator Pro' }).click();
    await expect(page.getByText('Payments aren’t switched on for this server yet')).toBeVisible();
    await expect(page.getByRole('button', { name: /Pay in Birr/ })).toBeDisabled();
  });

  test('report → moderator queue → dismiss restores', async ({ browser, playwright }) => {
    // Fresh target post each run so the test is repeatable.
    const api = await playwright.request.newContext({ baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000', extraHTTPHeaders: { 'X-Requested-With': 'sceneai' } });
    await api.post('/api/auth/login', { data: { email: 'nahom@sceneai.local', password: 'SceneAi-demo-2026' } });
    const marker = uniq('report-target-');
    const post = await (await api.post('/api/posts', { data: { body: `Spurs will win the league. ${marker}`, language: 'en' } })).json();
    await api.dispose();

    const fanCtx = await browser.newContext();
    const fan = await fanCtx.newPage();
    await signIn(fan, 'betty@sceneai.local');
    await fan.goto(`/p/${post.id}`);
    await fan.getByRole('button', { name: 'Post options' }).click();
    await fan.getByRole('menuitem', { name: 'Report' }).click();
    await fan.getByRole('radio', { name: 'Spam' }).click();
    await fan.getByRole('button', { name: 'Send report' }).click();
    await expect(fan.getByText('Thanks — report sent').first()).toBeVisible();

    const modCtx = await browser.newContext();
    const mod = await modCtx.newPage();
    const { username } = await freshFan(mod, { language: 'en' });
    // An admin puts them on the team; their own second step opens the tools.
    const boss = await (await browser.newContext()).newPage();
    await freshAdmin(boss);
    const { items } = (await (await boss.request.get(`/api/admin/users?q=${username}`)).json()) as { items: { id: string }[] };
    const made = await boss.request.patch(`/api/admin/users/${items[0]!.id}`, { headers: { 'X-Requested-With': 'sceneai' }, data: { role: 'MODERATOR' } });
    expect(made.status(), await made.text()).toBe(200);
    await boss.context().close();
    await openStaffTools(mod);
    await mod.goto('/admin');
    await mod.getByRole('tab', { name: 'Moderation' }).click();
    const card = mod.locator('div').filter({ hasText: marker }).filter({ has: mod.getByRole('button', { name: 'Dismiss' }) }).last();
    await expect(card).toBeVisible();
    await card.getByRole('button', { name: 'Dismiss' }).click();
    await expect(mod.getByText('Report resolved').first()).toBeVisible();
    await expect(mod.getByText(marker)).toHaveCount(0);
    await fanCtx.close();
    await modCtx.close();
  });

  test('public post link works signed out', async ({ page, request }) => {
    const feed = await request.get('/api/feed?tab=latest');
    const id = (await feed.json()).items[0].id as string;
    await page.goto(`/p/${id}`);
    await expect(page.getByRole('link', { name: 'Join free' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Comments/ })).toBeVisible();
  });
});

test.describe('email change', () => {
  test('change email in settings, confirm from the new inbox, then sign in with it', async ({ page }) => {
    const fan = await freshFan(page);
    const next = `${uniq('moved')}@example.test`;
    await page.goto('/settings#email');
    await page.getByLabel('New email').fill(next);
    await page.getByLabel('Current password', { exact: true }).first().fill('Derby-day-2026');
    await page.getByRole('button', { name: 'Change email' }).click();
    await expect(page.getByText(`Waiting for ${next} to confirm`)).toBeVisible();

    const link = await lastMailLink(next, '/email-change/confirm?token=');
    await page.goto(link.slice(link.indexOf('/email-change')));
    await expect(page.getByText('Your email is changed.')).toBeVisible();
    await page.getByRole('link', { name: 'Back to settings' }).click();
    await expect(page.getByText(`Signed in as ${next} (confirmed).`)).toBeVisible();

    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await signIn(page, next, 'Derby-day-2026');
    void fan;
  });

  test('the old address can cancel a change, which signs every device out', async ({ page }) => {
    const fan = await freshFan(page);
    const mark = await mailMark();
    const res = await page.request.post('/api/auth/email-change', { headers: { 'X-Requested-With': 'sceneai' }, data: { newEmail: `${uniq('nope')}@example.test`, password: 'Derby-day-2026' } });
    expect(res.status()).toBe(202);
    const link = await lastMailLink(fan.email, '/email-change/cancel?token=', mark);
    await page.goto(link.slice(link.indexOf('/email-change')));
    await expect(page.getByText('Cancelled. Your email stays the same.')).toBeVisible();
    await page.goto('/home');
    await expect(page).toHaveURL(/\/login/);
  });

  test('the old address takes back an account that was moved away, and chooses a new password', async ({ page, browser }) => {
    const fan = await freshFan(page, { language: 'en' });
    const mark = await mailMark();
    const theirs = `${uniq('thief')}@example.test`;
    const thief = await (await browser.newContext()).newPage();
    await signIn(thief, fan.email, 'Derby-day-2026');
    await thief.request.post('/api/auth/email-change', { headers: { 'X-Requested-With': 'sceneai' }, data: { newEmail: theirs, password: 'Derby-day-2026' } });
    const confirm = await lastMailLink(theirs, '/email-change/confirm?token=', mark);
    await thief.goto(confirm.slice(confirm.indexOf('/email-change')));
    await expect(thief.getByText('Your email is changed.')).toBeVisible();

    const changed = await mailMark();
    const undo = await lastMailLink(fan.email, '/email-change/cancel?token=', mark);
    await page.goto(undo.slice(undo.indexOf('/email-change')));
    await expect(page.getByText('Undone. Your account is back on this address.')).toBeVisible();
    await audit(page, 'email change undone');
    await thief.goto('/home');
    await expect(thief).toHaveURL(/\/login/);
    await thief.context().close();

    const reset = await lastMailLink(fan.email, '/reset-password?token=', changed);
    await page.goto(reset.slice(reset.indexOf('/reset-password')));
    await page.getByLabel(/new password/i).first().fill('A-new-password-9');
    await page.getByRole('button', { name: /password/i }).last().click();
    await expect(page).toHaveURL(/\/login/);
    await signIn(page, fan.email, 'A-new-password-9');
  });
});
