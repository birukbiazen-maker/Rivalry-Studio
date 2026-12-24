import { execFileSync } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DEFAULT_FAN, type FanInviteDto, type FanPartDto, type Language, type MyFan, type VideoProjectDto } from '@sceneai/shared';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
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
/** The friend's design: a teal headscarf, a colour nothing else in these videos has, so it is easy to find in a picture. */
const TEAL: MyFan = { ...DEFAULT_FAN, headwear: 'headscarf', headwearColour: 'teal', voice: 'female' };
async function teal(image: Buffer) {
  const { data, info } = await sharp(image).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let n = 0;
  for (let i = 0; i < data.length; i += info.channels) if (Math.abs(data[i]! - 0x1f) < 14 && Math.abs(data[i + 1]! - 0x8a) < 14 && Math.abs(data[i + 2]! - 0x8a) < 14) n++;
  return n;
}
async function video(a: Fan['a'], language: Language = 'en') {
  const res = await a
    .post('/api/video/projects', { idea: 'A screamer in the derby and the whole street goes wild', format: 'derby_roast', durationSec: 15, language, humorStyle: 'funny', aspectRatio: '9:16', clubId: await clubId(prisma, 'arsenal'), rivalClubId: await clubId(prisma, 'tottenham-hotspur'), fixtureId: null })
    .set('Idempotency-Key', `friend-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  await worker.get(MediaProcessor).process(res.body.job.id, 1, 3);
  return res.body.project.id as string;
}
const project = async (a: Fan['a'], id: string) => (await a.get(`/api/video/projects/${id}`).expect(200)).body as VideoProjectDto;
const poster = async (s: VideoProjectDto['scenes'][number]) => worker.get(MediaService).read(await prisma.mediaAsset.findUniqueOrThrow({ where: { id: s.image!.id } }));
const addTalk = async (a: Fan['a'], id: string) => (await a.post(`/api/video/projects/${id}/moments`, { moment: 'pundit_desk', afterSceneId: null, talk: true }).expect(201)).body as VideoProjectDto;
const told = (userId: string) => prisma.notification.findMany({ where: { userId, type: 'fan' }, orderBy: { createdAt: 'asc' } });

/** A creator with a video, a friend with a fan, and the open invitation between them. */
async function pair(language: Language = 'en') {
  const creator = await fan(app, prisma);
  const friend = await fan(app, prisma, { club: 'tottenham-hotspur', rival: 'arsenal' });
  await grant(prisma, creator.id, 80);
  await friend.a.put('/api/me/fan', TEAL).expect(200);
  const id = await video(creator.a, language);
  const { token } = (await creator.a.post(`/api/video/projects/${id}/friend`).expect(200)).body as { token: string };
  return { creator, friend, id, token };
}

describe('a friend’s fan', () => {
  it('joins only by the friend’s own yes, after seeing who asks and what is said', async () => {
    const { creator, friend, id, token } = await pair();
    const stranger = await fan(app, prisma);
    // One link per video, only for its creator to make, see or withdraw.
    expect((await creator.a.post(`/api/video/projects/${id}/friend`).expect(200)).body).toMatchObject({ token, status: 'invited', friend: null, fan: null });
    expect((await project(creator.a, id)).friend).toMatchObject({ token, status: 'invited' });
    for (const a of [stranger.a, friend.a]) {
      expect((await a.post(`/api/video/projects/${id}/friend`)).status).toBe(404);
      expect((await a.delete(`/api/video/projects/${id}/friend`)).status).toBe(404);
    }
    expect((await agent(app).post(`/api/video/projects/${id}/friend`)).status).toBe(401);

    // Whoever has the link, signed in or not, reads the words before anything happens.
    const { scenes } = await project(creator.a, id);
    const seen = (await agent(app).get(`/api/fan-invites/${token}`).expect(200)).body as FanInviteDto;
    expect(seen).toMatchObject({ status: 'open', you: 'guest', projectId: null, from: { username: creator.username }, rivalClub: { slug: 'tottenham-hotspur' } });
    const lines = scenes.flatMap((s) => s.lines?.map((l) => l.text) ?? (s.narration ? [s.narration] : []));
    expect(seen.words.map((w) => w.text)).toEqual(lines);
    expect(seen.words.some((w) => w.speaker === 'villain')).toBe(true);
    expect(JSON.stringify(seen)).not.toContain('@example.test');
    for (const bad of ['x', 'a'.repeat(24), encodeURIComponent("' OR 1=1 --")]) expect((await agent(app).get(`/api/fan-invites/${bad}`)).status).toBe(404);

    // Saying yes takes an account, a fan of one's own, and being someone else.
    expect((await agent(app).post(`/api/fan-invites/${token}/accept`)).status).toBe(401);
    expect((await creator.a.post(`/api/fan-invites/${token}/accept`)).status).toBe(400);
    expect((await stranger.a.post(`/api/fan-invites/${token}/accept`)).body).toMatchObject({ statusCode: 409, code: 'fan_needed' });
    expect((await project(creator.a, id)).friend).toMatchObject({ status: 'invited', fan: null });

    expect((await friend.a.post(`/api/fan-invites/${token}/accept`).expect(200)).body).toMatchObject({ status: 'accepted', you: 'friend' });
    await friend.a.post(`/api/fan-invites/${token}/accept`).expect(200); // a second tap changes nothing
    expect((await project(creator.a, id)).friend).toMatchObject({ status: 'accepted', friend: { username: friend.username }, fan: TEAL });
    expect((await told(creator.id)).map((n) => [n.title, n.href])).toEqual([[expect.stringContaining('is now the rival in your video'), `/studio/video/${id}`]]);

    // The link is used up: nobody else can join, or see the invitation, or the friend's design.
    await stranger.a.put('/api/me/fan', DEFAULT_FAN).expect(200);
    for (const res of [await stranger.a.post(`/api/fan-invites/${token}/accept`), await stranger.a.get(`/api/fan-invites/${token}`), await agent(app).get(`/api/fan-invites/${token}`), await agent(app).get(`/api/fan-invites/${token}/preview`)]) expect(res.body).toMatchObject({ statusCode: 410, code: 'invite_closed' });
    expect((await creator.a.post(`/api/video/projects/${id}/friend`)).body).toMatchObject({ statusCode: 409, code: 'friend_in_video' });
    expect((await friend.a.get('/api/me/fan/parts').expect(200)).body).toMatchObject([{ token, from: { username: creator.username }, postId: null } satisfies Partial<Record<keyof FanPartDto, unknown>>]);
    expect((await stranger.a.get('/api/me/fan/parts').expect(200)).body).toEqual([]);
    expect((await stranger.a.post(`/api/fan-invites/${token}/leave`)).status).toBe(404);
  });

  it('lets exactly one person take the link when two say yes at once', async () => {
    const { creator, friend, id, token } = await pair();
    const second = await fan(app, prisma);
    await second.a.put('/api/me/fan', TEAL).expect(200);
    const answers = await Promise.all([friend, second].map((f) => f.a.post(`/api/fan-invites/${token}/accept`)));
    expect(answers.map((r) => r.status).sort()).toEqual([200, 410]);
    expect((await project(creator.a, id)).friend!.friend!.username).toBe([friend, second][answers.findIndex((r) => r.status === 200)]!.username);
  });

  it('is the rival in every animated scene from then on, speaking in the voice it was designed with, until the friend leaves', async () => {
    const { creator, friend, id, token } = await pair();
    const before = await project(creator.a, id);
    expect(before.settings).toMatchObject({ voiceId: 'commentator_en', rivalVoiceId: 'auto' });
    await creator.a.patch(`/api/video/projects/${id}`, { settings: { voiceId: 'storyteller_en' } }).expect(200);
    for (const s of before.scenes.filter((x) => x.simulation)) expect(await teal(await poster(s))).toBe(0);
    // A conversation already voiced, and one the creator recorded themselves.
    const [recorded, talk] = (await addTalk(creator.a, id)).scenes.filter((s) => s.lines).slice(-2).map((s) => s.id);
    const asset = (source: 'GENERATED' | 'UPLOAD') => prisma.mediaAsset.create({ data: { ownerId: creator.id, kind: 'AUDIO', source, storageKey: `t/${Math.random()}`, mime: 'audio/wav', bytes: 1 } });
    await prisma.contentScene.update({ where: { id: talk }, data: { voiceAssetId: (await asset('GENERATED')).id } });
    await prisma.contentScene.update({ where: { id: recorded }, data: { voiceAssetId: (await asset('UPLOAD')).id } });

    await friend.a.post(`/api/fan-invites/${token}/accept`).expect(200);
    const joined = await project(creator.a, id);
    expect(joined.settings.rivalVoiceId).toBe('storyteller_en');
    expect(joined.scenes.find((s) => s.id === talk)!.voiceAssetId).toBeNull();
    expect(joined.scenes.find((s) => s.id === recorded)!.voiceAssetId).not.toBeNull();
    const drawn = (await addTalk(creator.a, id)).scenes.at(-1)!;
    expect(await teal(await poster(drawn))).toBeGreaterThan(1500);
    const goal = (await creator.a.post(`/api/video/projects/${id}/moments`, { moment: 'red_card', afterSceneId: null }).expect(201)).body.scenes.slice(-3) as VideoProjectDto['scenes'];
    for (const s of goal) expect(await teal(await poster(s))).toBeGreaterThan(200);

    // The friend's new design is followed; a voice the creator chose since is theirs to keep.
    await friend.a.put('/api/me/fan', { ...TEAL, glasses: 'round' }).expect(200);
    expect((await project(creator.a, id)).friend!.fan).toMatchObject({ glasses: 'round' });

    await friend.a.post(`/api/fan-invites/${token}/leave`).expect(200);
    const left = await project(creator.a, id);
    expect(left).toMatchObject({ friend: null, settings: { rivalVoiceId: 'auto' } });
    expect(await teal(await poster((await addTalk(creator.a, id)).scenes.at(-1)!))).toBe(0);
    expect((await friend.a.get('/api/me/fan/parts')).body).toEqual([]);
    expect((await told(creator.id)).at(-1)!.title).toContain('took their fan out');
    // The old link doesn't let anyone back in; a new one does.
    expect((await friend.a.post(`/api/fan-invites/${token}/accept`)).status).toBe(410);
    const again = (await creator.a.post(`/api/video/projects/${id}/friend`).expect(200)).body.token as string;
    expect(again).not.toBe(token);
    await creator.a.patch(`/api/video/projects/${id}`, { settings: { rivalVoiceId: 'commentator_en' } }).expect(200);
    await friend.a.post(`/api/fan-invites/${again}/accept`).expect(200);
    expect((await project(creator.a, id)).settings.rivalVoiceId).toBe('commentator_en');
  });

  it('never uses the friend’s own saved voice, and speaks to each in their language', async () => {
    const { creator, friend, id, token } = await pair('am');
    await prisma.userPreference.update({ where: { userId: friend.id }, data: { fan: { ...TEAL, voice: 'mine' } } });
    await prisma.userPreference.update({ where: { userId: creator.id }, data: { language: 'am' } });
    await friend.a.post(`/api/fan-invites/${token}/accept`).expect(200);
    expect((await project(creator.a, id)).settings.rivalVoiceId).toBe('auto');
    expect((await told(creator.id))[0]!.title).toMatch(/[\u1200-\u137f]/);
  });

  it('ends when the creator withdraws it, when time runs out, and with the fan, the video or either account; other people’s go on', async () => {
    // Two other pairs, one invited and one accepted: nothing below is about them.
    const [waiting, playing] = [await pair(), await pair()];
    await playing.friend.a.post(`/api/fan-invites/${playing.token}/accept`).expect(200);
    const others = async () => {
      expect((await project(waiting.creator.a, waiting.id)).friend).toMatchObject({ token: waiting.token, status: 'invited' });
      expect((await project(playing.creator.a, playing.id)).friend).toMatchObject({ token: playing.token, status: 'accepted' });
    };
    const { creator, friend, id, token } = await pair();
    await others();
    const open = async () => (await creator.a.post(`/api/video/projects/${id}/friend`).expect(200)).body.token as string;
    const status = async (t: string) => (await friend.a.get(`/api/fan-invites/${t}`)).status;
    await creator.a.delete(`/api/video/projects/${id}/friend`).expect(200);
    expect(await status(token)).toBe(410);
    await others();
    expect((await project(creator.a, id)).friend).toBeNull();

    const old = await open();
    await prisma.fanInvite.update({ where: { token: old }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await status(old)).toBe(410);
    expect((await friend.a.post(`/api/fan-invites/${old}/accept`)).status).toBe(410);
    expect((await project(creator.a, id)).friend).toBeNull();

    const taken = await open();
    expect(taken).not.toBe(old);
    await friend.a.post(`/api/fan-invites/${taken}/accept`).expect(200);
    await creator.a.delete(`/api/video/projects/${id}/friend`).expect(200);
    expect((await friend.a.get('/api/me/fan/parts')).body).toEqual([]);
    await others();

    // The friend deletes their fan: it leaves the video, and stays out when they design another.
    await friend.a.post(`/api/fan-invites/${await open()}/accept`).expect(200);
    await friend.a.delete('/api/me/fan').expect(200);
    await friend.a.put('/api/me/fan', TEAL).expect(200);
    expect((await project(creator.a, id)).friend).toBeNull();
    await others();

    // A suspended friend isn't shown. Their account deleted: gone for good.
    await friend.a.post(`/api/fan-invites/${await open()}/accept`).expect(200);
    await prisma.user.update({ where: { id: friend.id }, data: { suspendedAt: new Date() } });
    expect((await project(creator.a, id)).friend).toBeNull();
    await prisma.user.update({ where: { id: friend.id }, data: { suspendedAt: null } });
    expect((await friend.a.get('/api/me/export').expect(200)).body.friendsVideosMyFanWasIn.filter((p: { status: string }) => p.status === 'ACCEPTED')).toHaveLength(1);
    await friend.a.delete('/api/me', { password: PASSWORD, confirm: 'DELETE' }).expect(200);
    expect((await project(creator.a, id)).friend).toBeNull();

    // The video deleted: nothing left to join.
    const last = await open();
    await creator.a.delete(`/api/studio/projects/${id}`).expect(200);
    expect((await agent(app).get(`/api/fan-invites/${last}`)).status).toBe(410);
    await creator.a.delete('/api/me', { password: PASSWORD, confirm: 'DELETE' }).expect(200);
    await others();
  });

  it('is in the finished video; the post names them and tells them; leaving takes the name away and stops new posts of it', async () => {
    const { creator, friend, id, token } = await pair();
    await friend.a.post(`/api/fan-invites/${token}/accept`).expect(200);
    const render = async (n: number) => {
      const r = await creator.a.post(`/api/video/projects/${id}/render`).set('Idempotency-Key', `render-friend-${id}-${n}`).expect(201);
      await worker.get(RenderProcessor).process(r.body.id, 1, 2);
      return prisma.renderJob.findUniqueOrThrow({ where: { id: r.body.id }, include: { output: true } });
    };
    const job = await render(1);
    expect(job.status).toBe('SUCCEEDED');
    const out = path.join(await mkdtemp(path.join(os.tmpdir(), 'friends-fan-')), 'v.mp4');
    await worker.get(MediaService).downloadTo(job.output!, out);
    const end = job.output!.durationMs! / 1000;
    const frame = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(end - 1.5), '-i', out, '-frames:v', '1', '-f', 'image2', '-c:v', 'png', '-']);
    expect(await teal(frame)).toBeGreaterThan(300);

    const post = (await creator.a.post('/api/posts', { body: 'Look who turned up', projectId: id, language: 'en' }).expect(201)).body;
    expect(post.project.friend).toMatchObject({ username: friend.username });
    expect((await agent(app).get(`/api/posts/${post.id}`)).body.project.friend.username).toBe(friend.username);
    expect(await told(friend.id)).toMatchObject([{ href: `/p/${post.id}`, title: expect.stringContaining('with your fan in it') }]);
    expect((await friend.a.get('/api/me/fan/parts')).body).toMatchObject([{ postId: post.id }]);

    await friend.a.post(`/api/fan-invites/${token}/leave`).expect(200);
    expect((await agent(app).get(`/api/posts/${post.id}`)).body.project.friend).toBeNull();
    // The finished video still shows them, so it can't be posted again until it is made without them.
    expect((await creator.a.post('/api/posts', { body: 'Again', projectId: id, language: 'en' })).status).toBe(400);
    expect((await render(2)).status).toBe('SUCCEEDED');
    expect((await creator.a.post('/api/posts', { body: 'Without them', projectId: id, language: 'en' }).expect(201)).body.project.friend).toBeNull();
    expect(await told(friend.id)).toHaveLength(1);
  }, 120_000);

  it('has a link preview that shows the creator’s fan and a question mark, while it is open', async () => {
    const { creator, id, token } = await pair('am');
    const p = (await agent(app).get(`/api/fan-invites/${token}/preview`).expect(200)).body;
    expect(p).toMatchObject({ language: 'am', width: 1200, height: 630, title: expect.stringMatching(/[\u1200-\u137f]/) });
    const image = await agent(app).raw.get(p.image).expect(200).expect('Content-Type', 'image/jpeg');
    expect(await sharp(image.body as Buffer).metadata()).toMatchObject({ width: 1200, height: 630 });
    expect(await teal(image.body as Buffer)).toBe(0);
    await creator.a.put('/api/me/fan', TEAL).expect(200);
    expect(await teal((await agent(app).raw.get(p.image).expect(200)).body as Buffer)).toBeGreaterThan(1000);
    await creator.a.delete(`/api/video/projects/${id}/friend`).expect(200);
    expect((await agent(app).get(p.image)).status).toBe(410);
  });
});
