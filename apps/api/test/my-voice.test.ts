import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { defaultVideoSettings, lookBrand, voiceConsentText } from '@sceneai/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { ProviderError, VOICE_CLONE_PROVIDER, type VoiceCloneProvider } from '../src/modules/ai/types';
import { MediaService } from '../src/modules/media/media.service';
import { buildAss } from '../src/modules/render/ass';
import { buildMatchdayAss } from '../src/modules/render/look';
import { MaintenanceProcessor } from '../src/modules/render/maintenance.processor';
import { MediaProcessor } from '../src/modules/render/media.processor';
import { RenderProcessor } from '../src/modules/render/render.processor';
import { layout } from '../src/modules/render/renderer';
import { WorkerModule } from '../src/worker.module';
import { bootApp, clubId, fan, grant, PASSWORD, shutdown } from './helpers';

let app: INestApplication;
let worker: INestApplicationContext;
let prisma: PrismaService;
const dir = mkdtempSync(path.join(os.tmpdir(), 'my-voice-'));
/** A steady "voice" of a given length, as a browser records it. */
const take = (secs: number) => {
  const f = path.join(dir, `t${secs}.webm`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=f=220:d=${secs}`, '-c:a', 'libopus', f]);
  return readFileSync(f);
};
let consent: Buffer;
let sample: Buffer;

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  worker = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
  consent = take(5);
  sample = take(14);
});
afterAll(async () => {
  await worker.close();
  await shutdown(app);
});
afterEach(() => vi.restoreAllMocks());

type Fan = Awaited<ReturnType<typeof fan>>;
const clone = () => worker.get<VoiceCloneProvider>(VOICE_CLONE_PROVIDER, { strict: false });
const send = (f: Fan, over: { fields?: Record<string, string>; consent?: Buffer | null; sample?: Buffer | null } = {}) => {
  let r = f.a.raw.post('/api/me/voice').set('X-Requested-With', 'sceneai');
  for (const [k, v] of Object.entries({ speakerName: 'Abebe Kebede', language: 'en', ownVoice: 'true', ...over.fields })) r = r.field(k, v);
  if (over.consent !== null) r = r.attach('consent', over.consent ?? consent, 'consent.webm');
  if (over.sample !== null) r = r.attach('sample', over.sample ?? sample, 'sample.webm');
  return r;
};
/** Runs the newest voice job in the worker (its last attempt). */
async function build(userId: string) {
  const job = await prisma.generationJob.findFirstOrThrow({ where: { userId, type: 'VOICE_PROFILE' }, orderBy: { createdAt: 'desc' } });
  await worker.get(MediaProcessor).process(job.id, 3, 3);
}
async function saved(f: Fan) {
  await send(f).expect(201);
  await build(f.id);
  return prisma.voiceProfile.findUniqueOrThrow({ where: { activeUserId: f.id } });
}
const readable = async (id: string) => {
  const a = await prisma.mediaAsset.findUniqueOrThrow({ where: { id } });
  return !a.deletedAt && (await worker.get(MediaService).read(a).then(() => true, () => false));
};
async function video(f: Fan) {
  const res = await f.a
    .post('/api/video/projects', { idea: 'Our fans sing all the way home after the derby', format: 'derby_roast', durationSec: 15, language: 'en', humorStyle: 'savage_friendly', aspectRatio: '9:16', clubId: await clubId(prisma, 'saint-george'), rivalClubId: await clubId(prisma, 'ethiopian-coffee'), fixtureId: null })
    .set('Idempotency-Key', `voice-${Date.now()}-${Math.random().toString(36).slice(2)}`)
    .expect(201);
  await worker.get(MediaProcessor).process(res.body.job.id, 1, 3);
  return res.body.project.id as string;
}
const narrator = (f: Fan, id: string, voiceId: string) => f.a.patch(`/api/video/projects/${id}`, { settings: { voiceId } });

describe('my voice', () => {
  it('saves a voice from the consent and the sample, keeps only the consent, and lets its owner hear it', async () => {
    const f = await fan(app, prisma);
    expect((await f.a.get('/api/me/voice')).body).toEqual({ available: true, development: true, company: 'SceneAi', voice: null });
    const res = await send(f).expect(201);
    expect(res.body.voice).toMatchObject({ status: 'PENDING', language: 'en', speakerName: 'Abebe Kebede' });
    const made = vi.spyOn(clone(), 'create');
    const before = await prisma.voiceProfile.findUniqueOrThrow({ where: { activeUserId: f.id } });
    expect(before.consentText).toBe('I Abebe Kebede am aware that recordings of my voice will be used by SceneAi to create and use a synthetic version of my voice.');
    await build(f.id);
    // The service got both recordings, as clean WAVs of the right length.
    const sent = made.mock.calls[0]![0];
    expect([sent.consent, sent.sample].map((b) => b.subarray(0, 4).toString())).toEqual(['RIFF', 'RIFF']);
    const after = await prisma.voiceProfile.findUniqueOrThrow({ where: { activeUserId: f.id } });
    expect(after).toMatchObject({ status: 'READY', sampleAssetId: null });
    expect(await readable(before.sampleAssetId!)).toBe(false);
    expect(await readable(after.consentAssetId!)).toBe(true);
    // The service's id never reaches the browser.
    const dto = await f.a.get('/api/me/voice');
    expect(dto.body.voice.status).toBe('READY');
    expect(JSON.stringify(dto.body)).not.toContain(after.externalVoiceId!);
    const heard = await f.a.get('/api/me/voice/test?language=am').buffer(true).parse((r, cb) => { const c: Buffer[] = []; r.on('data', (d: Buffer) => c.push(d)); r.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
    expect((heard.body as Buffer).subarray(0, 4).toString()).toBe('RIFF');
  });

  it('refuses without the confirmation, a name, both recordings, or enough of them; charges nothing', async () => {
    const f = await fan(app, prisma);
    const code = async (r: ReturnType<typeof send>) => { const x = await r; return [x.status, x.body.code]; };
    expect(await code(send(f, { fields: { ownVoice: 'false' } }))).toEqual([400, 'voice_consent']);
    expect(await code(send(f, { fields: { speakerName: '<b>1' } }))).toEqual([400, 'my_voice_name']);
    expect(await code(send(f, { sample: null }))).toEqual([400, 'voice_missing']);
    expect(await code(send(f, { sample: take(4) }))).toEqual([400, 'my_voice_sample_length']);
    expect(await code(send(f, { consent: take(34) }))).toEqual([400, 'my_voice_consent_length']);
    expect(await code(send(f, { sample: Buffer.from('not audio at all') }))).toEqual([400, 'voice_unreadable']);
    expect(await prisma.voiceProfile.count({ where: { userId: f.id } })).toBe(0);
    expect(await prisma.mediaAsset.count({ where: { ownerId: f.id, provider: 'voice-profile' } })).toBe(0);
    await f.a.raw.get('/api/me/voice/test').set('X-Requested-With', 'sceneai').expect(409);
  });

  it('speaks a video’s voice-overs in its owner’s voice only', async () => {
    const [f, other] = [await fan(app, prisma), await fan(app, prisma)];
    await grant(prisma, f.id, 50);
    const id = await video(f);
    expect((await narrator(f, id, 'my_voice')).body.code).toBe('my_voice_not_ready');
    // Someone else's saved voice is no help: only the project owner's counts.
    await saved(other);
    expect((await narrator(f, id, 'my_voice')).status).toBe(409);
    await other.a.patch(`/api/video/projects/${id}`, { settings: { voiceId: 'my_voice' } }).expect(403);
    const mine = await saved(f);
    await narrator(f, id, 'my_voice').expect(200);
    const speak = vi.spyOn(clone(), 'synthesize');
    const job = await f.a.post(`/api/video/projects/${id}/assets`).set('Idempotency-Key', `assets-${id}`).expect(201);
    await worker.get(MediaProcessor).process(job.body.id, 1, 3);
    expect(speak.mock.calls.length).toBeGreaterThan(0);
    expect(new Set(speak.mock.calls.map((c) => c[0].externalId))).toEqual(new Set([mine.externalVoiceId]));
    const scenes = await prisma.contentScene.findMany({ where: { projectId: id }, include: { voice: true } });
    // In the conversation, only the fan's own lines are in the saved voice; the rival has another.
    const talk = scenes.map((s) => s.lines as { speaker: string; text: string }[] | null).find((l) => l)!;
    const mineSaid = speak.mock.calls.map((c) => c[0].text);
    for (const l of talk) expect(mineSaid.includes(l.text), l.text).toBe(l.speaker === 'hero');
    expect(scenes.find((s) => s.lines)!.voice!.prompt).toMatch(/^my_voice\|/); // the video says AI VOICE
    expect(scenes.every((s) => s.voice?.provider === 'dev-voice-stand-in')).toBe(true);
    // Deleting the voice stops new voice-overs in it; the ones already made stay in the video.
    await f.a.delete('/api/me/voice').expect(200);
    const again = await f.a.post(`/api/video/projects/${id}/scenes/${scenes[0]!.id}/regenerate`, { what: 'voice' }).set('Idempotency-Key', `again-${id}`);
    expect([again.status, again.body.code]).toEqual([409, 'my_voice_not_ready']);
    expect((await prisma.contentScene.findUniqueOrThrow({ where: { id: scenes[0]!.id } })).voiceAssetId).toBe(scenes[0]!.voiceAssetId);
  }, 60_000);

  it('deletes the recordings at once and the service’s copy until it is really gone', async () => {
    const f = await fan(app, prisma);
    const p = await saved(f);
    const gone = vi.spyOn(clone(), 'remove').mockRejectedValue(new ProviderError('azure down', 'dev', true));
    expect((await f.a.delete('/api/me/voice').expect(200)).body.voice).toBeNull();
    expect(await readable(p.consentAssetId!)).toBe(false);
    // The name and sentence go too, even while the service still has to be told.
    await worker.get(MaintenanceProcessor).process('voice-cleanup');
    expect(await prisma.voiceProfile.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ status: 'REMOVING', speakerName: '', consentText: '', activeUserId: null });
    expect(gone).toHaveBeenCalledWith(p.id);
    gone.mockResolvedValue(undefined);
    await worker.get(MaintenanceProcessor).process('voice-cleanup');
    expect(await prisma.voiceProfile.findUnique({ where: { id: p.id } })).toBeNull();
  });

  it('can be deleted, but not made or used, when the feature is switched off', async () => {
    const f = await fan(app, prisma);
    await saved(f);
    const api = app.get<VoiceCloneProvider>(VOICE_CLONE_PROVIDER, { strict: false });
    Object.defineProperty(api, 'available', { value: false, configurable: true });
    try {
      expect((await f.a.get('/api/me/voice')).body).toMatchObject({ available: false, voice: { status: 'READY' } });
      expect((await send(f)).body.code).toBe('my_voice_unavailable');
      expect((await f.a.delete('/api/me/voice').expect(200)).body.voice).toBeNull();
    } finally {
      Object.defineProperty(api, 'available', { value: true, configurable: true });
    }
  });

  it('deletes a voice removed while it was being made, the old one when it is replaced, and all of it with the account', async () => {
    const f = await fan(app, prisma);
    await send(f).expect(201);
    const first = await prisma.voiceProfile.findUniqueOrThrow({ where: { activeUserId: f.id } });
    const remove = vi.spyOn(clone(), 'remove');
    vi.spyOn(clone(), 'create').mockImplementationOnce(async () => {
      await f.a.delete('/api/me/voice').expect(200);
      return { externalId: 'made-too-late' };
    });
    await build(f.id);
    expect(remove).toHaveBeenCalledWith(first.id);
    expect((await f.a.get('/api/me/voice')).body.voice).toBeNull();

    const second = await saved(f);
    const third = await saved(f);
    expect(third.id).not.toBe(second.id);
    expect(await prisma.voiceProfile.findUniqueOrThrow({ where: { id: second.id } })).toMatchObject({ status: 'REMOVING' });

    await f.a.raw.delete('/api/me').set('X-Requested-With', 'sceneai').send({ password: PASSWORD, confirm: 'DELETE' }).expect(200);
    await worker.get(MaintenanceProcessor).process('voice-cleanup');
    expect(remove).toHaveBeenCalledWith(third.id);
    expect(await prisma.voiceProfile.count({ where: { userId: f.id } })).toBe(0);
    expect(await readable(third.consentAssetId!)).toBe(false);
  });

  it('says why a voice could not be made, and keeps none of the recordings', async () => {
    const f = await fan(app, prisma);
    await send(f, { fields: { language: 'am' } }).expect(201);
    const p = await prisma.voiceProfile.findUniqueOrThrow({ where: { activeUserId: f.id } });
    expect(p.consentText).toBe(voiceConsentText('am', 'Abebe Kebede', 'SceneAi'));
    vi.spyOn(clone(), 'create').mockRejectedValue(new ProviderError('no match', 'x', false, 'The voice service could not match your consent sentence. Read it exactly as written, or record in English.'));
    await build(f.id);
    expect((await f.a.get('/api/me/voice')).body.voice).toMatchObject({ status: 'FAILED', error: expect.stringContaining('record in English') });
    expect([await readable(p.consentAssetId!), await readable(p.sampleAssetId!)]).toEqual([false, false]);
  });

  it('labels the video AI VOICE in both looks and languages, with or without the watermark, and only then', () => {
    const sc = [0, 1].map(() => ({ durationMs: 3000, transition: 'fade', caption: 'x' }));
    const cues = [{ startMs: 0, endMs: 2900, text: 'x' }];
    for (const lang of ['en', 'am'] as const)
      for (const watermark of [true, false]) {
        const label = lang === 'am' ? 'የAI ድምፅ' : 'AI VOICE';
        const s = { ...defaultVideoSettings(lang), screenText: 'clean' as const };
        const look = (ai: boolean) => buildMatchdayAss(cues, s, 1080, 1920, watermark, lookBrand(null, null, lang), layout(sc), ai);
        const classic = (ai: boolean) => buildAss(cues, s, 1080, 1920, watermark, ai ? lang : null);
        for (const make of [look, classic]) {
          expect(make(true)).toMatch(new RegExp(`^Dialogue: .*,AiVoice,.*${label}$`, 'm'));
          expect(make(false)).not.toContain(label);
        }
      }
  });

  it('shows the label in a rendered video whose voice-over is the saved voice', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 100);
    await saved(f);
    const id = await video(f);
    // Top right, under the watermark: the same frame with a built-in narrator, then with the saved voice.
    const corner = async (voiceId: string) => {
      await narrator(f, id, voiceId).expect(200);
      const r = await f.a.post(`/api/video/projects/${id}/render`).set('Idempotency-Key', `r-${voiceId}-${id}`).expect(201);
      await worker.get(RenderProcessor).process(r.body.id, 1, 2);
      const job = (await f.a.get(`/api/jobs/${r.body.id}`)).body;
      expect(job.status).toBe('SUCCEEDED');
      const out = path.join(dir, `${voiceId}.mp4`);
      await worker.get(MediaService).downloadTo(await prisma.mediaAsset.findUniqueOrThrow({ where: { id: job.output.id } }), out);
      // The label's box at 720 px wide: right-aligned 32 px in, one line below the watermark.
      const raw = execFileSync('ffmpeg', ['-v', 'error', '-ss', '1', '-i', out, '-frames:v', '1', '-vf', 'crop=70:14:612:75,format=gray', '-f', 'rawvideo', '-']);
      return raw.filter((v) => v > 200).length / raw.length; // white letters
    };
    const [builtIn, own] = [await corner('commentator_en'), await corner('my_voice')];
    expect(builtIn).toBeLessThan(0.02);
    expect(own).toBeGreaterThan(0.15);
  }, 120_000);
});
