import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { type Scene, totalDurationMs } from '@sceneai/shared';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { MediaService } from '../src/modules/media/media.service';
import { MediaProcessor } from '../src/modules/render/media.processor';
import { RenderProcessor } from '../src/modules/render/render.processor';
import { layout } from '../src/modules/render/renderer';
import { WorkerModule } from '../src/worker.module';
import { agent, bootApp, clubId, fan, grant, shutdown } from './helpers';

let app: INestApplication;
let worker: INestApplicationContext;
let prisma: PrismaService;
let dir: string;

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  worker = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
  dir = await mkdtemp(path.join(os.tmpdir(), 'own-voice-'));
});
afterAll(async () => {
  await worker.close();
  await shutdown(app);
});

type Fan = Awaited<ReturnType<typeof fan>>;
type SceneDto = { id: string; durationMs: number; transition: Scene['transition']; narration: string; voiceAssetId: string | null; ownVoice: boolean; voice: { durationMs: number; mime: string } | null };

async function video(a: Fan['a']) {
  const res = await a
    .post('/api/video/projects', { idea: 'Our fans sing all the way home after the derby', format: 'derby_roast', durationSec: 15, language: 'en', humorStyle: 'savage_friendly', aspectRatio: '9:16', clubId: await clubId(prisma, 'saint-george'), rivalClubId: await clubId(prisma, 'ethiopian-coffee'), fixtureId: null })
    .set('Idempotency-Key', `voice-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  expect(res.status).toBe(201);
  await worker.get(MediaProcessor).process(res.body.job.id, 1, 3);
  return res.body.project.id as string;
}

/** A "recording": silence, a tone (a stand-in for a voice) at a quiet level, silence; encoded as a browser or phone would. */
function take(name: string, opts: { tone?: number; secs?: number; lead?: number; tail?: number; level?: number; args: string[] }) {
  const file = path.join(dir, name);
  const { tone = 440, secs = 2, lead = 0.8, tail = 1.2, level = 0.05 } = opts;
  execFileSync('ffmpeg', [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', `anullsrc=r=48000:cl=mono:d=${lead}`,
    '-f', 'lavfi', '-i', `sine=frequency=${tone}:duration=${secs}:sample_rate=48000`,
    '-f', 'lavfi', '-i', `anullsrc=r=48000:cl=mono:d=${tail}`,
    '-filter_complex', `[1]volume=${level}[t];[0][t][2]concat=n=3:v=0:a=1`,
    ...opts.args, file,
  ]);
  return file;
}

const send = (a: Fan['a'], id: string, sceneId: string, file: Buffer | null, name = 'take.webm', ownVoice = 'true') => {
  const r = a.raw.post(`/api/video/projects/${id}/scenes/${sceneId}/voice`).set('X-Requested-With', 'sceneai').field('ownVoice', ownVoice);
  return file ? r.attach('file', file, name) : r;
};

/** Integrated loudness (LUFS), from FFmpeg's EBU R128 summary (printed on stderr). */
const lufs = (file: string) => Number(/Summary:[\s\S]*?I:\s+(-?[\d.]+) LUFS/.exec(spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128', '-f', 'null', '-']).stderr.toString())?.[1] ?? NaN);

describe('the fan’s own voice', () => {
  it('records it on a scene: silence trimmed, levelled to the generated voices, free, and the scene grows to fit', async () => {
    const f = await fan(app, prisma);
    const id = await video(f.a);
    const before = (await f.a.get(`/api/video/projects/${id}`)).body;
    const est = (await f.a.get(`/api/video/projects/${id}/estimate`)).body;
    const credits = (await f.a.get('/api/me')).body.credits;
    const scene = before.scenes[0] as SceneDto;
    const webm = await readFile(take('long.webm', { secs: 4, args: ['-c:a', 'libopus'] }));

    // Only with the fan's word that it is their own voice.
    const unconfirmed = await send(f.a, id, scene.id, webm, 'take.webm', 'false');
    expect(unconfirmed.status).toBe(400);
    expect(unconfirmed.body.message).toMatch(/your own voice/);

    const res = await send(f.a, id, scene.id, webm).expect(201);
    const s = res.body.scenes[0] as SceneDto;
    expect(s.ownVoice).toBe(true);
    expect(s.voice!.mime).toBe('audio/wav');
    // 4 s of voice, plus the 0.1 s and 0.2 s kept at its ends: the 2 s of silence around it are gone.
    expect(Math.abs(s.voice!.durationMs - 4300)).toBeLessThan(120);
    // The scene grows to fit the line and a breath, within the video's 15 s.
    const spare = 15000 - totalDurationMs(before.scenes);
    expect(s.durationMs).toBe(Math.max(scene.durationMs, Math.min(s.voice!.durationMs + 600, scene.durationMs + spare)));
    // Levelled like the generated voices (-20 LUFS), though it was recorded quietly.
    const asset = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: s.voiceAssetId! } });
    expect(asset).toMatchObject({ kind: 'AUDIO', source: 'UPLOAD', provider: 'own-voice', ownerId: f.id });
    const wav = path.join(dir, 'stored.wav');
    await worker.get(MediaService).downloadTo(asset, wav);
    expect(Math.abs(lufs(wav) - -20)).toBeLessThan(1.5);
    // Free, and one voice-over fewer to make.
    expect((await f.a.get('/api/me')).body.credits).toBe(credits);
    expect((await f.a.get(`/api/video/projects/${id}/estimate`)).body.missingVoices).toBe(est.missingVoices - 1);
  });

  it('never makes the video longer than asked for, whether its scenes fade or cut', async () => {
    const f = await fan(app, prisma);
    const webm = await readFile(take('longer.webm', { secs: 9, args: ['-c:a', 'libopus'] }));
    const id = await video(f.a);
    for (const transition of ['fade', 'cut'] as const) {
      // Room for a little more, not for all of it.
      const { scenes } = (await f.a.get(`/api/video/projects/${id}`)).body as { scenes: SceneDto[] };
      await prisma.contentScene.updateMany({ where: { projectId: id }, data: { transition, durationMs: Math.floor(13_000 / scenes.length) } });
      const res = await send(f.a, id, scenes[1]!.id, webm).expect(201);
      expect(totalDurationMs(res.body.scenes), transition).toBe(15_000);
    }
  });

  it('reads what phones and browsers record: MP3, M4A, OGG, WAV, and the sound of an MP4 video', async () => {
    const f = await fan(app, prisma);
    const id = await video(f.a);
    const sceneId = (await f.a.get(`/api/video/projects/${id}`)).body.scenes[1].id;
    const files: [string, string[]][] = [
      ['take.mp3', ['-c:a', 'libmp3lame']],
      ['take.m4a', ['-c:a', 'aac']],
      ['take.ogg', ['-c:a', 'libvorbis']],
      ['take.wav', []],
    ];
    for (const [name, args] of files) {
      const res = await send(f.a, id, sceneId, await readFile(take(name, { args })), name);
      expect(res.status, name).toBe(201);
      expect(Math.abs(res.body.scenes[1].voice.durationMs - 2300), name).toBeLessThan(120);
    }
    const mp4 = path.join(dir, 'clip.mp4');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=green:s=64x64:d=3', '-i', take('clip.wav', { args: [] }), '-shortest', '-c:v', 'libx264', '-c:a', 'aac', mp4]);
    const res = await send(f.a, id, sceneId, await readFile(mp4), 'clip.mp4').expect(201);
    expect(res.body.scenes[1].ownVoice).toBe(true);
  });

  it('refuses what is not a voice recording, someone else’s video and signed-out requests', async () => {
    const f = await fan(app, prisma);
    const id = await video(f.a);
    const sceneId = (await f.a.get(`/api/video/projects/${id}`)).body.scenes[0].id;
    const refuse = async (body: Buffer | null, name: string, message: RegExp) => {
      const res = await send(f.a, id, sceneId, body, name);
      expect(res.status, name).toBe(400);
      expect(res.body.message, name).toMatch(message);
    };
    // Formats that could make FFmpeg open other files, and things that are not audio at all.
    await refuse(Buffer.from('#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\n/etc/hostname\n#EXT-X-ENDLIST\n'), 'evil.m3u8', /not a recording we can use/);
    await refuse(Buffer.from('ffconcat version 1.0\nfile /etc/passwd\n'), 'evil.ffconcat', /not a recording we can use/);
    await refuse(Buffer.from('#EXTM3U\nhttp://example.com/a.mp3\n'), 'remote.m3u', /not a recording we can use/);
    const png = path.join(dir, 'pic.png');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=32x32', '-frames:v', '1', png]);
    await refuse(await readFile(png), 'pic.png', /not a recording we can use/);
    await refuse(Buffer.from('just some text'), 'notes.txt', /not a recording we can use/);
    // Nothing to hear, too long, nothing sent.
    await refuse(await readFile(take('silent.webm', { level: 0, args: ['-c:a', 'libopus'] })), 'silent.webm', /couldn't hear anything/);
    await refuse(await readFile(take('long.ogg', { secs: 24, args: ['-c:a', 'libvorbis'] })), 'long.ogg', /under 20 seconds/);
    await refuse(null, 'none', /Record your voice/);
    // Someone else's video; nobody signed in.
    const other = await fan(app, prisma);
    expect((await send(other.a, id, sceneId, await readFile(take('mine.wav', { args: [] })), 'mine.wav')).status).toBe(403);
    expect((await send(agent(app), id, sceneId, await readFile(take('anon.wav', { args: [] })), 'anon.wav')).status).toBe(401);
    expect((await f.a.get(`/api/video/projects/${id}`)).body.scenes[0].voiceAssetId).toBeNull();
  });

  it('keeps the recording when the script or the voice changes (a generated voice-over goes), and takes it off on request', async () => {
    const f = await fan(app, prisma);
    const id = await video(f.a);
    const scenes = (await f.a.get(`/api/video/projects/${id}`)).body.scenes as SceneDto[];
    const mine = (await send(f.a, id, scenes[0]!.id, await readFile(take('keep.webm', { args: ['-c:a', 'libopus'] }))).expect(201)).body.scenes[0] as SceneDto;
    // A generated voice-over on scene 2, as the voice job leaves it.
    const generated = await worker.get(MediaService).put({ ownerId: f.id, kind: 'AUDIO', source: 'GENERATED', body: await readFile(take('tts.wav', { args: [] })), mime: 'audio/wav', durationMs: 2300, provider: 'espeak' });
    await prisma.contentScene.update({ where: { id: scenes[1]!.id }, data: { voiceAssetId: generated.id } });

    const edited = (await f.a.patch(`/api/video/projects/${id}/scenes/${scenes[0]!.id}`, { narration: 'What I actually said, typo fixed' }).expect(200)).body.scenes[0] as SceneDto;
    expect(edited).toMatchObject({ voiceAssetId: mine.voiceAssetId, ownVoice: true });
    const stale = (await f.a.patch(`/api/video/projects/${id}/scenes/${scenes[1]!.id}`, { narration: 'New words for the generated voice' }).expect(200)).body.scenes[1] as SceneDto;
    expect(stale.voiceAssetId).toBeNull();

    await prisma.contentScene.update({ where: { id: scenes[1]!.id }, data: { voiceAssetId: generated.id } });
    const revoiced = (await f.a.patch(`/api/video/projects/${id}`, { settings: { voiceId: 'storyteller_en' } }).expect(200)).body.scenes as SceneDto[];
    expect(revoiced[0]).toMatchObject({ voiceAssetId: mine.voiceAssetId, ownVoice: true });
    expect(revoiced[1]!.voiceAssetId).toBeNull();

    const off = (await f.a.delete(`/api/video/projects/${id}/scenes/${scenes[0]!.id}/voice`).expect(200)).body.scenes[0] as SceneDto;
    expect(off).toMatchObject({ voiceAssetId: null, ownVoice: false, voice: null });
  });

  it('puts the recording into the rendered video, in its scene', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 50);
    const id = await video(f.a);
    const first = (await f.a.get(`/api/video/projects/${id}`)).body.scenes[0] as SceneDto;
    // A 1 kHz "voice": easy to find in the mix, under the music and the other scenes' voices.
    await send(f.a, id, first.id, await readFile(take('tone.webm', { tone: 1000, secs: 2.5, level: 0.3, args: ['-c:a', 'libopus'] }))).expect(201);
    const r = await f.a.post(`/api/video/projects/${id}/render`).set('Idempotency-Key', `render-voice-${id}`).expect(201);
    await worker.get(RenderProcessor).process(r.body.id, 1, 2);
    const job = (await f.a.get(`/api/jobs/${r.body.id}`)).body;
    expect(job.status).toBe('SUCCEEDED');
    const out = path.join(dir, 'video.mp4');
    await worker.get(MediaService).downloadTo(await prisma.mediaAsset.findUniqueOrThrow({ where: { id: job.output.id } }), out);
    // Energy at 1 kHz, in 100 ms windows.
    const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', out, '-ac', '1', '-ar', '8000', '-af', 'bandpass=f=1000:width_type=q:w=30', '-f', 's16le', '-']);
    const samples = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2);
    const band = Array.from({ length: Math.floor(samples.length / 800) }, (_, w) => Math.sqrt(samples.slice(w * 800, (w + 1) * 800).reduce((s, v) => s + v * v, 0) / 800));
    const scenes = (await f.a.get(`/api/video/projects/${id}`)).body.scenes as { durationMs: number; transition: string }[];
    const { entries } = layout(scenes.map((s, i) => ({ ...s, transition: i === 0 ? 'fade' : s.transition })));
    const median = (from: number, to: number) => [...band.slice(Math.ceil(from / 100), Math.floor(to / 100))].sort((a, b) => a - b)[Math.floor((to - from) / 200)]!;
    const mine = median(entries[0]!.startMs + 300, entries[0]!.startMs + 2300);
    const elsewhere = median(entries[2]!.startMs + 300, entries[2]!.endMs - 300);
    expect(mine).toBeGreaterThan(elsewhere * 4);
  }, 180_000);
});
