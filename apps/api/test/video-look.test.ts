import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { defaultVideoSettings, lookBrand, stickerBox, videoSettingsSchema } from '@rivalry/shared';
import { VAR_MS, buildMatchdayAss, buildPlate } from '../src/modules/render/look';
import { captionCues, layout } from '../src/modules/render/renderer';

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
    expect(text).toContain('MADE WITH CHEWIE AI');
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

describe('matchday look: the poster', () => {
  it('puts the picture on a tilted sticker over the two club colours', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'look-'));
    const pic = path.join(dir, 'pic.png');
    await sharp({ create: { width: 800, height: 800, channels: 3, background: '#E6007E' } }).png().toFile(pic);
    const out = path.join(dir, 'plate.png');
    const brand = lookBrand(SGE, BUN, 'en');
    await buildPlate(pic, out, brand, 1080, 1920, 0);
    const meta = await sharp(out).metadata();
    expect([meta.width, meta.height]).toEqual([1080, 1920]);
    const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => {
      const i = (Math.round(y) * info.width + Math.round(x)) * info.channels;
      return '#' + [data[i]!, data[i + 1]!, data[i + 2]!].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
    };
    const box = stickerBox(1080, 1920);
    expect(at(box.x + box.w / 2, box.y + box.h / 2)).toBe('#E6007E'); // the picture
    expect(at(20, 1900)).toBe(brand.home); // bottom-left: club side
    expect(at(1060, 20)).toBe(brand.away); // top-right: rival side
  });
});
