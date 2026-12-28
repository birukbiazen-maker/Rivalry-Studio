import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  COMMENTARY_STYLES, defaultVideoSettings, FORMAT_KEYS, languageProblem, type MashupDto, mashupCaptionSize, type Moment, type MomentCategory, MY_VOICE, type OwnFormatDto, planMashup, readyFormat, recipeOf, type TimelineClip, VIDEO_LANGUAGES, type VideoLanguage, videoSettingsSchema,
} from '@sceneai/shared';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { paths } from '../src/config/env';
import { SPEECH_PROVIDER, type SpeechProvider, TEXT_PROVIDER, type TextProvider } from '../src/modules/ai/types';
import { AzureSpeechProvider } from '../src/modules/ai/speech/azure.provider';
import { MediaService } from '../src/modules/media/media.service';
import { runRules } from '../src/modules/moderation/rules';
import { buildAss } from '../src/modules/render/ass';
import { MediaProcessor } from '../src/modules/render/media.processor';
import { RenderProcessor } from '../src/modules/render/render.processor';
import { WorkerModule } from '../src/worker.module';
import { matchFootage } from './footage';
import { agent, type Agent, bootApp, fan, grant, shutdown } from './helpers';
import { streams } from './mashup-measure';

let app: INestApplication;
let worker: INestApplicationContext;
let prisma: PrismaService;
let dir: string;

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  worker = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
  dir = mkdtempSync(path.join(os.tmpdir(), 'sceneai-languages-test-'));
}, 60_000);
afterAll(async () => {
  rmSync(dir, { recursive: true, force: true });
  await worker.close();
  await shutdown(app);
});
afterEach(() => vi.restoreAllMocks());

const work = (jobId: string, attempt = 2) => worker.get(MediaProcessor).process(jobId, attempt, 2);
const read = async (a: Agent, id: string) => (await a.get(`/api/mashups/${id}`).expect(200)).body as MashupDto;
const credits = async (a: Agent) => (await a.get('/api/me')).body.credits as number;
const OTHERS = VIDEO_LANGUAGES.filter((l) => l !== 'en');
const EVENTS: MomentCategory[] = ['goal', 'miss', 'mistake', 'coach_reaction', 'fan_reaction', 'celebration', 'referee', 'penalty'];
const signals = { loudness: 0.6, motion: 0.5, pitch: 0.5, burst: 0.3, cuts: 0, focus: { x: 0.4, y: 0.5 } };
const words = (clips: { caption: string; say: string }[]) => clips.flatMap((c) => [c.caption, c.say]).filter(Boolean).join('\n');
const cut = (clips: TimelineClip[]) => clips.map(({ caption: _c, say: _s, ...c }) => c);

/** A mashup whose videos have been watched already, planned by the rules unless `clips` is false. */
async function mashup(o: { language?: VideoLanguage; clips?: boolean; caption?: string } = {}) {
  const f = await fan(app, prisma);
  await grant(prisma, f.id, 100);
  const id = ((await f.a.post('/api/mashups', { language: o.language ?? 'en', aspectRatio: '9:16' }).expect(201)).body as MashupDto).id;
  for (const order of [0, 1])
    await prisma.videoSource.create({
      data: {
        projectId: id, type: 'UPLOAD', status: 'READY', order, title: `Video ${order + 1}`, durationMs: 90_000, width: 1280, height: 720, hasSound: true, rightsAt: new Date(),
        moments: { create: EVENTS.map((category, i) => ({ startMs: 2000 + i * 10_000, endMs: 8000 + i * 10_000, peakMs: 5000 + i * 10_000, category, emotion: 'unknown', description: '', comedy: 40 + ((i * 17 + order * 7) % 50), confidence: 90, evidence: 'ai', signals })) },
      },
    });
  if (o.clips !== false) {
    await f.a.patch(`/api/mashups/${id}`, { choices: { voices: 'two' } }).expect(200);
    const job = await f.a.post(`/api/mashups/${id}/plan`).set('Idempotency-Key', randomUUID()).expect(201);
    await work(job.body.id);
    if (o.caption) {
      const m = await read(f.a, id);
      await f.a.put(`/api/mashups/${id}/timeline`, { version: m.timelineVersion, clips: m.clips.map((c, i) => (i === 1 ? { ...c, caption: o.caption } : c)) }).expect(200);
    }
  }
  return { a: f.a, id, userId: f.id, m: await read(f.a, id) };
}
/** An empty one, of somebody who reads the app in `reads`. */
async function mashupOf(reads: 'en' | 'am', language: VideoLanguage) {
  const f = await fan(app, prisma, { language: reads });
  await grant(prisma, f.id, 100);
  return { a: f.a, id: ((await f.a.post('/api/mashups', { language, aspectRatio: '9:16' }).expect(201)).body as MashupDto).id };
}
async function asked(a: Agent, id: string, body: object) {
  const res = await a.post(`/api/mashups/${id}/copilot`, body).set('Idempotency-Key', randomUUID());
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const m = res.body as MashupDto;
  return { m, answer: m.copilot.messages.at(-1)! };
}

describe('a mashup in another language', () => {
  it.each(VIDEO_LANGUAGES)('is written and voiced in it from the start: %s', async (language) => {
    const { m } = await mashup({ language });
    expect(m.language).toBe(language);
    expect(m.clips.length).toBeGreaterThan(3);
    expect(m.clips.some((c) => c.say)).toBe(true);
    expect(languageProblem(words(m.clips), language)).toBeNull();
    expect(m.settings).toMatchObject({ voiceId: `commentator_${language}`, captionFont: { am: 'noto_ethiopic', ar: 'dejavu' }[language as string] ?? 'anton', captionSize: mashupCaptionSize('9:16', language) });
  });

  it('refuses a language nobody wrote for', async () => {
    const { a } = await fan(app, prisma);
    await a.post('/api/mashups', { language: 'de', aspectRatio: '9:16' }).expect(400);
  });

  it('jokes that are ready-made pass the app’s own rules, in every format, style and language', () => {
    const moments = [0, 1].flatMap((s) => EVENTS.map((category, i): Moment => ({ id: `${s}-${i}`, sourceId: `s${s}`, startMs: i * 9000, endMs: i * 9000 + 7000, peakMs: i * 9000 + 3000, category, emotion: 'unknown', description: '', tags: [], participants: [], transcript: '', comedy: 60, confidence: 90, evidence: 'ai', hidden: false, signals, focus: null })));
    const sources = [0, 1].map((s) => ({ id: `s${s}`, type: 'upload' as const, role: null, durationMs: 90_000 }));
    for (const language of VIDEO_LANGUAGES)
      for (const format of [null, ...FORMAT_KEYS])
        for (const [seed, style] of COMMENTARY_STYLES.entries()) {
          const clips = planMashup({ moments, sources, mode: 'chaotic', comedy: 3, targetMs: 45_000, language, seed, format: format && readyFormat(format, language), voices: 'two', style });
          for (const line of words(clips).split('\n')) expect(runRules(line), `${language} ${format}: ${line}`).toEqual([]);
        }
  });
});

describe('changing the language', () => {
  it.each(OTHERS)('says the app’s own words in it at once, for nothing, and analyses nothing again: %s', async (language) => {
    const { a, id, m: start } = await mashup();
    const before = await credits(a);
    const jobs = await prisma.generationJob.count({ where: { projectId: id } });
    const { m, answer } = await asked(a, id, { action: 'language', language });
    expect(m.language).toBe(language);
    expect(languageProblem(words(m.clips), language)).toBeNull();
    // Every joke stays where it is: a caption where there was one, a line where there was one.
    expect(m.clips.map((c) => [!!c.caption, !!c.say])).toEqual(start.clips.map((c) => [!!c.caption, !!c.say]));
    expect(cut(m.clips)).toEqual(cut(start.clips));
    expect(m.sources).toEqual(start.sources);
    expect(m.settings).toEqual({ ...start.settings, voiceId: `commentator_${language}`, captionFont: { am: 'noto_ethiopic', ar: 'dejavu' }[language as string] ?? 'anton', captionSize: mashupCaptionSize('9:16', language) });
    expect(answer).toMatchObject({ notes: [{ what: 'language', key: language }], canUndo: true });
    expect(m.copilot.messages.at(-2)).toMatchObject({ from: 'creator', action: 'language', language, notes: [], clip: null });
    expect(await credits(a)).toBe(before);
    expect(await prisma.generationJob.count({ where: { projectId: id } })).toBe(jobs);

    const back = (await a.post(`/api/mashups/${id}/copilot/${answer.id}/undo`).expect(200)).body as MashupDto;
    expect(back.language).toBe('en');
    expect(back.settings).toEqual(start.settings);
    expect(back.clips.map(({ id: _, ...c }) => c)).toEqual(start.clips.map(({ id: _, ...c }) => c));
  });

  it('comes back to the same jokes after going round every language', async () => {
    const { a, id, m: start } = await mashup();
    for (const language of [...OTHERS, 'en']) await asked(a, id, { action: 'language', language });
    const m = await read(a, id);
    expect(m.clips.map((c) => c.caption)).toEqual(start.clips.map((c) => c.caption));
    expect(m.settings).toEqual(start.settings);
  });

  it('understands it in words, and leaves what the creator wrote themselves alone, saying so', async () => {
    const { a, id } = await mashup({ caption: 'My neighbour Abebe called this' });
    await a.patch(`/api/mashups/${id}`, { settings: { captionSize: 77, voiceId: 'storyteller_en' } }).expect(200);
    const { m, answer } = await asked(a, id, { text: 'Change it to French please' });
    expect(m.language).toBe('fr');
    expect(m.clips[1]!.caption).toBe('My neighbour Abebe called this');
    expect(answer.notes).toEqual([{ what: 'language', key: 'fr' }, { what: 'own_words', n: 1 }]);
    // The kind of voice and a size somebody chose stay.
    expect(m.settings).toMatchObject({ voiceId: 'storyteller_fr', captionSize: 77 });
  });

  it('can be chosen before there is anything to cut, and the first cut is made in it', async () => {
    const { a, id } = await mashup({ clips: false });
    const before = await credits(a);
    const { m } = await asked(a, id, { action: 'language', language: 'es' });
    expect(m).toMatchObject({ language: 'es', clips: [] });
    expect(await credits(a)).toBe(before);
    const made = await asked(a, id, { text: 'make a video, 12 seconds' });
    expect(made.m.clips.length).toBeGreaterThan(1);
    expect(languageProblem(words(made.m.clips), 'es')).toBeNull();
    // Another cut and another language in one wish.
    const both = await asked(a, id, { text: 'Turn it into a roast battle in Arabic' });
    expect(both.m).toMatchObject({ language: 'ar', choices: { format: 'battle' }, settings: { captionFont: 'dejavu' } });
    expect(languageProblem(words(both.m.clips), 'ar')).toBeNull();
    expect(both.answer.notes).toContainEqual({ what: 'language', key: 'ar' });
  });

  it('says the labels a creator kept from a ready-made format in the new language too, and their own as they are', async () => {
    const { a, id } = await mashup({ clips: false });
    const own = (await a.post('/api/mashup-formats', { name: 'Mine', recipe: { ...recipeOf('expectation', 'en'), opening: 'Abebe presents' } }).expect(201)).body as OwnFormatDto;
    await a.patch(`/api/mashups/${id}`, { choices: { format: `own:${own.id}` } }).expect(200);
    await asked(a, id, { action: 'language', language: 'fr' });
    await work((await a.post(`/api/mashups/${id}/plan`).set('Idempotency-Key', randomUUID()).expect(201)).body.id);
    const { clips } = await read(a, id);
    const { first, second } = recipeOf('expectation', 'fr');
    const all = words(clips);
    expect(all).toContain('Abebe presents');
    expect(all).toContain(first);
    expect(all).toContain(second);
  });

  it('takes a language only with that button', async () => {
    const { a, id } = await mashup();
    for (const body of [{ action: 'language' }, { action: 'language', language: 'xx' }, { action: 'funnier', language: 'fr' }, { text: 'hello', language: 'fr' }]) await a.post(`/api/mashups/${id}/copilot`, body).set('Idempotency-Key', randomUUID()).expect(400);
  });

  it('doesn’t give a saved voice a language it can’t speak', async () => {
    const { a, id } = await mashup({ language: 'om' });
    expect((await a.patch(`/api/mashups/${id}`, { settings: { voiceId: MY_VOICE } }).expect(422)).body.code).toBe('voice_language');
  });
});

describe('changing the language, with an AI', () => {
  const usage = { inputTokens: 100, outputTokens: 50, costMicrosUsd: 900 };
  const info = { name: 'fake', model: 'fake-1', isDevelopment: false };
  const restore: (() => void)[] = [];
  afterEach(() => restore.splice(0).forEach((f) => f()));
  function answering(...replies: object[]) {
    for (const c of [app, worker]) {
      const text = c.get(TEXT_PROVIDER) as TextProvider;
      const real = text.info;
      Object.defineProperty(text, 'info', { value: info, configurable: true });
      restore.push(() => Object.defineProperty(text, 'info', { value: real, configurable: true }));
    }
    const spy = vi.spyOn(worker.get(TEXT_PROVIDER) as TextProvider, 'generate');
    for (const r of replies) spy.mockResolvedValueOnce({ data: r, info, usage } as never);
    return spy;
  }
  const reply = (over: object) => ({ reply: 'Et voilà.', startOver: false, undo: false, direction: [{ field: 'language', value: 'fr' }], edits: [], ...over });
  const edit = (clip: string, caption: string) => ({ do: 'change', clip, moment: '', place: 0, want: '', set: [{ field: 'caption', value: caption }] });
  async function done(a: Agent, id: string, body: object) {
    const { m } = await asked(a, id, body);
    expect(m.copilot.job).toMatchObject({ status: 'QUEUED' });
    await work(m.copilot.job!.id);
    const after = await read(a, id);
    return { m: after, answer: after.copilot.messages.at(-1)! };
  }

  it('needs none for the app’s own words', async () => {
    const { a, id } = await mashup();
    const spy = answering();
    const { m } = await asked(a, id, { action: 'language', language: 'fr' });
    expect(m).toMatchObject({ language: 'fr', copilot: { job: null } });
    expect(spy).not.toHaveBeenCalled();
  });

  it('has somebody’s own words written anew, and takes no for an answer when some are left', async () => {
    const { a, id, m: start } = await mashup({ caption: 'My neighbour called this' });
    const before = await credits(a);
    const spy = answering(reply({}), reply({ edits: [edit('c2', 'Mon voisin l’avait dit')] }));
    const { m, answer } = await done(a, id, { action: 'language', language: 'fr' });
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[0]![0].prompt).toContain('Change the language of this video to French');
    expect(spy.mock.calls[0]![0].prompt).toContain('never translate a joke word for word');
    expect(spy.mock.calls[1]![0].prompt).toContain('leaves the words of c2 in the old language: write them in French');
    expect(m.language).toBe('fr');
    expect(m.clips[1]!.caption).toBe('Mon voisin l’avait dit');
    expect(languageProblem(words(m.clips), 'fr')).toBeNull();
    expect(answer).toMatchObject({ text: 'Et voilà.', notes: expect.arrayContaining([{ what: 'language', key: 'fr' }]) });
    expect(answer.notes.map((n) => n.what)).not.toContain('own_words');
    expect(await credits(a)).toBe(before - 1);
    const back = (await a.post(`/api/mashups/${id}/copilot/${answer.id}/undo`).expect(200)).body as MashupDto;
    expect(back).toMatchObject({ language: 'en' });
    expect(back.clips.map((c) => c.caption)).toEqual(start.clips.map((c) => c.caption));
  });

  it('falls back to the app’s own words when the AI answers in another language', async () => {
    const { a, id } = await mashup({ caption: 'My neighbour called this' });
    const wrong = reply({ direction: [{ field: 'language', value: 'ar' }], edits: [edit('c2', 'It is still in English, all of it')] });
    answering(wrong, wrong);
    const { m, answer } = await done(a, id, { action: 'language', language: 'ar' });
    expect(m).toMatchObject({ language: 'ar', settings: { captionFont: 'dejavu' } });
    expect(m.clips[1]!.caption).toBe('My neighbour called this');
    expect(answer).toMatchObject({ text: null, notes: [{ what: 'language', key: 'ar' }, { what: 'own_words', n: 1 }] });
  });
});

describe('the letters of every script', () => {
  /** Where the ink is in a line of text the renderer drew: the left and right edge of each piece. */
  function ink(text: string): { from: number; to: number }[] {
    const [W, H] = [1080, 400];
    const file = path.join(dir, `${randomUUID()}.ass`);
    const s = videoSettingsSchema.parse({ ...defaultVideoSettings('ar'), captionPosition: 'middle', captionSize: 150, captionColor: '#FFFFFF', captionHighlight: '#FFFFFF' });
    writeFileSync(file, buildAss([{ startMs: 0, endMs: 4000, text }], s, W, H, false));
    const px = execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:d=2:r=2`, '-ss', '1', '-vf', `subtitles=filename='${file}':fontsdir='${paths.fonts}',format=gray`, '-frames:v', '1', '-f', 'rawvideo', 'pipe:1'], { maxBuffer: 1 << 24 });
    const out: { from: number; to: number }[] = [];
    for (let x = 0; x < W; x++) {
      let lit = false;
      for (let y = 0; y < H && !lit; y++) lit = px[y * W + x]! > 150;
      const last = out.at(-1);
      if (lit && last?.to === x - 1) last.to = x;
      else if (lit) out.push({ from: x, to: x });
    }
    return out;
  }
  const width = (text: string) => {
    const i = ink(text);
    return i.at(-1)!.to - i[0]!.from;
  };

  it('has Arabic ones, joined, and not the empty boxes of a font without them', () => {
    // An alif is a stroke, a ba a bowl: boxes would be as wide as each other.
    expect(width('ب')).toBeGreaterThan(width('ا') * 2);
    // Three in a word are joined, three words are not.
    expect(ink('ببب')).toHaveLength(1);
    expect(ink('ب ب ب')).toHaveLength(3);
    // Lam and alif become one sign. Some fonts leave a box in its place.
    expect(ink('لا')).toHaveLength(1);
    expect(width('لا')).toBeLessThan(width('ل') + width('ا'));
  });

  it('writes Arabic from right to left, its last sign on the left, its dots and marks included', () => {
    const line = ink('ببب ا!');
    expect(line).toHaveLength(3);
    // From the left: the exclamation mark, the alif, the word it began with.
    expect(line[2]!.to - line[2]!.from).toBeGreaterThan((line[1]!.to - line[1]!.from) * 3);
    const dots = ink('ببب…');
    expect(dots).toHaveLength(4);
    expect(dots[3]!.to - dots[3]!.from).toBeGreaterThan((dots[0]!.to - dots[0]!.from) * 3);
  });

  it('puts each language’s own style on its captions', () => {
    const ass = buildAss([{ startMs: 0, endMs: 1000, text: 'انتظروا… VAR!' }, { startMs: 0, endMs: 1000, text: 'ገና ነው' }], defaultVideoSettings('ar'), 1080, 1920, true, 'ar', [{ startMs: 0, endMs: 1000, text: 'ماذا؟', by: 'b' }]);
    expect(ass).toMatch(/Style: CaptionAr,DejaVu Sans,.*,-1\n/);
    expect(ass).toMatch(/,CaptionAr,.*انتظروا… .*VAR!/);
    expect(buildAss([{ startMs: 0, endMs: 1000, text: 'Ça commence déjà' }], defaultVideoSettings('fr'), 1080, 1920, true)).toMatch(/,Caption,.*ÇA COMMENCE .*DÉJÀ/);
    expect(ass).toMatch(/,CaptionAm,.*ገና/);
    expect(ass).toMatch(/,SaidAr,.*ماذا؟/);
    expect(ass).toMatch(/Style: AiVoice,DejaVu Sans,/);
  });
});

describe('the finished video', () => {
  it('is spoken and written in Arabic, then in Afaan Oromo, from one analysis', async () => {
    matchFootage(`${dir}/derby.mp4`, { seconds: 16, roars: [3, 10] });
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 100);
    const id = ((await f.a.post('/api/mashups', { language: 'ar', aspectRatio: '16:9' }).expect(201)).body as MashupDto).id;
    const file = readFileSync(`${dir}/derby.mp4`);
    const start = await f.a.post(`/api/mashups/${id}/sources`, { type: 'upload', name: 'derby.mp4', bytes: file.length, rights: true }).expect(201);
    const url = `/api/mashups/${id}/sources/${start.body.sourceId}`;
    await f.a.raw.put(`${url}/parts/0`).set('X-Requested-With', 'sceneai').set('Content-Type', 'application/octet-stream').send(file).expect(200);
    await work(((await f.a.post(`${url}/complete`).expect(200)).body as MashupDto).sources[0]!.job!.id);
    await f.a.patch(`/api/mashups/${id}`, { choices: { voices: 'one', targetSec: 8 } }).expect(200);
    await work((await f.a.post(`/api/mashups/${id}/plan`).set('Idempotency-Key', randomUUID()).expect(201)).body.id);
    const spoken = vi.spyOn(worker.get(SPEECH_PROVIDER) as SpeechProvider, 'synthesize');
    for (const language of ['ar', 'om'] as const) {
      if (language !== 'ar') await asked(f.a, id, { action: 'language', language });
      const m = await read(f.a, id);
      expect(languageProblem(words(m.clips), language)).toBeNull();
      const res = await f.a.post(`/api/mashups/${id}/render`).set('Idempotency-Key', randomUUID()).expect(201);
      await worker.get(RenderProcessor).process(res.body.id, 2, 2);
      const render = await prisma.renderJob.findUniqueOrThrow({ where: { id: res.body.id }, include: { output: true } });
      expect(render.status).toBe('SUCCEEDED');
      const out = path.join(dir, `${language}.mp4`);
      writeFileSync(out, await worker.get(MediaService).storage.get(render.output!.storageKey));
      expect(streams(out)).toMatchObject({ width: 1280, height: 720, hasSound: true });
      expect(spoken.mock.lastCall![0]).toMatchObject({ language, voiceId: `commentator_${language}` });
    }
    expect(await prisma.generationJob.count({ where: { projectId: id, type: { not: 'MASHUP_PLAN' } } })).toBe(1);

    // Posted, it is in that language too, also for an app that previews its link.
    const post = await f.a.post('/api/posts', { body: 'Kun kan torban kanaati!', projectId: id, communityId: null, fixtureId: null, language: 'om' }).expect(201);
    expect(post.body.language).toBe('om');
    expect((await agent(app).get(`/api/posts/${post.body.id}/preview`).expect(200)).body).toMatchObject({ language: 'om', description: 'Kun kan torban kanaati!' });
  }, 90_000);

  it('has its moments described in the language its maker reads, whatever the video is in', async () => {
    matchFootage(`${dir}/short.mp4`, { seconds: 8, roars: [3] });
    const file = readFileSync(`${dir}/short.mp4`);
    const text = worker.get(TEXT_PROVIDER) as TextProvider & { sees?: boolean };
    const info = { name: 'fake', model: 'fake-1', isDevelopment: false };
    text.sees = true;
    const spy = vi.spyOn(text, 'generate').mockResolvedValue({ data: { moments: [] }, info, usage: { inputTokens: 1, outputTokens: 1, costMicrosUsd: 1 } } as never);
    try {
      for (const [reads, language, written] of [['am', 'fr', 'Amharic'], ['en', 'ar', 'English'], ['en', 'am', 'Amharic']] as const) {
        const { a, id } = await mashupOf(reads, language);
        const start = await a.post(`/api/mashups/${id}/sources`, { type: 'upload', name: 'short.mp4', bytes: file.length, rights: true }).expect(201);
        const url = `/api/mashups/${id}/sources/${start.body.sourceId}`;
        await a.raw.put(`${url}/parts/0`).set('X-Requested-With', 'sceneai').set('Content-Type', 'application/octet-stream').send(file).expect(200);
        await work(((await a.post(`${url}/complete`).expect(200)).body as MashupDto).sources[0]!.job!.id);
        expect(spy.mock.lastCall![0].prompt, `${reads} ${language}`).toContain(`Write the descriptions in ${written}.`);
      }
    } finally {
      text.sees = false;
    }
  }, 60_000);

  it('is told apart from a language nobody has a natural voice for', async () => {
    const azure = new AzureSpeechProvider();
    expect(VIDEO_LANGUAGES.filter((l) => !azure.natural(l))).toEqual(['om']);
    const { m } = await mashup({ language: 'om', clips: false });
    expect(m.ai.speaks).toBe(false);
  });
});
