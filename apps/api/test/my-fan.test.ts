import { execFileSync } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DEFAULT_FAN, type Language, type MyFan } from '@sceneai/shared';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { VOICE_CLONE_PROVIDER, type VoiceCloneProvider } from '../src/modules/ai/types';
import { MediaService } from '../src/modules/media/media.service';
import { MediaProcessor } from '../src/modules/render/media.processor';
import { RenderProcessor } from '../src/modules/render/render.processor';
import { WorkerModule } from '../src/worker.module';
import { agent, bootApp, clubId, fan, grant, PASSWORD, shutdown } from './helpers';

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

type Fan = Awaited<ReturnType<typeof fan>>;
/** In a teal headscarf, worn on the pitch too: a colour nothing else in these videos has, so the fan is easy to find in a picture. */
const TEAL: MyFan = { ...DEFAULT_FAN, headwear: 'headscarf', headwearColour: 'teal', voice: 'female' };
async function teal(image: Buffer) {
  const { data, info } = await sharp(image).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let n = 0;
  for (let i = 0; i < data.length; i += info.channels) if (Math.abs(data[i]! - 0x1f) < 14 && Math.abs(data[i + 1]! - 0x8a) < 14 && Math.abs(data[i + 2]! - 0x8a) < 14) n++;
  return n;
}
type SceneDto = { id: string; image: { id: string } | null; simulation: { moment: string } | null };
async function video(a: Fan['a'], language: Language = 'en') {
  const res = await a
    .post('/api/video/projects', { idea: 'A screamer in the derby and the whole street goes wild', format: 'derby_roast', durationSec: 15, language, humorStyle: 'funny', aspectRatio: '9:16', clubId: await clubId(prisma, 'arsenal'), rivalClubId: await clubId(prisma, 'tottenham-hotspur'), fixtureId: null })
    .set('Idempotency-Key', `fan-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  await worker.get(MediaProcessor).process(res.body.job.id, 1, 3);
  return res.body.project.id as string;
}
const project = async (a: Fan['a'], id: string) => (await a.get(`/api/video/projects/${id}`).expect(200)).body as { fan: MyFan | null; settings: { myFan: boolean; voiceId: string; rivalVoiceId: string }; scenes: SceneDto[] };
const poster = async (s: SceneDto) => worker.get(MediaService).read(await prisma.mediaAsset.findUniqueOrThrow({ where: { id: s.image!.id } }));

describe('my fan', () => {
  it('is saved, changed and deleted by its owner, from our own choices only, and shown to nobody else', async () => {
    const f = await fan(app, prisma);
    const other = await fan(app, prisma);
    expect((await f.a.get('/api/me').expect(200)).body.fan).toBeNull();
    expect((await f.a.put('/api/me/fan', TEAL).expect(200)).body.fan).toEqual(TEAL);
    const changed = { ...TEAL, hair: 'locs', glasses: 'round' };
    expect((await f.a.put('/api/me/fan', changed).expect(200)).body.fan).toEqual(changed);
    // Anything that isn't one of our choices is refused, and changes nothing.
    for (const bad of [{ ...TEAL, skin: '#112233' }, { ...TEAL, hair: '"/><image href="x"/>' }, { ...TEAL, scarf: 'yes' }, { skin: 'tone1' }, {}]) expect((await f.a.put('/api/me/fan', bad)).status).toBe(400);
    expect((await f.a.get('/api/me')).body.fan).toEqual(changed);
    // Their profile, seen by others or signed out, doesn't carry the design; other people have their own.
    for (const a of [other.a, agent(app)]) expect(JSON.stringify((await a.get(`/api/users/${f.username}`).expect(200)).body)).not.toContain('locs');
    expect((await other.a.get('/api/me')).body.fan).toBeNull();
    expect((await agent(app).put('/api/me/fan', TEAL)).status).toBe(401);
    // It is in their data export, and gone when they delete it.
    expect((await f.a.get('/api/me/export').expect(200)).body.user.preference.fan).toEqual(changed);
    expect((await f.a.delete('/api/me/fan').expect(200)).body.fan).toBeNull();
  });

  it('is deleted with the account', async () => {
    const f = await fan(app, prisma);
    await f.a.put('/api/me/fan', TEAL).expect(200);
    await f.a.delete('/api/me', { password: PASSWORD, confirm: 'DELETE' }).expect(200);
    expect((await prisma.userPreference.findUnique({ where: { userId: f.id } }))?.fan ?? null).toBeNull();
  });

  it('stars in every animated scene of their videos, until a video says otherwise', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 50);
    // Before: people made up for the video.
    const before = await project(f.a, await video(f.a));
    expect(before).toMatchObject({ fan: null, settings: { myFan: true } });
    for (const s of before.scenes.filter((x) => x.simulation)) expect(await teal(await poster(s))).toBe(0);

    await f.a.put('/api/me/fan', TEAL).expect(200);
    const id = await video(f.a);
    const p = await project(f.a, id);
    expect(p.fan).toEqual(TEAL);
    const animated = p.scenes.filter((s) => s.simulation);
    expect(animated.length).toBeGreaterThanOrEqual(2);
    for (const s of animated) expect(await teal(await poster(s)), s.simulation!.moment).toBeGreaterThan(1500);
    // Moments added by hand and a conversation: them too.
    const added = (await f.a.post(`/api/video/projects/${id}/moments`, { moment: 'keeper_save', afterSceneId: null }).expect(201)).body.scenes.slice(-3) as SceneDto[];
    for (const s of added) expect(await teal(await poster(s))).toBeGreaterThan(400);
    const talk = (await f.a.post(`/api/video/projects/${id}/moments`, { moment: 'pundit_desk', afterSceneId: null, talk: true }).expect(201)).body.scenes.at(-1) as SceneDto;
    expect(await teal(await poster(talk))).toBeGreaterThan(1500);

    // Off for this video: made-up people again. The design itself stays.
    const off = (await f.a.patch(`/api/video/projects/${id}`, { settings: { myFan: false } }).expect(200)).body;
    expect(off).toMatchObject({ fan: null, settings: { myFan: false } });
    const plain = (await f.a.post(`/api/video/projects/${id}/moments`, { moment: 'street_party', afterSceneId: null }).expect(201)).body.scenes.at(-1) as SceneDto;
    expect(await teal(await poster(plain))).toBe(0);
    expect((await f.a.get('/api/me')).body.fan).toEqual(TEAL);
    // On again, with a new design: the video follows it.
    await f.a.put('/api/me/fan', { ...TEAL, hair: 'afro' }).expect(200);
    expect((await f.a.patch(`/api/video/projects/${id}`, { settings: { myFan: true } }).expect(200)).body.fan).toEqual({ ...TEAL, hair: 'afro' });
  });

  it('is in the rendered video', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 50);
    await f.a.put('/api/me/fan', TEAL).expect(200);
    const id = await video(f.a);
    // The last scene (the two fans talking) and a short one before it.
    const { scenes } = await project(f.a, id);
    await f.a.delete(`/api/video/projects/${id}/scenes/${scenes[0]!.id}`).expect(200);
    const r = await f.a.post(`/api/video/projects/${id}/render`).set('Idempotency-Key', `render-fan-${id}`).expect(201);
    await worker.get(RenderProcessor).process(r.body.id, 1, 2);
    const job = await prisma.renderJob.findUniqueOrThrow({ where: { id: r.body.id }, include: { output: true } });
    expect(job.status).toBe('SUCCEEDED');
    const out = path.join(await mkdtemp(path.join(os.tmpdir(), 'my-fan-')), 'v.mp4');
    await worker.get(MediaService).downloadTo(job.output!, out);
    const at = (s: number) => execFileSync('ffmpeg', ['-v', 'error', '-ss', String(s), '-i', out, '-frames:v', '1', '-f', 'image2', '-c:v', 'png', '-']);
    const end = job.output!.durationMs! / 1000;
    for (const s of [1.5, end - 1.5]) expect(await teal(at(s)), `${s} s`).toBeGreaterThan(300);
  }, 60_000);

  it('chooses the voice new videos start with, in each language, with the rival in the other', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 50);
    expect((await project(f.a, await video(f.a))).settings.voiceId).toBe('commentator_en');
    await f.a.put('/api/me/fan', TEAL).expect(200);
    expect((await project(f.a, await video(f.a, 'en'))).settings).toMatchObject({ voiceId: 'storyteller_en', rivalVoiceId: 'auto' });
    expect((await project(f.a, await video(f.a, 'am'))).settings.voiceId).toBe('storyteller_am');
    // Their own voice needs a saved one.
    const mine = { ...TEAL, voice: 'mine' as const };
    expect((await f.a.put('/api/me/fan', mine)).body).toMatchObject({ statusCode: 409, code: 'my_voice_not_ready' });
    const provider = worker.get<VoiceCloneProvider>(VOICE_CLONE_PROVIDER, { strict: false }).info.name;
    const voice = await prisma.voiceProfile.create({ data: { userId: f.id, activeUserId: f.id, status: 'READY', provider, language: 'en', speakerName: 'Test Fan', companyName: 'SceneAi', consentText: 'test' } });
    await f.a.put('/api/me/fan', mine).expect(200);
    expect((await project(f.a, await video(f.a))).settings.voiceId).toBe('my_voice');
    // A saved voice that is gone since: the usual one, not an error.
    await prisma.voiceProfile.delete({ where: { id: voice.id } });
    expect((await project(f.a, await video(f.a))).settings.voiceId).toBe('commentator_en');
  });

  it('becomes the profile picture, in the club’s colours, when asked', async () => {
    const f = await fan(app, prisma);
    expect((await f.a.post('/api/me/fan/photo')).status).toBe(400);
    await f.a.put('/api/me/fan', TEAL).expect(200);
    expect((await f.a.get('/api/me')).body.avatarUrl).toBeNull();
    const me = (await f.a.post('/api/me/fan/photo').expect(200)).body;
    expect(me.avatarUrl).toEqual(expect.any(String));
    const { avatar } = await prisma.user.findUniqueOrThrow({ where: { id: f.id }, include: { avatar: true } });
    expect(avatar).toMatchObject({ mime: 'image/webp', width: 512, height: 512, ownerId: f.id });
    expect(await teal(await worker.get(MediaService).read(avatar!))).toBeGreaterThan(8000);
  });
});
