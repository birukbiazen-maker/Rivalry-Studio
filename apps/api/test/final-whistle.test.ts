import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { aiStoryboardSchema, scoresIn } from '@sceneai/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env';
import type { PrismaService } from '../src/common/prisma.service';
import type { Prisma } from '../src/generated/prisma/client';
import { DevTextProvider, type StoryboardInput } from '../src/modules/ai/text/dev.provider';
import { TEXT_PROVIDER } from '../src/modules/ai/types';
import { FootballService } from '../src/modules/football/football.service';
import { MatchNoticesService } from '../src/modules/football/match-notices.service';
import { ApiFootballProvider } from '../src/modules/football/providers/api-football.provider';
import { FootballDataProvider } from '../src/modules/football/providers/football-data.provider';
import type { ProviderFixture } from '../src/modules/football/providers/types';
import { NotificationsService } from '../src/modules/notifications/notifications.service';
import { MediaProcessor } from '../src/modules/render/media.processor';
import { inventedScores } from '../src/modules/studio/validation';
import { WorkerModule } from '../src/worker.module';
import { bootApp, clubId, fan, shutdown } from './helpers';

let app: INestApplication;
let worker: INestApplicationContext;
let prisma: PrismaService;
let notices: MatchNoticesService;
let match = 0;

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  worker = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
  notices = app.get(MatchNoticesService);
});
afterAll(async () => {
  await worker.close();
  await shutdown(app);
});
afterEach(() => void vi.restoreAllMocks());

/** Each test plays on a day of its own, in a month that no other run (nor a sample match) uses: 15:00 UTC is 18:00 in Addis Ababa. */
const month = `${2040 + Math.floor(Math.random() * 900)}-${String(1 + Math.floor(Math.random() * 12)).padStart(2, '0')}`;
const at = (day: number, time: string) => new Date(`${month}-${String(day).padStart(2, '0')}T${time}:00Z`);

async function fixture(kickoffAt: Date, over: Partial<Prisma.FixtureUncheckedCreateInput> = {}) {
  const league = await prisma.league.findUniqueOrThrow({ where: { slug: 'premier-league' } });
  return prisma.fixture.create({
    data: {
      provider: 'sample',
      externalId: `whistle-${Date.now()}-${match++}`,
      leagueId: league.id,
      homeClubId: await clubId(prisma, 'arsenal'),
      awayClubId: await clubId(prisma, 'tottenham-hotspur'),
      homeName: 'Arsenal',
      awayName: 'Tottenham Hotspur',
      kickoffAt,
      status: 'SCHEDULED',
      retrievedAt: kickoffAt,
      ...over,
    },
  });
}
const over = (homeScore: number, awayScore: number) => ({ status: 'FINISHED' as const, homeScore, awayScore });
const told = (userId: string) => prisma.notification.findMany({ where: { userId, type: 'match' }, orderBy: { createdAt: 'asc' }, select: { title: true, body: true, href: true, pushStatus: true, emailStatus: true } });

describe('reminders before a match', () => {
  it('tells the fans of both clubs once, in their language and in Addis Ababa time', async () => {
    const [gunner, spur, blue] = [await fan(app, prisma), await fan(app, prisma, { club: 'tottenham-hotspur', rival: 'arsenal', language: 'am' }), await fan(app, prisma, { club: 'chelsea' })];
    const f = await fixture(at(1, '15:00'), { retrievedAt: at(1, '13:50') });
    await notices.tick(at(1, '13:58'));
    expect(await told(gunner.id), 'not more than an hour before').toEqual([]);
    await notices.tick(at(1, '14:01'));
    await notices.tick(at(1, '14:02'));
    expect(await told(gunner.id)).toEqual([
      { title: 'Arsenal v Tottenham Hotspur: kick-off at 18:00', body: 'Addis Ababa time. Get your banter ready before the whistle.', href: `/studio/video/new?fixture=${f.id}`, pushStatus: null, emailStatus: null },
    ]);
    const [am] = await told(spur.id);
    expect(am!.title).toMatch(/^አርሰናል ከ.+፦ በ18:00 ይጀምራል$/);
    expect(am!.body).toMatch(/^በአዲስ አበባ ሰዓት።/);
    expect(await told(blue.id), 'someone else’s match').toEqual([]);
  });

  it('reminds again of a match moved to another day, not of one put back an hour', async () => {
    const a = await fan(app, prisma);
    const f = await fixture(at(2, '15:00'), { retrievedAt: at(2, '14:00') });
    await notices.tick(at(2, '14:10'));
    await prisma.fixture.update({ where: { id: f.id }, data: { kickoffAt: at(2, '16:00'), retrievedAt: at(2, '15:00') } });
    await notices.tick(at(2, '15:10'));
    expect(await told(a.id)).toHaveLength(1);
    await prisma.fixture.update({ where: { id: f.id }, data: { kickoffAt: at(4, '15:00'), retrievedAt: at(4, '14:00') } });
    await notices.tick(at(4, '14:10'));
    expect(await told(a.id)).toHaveLength(2);
  });

  it('stays quiet when the match is off, about to start, or not heard of for a while', async () => {
    const a = await fan(app, prisma);
    await fixture(at(5, '15:00'), { status: 'POSTPONED' });
    await fixture(at(5, '15:00'), { status: 'CANCELLED' });
    await fixture(at(5, '15:00'), { retrievedAt: at(5, '12:00') });
    await fixture(at(5, '14:14'), { retrievedAt: at(5, '14:00') });
    expect(await notices.tick(at(5, '14:10'))).toEqual({ reminders: 0, results: 0 });
    expect(await told(a.id)).toEqual([]);
  });
});

describe('at the final whistle', () => {
  it('tells each side the real score and how it went for them', async () => {
    const [won, wonRival, lost, wonAm] = [
      await fan(app, prisma, { rival: 'chelsea' }),
      await fan(app, prisma, { rival: 'tottenham-hotspur' }),
      await fan(app, prisma, { club: 'tottenham-hotspur', rival: 'chelsea' }),
      await fan(app, prisma, { language: 'am' }),
    ];
    const f = await fixture(at(6, '15:00'), { status: 'LIVE', homeScore: 2, awayScore: 0 });
    await notices.tick(at(6, '16:40'));
    expect(await told(won.id), 'not while it is being played').toEqual([]);
    await prisma.fixture.update({ where: { id: f.id }, data: over(2, 1) });
    await notices.tick(at(6, '16:55'));
    await notices.tick(at(6, '16:56'));
    const href = `/studio/video/new?fixture=${f.id}`;
    expect(await told(won.id)).toEqual([{ title: 'Full time: Arsenal 2–1 Tottenham Hotspur', body: 'Your club won! Make your victory video while it’s still fresh.', href, pushStatus: null, emailStatus: null }]);
    expect((await told(wonRival.id)).map((n) => n.body)).toEqual(['You beat your rival! Make them a video they won’t forget.']);
    expect((await told(lost.id)).map((n) => n.body)).toEqual(['Not your day. Get your excuse in first, with a funny video.']);
    const [am] = await told(wonAm.id);
    expect(am!.title).toMatch(/^ጨዋታው አልቋል፦ አርሰናል 2–1 /);
    expect(am!.body).toMatch(/^ተቀናቃኝዎን አሸነፉ!/);
  });

  it('knows a draw, and says so when the match is a made-up sample', async () => {
    const a = await fan(app, prisma, { rival: 'chelsea' });
    await fixture(at(7, '15:00'), { ...over(0, 0), isSample: true });
    await notices.tick(at(7, '16:55'));
    expect((await told(a.id)).map((n) => `${n.title} | ${n.body}`)).toEqual(['Full time: Arsenal 0–0 Tottenham Hotspur | All square. Make a video about who should have won. (sample data)']);
  });

  it('never tells of a result that was awarded, has no score yet, or is old news', async () => {
    const a = await fan(app, prisma);
    await fixture(at(8, '15:00'), { ...over(3, 0), awarded: true });
    await fixture(at(8, '15:00'), { status: 'FINISHED' });
    await fixture(at(8, '08:00'), over(1, 0));
    await fixture(at(8, '15:00'), { status: 'POSTPONED', homeScore: 0, awayScore: 0 });
    expect(await notices.tick(at(8, '17:00'))).toEqual({ reminders: 0, results: 0 });
    expect(await told(a.id)).toEqual([]);
  });

  it('respects the switch in Settings, and leaves out guests, closed and suspended accounts', async () => {
    const [on, off, gone, suspended] = [await fan(app, prisma), await fan(app, prisma), await fan(app, prisma), await fan(app, prisma)];
    const set = await off.a.patch('/api/me/preferences', { notifications: { comments: true, reactions: true, follows: true, challenges: true, renders: true, matchReminders: false, email: false } });
    expect(set.status, JSON.stringify(set.body)).toBeLessThan(300);
    await prisma.user.update({ where: { id: gone.id }, data: { deletedAt: new Date() } });
    await prisma.user.update({ where: { id: suspended.id }, data: { suspendedAt: new Date() } });
    const guest = await prisma.user.create({ data: { email: `guest-${Date.now()}@guest.invalid`, username: `guest_${Date.now()}`, displayName: 'Guest', guest: true, preference: { create: { favoriteClubId: await clubId(prisma, 'arsenal') } } } });
    await fixture(at(9, '15:00'), over(1, 0));
    await notices.tick(at(9, '16:55'));
    expect(await told(on.id)).toHaveLength(1);
    for (const id of [off.id, gone.id, suspended.id, guest.id]) expect(await told(id)).toEqual([]);
  });

  it('finishes the job after a crash halfway, telling nobody twice', async () => {
    const [a, b] = [await fan(app, prisma), await fan(app, prisma, { club: 'tottenham-hotspur', rival: 'arsenal' })];
    const f = await fixture(at(10, '15:00'), over(1, 1));
    const real = NotificationsService.prototype.createMany;
    vi.spyOn(NotificationsService.prototype, 'createMany').mockImplementation(function (this: NotificationsService, inputs) {
      if (inputs.some((i) => i.userId === b.id)) throw new Error('the database went away');
      return real.call(this, inputs);
    });
    await expect(notices.tick(at(10, '16:55'))).rejects.toThrow('the database went away');
    expect([(await told(a.id)).length, (await told(b.id)).length]).toEqual([1, 0]);
    expect((await prisma.fixture.findUniqueOrThrow({ where: { id: f.id } })).resultSentAt).toBeNull();
    vi.restoreAllMocks();
    await notices.tick(at(10, '16:56'));
    expect([(await told(a.id)).length, (await told(b.id)).length]).toEqual([1, 1]);
    expect((await prisma.fixture.findUniqueOrThrow({ where: { id: f.id } })).resultSentAt).toEqual(at(10, '16:56'));
  });
});

describe('scores during a match', () => {
  it('asks only for leagues that are playing, and only for today', async () => {
    const football = app.get(FootballService);
    const f = await fixture(at(12, '15:00'), { status: 'LIVE', homeScore: 0, awayScore: 0 });
    const row: ProviderFixture = { externalId: f.externalId, homeName: 'Arsenal', awayName: 'Tottenham Hotspur', homeExternalId: null, awayExternalId: null, kickoffAt: f.kickoffAt, minute: 90, venue: null, ...over(1, 0) };
    const asked = vi.spyOn(football.provider, 'fixtures').mockResolvedValue([row]);
    expect(await football.syncLive(at(12, '14:59'))).toEqual({ leagues: 0, fixtures: 0 });
    expect(asked).not.toHaveBeenCalled();
    expect(await football.syncLive(at(12, '16:52'))).toEqual({ leagues: 1, fixtures: 1 });
    expect(asked).toHaveBeenCalledTimes(1);
    expect(asked.mock.calls[0]![0].slug).toBe('premier-league');
    expect(asked.mock.calls[0]!.slice(1)).toEqual([at(12, '13:22'), at(13, '16:52')]);
    expect(await prisma.fixture.findUniqueOrThrow({ where: { id: f.id } })).toMatchObject({ status: 'FINISHED', homeScore: 1, awayScore: 0 });
    // Over: nothing left to ask about.
    expect(await football.syncLive(at(12, '16:54'))).toEqual({ leagues: 0, fixtures: 0 });
  });

  it('marks results decided at a desk', async () => {
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    const league = { slug: 'premier-league', season: '2026', externalIds: { 'api-football': 39, 'football-data': 'PL' } };
    Object.assign(env, { API_FOOTBALL_KEY: 'x', FOOTBALL_DATA_KEY: 'x' });
    const teams = { home: { id: 1, name: 'A' }, away: { id: 2, name: 'B' } };
    const row = (short: string) => ({ fixture: { id: 1, date: '2026-12-26T15:00:00Z', status: { short, elapsed: 90 }, venue: { name: null } }, teams, goals: { home: 3, away: 0 } });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ response: ['FT', 'AWD', 'WO'].map(row) }));
    expect((await new ApiFootballProvider().fixtures(league as never, new Date(), new Date())).map((f) => [f.status, f.awarded])).toEqual([['FINISHED', false], ['FINISHED', true], ['FINISHED', true]]);
    vi.restoreAllMocks();
    const m = (status: string) => ({ id: 1, utcDate: '2026-12-26T15:00:00Z', status, homeTeam: teams.home, awayTeam: teams.away, score: { fullTime: { home: 3, away: 0 } } });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ matches: ['FINISHED', 'AWARDED'].map(m) }));
    expect((await new FootballDataProvider().fixtures(league as never, new Date(), new Date())).map((f) => [f.status, f.awarded])).toEqual([['FINISHED', false], ['FINISHED', true]]);
  });
});

describe('a video about the match', () => {
  async function make(f: { id: string }, lang: 'en' | 'am', club = 'arsenal', rival = 'tottenham-hotspur', idea = 'We celebrate and our rival has gone very quiet') {
    const u = await fan(app, prisma, { club, rival, language: lang });
    const res = await u.a
      .post('/api/video/projects', { idea, format: 'derby_roast', durationSec: 15, language: lang, humorStyle: 'funny', aspectRatio: '9:16', clubId: await clubId(prisma, club), rivalClubId: await clubId(prisma, rival), fixtureId: f.id })
      .set('Idempotency-Key', `whistle-${Date.now()}-${match++}`);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return { u, id: res.body.project.id as string, jobId: res.body.job.id as string };
  }

  it('opens with the real score, in the language of the video, and names its source', async () => {
    const f = await fixture(at(14, '15:00'), over(2, 1));
    for (const lang of ['en', 'am'] as const) {
      const { u, id, jobId } = await make(f, lang);
      await worker.get(MediaProcessor).process(jobId, 1, 3);
      const p = (await u.a.get(`/api/video/projects/${id}`)).body;
      expect(p.status).toBe('READY');
      expect(p.scenes[0].caption).toContain('2–1');
      expect(p.scenes[0].narration).toMatch(lang === 'en' ? /^Full time! Arsenal 2, Tottenham Hotspur 1\./ : /^ጨዋታው አልቋል! አርሰናል ከ.+፣ 2 ለ 1።/);
      const all = p.scenes.map((s: { narration: string; caption: string }) => `${s.narration}\n${s.caption}`).join('\n');
      expect(scoresIn(all)).toEqual(['2–1']);
      const saved = await prisma.contentProject.findUniqueOrThrow({ where: { id } });
      expect(JSON.stringify(saved.factSources)).toContain('Full time: Arsenal 2–1 Tottenham Hotspur — ');
    }
  });

  it('tells the losing side’s story as a loss', async () => {
    const f = await fixture(at(15, '15:00'), over(2, 1));
    const { u, id, jobId } = await make(f, 'en', 'tottenham-hotspur', 'arsenal');
    await worker.get(MediaProcessor).process(jobId, 1, 3);
    const scenes = (await u.a.get(`/api/video/projects/${id}`)).body.scenes as { narration: string }[];
    expect(scenes[0]!.narration).toMatch(/We have an explanation\.$/);
    // In a long video, with every beat the stand-in writer knows: only a winner laughs at the rival's excuses.
    const played = (await app.get(FootballService).played(f.id, await clubId(prisma, 'tottenham-hotspur')))!;
    const club = (name: string) => ({ name, nameAm: null, shortName: name.slice(0, 3), nickname: null, nicknameAm: null, stadium: null });
    for (const outcome of ['lost', 'won'] as const) {
      const input: StoryboardInput = { idea: 'After the match', format: 'derby_roast', durationSec: 60, language: 'en', humorStyle: 'funny', club: club('Spurs'), rival: club('Arsenal'), facts: [], played: { ...played, outcome }, answering: null, teased: null, sceneCount: 12, variation: 1 };
      const res = await new DevTextProvider().generate({ task: 'storyboard', system: '', prompt: '', schema: aiStoryboardSchema, input, maxTokens: 1, effort: 'low' });
      expect(res.data.factRefs).toEqual([played.factId]);
      const beats = res.data.scenes.map((s) => s.caption);
      expect(beats.includes('DERBY WEEK')).toBe(false);
      if (outcome === 'lost') expect(beats).not.toContain('EXCUSES, VOL. 7');
    }
  });

  it('sends back a script with a score nobody gave, and asks for another', async () => {
    const f = await fixture(at(16, '15:00'), over(2, 1));
    const { u, id, jobId } = await make(f, 'en');
    const text = worker.get<DevTextProvider>(TEXT_PROVIDER);
    const real = text.generate.bind(text);
    const prompts: string[] = [];
    vi.spyOn(text, 'generate').mockImplementation(async (req) => {
      const res = await real(req);
      if (req.task === 'storyboard') prompts.push(req.prompt);
      if (prompts.length === 1) (res.data as { scenes: { caption: string }[] }).scenes[1]!.caption = 'WE WON 7-0';
      return res;
    });
    await worker.get(MediaProcessor).process(jobId, 1, 3);
    expect(prompts).toHaveLength(2);
    expect(prompts[0]).toContain("The fan's club WON.");
    expect(prompts[0]).toContain('Never name any other score');
    const p = (await u.a.get(`/api/video/projects/${id}`)).body;
    expect(p.status).toBe('READY');
    expect(JSON.stringify(p.scenes)).not.toContain('7-0');
  });

  it('judges scores by the facts and the fan’s own words, only when a real match is the subject', () => {
    const facts = [{ text: 'Full time: Arsenal 2–1 Tottenham Hotspur' }];
    expect(inventedScores('They lost 1-2 and we say 2 ለ 1', facts, null)).toEqual([]);
    expect(inventedScores('It should have been 5–0', facts, null)).toEqual(['5–0']);
    expect(inventedScores('It should have been 5–0', facts, 'I promised everybody 5-0')).toEqual([]);
    expect(inventedScores('It should have been 5–0', [], null)).toEqual([]);
  });
});
