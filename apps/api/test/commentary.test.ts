import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FORMAT_KEYS, linePlaces, MAX_OWN_FORMATS, type MashupDto, type MashupSourceDto, type OwnFormatDto, PLAIN_CLIP, recipeOf, type TimelineClip } from '@sceneai/shared';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { SPEECH_PROVIDER, type SpeechProvider, VOICE_CLONE_PROVIDER, type VoiceCloneProvider } from '../src/modules/ai/types';
import { MediaService } from '../src/modules/media/media.service';
import { MediaProcessor } from '../src/modules/render/media.processor';
import { RenderProcessor } from '../src/modules/render/render.processor';
import { layout } from '../src/modules/render/renderer';
import { WorkerModule } from '../src/worker.module';
import { matchFootage } from './footage';
import { type Agent, bootApp, fan, grant, shutdown } from './helpers';
import { loudnessAt, streams } from './mashup-measure';

let app: INestApplication;
let worker: INestApplicationContext;
let prisma: PrismaService;
let dir: string;

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  worker = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
  dir = mkdtempSync(path.join(os.tmpdir(), 'sceneai-commentary-test-'));
  matchFootage(`${dir}/derby.mp4`, { seconds: 14, roars: [3, 9] });
  matchFootage(`${dir}/other.mp4`, { seconds: 10, roars: [4], face: '0x2030d0' });
}, 60_000);
afterAll(async () => {
  rmSync(dir, { recursive: true, force: true });
  await worker.close();
  await shutdown(app);
});
afterEach(() => vi.restoreAllMocks());

const work = (jobId: string, attempt = 2) => worker.get(MediaProcessor).process(jobId, attempt, 2);
const key = () => ['Idempotency-Key', randomUUID()] as const;
const read = async (a: Agent, id: string) => (await a.get(`/api/mashups/${id}`).expect(200)).body as MashupDto;
const credits = async (a: Agent) => (await a.get('/api/me')).body.credits as number;
async function add(a: Agent, id: string, name: string): Promise<MashupSourceDto> {
  const file = readFileSync(path.join(dir, name));
  const start = await a.post(`/api/mashups/${id}/sources`, { type: 'upload', name, bytes: file.length, rights: true }).expect(201);
  const url = `/api/mashups/${id}/sources/${start.body.sourceId}`;
  await a.raw.put(`${url}/parts/0`).set('X-Requested-With', 'sceneai').set('Content-Type', 'application/octet-stream').send(file).expect(200);
  const m = (await a.post(`${url}/complete`).expect(200)).body as MashupDto;
  await work(m.sources.find((s) => s.id === start.body.sourceId)!.job!.id);
  return (await read(a, id)).sources.find((s) => s.id === start.body.sourceId)!;
}
async function mashup(names = ['derby.mp4'], language: 'en' | 'am' = 'en') {
  const f = await fan(app, prisma);
  await grant(prisma, f.id, 200);
  const id = ((await f.a.post('/api/mashups', { language, aspectRatio: '16:9' }).expect(201)).body as MashupDto).id;
  const sources: MashupSourceDto[] = [];
  for (const n of names) sources.push(await add(f.a, id, n));
  return { ...f, id0: f.id, id, sources };
}
const clip = (s: MashupSourceDto, fromMs: number, durationMs: number, more: Partial<TimelineClip> = {}) => ({ ...PLAIN_CLIP, sourceId: s.id, momentId: null, fromMs, durationMs, ...more });
async function save(a: Agent, id: string, clips: object[]) {
  const res = await a.put(`/api/mashups/${id}/timeline`, { version: (await read(a, id)).timelineVersion, clips });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as Pick<MashupDto, 'clips' | 'voices'>;
}
async function speak(a: Agent, id: string, body: object = {}) {
  const res = await a.post(`/api/mashups/${id}/voices`, body).set(...key());
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  await work(res.body.id);
  return read(a, id);
}
const said = (m: Pick<MashupDto, 'voices'>) => m.voices.map((v) => `${v.by}: ${v.text}`).sort();

describe('comedy formats', () => {
  it('tells every ready-made format its own way, over the same analysis', async () => {
    const { a, id } = await mashup(['derby.mp4', 'other.mp4']);
    const told = new Map<string, MashupDto>();
    for (const format of FORMAT_KEYS) {
      const { voices, style } = recipeOf(format, 'en');
      await a.patch(`/api/mashups/${id}`, { choices: { format, voices, style } }).expect(200);
      const res = await a.post(`/api/mashups/${id}/plan`).set(...key()).expect(201);
      await work(res.body.id);
      told.set(format, await read(a, id));
    }
    expect(new Set([...told.values()].map((m) => JSON.stringify(m.clips.map(({ id: _, ...c }) => c)))).size).toBe(FORMAT_KEYS.length);
    for (const [format, m] of told) {
      expect(new Set(m.clips.map((c) => c.sourceId)).size, format).toBe(2);
      expect(m.clips.some((c) => c.say), format).toBe(recipeOf(format as 'worst', 'en').voices !== 'none');
    }
    expect(told.get('battle')!.clips.map((c) => c.by)).toContain('b');
    expect(told.get('worst')!.clips.some((c) => c.caption === 'Number 1' && c.look === 'meme')).toBe(true);
    expect(await prisma.generationJob.count({ where: { projectId: id, type: 'SOURCE_PREPARE' } })).toBe(2);
  }, 60_000);

  it('keeps a creator’s own formats, for them alone', async () => {
    const f = await mashup();
    const other = await fan(app, prisma);
    const recipe = { ...recipeOf('expectation', 'en'), first: 'Before coffee', second: 'After coffee', ending: 'Drink up' };
    const made = (await f.a.post('/api/mashup-formats', { name: 'Coffee time', recipe }).expect(201)).body as OwnFormatDto;
    expect((await f.a.get('/api/mashup-formats')).body).toEqual([{ id: made.id, name: 'Coffee time', recipe }]);
    expect((await other.a.get('/api/mashup-formats')).body).toEqual([]);

    // Used like a ready-made one, by its owner only.
    const mine = { choices: { format: `own:${made.id}` } };
    await f.a.patch(`/api/mashups/${f.id}`, mine).expect(200);
    const theirs = (await other.a.post('/api/mashups', { language: 'en', aspectRatio: '9:16' })).body.id;
    expect((await other.a.patch(`/api/mashups/${theirs}`, mine)).status).toBe(404);
    expect((await f.a.patch(`/api/mashups/${f.id}`, { choices: { format: 'nonsense' } })).status).toBe(404);
    const plan = async () => {
      await work((await f.a.post(`/api/mashups/${f.id}/plan`).set(...key()).expect(201)).body.id);
      return (await read(f.a, f.id)).clips.map((c) => c.caption);
    };
    expect(await plan()).toEqual(expect.arrayContaining(['Before coffee', 'After coffee']));

    // Changed, it tells the next plan its new way; deleted, the plan goes back to the mode.
    expect((await other.a.put(`/api/mashup-formats/${made.id}`, { name: 'Mine now', recipe })).status).toBe(404);
    expect((await other.a.delete(`/api/mashup-formats/${made.id}`)).status).toBe(404);
    await f.a.put(`/api/mashup-formats/${made.id}`, { name: 'Tea time', recipe: { ...recipe, first: 'Before tea' } }).expect(200);
    expect(await plan()).toContain('Before tea');
    expect((await f.a.get('/api/me/export')).body.mashupFormats).toMatchObject([{ name: 'Tea time' }]);
    await f.a.delete(`/api/mashup-formats/${made.id}`).expect(200);
    expect(await plan()).not.toContain('Before tea');

    // The community rules hold for its words, and nobody fills the database with them.
    expect((await f.a.post('/api/mashup-formats', { name: 'Nice', recipe: { ...recipe, ending: 'I will kill you, come outside' } })).status).toBe(422);
    expect((await f.a.post('/api/mashup-formats', { name: 'Odd', recipe: { ...recipe, arc: 'nothing' } })).status).toBe(400);
    await prisma.mashupFormat.createMany({ data: Array.from({ length: MAX_OWN_FORMATS }, (_, i) => ({ ownerId: f.id0, name: `F${i}`, recipe })) });
    expect((await f.a.post('/api/mashup-formats', { name: 'One more', recipe })).body.code).toBe('too_many_formats');
  });
});

describe('commentary', () => {
  it('has the lines spoken, charges for each once, and keeps them', async () => {
    const { a, id, sources } = await mashup();
    const s = sources[0]!;
    const clips = [clip(s, 0, 3000, { say: 'And here… is the *worst* touch of the season.' }), clip(s, 4000, 3000, { say: 'I have seen worse.', by: 'b' }), clip(s, 8000, 3000, { say: 'I have seen worse.', by: 'b' }), clip(s, 2000, 2000, { say: ' … ' })];
    const first = await save(a, id, clips);
    expect(first.voices).toEqual([]);
    // Words are words: the community rules hold for what is said, too.
    expect((await a.put(`/api/mashups/${id}/timeline`, { version: (await read(a, id)).timelineVersion, clips: [clip(s, 0, 2000, { say: 'I will kill you, come outside' })] })).status).toBe(422);

    let left = await credits(a);
    const spy = vi.spyOn(worker.get(SPEECH_PROVIDER) as SpeechProvider, 'synthesize');
    const one = await speak(a, id, { clipIds: [first.clips[1]!.id] });
    expect(said(one)).toEqual(['b: I have seen worse.']);
    const all = await speak(a, id);
    expect(said(all)).toEqual(['a: And here… is the *worst* touch of the season.', 'b: I have seen worse.']);
    expect(all.voices.every((v) => v.durationMs > 500 && v.audio.url)).toBe(true);
    // One line said twice is one recording.
    expect(await credits(a)).toBe(left - 2);
    // Two speakers: two voices, and not one way of talking.
    const asked = spy.mock.calls.map(([r]) => r);
    expect(new Set(asked.map((r) => r.voiceId)).size).toBe(2);
    expect(new Set(asked.map((r) => JSON.stringify(r.delivery))).size).toBe(2);
    expect((await a.post(`/api/mashups/${id}/voices`, {}).set(...key())).status).toBe(400);

    // Out of the timeline and back in, moved, said in another style and back: nothing is paid for twice.
    left = await credits(a);
    expect((await save(a, id, [clip(s, 0, 3000), clip(s, 4000, 3000)])).voices).toEqual([]);
    expect(said(await save(a, id, [...clips].reverse()))).toHaveLength(2);
    await a.patch(`/api/mashups/${id}`, { choices: { style: 'elder' } }).expect(200);
    expect((await read(a, id)).voices).toEqual([]);
    await a.patch(`/api/mashups/${id}`, { choices: { style: 'sarcastic' } }).expect(200);
    expect((await read(a, id)).voices).toHaveLength(2);
    expect(await credits(a)).toBe(left);
  });

  it('gives the credits back when a voice fails, and does not make the finished ones again', async () => {
    const { a, id, sources } = await mashup();
    await save(a, id, [clip(sources[0]!, 0, 3000, { say: 'One.' }), clip(sources[0]!, 4000, 3000, { say: 'Two.' })]);
    const left = await credits(a);
    const speech = worker.get(SPEECH_PROVIDER) as SpeechProvider;
    const real = speech.synthesize.bind(speech);
    const spy = vi.spyOn(speech, 'synthesize').mockImplementation((r) => (r.text === 'Two.' ? Promise.reject(Object.assign(new Error('away'), { retryable: false })) : real(r)));
    const failed = await speak(a, id);
    expect(failed.voiceJob).toMatchObject({ status: 'FAILED' });
    expect(await credits(a)).toBe(left);
    expect(said(failed)).toEqual(['a: One.']);
    spy.mockClear();
    spy.mockImplementation(real);
    const again = await speak(a, id);
    expect(again.voiceJob).toBeNull();
    expect(said(again)).toEqual(['a: One.', 'a: Two.']);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(await credits(a)).toBe(left - 1);
  });

  it('renders what is said over its clip, speaking what is still missing on the way', async () => {
    const { a, id, sources } = await mashup();
    const s = sources[0]!;
    // Silent footage, so all that is heard is the commentator.
    const { clips } = await save(a, id, [clip(s, 0, 3000, { volume: 0 }), clip(s, 4000, 6000, { volume: 0, say: 'That is not how you take a corner.', effect: 'slowmo', mark: 'arrow', spot: { x: 0.3, y: 0.4 }, look: 'shout', caption: 'corner' }), clip(s, 4000, 2000, { volume: 0, speed: 0.5, replay: true, caption: 'again', look: 'meme' })]);
    await a.patch(`/api/mashups/${id}`, { settings: { musicTrack: 'none', soundEffects: false } }).expect(200);
    const left = await credits(a);
    const cost = (await read(a, id)).costs;
    const res = await a.post(`/api/mashups/${id}/render`).set(...key()).expect(201);
    // One 15 s block, and one line.
    expect(await credits(a)).toBe(left - cost.renderPer15s - cost.voice);
    await worker.get(RenderProcessor).process(res.body.id, 2, 2);
    const job = await prisma.renderJob.findUniqueOrThrow({ where: { id: res.body.id }, include: { output: true } });
    expect(job, job.error ?? '').toMatchObject({ status: 'SUCCEEDED' });
    const file = path.join(dir, 'said.mp4');
    await worker.get(MediaService).downloadTo(job.output!, file);
    expect(streams(file).seconds).toBeCloseTo(11, 0);
    const { voices } = await read(a, id);
    expect(voices).toHaveLength(1);
    const [, place] = linePlaces(layout(clips).entries, [null, voices[0]!.durationMs, null]);
    const [from, to] = [place!.startMs / 1000, (place!.startMs + voices[0]!.durationMs / place!.tempo) / 1000];
    expect(loudnessAt(file, 0.5, 2)).toBeLessThan(-60);
    expect(loudnessAt(file, from + 0.2, to - from - 0.4)).toBeGreaterThan(-35);
    expect(loudnessAt(file, to + 0.3, 1.5)).toBeLessThan(-60);
    // Switched off, nobody speaks and nothing is charged for it.
    await a.patch(`/api/mashups/${id}`, { settings: { voiceEnabled: false }, choices: { style: 'hype' } }).expect(200);
    const before = await credits(a);
    await a.post(`/api/mashups/${id}/render`).set(...key()).expect(201);
    expect(await credits(a)).toBe(before - cost.renderPer15s);
  }, 60_000);

  it('speaks in the creator’s own saved voice, and never in one that is gone', async () => {
    const f = await mashup();
    await save(f.a, f.id, [clip(f.sources[0]!, 0, 3000, { say: 'It is me.' }), clip(f.sources[0]!, 4000, 3000, { say: 'And me.', by: 'b' })]);
    expect((await f.a.patch(`/api/mashups/${f.id}`, { settings: { voiceId: 'my_voice' } })).body.code).toBe('my_voice_not_ready');
    const provider = (worker.get(VOICE_CLONE_PROVIDER) as VoiceCloneProvider).info.name;
    const voice = () => prisma.voiceProfile.create({ data: { userId: f.id0, activeUserId: f.id0, status: 'READY', provider, externalVoiceId: 'x', language: 'en', speakerName: 'Test Fan', companyName: 'SceneAi', consentText: 'test' } });
    const first = await voice();
    await f.a.patch(`/api/mashups/${f.id}`, { settings: { voiceId: 'my_voice' } }).expect(200);
    const spy = vi.spyOn(worker.get(VOICE_CLONE_PROVIDER) as VoiceCloneProvider, 'synthesize');
    expect(said(await speak(f.a, f.id))).toEqual(['a: It is me.', 'b: And me.']);
    // Only the first commentator is them.
    expect(spy.mock.calls.map(([r]) => r.text)).toEqual(['It is me.']);
    await prisma.voiceProfile.update({ where: { id: first.id }, data: { activeUserId: null } });
    expect(said(await read(f.a, f.id))).toEqual(['b: And me.']);
    expect((await f.a.post(`/api/mashups/${f.id}/render`).set(...key())).body.code).toBe('my_voice_not_ready');
    await voice();
    expect(said(await read(f.a, f.id))).toEqual(['b: And me.']);
  });

  it('keeps paid voices for the plans that have them, and stops when the mashup is deleted', async () => {
    const { a, id, sources } = await mashup();
    const { VOICES } = await import('@sceneai/shared');
    const premium = Object.entries(VOICES).find(([, v]) => v.premium)![0];
    for (const field of ['voiceId', 'rivalVoiceId']) expect((await a.patch(`/api/mashups/${id}`, { settings: { [field]: premium } })).body.code).toBe('plan_limit');
    await save(a, id, [clip(sources[0]!, 0, 3000, { say: 'Hello.' }), clip(sources[0]!, 4000, 3000)]);
    // Asked for twice at the same moment: spoken, and paid for, once.
    const had = await credits(a);
    const both = await Promise.all([1, 2].map(() => a.post(`/api/mashups/${id}/voices`, {}).set(...key())));
    expect(both.map((r) => r.body.code ?? r.status).sort()).toEqual([201, 'voices_busy']);
    const job = both.find((r) => r.status === 201)!;
    const left = await credits(a);
    expect(left).toBe(had - 1);
    await a.delete(`/api/studio/projects/${id}`).expect(200);
    await work(job.body.id);
    expect(await prisma.generationJob.findUniqueOrThrow({ where: { id: job.body.id } })).toMatchObject({ status: 'CANCELLED' });
    expect(await credits(a)).toBe(left + 1);
  });
});
