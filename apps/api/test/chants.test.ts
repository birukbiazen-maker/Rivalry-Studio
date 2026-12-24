import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { type Chant, chantMs, chantPlan, chantText, chantTrack, containsEthiopic, defaultVideoSettings, isChantScene, type Language, lookBrand, sceneCountFor, wavBytes } from '@sceneai/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { SPEECH_PROVIDER, type SpeechProvider } from '../src/modules/ai/types';
import { runRules } from '../src/modules/moderation/rules';
import { chantVoice, chantWordsToSay, CROWD_VOICES, spokenWord, stretch } from '../src/modules/render/chant-voice';
import { voiceSamples } from '../src/modules/render/dialogue';
import { MediaProcessor } from '../src/modules/render/media.processor';
import { chantTrackOf, prepareScenes, videoSoundCues } from '../src/modules/render/prepare';
import { RenderProcessor } from '../src/modules/render/render.processor';
import { layout, musicLevel, render, type RenderScene, voicePlacement } from '../src/modules/render/renderer';
import { chantFor, CHANTS_EACH } from '../src/modules/video/chants';
import { WorkerModule } from '../src/worker.module';
import { bootApp, clubId, fan, grant, shutdown } from './helpers';

let app: INestApplication;
let worker: INestApplicationContext;
let prisma: PrismaService;

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  worker = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await worker.close();
  await shutdown(app);
});

const RATE = 44100;
const EN: Chant = { lines: [{ by: 'leader', text: 'Who runs this city?' }, { by: 'crowd', text: 'We do! We do!' }], pace: 'steady', times: 1 };
type Fan = Awaited<ReturnType<typeof fan>>;
type SceneDto = { id: string; durationMs: number; narration: string; caption: string; lines: unknown; chant: Chant | null; speech: { loudness: string } | null; voiceAssetId: string | null; imageAssetId: string | null; ownVoice: boolean; voice: { durationMs: number } | null; simulation: { moment: string } | null };

async function video(a: Fan['a'], o: { language?: Language; format?: string; durationSec?: number } = {}) {
  const res = await a
    .post('/api/video/projects', { idea: 'The whole stand sings before kick-off', format: o.format ?? 'derby_roast', durationSec: o.durationSec ?? 15, language: o.language ?? 'en', humorStyle: 'savage_friendly', aspectRatio: '9:16', clubId: await clubId(prisma, 'saint-george'), rivalClubId: await clubId(prisma, 'ethiopian-coffee'), fixtureId: null })
    .set('Idempotency-Key', `chant-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  await worker.get(MediaProcessor).process(res.body.job.id, 1, 3);
  return res.body.project.id as string;
}
const scenesOf = async (a: Fan['a'], id: string) => (await a.get(`/api/video/projects/${id}`).expect(200)).body.scenes as SceneDto[];
const makeVoices = async (a: Fan['a'], id: string) => {
  const job = await a.post(`/api/video/projects/${id}/assets`).set('Idempotency-Key', `assets-${id}-${Math.random().toString(36).slice(2)}`).expect(201);
  await worker.get(MediaProcessor).process(job.body.id, 1, 3);
  return scenesOf(a, id);
};

/** A buzz with silent ends, as a voice service might return a word. */
function word(secs: number, hz: number, lead = 0.2, tail = 0.3) {
  const s = new Float32Array(Math.round((lead + secs + tail) * RATE));
  for (let i = 0; i < secs * RATE; i++) for (let h = 1; h < 6; h++) s[Math.round(lead * RATE) + i]! += (0.2 / h) * Math.sin((2 * Math.PI * hz * h * i) / RATE);
  return s;
}
const rms = (s: Float32Array, from: number, to: number) => {
  const part = s.subarray(Math.max(0, Math.round(from * RATE)), Math.round(to * RATE));
  return Math.sqrt(part.reduce((a, v) => a + v * v, 0) / Math.max(1, part.length));
};
/** The strongest pitch between 60 and 700 Hz, by autocorrelation. */
function pitchOf(s: Float32Array) {
  let best = 0;
  let top = -Infinity;
  for (let lag = Math.floor(RATE / 700); lag < RATE / 60; lag++) {
    let sum = 0;
    for (let i = 4000; i < 4000 + 4000; i++) sum += s[i]! * s[i + lag]!;
    if (sum > top * 1.02) [top, best] = [sum, lag];
  }
  return RATE / best;
}

describe('a crowd’s voice', () => {
  it('makes a word longer or shorter without changing its pitch', () => {
    const s = word(0.6, 150, 0, 0);
    for (const factor of [0.6, 0.9, 1.4, 1.75]) {
      const out = stretch(s, factor);
      expect(out.length).toBe(Math.round(s.length * factor));
      expect(Math.abs(pitchOf(out) - 150)).toBeLessThan(6);
      expect(rms(out, 0.1, 0.3) / rms(s, 0.1, 0.3)).toBeGreaterThan(0.8);
    }
  });

  it('asks for each word once per voice, without the writer’s punctuation', () => {
    expect(chantWordsToSay(chantPlan(EN))).toEqual({ leader: ['Who!', 'runs!', 'this!', 'city!'], crowd: ['We!', 'do!'] });
    expect([spokenWord('“Reds”?!'), spokenWord("Let's"), spokenWord('ነን።'), spokenWord('- go')]).toEqual(['Reds!', "Let's!", 'ነን!', 'go!']);
  });

  it('puts every word on its beat, quiet where the claps go, many voices from two', async () => {
    const plan = chantPlan(EN);
    const need = chantWordsToSay(plan);
    const said = (hz: number, words: string[]) => new Map(words.map((w, i) => [w, word(0.3 + 0.1 * i, hz)]));
    const { wav, durationMs, speech } = await chantVoice(plan, said(120, need.leader), [said(110, need.crowd), said(190, need.crowd)]);
    expect(durationMs).toBe(Math.round(plan.beats * plan.step * 1000));
    const s = await voiceSamples(wav);
    // Nothing over the count-in or the claps (a little echo after the last word aside).
    expect(rms(s, 0, 2 * plan.step - 0.05)).toBeLessThan(0.001);
    expect(rms(s, 10.6 * plan.step, 14 * plan.step)).toBeLessThan(0.02);
    for (const w of plan.lines.flatMap((l) => l.words)) {
      const at = w.at * plan.step;
      expect(rms(s, at + 0.06, at + 0.26), w.text).toBeGreaterThan(0.05);
    }
    // A crowd is louder than its leader, and never clipped.
    expect(rms(s, 6 * plan.step, 10 * plan.step)).toBeGreaterThan(rms(s, 2 * plan.step, 6 * plan.step));
    expect(s.reduce((a, v) => Math.max(a, Math.abs(v)), 0)).toBeLessThan(0.95);
    expect(speech.loudness.length).toBeGreaterThan(0);
    expect(speech.spans).toEqual([]);
  });

  it('says so when a word comes back silent, instead of a gap in the chant', async () => {
    const plan = chantPlan(EN);
    const need = chantWordsToSay(plan);
    const silent = (words: string[]) => new Map(words.map((w) => [w, new Float32Array(RATE / 2)]));
    await expect(chantVoice(plan, silent(need.leader), [silent(need.crowd)])).rejects.toThrow(/silent/);
  });
});

describe('chants in a video', () => {
  it('adds a ready-made chant, free, other words each time, only where there is a crowd', async () => {
    const f = await fan(app, prisma);
    const id = await video(f.a);
    const before = (await f.a.get('/api/billing/wallet')).body;
    const [first] = await scenesOf(f.a, id);
    const add = (moment: string) => f.a.post(`/api/video/projects/${id}/moments`, { moment, afterSceneId: first!.id, chant: true });
    const one = ((await add('terrace_drums').expect(201)).body.scenes as SceneDto[])[1]!;
    expect(one).toMatchObject({ simulation: { moment: 'terrace_drums' }, lines: null, chant: { lines: [{ by: 'leader' }, { by: 'crowd' }] }, imageAssetId: expect.any(String) });
    expect(one.narration).toBe(chantText(one.chant!));
    expect(one.durationMs).toBe(chantMs(one.chant!));
    const two = ((await add('street_party').expect(201)).body.scenes as SceneDto[])[1]!;
    expect(two.narration).not.toBe(one.narration);
    await add('pundit_desk').expect(400);
    await add('screamer').expect(400);
    expect((await f.a.get('/api/billing/wallet')).body).toEqual(before);
  });

  it('is edited like any words: moderated, the scene as long as it takes, a changed one voiced again, and it turns back into a narrator', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 50);
    const id = await video(f.a);
    const scene = (await scenesOf(f.a, id))[0]!;
    const url = `/api/video/projects/${id}/scenes/${scene.id}`;
    const patch = async (body: object) => ((await f.a.patch(url, body).expect(200)).body.scenes as SceneDto[])[0]!;

    let s = await patch({ chant: EN });
    expect(s).toMatchObject({ chant: EN, lines: null, narration: 'Who runs this city? We do! We do!', durationMs: Math.max(scene.durationMs, chantMs(EN)) });
    expect(chantMs(EN)).toBeGreaterThan(scene.durationMs);
    s = (await makeVoices(f.a, id))[0]!;
    expect(s.voice!.durationMs).toBe(chantMs(EN) - 1600);
    expect(s.speech!.loudness).toMatch(/[5-9]/);

    // Nothing that is heard changed: the voice stays.
    s = await patch({ caption: 'LOUDER' });
    expect(s.voiceAssetId).not.toBeNull();
    // Faster, or once more: other voices, another length.
    const fast = { ...EN, pace: 'fast' as const };
    s = await patch({ chant: fast });
    expect(s).toMatchObject({ voiceAssetId: null, durationMs: chantMs(fast) });
    s = await patch({ chant: { ...fast, times: 2 }, durationMs: 9000 });
    expect(s.durationMs).toBe(9000); // the creator's own choice

    expect((await f.a.patch(url, { chant: { ...EN, times: 3 } })).status).toBe(400); // more than a scene holds
    expect((await f.a.patch(url, { chant: EN, lines: [{ speaker: 'hero', text: 'Hi' }] })).status).toBe(400);
    expect((await f.a.patch(url, { chant: { ...EN, lines: [{ by: 'crowd', text: 'Kill the referee' }] } })).status).toBeGreaterThanOrEqual(400);

    // A conversation replaces a chant, a chant a conversation, a written narration either.
    s = await patch({ lines: [{ speaker: 'hero', text: 'We are talking now.' }] });
    expect(s).toMatchObject({ chant: null, narration: 'We are talking now.' });
    s = await patch({ chant: EN });
    expect(s).toMatchObject({ lines: null, chant: EN });
    s = await patch({ narration: 'Only one voice now.' });
    expect(s).toMatchObject({ lines: null, chant: null, narration: 'Only one voice now.' });
    await patch({ chant: EN });
    s = await patch({ chant: null });
    expect(s).toMatchObject({ chant: null, narration: 'Who runs this city? We do! We do!' });
  });

  it('is copied with its scene, and redrawn in the stand', async () => {
    const f = await fan(app, prisma);
    const id = await video(f.a);
    const [scene] = await scenesOf(f.a, id);
    const url = `/api/video/projects/${id}/scenes/${scene!.id}`;
    await f.a.patch(url, { chant: EN }).expect(200);
    const copy = (await f.a.post(`${url}/duplicate`).expect(201)).body.scenes as SceneDto[];
    expect(copy[1]!.chant).toEqual(EN);
    const drawn = (await f.a.post(`${url}/animate`, {}).expect(201)).body.scenes as SceneDto[];
    expect(isChantScene(drawn[0]!.simulation!.moment)).toBe(true);
    // Moved by the creator to a place without a crowd, it is still heard.
    const moved = (await f.a.post(`${url}/animate`, { moment: 'screamer', beat: 1 }).expect(201)).body.scenes as SceneDto[];
    expect(moved[0]).toMatchObject({ simulation: { moment: 'screamer' }, chant: EN });
  });

  it('says the leader’s words in the video’s voice and the crowd’s in the language’s own two', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 50);
    const id = await video(f.a, { language: 'am' });
    const scene = (await scenesOf(f.a, id))[0]!;
    const chant: Chant = { lines: [{ by: 'leader', text: 'ማነው የበላይ?' }, { by: 'crowd', text: 'እኛ ነን! እኛ ነን!' }], pace: 'fast', times: 2 };
    await f.a.patch(`/api/video/projects/${id}/scenes/${scene.id}`, { chant }).expect(200);
    const said: string[] = [];
    const speech = worker.get<SpeechProvider>(SPEECH_PROVIDER);
    const real = speech.synthesize.bind(speech);
    vi.spyOn(speech, 'synthesize').mockImplementation((req) => {
      said.push(`${req.voiceId}: ${req.text}`);
      return real(req);
    });
    const after = (await makeVoices(f.a, id))[0]!;
    expect(said.filter((s) => /ማነው|የበላይ|እኛ!|ነን!/.test(s)).sort()).toEqual(['commentator_am: ማነው!', 'commentator_am: የበላይ!', ...CROWD_VOICES.am.flatMap((v) => [`${v}: እኛ!`, `${v}: ነን!`])].sort());
    expect(after.voice!.durationMs).toBe(chantMs(chant) - 1600);
  });

  it('writes a chant video in every length and both languages: whole chants, no scene squeezed, never the same one twice', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 100);
    const pro = await prisma.plan.findUniqueOrThrow({ where: { code: 'creator_pro' } });
    await prisma.subscription.updateMany({ where: { userId: f.id }, data: { planId: pro.id } });
    for (const [durationSec, language, chants] of [[15, 'en', 1], [15, 'am', 1], [15, 'en', 1], [15, 'am', 1], [30, 'am', 1], [45, 'en', 2], [60, 'am', 2]] as const) {
      const scenes = await scenesOf(f.a, await video(f.a, { language, format: 'fan_chant', durationSec }));
      const what = `${durationSec} s ${language}: ${scenes.map((s) => `${s.durationMs}${s.chant ? ' chant' : ''}`).join(', ')}`;
      expect(scenes, what).toHaveLength(sceneCountFor(durationSec, 'fan_chant'));
      expect(scenes.at(-1)!.chant, what).not.toBeNull();
      const sung = scenes.filter((s) => s.chant);
      expect(sung, what).toHaveLength(chants);
      expect(scenes.filter((s) => s.lines), what).toHaveLength(0);
      expect(new Set(scenes.map((s) => s.narration)).size, what).toBe(scenes.length);
      for (const s of sung) {
        expect(isChantScene(s.simulation!.moment), what).toBe(true);
        expect(s.narration).toBe(chantText(s.chant!));
        expect(containsEthiopic(s.narration)).toBe(language === 'am');
        // Its scene holds the drum, the words and the claps at their own speed.
        expect(s.durationMs, what).toBeGreaterThanOrEqual(chantMs(s.chant!));
      }
      expect(scenes.some((s) => s.simulation && !s.chant), what).toBe(true); // the action is still there
      expect(Math.min(...scenes.map((s) => s.durationMs)), what).toBeGreaterThan(2400);
      const total = scenes.reduce((a, s) => a + s.durationMs, 0) - (scenes.length - 1) * 400;
      expect(Math.abs(total - durationSec * 1000), what).toBeLessThan(1500);
    }
  });

  it('keeps the creator’s own recording of a chant', async () => {
    const f = await fan(app, prisma);
    const id = await video(f.a);
    const scene = (await scenesOf(f.a, id))[0]!;
    const url = `/api/video/projects/${id}/scenes/${scene.id}`;
    await f.a.patch(url, { chant: EN }).expect(200);
    const wav = Buffer.from(wavBytes(word(3, 160), RATE));
    const up = await f.a.raw.post(`${url}/voice`).set('X-Requested-With', 'sceneai').attach('file', wav, { filename: 'me.wav', contentType: 'audio/wav' }).field('ownVoice', 'true');
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    const mine = (await f.a.patch(url, { chant: { ...EN, pace: 'fast' } }).expect(200)).body.scenes[0] as SceneDto;
    expect(mine).toMatchObject({ ownVoice: true, voiceAssetId: expect.any(String) });
  });
});

describe('chants in the render', () => {
  const scene = (o: Partial<RenderScene> = {}): RenderScene => ({ imagePath: 'x.png', voicePath: null, voiceDurationMs: null, durationMs: 9200, motion: 'still', transition: 'fade', caption: '', chant: { chant: EN, own: false, speech: null, words: true }, ...o });
  const sim = { moment: 'terrace_drums' as const, beat: 0 as const, camera: 'match' as const };

  it('draws and drums a chant exactly when its voices play, also sped up to fit a short scene', () => {
    const plan = chantPlan(EN);
    const voiceDurationMs = Math.round(plan.beats * plan.step * 1000);
    for (const [i, length] of [[0, 9200], [1, 9200], [1, 6500]] as const) {
      const scenes = [scene({ voicePath: 'v.wav', voiceDurationMs, durationMs: length }), scene({ voicePath: 'v.wav', voiceDurationMs, durationMs: length })];
      const { entries } = layout(scenes);
      const play = voicePlacement(entries, i, voiceDurationMs);
      expect(play.tempo > 1).toBe(length === 6500);
      const track = chantTrackOf(scenes, i)!;
      const word = plan.lines[1]!.words[0]!;
      const heard = (play.startMs + (word.at * plan.step * 1000) / play.tempo) / 1000;
      expect(track.lines[1]!.words[0]!.from + entries[i]!.startMs / 1000).toBeCloseTo(heard, 2);
      // A drum beat falls on the word, on the video's own clock.
      const { cues } = videoSoundCues(scenes, [sim, sim], false);
      expect(cues.some((c) => c.kind === 'drum' && c.beat && Math.abs(c.t - heard) < 0.01)).toBe(true);
    }
    expect(chantTrackOf([scene({ chant: null })], 0)).toBeNull();
  });

  it('is heard once in the stand, and also over a picture or on the pitch', () => {
    const drums = (sims: Parameters<typeof videoSoundCues>[1]) => videoSoundCues([scene()], sims, false).cues.filter((c) => c.kind === 'drum').length;
    expect(drums([sim])).toBe(15);
    expect(drums([null])).toBe(15);
    expect(drums([{ moment: 'screamer', beat: 1, camera: 'match' }])).toBe(15);
  });

  it('stops the music for a chant, and only then', () => {
    expect(musicLevel([scene({ chant: null }), scene({ chant: null })], 0.3)).toBe('0.30');
    const clip = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    const level = (scenes: RenderScene[], t: number) => new Function('t', 'clip', `return ${/^'(.*)':eval=frame$/.exec(musicLevel(scenes, 0.5))![1]!}`)(t, clip) as number;
    const scenes = [scene({ chant: null, durationMs: 4000 }), scene(), scene({ chant: null, durationMs: 4000 })]; // the chant: 3.6 to 12.8 s
    expect([1, 3.5, 4.1, 8, 12.3, 12.9, 15].map((t) => +level(scenes, t).toFixed(2))).toEqual([0.5, 0.5, 0, 0, 0, 0.5, 0.5]);
    expect(level([scene(), scene({ chant: null })], 0)).toBe(0); // from the very start
  });

  it('mixes the drum, the voices and the claps into the film, the drum as loud under the shouting', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'chant-'));
    try {
      const plan = chantPlan(EN);
      const need = chantWordsToSay(plan);
      const said = (hz: number, words: string[]) => new Map(words.map((w) => [w, word(0.4, hz)]));
      const { wav, durationMs } = await chantVoice(plan, said(300, need.leader), [said(320, need.crowd), said(400, need.crowd)]);
      const voicePath = path.join(dir, 'v.wav');
      await (await import('node:fs/promises')).writeFile(voicePath, wav);
      const png = path.join(dir, 'p.png');
      const sharp = (await import('sharp')).default;
      await sharp({ create: { width: 180, height: 320, channels: 3, background: '#224466' } }).png().toFile(png);
      const settings = { ...defaultVideoSettings('en'), look: 'classic' as const, captionsEnabled: false };
      const brand = lookBrand({ primaryColor: '#F4C300', secondaryColor: '#000000', shortName: 'SGE' }, { primaryColor: '#7A3B12', secondaryColor: '#FFFFFF', shortName: 'COF' }, 'en');
      const scenes = [scene({ imagePath: png, voicePath, voiceDurationMs: durationMs })];
      const { soundTrack, beatTrack } = await prepareScenes({ scenes, sims: [sim], matchday: false, brand, width: 180, height: 320, dir, seed: 's', soundEffects: true });
      expect(soundTrack).not.toBeNull();
      expect(beatTrack).not.toBeNull();
      const outPath = path.join(dir, 'out.mp4');
      await (await render({ scenes, settings, width: 180, height: 320, musicPath: null, soundTrack, beatTrack, workDir: dir, outPath, watermark: false }, () => undefined)).done;
      const all = await voiceSamples(await readFile(outPath));
      // The drum alone: what is under 110 Hz (the voices here start at 300).
      const low = new Float32Array(all.length);
      const a = 1 - Math.exp((-2 * Math.PI * 70) / RATE);
      let y = 0;
      let z = 0;
      for (let i = 0; i < all.length; i++) {
        y += a * (all[i]! - y);
        z += a * (y - z);
        low[i] = z;
      }
      const track = chantTrack({ chant: EN, fromMs: 150 });
      const drum = track.beats.map((t) => rms(low, t, t + 0.12));
      const quiet = track.beats.map((t) => rms(low, t + 0.36, t + 0.48));
      drum.forEach((d, i) => expect(d, `beat ${i}`).toBeGreaterThan(3 * quiet[i]!));
      const shouted = drum[6]!; // the crowd shouts on it
      const alone = drum[0]!;
      expect(shouted / alone).toBeGreaterThan(0.75);
      // The words are in the film, and it doesn't clip.
      const word0 = track.lines[1]!.words[0]!;
      expect(rms(all, word0.from + 0.1, word0.from + 0.3)).toBeGreaterThan(1.3 * rms(all, track.beats[1]! + 0.1, track.beats[1]! + 0.3));
      expect(all.reduce((m, v) => Math.max(m, Math.abs(v)), 0)).toBeLessThanOrEqual(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('renders a video with a chant, end to end', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 60);
    const id = await video(f.a, { format: 'fan_chant' });
    const [a, , c] = await scenesOf(f.a, id);
    await f.a.delete(`/api/video/projects/${id}/scenes/${a!.id}`).expect(200);
    const r = await f.a.post(`/api/video/projects/${id}/render`).set('Idempotency-Key', `render-chant-${id}`).expect(201);
    await worker.get(RenderProcessor).process(r.body.id, 1, 2);
    expect((await f.a.get(`/api/jobs/${r.body.id}`)).body).toMatchObject({ status: 'SUCCEEDED', output: { id: expect.any(String) } });
    expect((await scenesOf(f.a, id)).at(-1)).toMatchObject({ id: c!.id, chant: { lines: [{ by: 'leader' }, { by: 'crowd' }] }, speech: { loudness: expect.stringMatching(/[5-9]/) } });
  });
});

describe('ready-made chants', () => {
  const clubs = { club: 'Saint George', rival: 'Ethiopian Coffee' };
  it('fit a scene and the rules, name clubs properly, call and answer, in both languages', () => {
    for (const language of ['en', 'am'] as const)
      for (const names of [clubs, { club: 'Wolkite City Football', rival: null }, { club: null, rival: null }])
        for (let i = 0; i < CHANTS_EACH; i++) {
          const c = chantFor(language, names, i);
          expect(c.chant.lines.map((l) => l.by)).toEqual(['leader', 'crowd']);
          expect(chantMs(c.chant)).toBeLessThanOrEqual(12000);
          for (const text of [c.caption, ...c.chant.lines.map((l) => l.text)]) {
            expect(text).not.toMatch(/[{}]|undefined|null/);
            expect(language === 'am' ? containsEthiopic(text) : true).toBe(true);
            expect(runRules(text)).toEqual([]);
          }
        }
    for (const language of ['en', 'am'] as const) expect(new Set(Array.from({ length: CHANTS_EACH }, (_, i) => chantText(chantFor(language, clubs, i).chant))).size).toBe(CHANTS_EACH);
  });

  it('picks one that fits a short video', () => {
    for (const language of ['en', 'am'] as const) for (let i = 0; i < CHANTS_EACH; i++) expect(chantMs(chantFor(language, clubs, i, 9300).chant)).toBeLessThanOrEqual(9300);
  });
});
