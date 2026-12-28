import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { clipsTotalMs, type CopilotMessageDto, type MashupDto, type MomentCategory, PLAIN_CLIP, type TimelineClip } from '@sceneai/shared';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { TEXT_PROVIDER, type TextProvider } from '../src/modules/ai/types';
import { MashupsService } from '../src/modules/mashup/mashups.service';
import { MediaService } from '../src/modules/media/media.service';
import { MediaProcessor } from '../src/modules/render/media.processor';
import { RenderProcessor } from '../src/modules/render/render.processor';
import { WorkerModule } from '../src/worker.module';
import { matchFootage } from './footage';
import { type Agent, bootApp, fan, grant, shutdown } from './helpers';
import { streams } from './mashup-measure';

let app: INestApplication;
let worker: INestApplicationContext;
let prisma: PrismaService;
let dir: string;

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  worker = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
  dir = mkdtempSync(path.join(os.tmpdir(), 'sceneai-copilot-test-'));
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
const EVENTS: MomentCategory[] = ['goal', 'miss', 'mistake', 'coach_reaction', 'fan_reaction', 'celebration', 'referee', 'penalty'];
const signals = { loudness: 0.6, motion: 0.5, pitch: 0.5, burst: 0.3, cuts: 0, focus: { x: 0.4, y: 0.5 } };

/** A mashup whose videos have been prepared and watched already: what is tested here comes after that. */
async function mashup(o: { language?: 'en' | 'am'; recording?: boolean; clips?: boolean } = {}) {
  const f = await fan(app, prisma);
  await grant(prisma, f.id, 100);
  const id = ((await f.a.post('/api/mashups', { language: o.language ?? 'en', aspectRatio: '9:16' }).expect(201)).body as MashupDto).id;
  for (const [order, type] of (['UPLOAD', 'UPLOAD', ...(o.recording ? ['RECORDING' as const] : [])] as const).entries())
    await prisma.videoSource.create({
      data: {
        projectId: id, type, status: 'READY', order, title: `Video ${order + 1}`, role: type === 'RECORDING' ? 'reaction' : null, durationMs: 90_000, width: 1280, height: 720, hasSound: true, rightsAt: new Date(),
        moments: { create: (type === 'RECORDING' ? (['other'] as const) : EVENTS).map((category, i) => ({ startMs: 2000 + i * 10_000, endMs: 8000 + i * 10_000, peakMs: 5000 + i * 10_000, category, emotion: 'unknown', description: '', comedy: 40 + ((i * 17 + order * 7) % 50), confidence: 90, evidence: 'ai', signals })) },
      },
    });
  const m = await read(f.a, id);
  const clips = EVENTS.slice(0, 4).map((_, i) => {
    const x = m.sources[i % 2]!.moments[i]!;
    return { ...PLAIN_CLIP, sourceId: m.sources[i % 2]!.id, momentId: x.id, fromMs: x.startMs + 500, durationMs: 3000, caption: i === 0 ? 'Mine' : '' };
  });
  if (o.clips !== false) await f.a.put(`/api/mashups/${id}/timeline`, { version: 0, clips }).expect(200);
  return { a: f.a, id, userId: f.id, m: await read(f.a, id) };
}
const ask = (a: Agent, id: string, body: object, key: string = randomUUID()) => a.post(`/api/mashups/${id}/copilot`, body).set('Idempotency-Key', key);
async function asked(a: Agent, id: string, body: object): Promise<{ m: MashupDto; answer: CopilotMessageDto; what: string[] }> {
  const res = await ask(a, id, body);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  const m = res.body as MashupDto;
  const answer = m.copilot.messages.at(-1)!;
  return { m, answer, what: answer.notes.map((n) => n.what) };
}
const cut = (clips: TimelineClip[]) => clips.map(({ id: _, ...c }) => c);
const category = (m: MashupDto, c: TimelineClip) => m.sources.flatMap((s) => s.moments).find((x) => x.id === c.momentId)?.category;

describe('the copilot, by the rules', () => {
  it('makes the brief’s example: a savage roast of forty seconds that ends on a reaction', async () => {
    const { a, id } = await mashup({ clips: false });
    const before = await credits(a);
    const { m, answer, what } = await asked(a, id, { text: 'Create a savage Manchester United roast using these three videos. Make it 40 seconds and finish with the funniest reaction.' });
    expect(m.choices).toMatchObject({ comedy: 3, voices: 'one' });
    expect(m.clips.length).toBeGreaterThan(3);
    expect(category(m, m.clips.at(-1)!)).toMatch(/reaction|celebration/);
    expect(m.clips.some((c) => c.say)).toBe(true);
    expect(what).toEqual(expect.arrayContaining(['planned', 'comedy', 'voices', 'ending']));
    // The plan of a new fan makes shorter videos than that, and the answer says so.
    expect(m.limits.videoSeconds).toBeLessThan(40);
    expect(answer.notes).toContainEqual({ what: 'plan_limit', n: m.limits.videoSeconds });
    expect(m.choices.targetSec).toBe(m.limits.videoSeconds);
    expect(clipsTotalMs(m.clips) / 1000).toBeLessThanOrEqual(m.limits.videoSeconds + 0.5);
    expect(m.copilot.messages.map((x) => x.from)).toEqual(['creator', 'copilot']);
    expect(m.copilot).toMatchObject({ job: null, cost: 0 });
    // Another cut costs what it costs with the button.
    expect(await credits(a)).toBe(before - m.costs.plan);
  });

  it('does what every button says, to the timeline that gets rendered, for nothing', async () => {
    const { a, id, m: start } = await mashup({ recording: true });
    const before = await credits(a);
    const third = start.clips[2]!.id;
    let m = (await asked(a, id, { action: 'replace', clipId: third })).m;
    expect(m.clips[2]).toMatchObject({ id: third, durationMs: 3000 });
    expect(m.clips[2]!.momentId).not.toBe(start.clips[2]!.momentId);
    expect(m.copilot.messages[0]).toMatchObject({ from: 'creator', action: 'replace', clip: 3, text: null });
    const reacted = await asked(a, id, { action: 'react', clipId: third });
    m = reacted.m;
    // Fifteen seconds and a half would be more than the plan allows: all of it a little shorter, and it says so.
    expect(reacted.answer.notes).toEqual([{ what: 'reaction', n: 4 }, { what: 'plan_limit', n: 15 }]);
    expect(clipsTotalMs(m.clips)).toBeLessThanOrEqual(15_000);
    const whole = m.clips[2]!.durationMs;
    expect(m.clips[3]!.sourceId).toBe(m.sources[2]!.id);
    m = (await asked(a, id, { action: 'shorten', clipId: third })).m;
    expect(m.clips[2]!.durationMs).toBe(Math.round(whole * 0.65));
    m = (await asked(a, id, { action: 'funnier' })).m;
    expect(m.clips.filter((c) => c.effect !== 'none').length).toBeGreaterThan(1);
    const last = m.clips.at(-1)!.momentId;
    m = (await asked(a, id, { action: 'ending' })).m;
    expect(m.clips.at(-1)!.momentId).not.toBe(last);
    m = (await asked(a, id, { action: 'sharper' })).m;
    expect(m.choices).toMatchObject({ comedy: 3, voices: 'one' });
    expect(m.clips.find((c) => c.id === start.clips[0]!.id)?.caption ?? 'Mine').toBe('Mine');
    expect(await credits(a)).toBe(before);
    expect(m.timelineVersion).toBe(7);
  });

  it('takes its last change back, exactly, until something else changes', async () => {
    const { a, id, m: start } = await mashup();
    await a.patch(`/api/mashups/${id}`, { settings: { musicTrack: 'tension' } }).expect(200);
    const { m, answer } = await asked(a, id, { text: 'Turn it into a roast battle, no music, for YouTube' });
    expect(m.choices.format).toBe('battle');
    expect(m.settings).toMatchObject({ musicTrack: 'none', aspectRatio: '16:9' });
    expect(answer.canUndo).toBe(true);
    // Set by hand in between: that stays.
    await a.patch(`/api/mashups/${id}`, { choices: { targetSec: 9 }, settings: { captionsEnabled: false } }).expect(200);
    const back = (await a.post(`/api/mashups/${id}/copilot/${answer.id}/undo`).expect(200)).body as MashupDto;
    expect(cut(back.clips)).toEqual(cut(start.clips));
    expect(back.choices).toEqual({ ...start.choices, targetSec: 9 });
    expect(back.settings).toEqual({ ...start.settings, musicTrack: 'tension', captionsEnabled: false });
    expect(back.copilot.messages.at(-1)!.notes).toEqual([{ what: 'undone' }]);
    expect(back.copilot.messages.some((x) => x.canUndo)).toBe(false);
    expect((await a.post(`/api/mashups/${id}/copilot/${answer.id}/undo`).expect(409)).body.code).toBe('cant_undo');

    // A cut by hand comes in between.
    const again = await asked(a, id, { action: 'shorten' });
    await a.put(`/api/mashups/${id}/timeline`, { version: again.m.timelineVersion, clips: again.m.clips.slice(0, 3) }).expect(200);
    expect((await read(a, id)).copilot.messages.at(-1)!.canUndo).toBe(false);
    await a.post(`/api/mashups/${id}/copilot/${again.answer.id}/undo`).expect(409);
    // In words, too, and then it says why it didn't.
    expect((await asked(a, id, { text: 'undo that' })).what).toEqual(['cant_undo']);
    await asked(a, id, { action: 'shorten', clipId: again.m.clips[1]!.id });
    const words = await asked(a, id, { text: 'undo that' });
    expect(words.what).toEqual(['undone']);
    expect(cut(words.m.clips)).toEqual(cut(again.m.clips.slice(0, 3)));
  });

  it('changes nothing when it understood nothing, or when nothing can be done', async () => {
    const { a, id, m: start } = await mashup();
    const before = await credits(a);
    for (const [body, what] of [[{ text: 'How is the weather?' }, 'not_understood'], [{ action: 'react' }, 'no_recording'], [{ text: 'make it slow motion' }, 'which_clip'], [{ text: 'replace clip 12' }, 'no_such_clip']] as const) {
      const r = await asked(a, id, body);
      expect(r.what).toEqual([what]);
      expect(r.answer.canUndo).toBe(false);
      expect(r.m).toMatchObject({ timelineVersion: start.timelineVersion, clips: start.clips, choices: start.choices });
    }
    expect(await credits(a)).toBe(before);
  });

  it('does a request once, however often the connection sends it', async () => {
    const { a, id, m: start } = await mashup();
    const key = randomUUID();
    const all = await Promise.all([1, 2, 3].map(() => ask(a, id, { action: 'shorten', clipId: start.clips[1]!.id }, key)));
    expect(all.map((r) => r.status)).toEqual([200, 200, 200]);
    await ask(a, id, { action: 'shorten', clipId: start.clips[1]!.id }, key).expect(200);
    const m = await read(a, id);
    expect(m.clips[1]!.durationMs).toBe(1950);
    expect(m.copilot.messages).toHaveLength(2);
  });

  it('works in Amharic', async () => {
    const { a, id } = await mashup({ language: 'am', clips: false });
    const first = await asked(a, id, { text: 'ያለ ምሕረት የሆነ አዲስ ቪዲዮ ሥራ፣ 12 ሰከንድ፣ በደጋፊዎች ምላሽ ጨርስ' });
    expect(first.m.choices).toMatchObject({ comedy: 3, targetSec: 12 });
    expect(category(first.m, first.m.clips.at(-1)!)).toBe('fan_reaction');
    const n = first.m.clips.length;
    expect((await asked(a, id, { text: 'ቁራጭ 2ን አስወግድ' })).m.clips).toHaveLength(n - 1);
  });

  it('keeps out strangers, insults and empty mashups', async () => {
    const { a, id } = await mashup();
    const stranger = await fan(app, prisma);
    await ask(stranger.a, id, { action: 'funnier' }).expect(403);
    await stranger.a.post(`/api/mashups/${id}/copilot/x/undo`).expect(403);
    expect((await ask(a, id, { text: 'I will kill you, come outside' })).status).toBe(422);
    expect((await read(a, id)).copilot.messages).toEqual([]);
    const empty = ((await a.post('/api/mashups', { language: 'en', aspectRatio: '9:16' }).expect(201)).body as MashupDto).id;
    expect((await ask(a, empty, { text: 'make a video' }).expect(422)).body.code).toBe('no_moments');
    await ask(a, id, {}).expect(400);
    await ask(a, id, { text: 'funnier', action: 'funnier' }).expect(400);
  });

  it('goes with the mashup when that is deleted, and is in its creator’s copy of their data', async () => {
    const { a, id } = await mashup();
    await asked(a, id, { text: 'make it funnier' });
    const mine = (await a.get('/api/me/export').expect(200)).body as { projects: { id: string; copilotMessages: { text: string | null }[] }[] };
    expect(mine.projects.find((p) => p.id === id)!.copilotMessages[0]!.text).toBe('make it funnier');
    await a.delete(`/api/studio/projects/${id}`).expect(200);
    expect(await prisma.copilotMessage.count({ where: { projectId: id } })).toBe(0);
  });
});

describe('the copilot, with an AI', () => {
  const usage = { inputTokens: 100, outputTokens: 50, costMicrosUsd: 900 };
  const info = { name: 'fake', model: 'fake-1', isDevelopment: false };
  const restore: (() => void)[] = [];
  afterEach(() => restore.splice(0).forEach((f) => f()));
  /** An AI that gives these answers, one after the other. */
  function answering(...replies: (object | Error)[]) {
    for (const c of [app, worker]) {
      const text = c.get(TEXT_PROVIDER) as TextProvider;
      const real = text.info;
      Object.defineProperty(text, 'info', { value: info, configurable: true });
      restore.push(() => Object.defineProperty(text, 'info', { value: real, configurable: true }));
    }
    const spy = vi.spyOn(worker.get(TEXT_PROVIDER) as TextProvider, 'generate');
    for (const r of replies) r instanceof Error ? spy.mockRejectedValueOnce(r) : spy.mockResolvedValueOnce({ data: r, info, usage } as never);
    return spy;
  }
  const reply = (over: object) => ({ reply: 'Now it hurts in the right place.', startOver: false, undo: false, direction: [], edits: [], ...over });
  const edit = (over: object) => ({ do: 'change', clip: '', moment: '', place: 0, want: '', set: [], ...over });
  async function done(a: Agent, id: string, body: object) {
    const { m } = await asked(a, id, body);
    expect(m.copilot.job).toMatchObject({ status: 'QUEUED' });
    await work(m.copilot.job!.id);
    const after = await read(a, id);
    return { m: after, answer: after.copilot.messages.at(-1)!, what: after.copilot.messages.at(-1)!.notes.map((n) => n.what), job: await prisma.generationJob.findUniqueOrThrow({ where: { id: m.copilot.job!.id } }) };
  }

  it('carries out what it writes: words, order, effects and the direction', async () => {
    const { a, id, m: start } = await mashup();
    const before = await credits(a);
    const spy = answering(
      reply({
        direction: [{ field: 'music', value: 'tension' }, { field: 'voices', value: 'one' }],
        edits: [
          edit({ clip: 'c2', set: [{ field: 'caption', value: 'He had one job' }, { field: 'effect', value: 'freeze' }, { field: 'say', value: 'One job… and *this*.' }] }),
          edit({ do: 'move', clip: 'c4', place: 1 }),
          edit({ do: 'remove', clip: 'c3' }),
          edit({ do: 'add', moment: 'm8', place: 0, set: [{ field: 'caption', value: 'The last word' }] }),
        ],
      }),
    );
    const { m, answer, job } = await done(a, id, { text: 'Make this one hurt more', clipId: start.clips[1]!.id });
    expect(m.clips.map((c) => c.caption)).toEqual(['', 'Mine', 'He had one job', 'The last word']);
    expect(m.clips.slice(0, 3).map((c) => c.id)).toEqual([3, 0, 1].map((i) => start.clips[i]!.id));
    expect(m.clips[2]).toMatchObject({ effect: 'freeze', say: 'One job… and *this*.' });
    expect(m.clips[3]!.momentId).toBe(start.sources[0]!.moments[7]!.id);
    expect(m.settings.musicTrack).toBe('tension');
    expect(m.choices.voices).toBe('one');
    expect(answer).toMatchObject({ text: 'Now it hurts in the right place.', canUndo: true });
    expect(job).toMatchObject({ status: 'SUCCEEDED', type: 'MASHUP_EDIT', creditsCharged: 1, costMicrosUsd: 900, output: { changed: true, writer: 'ai' } });
    expect(m.copilot).toMatchObject({ job: null, cost: 1 });
    expect(await credits(a)).toBe(before - 1);
    // It was told what it needs: the timeline, the open clip, the request.
    const { prompt, system } = spy.mock.calls[0]![0];
    expect(prompt).toContain('The open clip: c2');
    expect(prompt).toContain('Make this one hurt more');
    expect(prompt).toContain('"caption": "Mine"');
    expect(system).toContain('Never invent scores');
    // And hears what was said before, the next time.
    spy.mockResolvedValueOnce({ data: reply({ undo: true, reply: 'Back to how it was.' }), info, usage } as never);
    const back = await done(a, id, { text: 'No, I liked the old one' });
    expect(spy.mock.calls[1]![0].prompt).toContain('Now it hurts in the right place.');
    expect(cut(back.m.clips)).toEqual(cut(start.clips));
  });

  it('has the whole video written anew by the plan writer, with the request in mind', async () => {
    const { a, id } = await mashup({ clips: false });
    const pick = (moment: string, role: string, caption: string) => ({ moment, role, caption, seconds: 3, say: '', by: 'a', replay: false });
    const spy = answering(
      reply({ startOver: true, direction: [{ field: 'comedy', value: '3' }, { field: 'seconds', value: '10' }] }),
      { storyline: 'A season in ten seconds.', clips: [pick('m1', 'setup', 'United, before'), pick('m2', 'build', 'United, during'), pick('m4', 'punchline', 'United, after')] },
    );
    const { m, what } = await done(a, id, { text: 'A savage Manchester United roast, 10 seconds' });
    expect(spy.mock.calls.map((c) => c[0].task)).toEqual(['copilot', 'mashup']);
    expect(spy.mock.calls[1]![0].prompt).toContain('A savage Manchester United roast');
    expect(m).toMatchObject({ storyline: 'A season in ten seconds.', choices: { comedy: 3, targetSec: 10 } });
    expect(m.clips.map((c) => c.caption)).toEqual(['United, before', 'United, during', 'United, after']);
    expect(what).toEqual(['planned', 'comedy', 'length']);
  });

  it('refuses made-up scores, clips that aren’t there and the wrong language; then the rules answer, for nothing', async () => {
    const { a, id, m: start } = await mashup();
    const before = await credits(a);
    const spy = answering(
      reply({ edits: [edit({ clip: 'c1', set: [{ field: 'caption', value: 'It ended 7-0' }] })] }),
      reply({ edits: [edit({ clip: 'c44', set: [{ field: 'caption', value: 'ምን ጉድ ነው ይህ' }] })] }),
    );
    const { m, what, answer, job } = await done(a, id, { action: 'funnier' });
    expect(spy.mock.calls[1]![0].prompt).toContain('names a score nobody gave: 7–0');
    expect(JSON.stringify(m.clips)).not.toContain('7-0');
    expect(what).toContain('effects');
    expect(answer.text).toBeNull();
    expect(m.clips[0]!.caption).toBe('Mine');
    expect(m.timelineVersion).toBe(start.timelineVersion + 1);
    expect(job.output).toEqual({ changed: true, writer: 'rules' });
    expect(await credits(a)).toBe(before);
  });

  it('answers by the rules when the AI is away, and gives the credit back when nothing came of it', async () => {
    const { a, id, m: start } = await mashup();
    const before = await credits(a);
    const spy = answering(new Error('away'));
    expect((await done(a, id, { text: 'Shorten clip 2' })).m.clips[1]!.durationMs).toBe(1950);
    spy.mockResolvedValueOnce({ data: reply({ reply: 'There is no goal in this footage.' }), info, usage } as never);
    const none = await done(a, id, { text: 'Show the bicycle kick' });
    expect(none.answer).toMatchObject({ text: 'There is no goal in this footage.', notes: [], canUndo: false });
    expect(none.m.timelineVersion).toBe(start.timelineVersion + 1);
    expect(await credits(a)).toBe(before);
  });

  it('does it once, also when the worker stops right after doing it; and gives the credit back when it fails', async () => {
    const { a, id, m: start } = await mashup();
    const before = await credits(a);
    const spy = answering(reply({ edits: [edit({ do: 'shorten', clip: 'c2' })] }));
    const { m, job } = await done(a, id, { text: 'Shorter there' });
    expect(m.clips[1]!.durationMs).toBe(1950);
    await prisma.generationJob.update({ where: { id: job.id }, data: { status: 'QUEUED', finishedAt: null } });
    await work(job.id);
    expect(await read(a, id)).toMatchObject({ clips: m.clips, timelineVersion: start.timelineVersion + 1, copilot: { messages: m.copilot.messages } });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(await credits(a)).toBe(before - 1);

    spy.mockResolvedValueOnce({ data: reply({ edits: [edit({ do: 'shorten', clip: 'c1' })] }), info, usage } as never);
    vi.spyOn(worker.get(MashupsService), 'replaceTimeline').mockRejectedValue(new Error('the database went away'));
    const failing = (await asked(a, id, { text: 'And the first one' })).m.copilot.job!;
    await work(failing.id).catch(() => undefined);
    const after = await read(a, id);
    expect(after.copilot.job).toMatchObject({ status: 'FAILED' });
    expect(after.clips).toEqual(m.clips);
    expect(after.copilot.messages.at(-1)!.from).toBe('creator');
    expect(await credits(a)).toBe(before - 1);
  });

  it('keeps hands off the timeline while it works, and can be stopped', async () => {
    const { a, id, m: start } = await mashup();
    const before = await credits(a);
    answering();
    const { m } = await asked(a, id, { text: 'Make it funnier' });
    expect(await credits(a)).toBe(before - 1);
    await a.put(`/api/mashups/${id}/timeline`, { version: m.timelineVersion, clips: m.clips }).expect(409);
    await ask(a, id, { text: 'And shorter' }).expect(409);
    await ask(a, id, { action: 'shorten' }).expect(409);
    await a.post(`/api/jobs/${m.copilot.job!.id}/cancel`);
    await work(m.copilot.job!.id);
    const after = await read(a, id);
    expect(after.clips).toEqual(start.clips);
    expect(after.copilot.job).toBeNull();
    expect(await credits(a)).toBe(before);
  });

  it('does small things at once also here, without the AI', async () => {
    const { a, id, m: start } = await mashup();
    const spy = answering();
    const { m, what } = await asked(a, id, { action: 'replace', clipId: start.clips[1]!.id });
    expect(what).toEqual(['replaced']);
    expect(m.copilot.job).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('what the copilot made', () => {
  it('is what the finished video shows', async () => {
    matchFootage(`${dir}/derby.mp4`, { seconds: 16, roars: [3, 10] });
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 100);
    const id = ((await f.a.post('/api/mashups', { language: 'en', aspectRatio: '16:9' }).expect(201)).body as MashupDto).id;
    const file = readFileSync(`${dir}/derby.mp4`);
    const start = await f.a.post(`/api/mashups/${id}/sources`, { type: 'upload', name: 'derby.mp4', bytes: file.length, rights: true }).expect(201);
    const url = `/api/mashups/${id}/sources/${start.body.sourceId}`;
    await f.a.raw.put(`${url}/parts/0`).set('X-Requested-With', 'sceneai').set('Content-Type', 'application/octet-stream').send(file).expect(200);
    await work(((await f.a.post(`${url}/complete`).expect(200)).body as MashupDto).sources[0]!.job!.id);
    await asked(f.a, id, { text: 'Make a funny video, 8 seconds' });
    await asked(f.a, id, { action: 'funnier' });
    const { m } = await asked(f.a, id, { text: 'make it 6 seconds and write "Top of the league" on clip 1' });
    expect(m.clips[0]!.caption).toBe('Top of the league');
    const res = await f.a.post(`/api/mashups/${id}/render`).set('Idempotency-Key', randomUUID()).expect(201);
    await worker.get(RenderProcessor).process(res.body.id, 2, 2);
    const render = await prisma.renderJob.findUniqueOrThrow({ where: { id: res.body.id }, include: { output: true } });
    expect(render.status).toBe('SUCCEEDED');
    const out = path.join(dir, 'out.mp4');
    writeFileSync(out, await worker.get(MediaService).storage.get(render.output!.storageKey));
    const { seconds } = streams(out);
    expect(Math.abs(seconds - clipsTotalMs(m.clips) / 1000)).toBeLessThan(0.3);
  }, 90_000);
});
