import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defaultVideoSettings, FAN_SCENE_MS, FAN_SCENES, lookBrand, MOMENT_BEAT_MS, PITCH_MOMENTS, stickerBox } from '@sceneai/shared';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { PrismaService } from '../src/common/prisma.service';
import { MediaService } from '../src/modules/media/media.service';
import { MediaProcessor } from '../src/modules/render/media.processor';
import { RenderProcessor } from '../src/modules/render/render.processor';
import { prepareScenes } from '../src/modules/render/prepare';
import { layout, render } from '../src/modules/render/renderer';
import { animationFromText, FAN_SCENE_TEXT, makeRoomForMoments, MOMENT_BEATS, momentFromText, momentSvg, sceneNeeds } from '../src/modules/video/moments';
import { WorkerModule } from '../src/worker.module';
import { bootApp, clubId, fan, grant, shutdown } from './helpers';

let app: INestApplication;
let worker: INestApplicationContext;
let prisma: PrismaService;

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  worker = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
});
afterAll(async () => {
  await worker.close();
  await shutdown(app);
});

async function video(a: Awaited<ReturnType<typeof fan>>['a'], language: 'en' | 'am') {
  const res = await a
    .post('/api/video/projects', {
      idea: 'Our fans sip buna calmly while the rivals draw up a ridiculous derby plan',
      format: 'derby_roast',
      durationSec: 15,
      language,
      humorStyle: 'savage_friendly',
      aspectRatio: '9:16',
      clubId: await clubId(prisma, 'saint-george'),
      rivalClubId: await clubId(prisma, 'ethiopian-coffee'),
      fixtureId: null,
    })
    .set('Idempotency-Key', `moment-${language}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  expect(res.status).toBe(201);
  await worker.get(MediaProcessor).process(res.body.job.id, 1, 3);
  return res.body.project.id as string;
}

describe('pitch moments', () => {
  it('adds three drawn scenes after the selected one, in the video’s language, for free', async () => {
    const f = await fan(app, prisma);
    const id = await video(f.a, 'en');
    const before = (await f.a.get(`/api/video/projects/${id}`)).body;
    const credits = (await f.a.get('/api/me')).body.credits;
    const posters = await prisma.mediaAsset.count({ where: { ownerId: f.id, provider: 'moment-illustrator' } });
    const res = await f.a.post(`/api/video/projects/${id}/moments`, { moment: 'penalty_miss', afterSceneId: before.scenes[0].id }).expect(201);
    const scenes = res.body.scenes as { id: string; caption: string; narration: string; image: { url: string } | null; transition: string; durationMs: number; simulation: unknown }[];
    expect(scenes).toHaveLength(before.scenes.length + 3);
    expect(scenes[0]!.id).toBe(before.scenes[0].id);
    expect(scenes.slice(1, 4).map((s) => s.caption)).toEqual(MOMENT_BEATS.penalty_miss.map((b) => b.caption.en));
    expect(scenes.slice(1, 4).every((s) => s.image && s.narration)).toBe(true);
    expect(scenes.slice(2, 4).map((s) => s.transition)).toEqual(['cut', 'cut']);
    expect(scenes[4]!.id).toBe(before.scenes[1].id); // the rest moved along
    // The three new scenes are animations (their picture is the poster frame), each beat its own length.
    expect(scenes.slice(1, 4).map((s) => s.simulation)).toEqual([0, 1, 2].map((beat) => ({ moment: 'penalty_miss', beat, camera: 'match' })));
    expect(scenes.slice(1, 4).map((s) => s.durationMs)).toEqual([...MOMENT_BEAT_MS]);
    expect(scenes[0]!.simulation).toBeNull();
    expect(await prisma.mediaAsset.count({ where: { ownerId: f.id, provider: 'moment-illustrator' } })).toBe(posters + 3);
    expect((await f.a.get('/api/me')).body.credits).toBe(credits);
  });

  it('speaks Amharic in an Amharic video and refuses more than the scene limit', async () => {
    const f = await fan(app, prisma);
    const id = await video(f.a, 'am');
    const res = await f.a.post(`/api/video/projects/${id}/moments`, { moment: 'keeper_save', afterSceneId: null }).expect(201);
    expect(res.body.scenes.slice(-3).map((s: { caption: string }) => s.caption)).toEqual(MOMENT_BEATS.keeper_save.map((b) => b.caption.am));
    await f.a.post(`/api/video/projects/${id}/moments`, { moment: 'tackle', afterSceneId: null }).expect(201);
    await f.a.post(`/api/video/projects/${id}/moments`, { moment: 'street_party', afterSceneId: null }).expect(201); // 10 scenes
    const over = await f.a.post(`/api/video/projects/${id}/moments`, { moment: 'screamer', afterSceneId: null }).expect(400);
    expect(over.body.message).toMatch(/up to 12/);
    await f.a.post(`/api/video/projects/${id}/moments`, { moment: 'not_a_moment', afterSceneId: null }).expect(400);
  });

  it('keeps a duplicated beat animated, and a redrawn one becomes a picture', async () => {
    const f = await fan(app, prisma);
    const id = await video(f.a, 'en');
    const added = (await f.a.post(`/api/video/projects/${id}/moments`, { moment: 'tackle', afterSceneId: null }).expect(201)).body.scenes;
    const kick = added[added.length - 2];
    const dup = (await f.a.post(`/api/video/projects/${id}/scenes/${kick.id}/duplicate`).expect(201)).body.scenes;
    expect(dup[dup.length - 2].simulation).toEqual({ moment: 'tackle', beat: 1, camera: 'match' });
    const job = await f.a.post(`/api/video/projects/${id}/scenes/${kick.id}/regenerate`, { what: 'image' }).set('Idempotency-Key', `redraw-${kick.id}`).expect(201);
    await worker.get(MediaProcessor).process(job.body.id, 1, 3);
    const after = (await f.a.get(`/api/video/projects/${id}`)).body.scenes.find((s: { id: string }) => s.id === kick.id);
    expect(after.simulation).toBeNull();
    expect(after.imageAssetId).not.toBe(kick.imageAssetId);
    // Using one's own picture does the same.
    const save = added[added.length - 1];
    await f.a.patch(`/api/video/projects/${id}/scenes/${save.id}`, { imageAssetId: after.imageAssetId }).expect(200);
    expect((await f.a.get(`/api/video/projects/${id}`)).body.scenes.find((s: { id: string }) => s.id === save.id).simulation).toBeNull();
  });

  it('renders the moment as real animation, and picture scenes move too', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 50);
    const id = await video(f.a, 'en');
    const added = (await f.a.post(`/api/video/projects/${id}/moments`, { moment: 'penalty_miss', afterSceneId: (await f.a.get(`/api/video/projects/${id}`)).body.scenes[0].id }).expect(201)).body.scenes as { id: string }[];
    // Keep it within the free plan's 15 s: the first picture, then the moment.
    for (const s of added.slice(4)) await f.a.delete(`/api/video/projects/${id}/scenes/${s.id}`).expect(200);
    expect((await f.a.get(`/api/video/projects/${id}`)).body.scenes).toHaveLength(4);
    const r = await f.a.post(`/api/video/projects/${id}/render`).set('Idempotency-Key', `render-moment-${id}`).expect(201);
    await worker.get(RenderProcessor).process(r.body.id, 1, 2);
    const job = (await f.a.get(`/api/jobs/${r.body.id}`)).body;
    expect(job.status).toBe('SUCCEEDED');
    const file = `/tmp/sceneai-test-moment-${id}.mp4`;
    await worker.get(MediaService).downloadTo(await prisma.mediaAsset.findUniqueOrThrow({ where: { id: job.output.id } }), file);

    // Voice-overs may have lengthened scenes while rendering: lay out what was rendered.
    const scenes = (await f.a.get(`/api/video/projects/${id}`)).body.scenes as { durationMs: number; transition: string }[];
    const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v', '-show_entries', 'stream=width,height,nb_read_frames', '-of', 'json', file]).toString()).streams[0];
    const { entries, totalMs } = layout(scenes.map((s, i) => ({ ...s, transition: i === 0 ? 'fade' : s.transition })));
    expect(Math.abs(Number(probe.nb_read_frames) - Math.round((totalMs / 1000) * 30))).toBeLessThanOrEqual(2); // every frame there
    // Measure movement inside the sticker (away from captions and labels): mean pixel change between two moments.
    const box = stickerBox(probe.width, probe.height);
    const crop = `crop=${Math.round(box.w * 0.6)}:${Math.round(box.h * 0.6)}:${Math.round(box.x + box.w * 0.2)}:${Math.round(box.y + box.h * 0.2)},format=gray`;
    const frame = (ms: number) => execFileSync('ffmpeg', ['-v', 'error', '-ss', (ms / 1000).toFixed(3), '-i', file, '-frames:v', '1', '-vf', crop, '-f', 'rawvideo', '-']);
    const change = (a: number, b: number) => {
      const [x, y] = [frame(a), frame(b)];
      return x.reduce((sum, v, i) => sum + Math.abs(v - y[i]!), 0) / x.length;
    };
    const kick = entries[2]!; // the moment's second beat: run-up, strike, dive
    const picture = entries[0]!;
    const animated = change(kick.startMs + 500, kick.startMs + 1500);
    const floating = change(picture.startMs + 700, picture.startMs + 1900);
    expect(animated).toBeGreaterThan(8); // players, ball and camera really move
    expect(floating).toBeGreaterThan(0.5); // the picture card floats
  }, 240_000);

  it('adds the newer moments too, in Amharic', async () => {
    const f = await fan(app, prisma);
    const id = await video(f.a, 'am');
    const res = await f.a.post(`/api/video/projects/${id}/moments`, { moment: 'red_card', afterSceneId: null }).expect(201);
    const last = res.body.scenes.slice(-3) as { caption: string; simulation: unknown }[];
    expect(last.map((s) => s.caption)).toEqual(MOMENT_BEATS.red_card.map((b) => b.caption.am));
    expect(last.map((s) => s.simulation)).toEqual([0, 1, 2].map((beat) => ({ moment: 'red_card', beat, camera: 'match' })));
  });

  it('adds a fan scene off the pitch as one scene, in the video’s language, for free', async () => {
    const f = await fan(app, prisma);
    const id = await video(f.a, 'am');
    const before = (await f.a.get(`/api/video/projects/${id}`)).body;
    const credits = (await f.a.get('/api/me')).body.credits;
    const res = await f.a.post(`/api/video/projects/${id}/moments`, { moment: 'buna_watch', afterSceneId: before.scenes[0].id }).expect(201);
    const scenes = res.body.scenes as { id: string; caption: string; narration: string; image: { url: string } | null; durationMs: number; simulation: unknown }[];
    expect(scenes).toHaveLength(before.scenes.length + 1);
    expect(scenes[1]).toMatchObject({ caption: FAN_SCENE_TEXT.buna_watch.caption.am, narration: FAN_SCENE_TEXT.buna_watch.narration.am, durationMs: FAN_SCENE_MS, simulation: { moment: 'buna_watch', beat: 0, camera: 'match' } });
    expect(scenes[1]!.image).not.toBeNull();
    expect(scenes[2]!.id).toBe(before.scenes[1].id);
    expect((await f.a.get('/api/me')).body.credits).toBe(credits);
    // Its camera can change like any animated scene's; a moment that doesn't exist is refused.
    const closer = await f.a.patch(`/api/video/projects/${id}/scenes/${scenes[1]!.id}`, { camera: 'close' }).expect(200);
    expect(closer.body.scenes[1].simulation).toEqual({ moment: 'buna_watch', beat: 0, camera: 'close' });
    await f.a.post(`/api/video/projects/${id}/moments`, { moment: 'pitch_invasion', afterSceneId: null }).expect(400);
  });

  it('animates a scene in place from its words (free), or with the animation the fan picks', async () => {
    const f = await fan(app, prisma);
    const id = await video(f.a, 'en');
    const before = (await f.a.get(`/api/video/projects/${id}`)).body;
    const credits = (await f.a.get('/api/me')).body.credits;
    const scene = before.scenes[0];
    expect(scene.simulation).toBeNull();
    // A shot: the scene becomes the shot, keeper and crowd reacting; its words stay.
    await f.a.patch(`/api/video/projects/${id}/scenes/${scene.id}`, { visualPrompt: 'Our striker shoots from thirty yards', durationMs: 2000 }).expect(200);
    const shot = (await f.a.post(`/api/video/projects/${id}/scenes/${scene.id}/animate`, {}).expect(201)).body.scenes[0];
    expect(shot).toMatchObject({ id: scene.id, caption: scene.caption, narration: scene.narration, simulation: { moment: 'screamer', beat: 1, camera: 'match' } });
    expect(shot.image.url).not.toBe(scene.image?.url ?? null);
    expect(shot.durationMs).toBe(MOMENT_BEAT_MS[1]); // long enough to play out
    // The fan picks another: their camera choice stays; a fan scene is always beat 0.
    await f.a.patch(`/api/video/projects/${id}/scenes/${scene.id}`, { camera: 'close' }).expect(200);
    const save = (await f.a.post(`/api/video/projects/${id}/scenes/${scene.id}/animate`, { moment: 'keeper_save', beat: 2 }).expect(201)).body.scenes[0];
    expect(save.simulation).toEqual({ moment: 'keeper_save', beat: 2, camera: 'close' });
    const sofa = (await f.a.post(`/api/video/projects/${id}/scenes/${scene.id}/animate`, { moment: 'sofa_scream', beat: 2 }).expect(201)).body.scenes[0];
    expect(sofa.simulation).toEqual({ moment: 'sofa_scream', beat: 0, camera: 'close' });
    expect(sofa.durationMs).toBe(FAN_SCENE_MS);
    expect((await f.a.get('/api/me')).body.credits).toBe(credits);
    // Only the owner can, and only scenes of that video.
    const other = await fan(app, prisma);
    await other.a.post(`/api/video/projects/${id}/scenes/${scene.id}/animate`, {}).expect(403); // as for every video endpoint
    await f.a.post(`/api/video/projects/${id}/scenes/not-a-scene/animate`, {}).expect(404);
  });

  it('matches every animation’s own words back to it, and reads free text by its football', () => {
    for (const [m, beats] of Object.entries(MOMENT_BEATS))
      beats.forEach((b, i) => {
        for (const lang of ['en', 'am'] as const) expect(animationFromText([b.visualPrompt, b.caption[lang], b.narration[lang]].join('\n'))).toEqual({ moment: m, beat: i });
      });
    for (const [m, b] of Object.entries(FAN_SCENE_TEXT)) for (const lang of ['en', 'am'] as const) expect(animationFromText([b.visualPrompt, b.caption[lang], b.narration[lang]].join('\n'))).toEqual({ moment: m, beat: 0 });
    expect(animationFromText('Our striker shoots from 30 yards')).toEqual({ moment: 'screamer', beat: 1 });
    expect(animationFromText('He shoots! The keeper dives… saved')).toEqual({ moment: 'keeper_save', beat: 1 });
    expect(animationFromText('Our striker shoots from thirty yards and the keeper is beaten\nDERBY WEEK')).toEqual({ moment: 'screamer', beat: 1 }); // a beaten keeper is a goal
    expect(animationFromText('He rounds the keeper and slots it into the net')).toEqual({ moment: 'screamer', beat: 1 });
    expect(animationFromText('One on one with the keeper, here he comes')).toEqual({ moment: 'keeper_save', beat: 0 });
    expect(animationFromText('The scorer celebrates with a knee slide')).toEqual({ moment: 'corner_header', beat: 2 });
    expect(animationFromText('Players wait in the penalty box for the corner')).toEqual({ moment: 'corner_header', beat: 0 }); // the box is not a penalty
    expect(animationFromText('Two pundits argue about the derby on TV')).toEqual({ moment: 'pundit_desk', beat: 0 });
    expect(animationFromText('Fans pile into a taxi to the stadium')).toEqual({ moment: 'minibus_ride', beat: 0 });
    expect(animationFromText('ደጋፊዎቹ ቡና እየጠጡ ጨዋታውን ያያሉ')).toEqual({ moment: 'buna_watch', beat: 0 });
    // Nothing to go on: the fans' reaction to the video's own moment.
    expect(animationFromText('NEW SCENE', 'penalty_miss')).toEqual({ moment: 'sofa_scream', beat: 0 });
    expect(animationFromText('NEW SCENE')).toEqual({ moment: 'buna_watch', beat: 0 });
  });

  it('saves the fan’s player (number, celebration) and each animated scene’s camera', async () => {
    const f = await fan(app, prisma);
    const id = await video(f.a, 'en');
    const ok = await f.a.patch(`/api/video/projects/${id}`, { settings: { heroNumber: 23, celebration: 'shush' } }).expect(200);
    expect(ok.body.settings).toMatchObject({ heroNumber: 23, celebration: 'shush' });
    await f.a.patch(`/api/video/projects/${id}`, { settings: { heroNumber: null } }).expect(200);
    for (const bad of [{ heroNumber: 0 }, { heroNumber: 100 }, { heroNumber: 7.5 }, { celebration: 'backflip' }, { soundVolume: 2 }, { soundEffects: 'yes' }]) await f.a.patch(`/api/video/projects/${id}`, { settings: bad }).expect(400);
    expect((await f.a.patch(`/api/video/projects/${id}`, { settings: { soundEffects: false, soundVolume: 0.5 } }).expect(200)).body.settings).toMatchObject({ soundEffects: false, soundVolume: 0.5, heroNumber: null, celebration: 'shush' });

    const scenes = (await f.a.post(`/api/video/projects/${id}/moments`, { moment: 'nutmeg', afterSceneId: null }).expect(201)).body.scenes as { id: string; simulation: { camera: string } | null }[];
    const animated = scenes.at(-2)!;
    expect(animated.simulation!.camera).toBe('match');
    const closer = await f.a.patch(`/api/video/projects/${id}/scenes/${animated.id}`, { camera: 'close' }).expect(200);
    expect(closer.body.scenes.find((s: { id: string }) => s.id === animated.id).simulation).toEqual({ moment: 'nutmeg', beat: 1, camera: 'close' });
    const picture = scenes.find((s) => !s.simulation)!;
    await f.a.patch(`/api/video/projects/${id}/scenes/${picture.id}`, { camera: 'wide' }).expect(400);
  });

  it('changing one setting leaves the others as they were', async () => {
    const f = await fan(app, prisma);
    const id = await video(f.a, 'en');
    await f.a.patch(`/api/video/projects/${id}`, { settings: { look: 'classic', heroNumber: 23 } }).expect(200);
    await f.a.patch(`/api/video/projects/${id}`, { settings: { musicVolume: 0.3 } }).expect(200);
    await f.a.patch(`/api/video/projects/${id}`, { settings: { celebration: 'dance' } }).expect(200);
    // Partial edits once picked up the defaults of fields they didn't send, resetting the look and the number.
    expect((await f.a.get(`/api/video/projects/${id}`)).body.settings).toMatchObject({ look: 'classic', heroNumber: 23, musicVolume: 0.3, celebration: 'dance' });
  });

  it('keeps both of two settings changes saved at the same moment (no lost update)', async () => {
    const f = await fan(app, prisma);
    const id = await video(f.a, 'en');
    for (let round = 0; round < 8; round++) {
      const n = 10 + round;
      const celebration = round % 2 ? 'dance' : 'shush';
      await Promise.all([
        f.a.patch(`/api/video/projects/${id}`, { settings: { heroNumber: n } }).expect(200),
        f.a.patch(`/api/video/projects/${id}`, { settings: { celebration } }).expect(200),
      ]);
      const got = (await f.a.get(`/api/video/projects/${id}`)).body.settings;
      if (got.heroNumber !== n || got.celebration !== celebration) console.log('LOST round', round, { want: { n, celebration }, got: { heroNumber: got.heroNumber, celebration: got.celebration } });
      expect(got).toMatchObject({ heroNumber: n, celebration });
    }
  });

  it('renders the fan’s choices into the animation', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'choices-'));
    const brand = lookBrand(null, null, 'en');
    const clip = async (name: string, camera: 'match' | 'close', player?: { heroNumber: number | null; celebration: 'auto' | 'dance' }) => {
      const scenes = [{ imagePath: '', voicePath: null, voiceDurationMs: null, durationMs: 400, motion: 'still', transition: 'fade', caption: '' }];
      const sub = path.join(dir, name);
      await mkdir(sub);
      await prepareScenes({ scenes, sims: [{ moment: 'screamer', beat: 2, camera }], matchday: false, brand, width: 180, height: 320, dir: sub, seed: 'v', player });
      return createHash('md5').update(await readFile(scenes[0]!.imagePath)).digest('hex');
    };
    const plain = await clip('plain', 'match');
    expect(await clip('chosen', 'close', { heroNumber: 23, celebration: 'dance' })).not.toBe(plain);
    expect(await clip('again', 'match', { heroNumber: null, celebration: 'auto' })).toBe(plain); // same choices, same clip
  });

  it('puts the sounds of the action into the video, on time, and nothing when they are off', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'sound-'));
    const brand = lookBrand(null, null, 'en');
    // Loudness of the video's sound in 50 ms windows (mono, 8 kHz).
    const loudness = async (name: string, soundEffects: boolean) => {
      const sub = path.join(dir, name);
      await mkdir(sub);
      const scenes = [{ imagePath: '', voicePath: null, voiceDurationMs: null, durationMs: 2600, motion: 'still', transition: 'fade', caption: '' }];
      const { soundTrack } = await prepareScenes({ scenes, sims: [{ moment: 'screamer', beat: 1, camera: 'match' }], matchday: false, brand, width: 180, height: 320, dir: sub, seed: 'v', soundEffects });
      const out = path.join(sub, 'out.mp4');
      const settings = { ...defaultVideoSettings('en'), look: 'classic' as const, musicTrack: 'none', voiceEnabled: false, captionsEnabled: false, watermark: false };
      const h = await render({ scenes, settings, width: 180, height: 320, musicPath: null, soundTrack, workDir: sub, outPath: out, watermark: false }, () => undefined);
      await h.done;
      const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', out, '-ac', '1', '-ar', '8000', '-f', 's16le', '-']);
      const samples = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2);
      return Array.from({ length: Math.floor(samples.length / 400) }, (_, w) => Math.sqrt(samples.slice(w * 400, (w + 1) * 400).reduce((sum, v) => sum + v * v, 0) / 400));
    };
    const on = await loudness('on', true);
    const win = (t: number) => Math.max(...on.slice(Math.floor(t / 0.05), Math.floor(t / 0.05) + 2));
    const murmur = Math.max(...on.slice(4, 8)); // 0.2–0.4 s: only the crowd's murmur
    expect(murmur).toBeGreaterThan(30); // the stadium is audible…
    expect(win(0.45)).toBeGreaterThan(murmur * 3); // …and the strike stands out of it (measured 10×)
    expect(win(1.05)).toBeGreaterThan(murmur * 2); // the net and the roar (measured 3.6×)
    const off = await loudness('off', false);
    expect(Math.max(...off)).toBeLessThan(5); // effects off: silence (no music or voice in this video)
  }, 120_000);

  it('only for the video’s owner', async () => {
    const owner = await fan(app, prisma);
    const other = await fan(app, prisma);
    const id = await video(owner.a, 'en');
    await other.a.post(`/api/video/projects/${id}/moments`, { moment: 'tackle', afterSceneId: null }).expect(403);
  });

  it('makes room for a beat by taking time from the longest picture scene, keeping the total', () => {
    expect(makeRoomForMoments([3750, 3750, 3750, 3750], [null, 2600, null, null])).toEqual([3750, 3750, 3750, 3750]);
    const out = makeRoomForMoments([2000, 2000, 5000, 2000], [null, 2600, null, null]);
    expect(out).toEqual([2000, 2600, 4400, 2000]);
    expect(out.reduce((a, b) => a + b)).toBe(11000);
    // Several long pictures share it: none is squeezed to a glimpse.
    expect(makeRoomForMoments([5000, 5000, 5000, 5000], [null, null, null, 8000])).toEqual([4000, 4000, 4000, 8000]);
    // An animation longer than it needs gives too.
    expect(makeRoomForMoments([7000, 7000], [5000, 8000])).toEqual([6000, 8000]);
    expect(makeRoomForMoments([1500, 1500], [2600, null])).toEqual([2600, 1500]); // nothing to take: runs long rather than cut the action
  });

  it('fits long conversations into the video together, each giving up the same share', () => {
    // Room for all: as long as they need.
    expect(sceneNeeds([null, 5300, 3400], [null, null, 8000], 30_000)).toEqual([null, 5300, 8000]);
    // 30 s: the action's 5 s leaves 25 for 30 s of talk.
    expect(sceneNeeds([3400, 5000, 3400, 3400], [10_000, null, 10_000, 10_000], 30_000)).toEqual([8333, 5000, 8333, 8333]);
    // Never so short that the words can't be followed.
    expect(sceneNeeds([3400, 3400], [20_000, 20_000], 15_000)).toEqual([14_000, 14_000]);
  });

  it('guesses the moment an idea is about (offline templates)', () => {
    expect(momentFromText('Their striker skies a penalty again')).toBe('penalty_miss');
    expect(momentFromText('VAR rules it offside, obviously')).toBe('var_offside');
    expect(momentFromText('Our keeper saves everything')).toBe('keeper_save');
    expect(momentFromText('ፍፁም ቅጣት ምቱን ሳተው')).toBe('penalty_miss');
    expect(momentFromText('Fans sip buna calmly')).toBeNull();
    expect(momentFromText('Their centre-back scores an own goal')).toBe('own_goal');
    expect(momentFromText('Sent off after a horror tackle')).toBe('red_card'); // not the tackle moment
    expect(momentFromText('Nutmegged him, through the legs')).toBe('nutmeg');
    expect(momentFromText('Our striker heads in a corner')).toBe('corner_header');
    expect(momentFromText('Last-minute winner in stoppage time')).toBe('late_winner');
    expect(momentFromText('ቀይ ካርድ ተሰጠው')).toBe('red_card');
    expect(momentFromText('Various fans sing songs')).toBeNull(); // "various" is not VAR
  });

  it('draws fan scenes with original cartoon people only, badged as a simulation, in the clubs’ colours', () => {
    const brand = lookBrand({ shortName: 'SGE', primaryColor: '#F2B705', secondaryColor: '#B3121B' }, { shortName: 'BUN', primaryColor: '#6B3E26', secondaryColor: '#F2C14E' }, 'en');
    for (const m of FAN_SCENES) {
      const svg = momentSvg(m, 0, 1080, 1920, brand, 'project-1');
      expect(svg).toContain('SIMULATION');
      expect(svg).not.toMatch(/<image|href=|undefined|NaN/);
      expect(svg).toContain(brand.home);
    }
    // The TV in the coffee house plays a real pitch moment, with its own badge left off.
    const cafe = momentSvg('buna_watch', 0, 1080, 1920, brand, 'p');
    expect(cafe.match(/SIMULATION/g)).toHaveLength(1);
    expect(cafe.match(/<svg /g)!.length).toBe(2);
  });

  it('draws original cartoon players only, badged as a simulation, with the same cast in every beat', () => {
    const brand = lookBrand({ shortName: 'SGE', primaryColor: '#F2B705', secondaryColor: '#B3121B' }, { shortName: 'BUN', primaryColor: '#6B3E26', secondaryColor: '#F2C14E' }, 'en');
    for (const m of PITCH_MOMENTS) {
      for (const b of [0, 1, 2] as const) {
        const svg = momentSvg(m, b, 1080, 1920, brand, 'project-1');
        expect(svg).toContain('SIMULATION');
        expect(svg).not.toMatch(/<image|href=/); // no photos or outside pictures
      }
    }
    const skins = (svg: string) => [...svg.matchAll(/<circle cx="0" cy="-178" r="27" fill="(#[0-9A-F]{6})"/gi)].map((x) => x[1]);
    expect(skins(momentSvg('penalty_miss', 0, 1080, 1920, brand, 'p'))).toEqual(skins(momentSvg('penalty_miss', 2, 1080, 1920, brand, 'p')));
    expect(momentSvg('tackle', 1, 1080, 1920, { ...brand, language: 'am' }, 'p')).toContain('ምናባዊ ትዕይንት');
    // Every project gets real colours for every player (a signed shift once left heads uncoloured).
    for (let i = 0; i < 200; i++) {
      for (const m of PITCH_MOMENTS) expect(momentSvg(m, 0, 1080, 1920, brand, `project-${i}-${Math.random()}`)).not.toContain('undefined');
    }
  });
});
