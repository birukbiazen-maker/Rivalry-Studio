import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lookBrand, PITCH_MOMENTS } from '@rivalry/shared';
import type { PrismaService } from '../src/common/prisma.service';
import { MediaProcessor } from '../src/modules/render/media.processor';
import { MOMENT_BEATS, momentSvg } from '../src/modules/video/moments';
import { WorkerModule } from '../src/worker.module';
import { bootApp, clubId, fan, shutdown } from './helpers';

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
    const res = await f.a.post(`/api/video/projects/${id}/moments`, { moment: 'penalty_miss', afterSceneId: before.scenes[0].id }).expect(201);
    const scenes = res.body.scenes as { id: string; caption: string; narration: string; image: { url: string } | null; transition: string }[];
    expect(scenes).toHaveLength(before.scenes.length + 3);
    expect(scenes[0]!.id).toBe(before.scenes[0].id);
    expect(scenes.slice(1, 4).map((s) => s.caption)).toEqual(MOMENT_BEATS.penalty_miss.map((b) => b.caption.en));
    expect(scenes.slice(1, 4).every((s) => s.image && s.narration)).toBe(true);
    expect(scenes.slice(2, 4).map((s) => s.transition)).toEqual(['cut', 'cut']);
    expect(scenes[4]!.id).toBe(before.scenes[1].id); // the rest moved along
    const assets = await prisma.mediaAsset.findMany({ where: { ownerId: f.id, provider: 'moment-illustrator' } });
    expect(assets).toHaveLength(3);
    expect((await f.a.get('/api/me')).body.credits).toBe(credits);
  });

  it('speaks Amharic in an Amharic video and refuses more than the scene limit', async () => {
    const f = await fan(app, prisma);
    const id = await video(f.a, 'am');
    const res = await f.a.post(`/api/video/projects/${id}/moments`, { moment: 'keeper_save', afterSceneId: null }).expect(201);
    expect(res.body.scenes.slice(-3).map((s: { caption: string }) => s.caption)).toEqual(MOMENT_BEATS.keeper_save.map((b) => b.caption.am));
    await f.a.post(`/api/video/projects/${id}/moments`, { moment: 'tackle', afterSceneId: null }).expect(201); // 10 scenes
    const over = await f.a.post(`/api/video/projects/${id}/moments`, { moment: 'screamer', afterSceneId: null }).expect(400);
    expect(over.body.message).toMatch(/up to 12/);
    await f.a.post(`/api/video/projects/${id}/moments`, { moment: 'not_a_moment', afterSceneId: null }).expect(400);
  });

  it('only for the video’s owner', async () => {
    const owner = await fan(app, prisma);
    const other = await fan(app, prisma);
    const id = await video(owner.a, 'en');
    await other.a.post(`/api/video/projects/${id}/moments`, { moment: 'tackle', afterSceneId: null }).expect(403);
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
