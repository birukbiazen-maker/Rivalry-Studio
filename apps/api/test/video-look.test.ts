import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { defaultVideoSettings, lookBrand, stickerBox, videoSettingsSchema } from '@sceneai/shared';
import { VAR_MS, buildBackground, buildMatchdayAss, buildSticker } from '../src/modules/render/look';
import { buildFfmpegArgs, captionCues, layout, voicePlacement } from '../src/modules/render/renderer';

const club = (shortName: string, primaryColor: string, secondaryColor: string) => ({ shortName, primaryColor, secondaryColor });
const SGE = club('SGE', '#F2B705', '#B3121B');
const BUN = club('BUN', '#6B3E26', '#F2C14E');
const ARS = club('ARS', '#EF0107', '#F6F3EC');
const MUN = club('MUN', '#DA291C', '#FBE122');

describe('matchday look: colours adapt to any club', () => {
  it('uses the club and rival colours as the two sides', () => {
    expect(lookBrand(SGE, BUN, 'en')).toMatchObject({ home: '#F2B705', away: '#6B3E26', homeLabel: 'SGE', awayLabel: 'BUN' });
  });

  it('keeps two similar colours apart, and never uses a lime-like colour (the slash’s)', () => {
    const b = lookBrand(ARS, MUN, 'en'); // two reds; United's yellow is too close to lime
    expect(b.home).toBe('#EF0107');
    expect(b.away).toBe('#F6F3EC');
  });

  it('works with only a club, or with none (brand green and ink)', () => {
    expect(lookBrand(SGE, null, 'en')).toMatchObject({ home: '#F2B705', away: '#B3121B', awayLabel: null });
    expect(lookBrand(null, null, 'am')).toMatchObject({ home: '#0E5C3A', away: '#14161A', homeLabel: null, language: 'am' });
  });

  it('is the default, including for videos saved before looks existed', () => {
    expect(defaultVideoSettings('en').look).toBe('matchday');
    const { look, ...old } = defaultVideoSettings('am');
    expect(look).toBe('matchday');
    expect(videoSettingsSchema.parse(old).look).toBe('matchday');
    expect(videoSettingsSchema.parse({ ...old, look: 'classic' }).look).toBe('classic');
  });
});

describe('matchday look: the script', () => {
  const scenes = (n: number) => Array.from({ length: n }, (_, i) => ({ durationMs: 3000, transition: 'fade', caption: `Line ${i + 1} punch` }));
  const script = (n: number, lang: 'en' | 'am' = 'en', brand = lookBrand(SGE, BUN, lang)) => {
    const sc = scenes(n);
    return { text: buildMatchdayAss(captionCues(sc), defaultVideoSettings(lang), 1080, 1920, true, brand, layout(sc)), sc };
  };

  it('keeps the words of a shootout’s kick back until the ball is there, all of them for most of what is left', () => {
    const kicks = [0, 1, 2].map(() => ({ durationMs: 2400, transition: 'cut', caption: 'Stood still. Caught it. Ice cold.', wordsFromMs: 1220 }));
    const sc = [...kicks, { durationMs: 3400, transition: 'cut', caption: 'Settled.', wordsFromMs: 0 }];
    const { entries, totalMs } = layout(sc);
    const cues = captionCues(sc);
    cues.slice(0, 3).forEach((c, i) => expect(c.startMs).toBe(entries[i]!.startMs + 1220));
    expect(cues[3]!.startMs).toBeLessThan(entries[3]!.startMs + 100);
    const text = buildMatchdayAss(cues, { ...defaultVideoSettings('en'), screenText: 'clean' }, 1080, 1920, false, lookBrand(SGE, BUN, 'en'), layout(sc));
    const lastWord = [...text.split('\n').find((l) => l.includes('STOOD'))!.matchAll(/\\t\((\d+),\d+,\\alpha&H00&\)/g)].at(-1)![1];
    expect(Number(lastWord)).toBeLessThan((cues[0]!.endMs - cues[0]!.startMs) * 0.35);

    // The call: as the ball lands, over the next run-up, done before the next one starts.
    const place = (i: number, ms: number) => voicePlacement(entries, i, ms, { from: sc[i]!.wordsFromMs, next: sc[i + 1]?.wordsFromMs ?? 0 });
    expect(place(0, 1500)).toMatchObject({ inSceneMs: 1220, tempo: 1 });
    expect(place(0, 1500).startMs + place(0, 1500).maxMs).toBeLessThan(place(1, 1500).startMs);
    // Before the end, which has its own words from the start: sooner, but heard in full.
    const before = place(2, 1500);
    expect(before.inSceneMs).toBeLessThan(1220);
    expect(before).toMatchObject({ tempo: 1 });
    expect(before.startMs + 1500).toBeLessThanOrEqual(entries[3]!.startMs);
    expect(place(3, 2500).startMs + place(3, 2500).maxMs).toBeLessThan(totalMs);
  });

  it('in "clean" screen text keeps only the captions, the progress bars and the watermark', () => {
    const sc = Array.from({ length: 4 }, (_, i) => ({ imagePath: '', voicePath: null, voiceDurationMs: null, durationMs: 3000, motion: 'still', transition: i ? 'cut' : 'fade', caption: `Line ${i + 1}` }));
    const make = (screenText: 'full' | 'clean') => buildMatchdayAss(captionCues(sc), { ...defaultVideoSettings('en'), screenText }, 1080, 1920, true, lookBrand(SGE, BUN, 'en'), layout(sc));
    const full = make('full');
    const clean = make('clean');
    for (const style of ['Ticker', 'Label', 'LabelDark', 'Stamp', 'Tag']) {
      expect(full, style).toMatch(new RegExp(`^Dialogue: [^\\n]*,${style},`, 'm'));
      expect(clean, style).not.toMatch(new RegExp(`^Dialogue: [^\\n]*,${style},`, 'm'));
    }
    expect(clean.match(/^Dialogue: [^\n]*,Slam,/gm)).toHaveLength(4); // every caption
    expect(clean).toMatch(/,Watermark,/);
    expect(clean.match(/\\clip\(\d+,\d+,\d+,\d+\)\\t\(0,/g)).toHaveLength(4); // the progress bars
    // Without the VAR stamp, the last caption isn't held back for it.
    const lastCaption = (t: string) => t.split('\n').filter((l) => /,Slam,/.test(l)).at(-1)!.split(',')[1];
    expect(lastCaption(clean) < lastCaption(full)).toBe(true);
  });

  it('sweeps a slash across each scene change and fills one progress bar per scene', () => {
    const { text } = script(4);
    expect(text.match(/,Shape,.*\\move\(/g)).toHaveLength(3);
    expect(text.match(/\\clip\(\d+,\d+,\d+,\d+\)\\t\(0,/g)).toHaveLength(4);
  });

  it('flashes "VAR check" before the punchline and lands the last caption after it', () => {
    const { text, sc } = script(4);
    const varLine = text.split('\n').find((l) => l.includes(',Stamp,'))!;
    expect(varLine).toContain('VAR CHECK');
    const lastCue = captionCues(sc).at(-1)!;
    const lastCaption = text.split('\n').filter((l) => l.includes(',Slam,')).at(-1)!;
    const start = lastCaption.split(',')[1]!;
    const [h, m, sec] = start.split(':');
    const ms = (Number(h) * 3600 + Number(m) * 60 + Number(sec)) * 1000;
    expect(Math.abs(ms - (lastCue.startMs + VAR_MS))).toBeLessThanOrEqual(10);
    // Two-scene videos skip it.
    expect(script(2).text).not.toContain(',Stamp,');
  });

  it('runs the ticker on one line with the clubs, ends on "Tag a rival", shows the label and watermark', () => {
    const { text } = script(3);
    const ticker = text.split('\n').find((l) => l.includes(',Ticker,'))!;
    expect(ticker).toContain('\\q2');
    expect(ticker).toContain('SGE VS BUN');
    expect(text).toMatch(/,Tag,.*TAG A RIVAL/);
    expect(text).toContain('LIVE BANTER');
    expect(text).toContain('MADE WITH SceneAi');
    // No club: no club names anywhere, the brand instead.
    const plain = script(3, 'en', lookBrand(null, null, 'en')).text;
    expect(plain).not.toMatch(/SGE|BUN/);
  });

  it('speaks Amharic in an Amharic video', () => {
    const { text } = script(3, 'am');
    expect(text).toContain('ቀጥታ ቀልድ');
    expect(text).toContain('VAR እያጣራ ነው…');
    expect(text).toContain('ተቀናቃኝዎን ይጥቀሱ');
    expect(text).toContain('SGE ከ BUN');
  });
});

describe('matchday look: the sticker and its stage', () => {
  const pixels = async (file: string) => {
    const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return (x: number, y: number) => {
      const i = (Math.round(y) * info.width + Math.round(x)) * 4;
      return { hex: '#' + [data[i]!, data[i + 1]!, data[i + 2]!].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase(), alpha: data[i + 3]! };
    };
  };

  it('paints the two club colours and the slash behind every scene', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'look-'));
    const brand = lookBrand(SGE, BUN, 'en');
    await buildBackground(brand, 1080, 1920, path.join(dir, 'bg.png'));
    const at = await pixels(path.join(dir, 'bg.png'));
    expect(at(20, 1900).hex).toBe(brand.home); // bottom-left: club side
    expect(at(1060, 20).hex).toBe(brand.away); // top-right: rival side
  });

  it('puts a picture on a card the renderer moves', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'look-'));
    const pic = path.join(dir, 'pic.png');
    await sharp({ create: { width: 800, height: 800, channels: 3, background: '#E6007E' } }).png().toFile(pic);
    const card = await buildSticker(pic, path.join(dir, 'card.png'), 1080, 1920);
    const at = await pixels(path.join(dir, 'card.png'));
    expect(at(card.holeX + card.innerW / 2, card.holeY + card.innerH / 2)).toEqual({ hex: '#E6007E', alpha: 255 });
    expect(at(2, 2).alpha).toBe(0); // outside the card: transparent, the club colours show through
    const box = stickerBox(1080, 1920);
    expect([card.cx, card.cy]).toEqual([box.x + box.w / 2, box.y + box.h / 2]);
  });

  it('leaves a clear hole for an animation: no shadow or card over it', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'look-'));
    const card = await buildSticker(null, path.join(dir, 'card.png'), 1080, 1920);
    const at = await pixels(path.join(dir, 'card.png'));
    // The whole hole is see-through (a shadow under it once dimmed every animation).
    for (const [fx, fy] of [[0.1, 0.1], [0.5, 0.5], [0.9, 0.9], [0.95, 0.5]]) expect(at(card.holeX + card.innerW * fx!, card.holeY + card.innerH * fy!).alpha).toBe(0);
    expect(at(card.holeX - 8, card.holeY + card.innerH / 2)).toMatchObject({ hex: '#FFFFFF', alpha: 255 }); // the white border
    expect(card.innerW % 2 + (card.innerH % 2)).toBe(0); // even, as video needs
  });

  it('reads each picture once and repeats it at 30 fps (no per-frame decoding, no dropped frames)', () => {
    const scene = (i: number) => ({ kind: 'sticker' as const, imagePath: `/x/card${i}.png`, background: '/x/bg.png', stickerCentre: { x: 540, y: 700 }, voicePath: null, voiceDurationMs: null, durationMs: 3000, motion: 'zoom_in', transition: 'fade', caption: 'Hi' });
    const plan = { scenes: [scene(0), { ...scene(1), stickerClip: { path: '/x/sim1.mp4', x: 40, y: 40, cardW: 1100, cardH: 900 } }], settings: { ...defaultVideoSettings('en'), voiceEnabled: false }, width: 1080, height: 1920, musicPath: null, workDir: '/x', outPath: '/x/out.mp4', watermark: false };
    const { args } = buildFfmpegArgs(plan, '/x/c.ass');
    expect(args).not.toContain('-loop');
    const inputs = args.flatMap((a, i) => (a === '-i' ? [[args[i - 2], args[i - 1], args[i + 1]]] : []));
    expect(inputs.filter((x) => x[2] === '/x/bg.png')).toHaveLength(1); // one shared background
    for (const png of inputs.filter((x) => x[2]!.endsWith('.png'))) expect(png.slice(0, 2)).toEqual(['-framerate', '30']);
    const graph = args[args.indexOf('-filter_complex') + 1]!;
    expect(graph).toContain('loop=loop=');
    expect(graph.match(/rotate=/g)).toHaveLength(2); // once for the picture card, per frame only for the animated one
  });
});
