import { execFileSync } from 'node:child_process';
import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DEFAULT_FAN, isSaved, SHOOTOUT_SPOTS, type ShootoutDto, type ShootoutListItemDto, type ShootoutSpot, type VideoProjectDto } from '@sceneai/shared';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { MediaService } from '../src/modules/media/media.service';
import { RenderProcessor } from '../src/modules/render/render.processor';
import { MAX_OPEN_SHOOTOUTS, ShootoutsService } from '../src/modules/shootouts/shootouts.service';
import { shootoutScenes } from '../src/modules/video/shootout-video';
import { WorkerModule } from '../src/worker.module';
import { type Agent, agent, bootApp, fan, grant, PASSWORD, shutdown } from './helpers';

type Fan = Awaited<ReturnType<typeof fan>>;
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

/** The challenger's sealed five: which corner to shoot at, and where to dive. */
const SHOTS: ShootoutSpot[] = ['low_left', 'high_right', 'middle', 'low_right', 'high_left'];
const DIVES: ShootoutSpot[] = ['high_left', 'low_right', 'low_left', 'middle', 'high_right'];
const PICKS = { shots: SHOTS, dives: DIVES };
const not = (s: ShootoutSpot) => SHOOTOUT_SPOTS.find((x) => x !== s)!;

const start = async (by: Fan, over: object = {}) => (await by.a.post('/api/shootouts', { picks: PICKS, ...over }).expect(201)).body as ShootoutDto;
const look = async (a: Agent, token: string) => (await a.get(`/api/shootouts/${token}`).expect(200)).body as ShootoutDto;
const join = async (a: Agent, token: string, name?: string) => (await a.post(`/api/shootouts/${token}/join`, name ? { name } : {}).expect(200)).body as ShootoutDto;
const kick = async (a: Agent, token: string, n: number, spot: ShootoutSpot) => (await a.post(`/api/shootouts/${token}/kicks`, { n, spot }).expect(200)).body as ShootoutDto;
const seen = async (a: Agent, token: string, n: number) => (await a.post(`/api/shootouts/${token}/seen`, { n }).expect(200)).body as ShootoutDto;
const told = (id: string) => prisma.notification.findMany({ where: { userId: id, type: 'challenge' }, orderBy: { createdAt: 'asc' }, select: { title: true, body: true, href: true } });
const name = async (f: Fan) => (await prisma.user.findUniqueOrThrow({ where: { id: f.id } })).displayName;
const follow = (who: Fan, whom: Fan) => who.a.post(`/api/users/${whom.username}/follow`).expect(201);

/**
 * The friend answers the sealed five. `saves` and `goals` say, round by round, whether they
 * keep the challenger's shot out and whether theirs goes in.
 */
async function answer(a: Agent, token: string, saves: boolean[], goals: boolean[]) {
  let s = await look(a, token);
  for (let i = 0; i < 10 && s.move === 'answer'; i++) {
    const round = Math.floor(i / 2);
    const spot = i % 2 === 0 ? (saves[round] ? SHOTS[round]! : not(SHOTS[round]!)) : goals[round] ? not(DIVES[round]!) : DIVES[round]!;
    s = await kick(a, token, i, spot);
  }
  return s;
}
const YES = [true, true, true, true, true];
const NO = [false, false, false, false, false];

describe('a shootout between two fans', () => {
  it('goes kick by kick, tells the challenger without spoiling it, and lets them watch it first', async () => {
    const [abel, sara] = [await fan(app, prisma, { language: 'am' }), await fan(app, prisma, { club: 'tottenham-hotspur', rival: 'arsenal' })];
    const mine = await start(abel);
    expect(mine).toMatchObject({ status: 'open', me: 'challenger', move: 'wait', kicks: [], friend: null, sent: false, record: null, videoId: null });
    expect(await look(sara.a, mine.token)).toMatchObject({ status: 'open', me: null, move: 'join', kicks: [], challenger: { user: { username: abel.username } } });

    expect(await join(sara.a, mine.token)).toMatchObject({ status: 'playing', me: 'friend', move: 'answer', kicks: [] });
    // She reads his first shot, and beats his keeper.
    const one = await kick(sara.a, mine.token, 0, 'low_left');
    expect(one.kicks).toEqual([{ n: 0, by: 'challenger', shot: 'low_left', dive: 'low_left', goal: false }]);
    const two = await kick(sara.a, mine.token, 1, 'low_right');
    expect(two.kicks[1]).toEqual({ n: 1, by: 'friend', shot: 'low_right', dive: 'high_left', goal: true });
    // While she plays he sees that she is, and nothing else.
    expect(await look(abel.a, mine.token)).toMatchObject({ status: 'playing', move: 'wait', kicks: [], winner: null, friend: { user: { username: sara.username } } });
    expect(await told(abel.id)).toEqual([]);

    let s = two;
    for (const [n, spot] of [[2, 'high_right'], [3, 'high_left'], [4, 'middle'], [5, 'high_left']] as const) s = await kick(sara.a, mine.token, n, spot);
    // Three–nil with two rounds to go: nobody catches that.
    expect(s).toMatchObject({ status: 'over', winner: 'friend', move: null, seen: 6, record: { won: 1, lost: 0, drawn: 0 } });
    expect(s.kicks).toHaveLength(6);

    expect(await told(abel.id)).toEqual([{ title: `${await name(sara)} የፍጹም ቅጣት ምቱን ጨርሰዋል`, body: 'እንዴት እንዳለቀ ይመልከቱ።', href: `/shootout/${mine.token}` }]);
    // The list doesn't give the score away either.
    const [item] = (await abel.a.get('/api/shootouts').expect(200)).body as ShootoutListItemDto[];
    expect(item).toMatchObject({ token: mine.token, status: 'over', me: 'challenger', move: 'watch', score: null, other: { user: { username: sara.username } } });
    const his = await look(abel.a, mine.token);
    expect(his).toMatchObject({ status: 'over', move: 'watch', seen: 0 });
    expect(his.kicks).toHaveLength(6);
    expect(await seen(abel.a, mine.token, 20)).toMatchObject({ move: null, seen: 6, record: { won: 0, lost: 1, drawn: 0 } });
    expect(((await abel.a.get('/api/shootouts').expect(200)).body as ShootoutListItemDto[])[0]).toMatchObject({ move: null, score: { mine: 0, theirs: 3, result: 'lost' } });
    // It is between the two of them.
    const passerBy = await fan(app, prisma);
    for (const a of [passerBy.a, agent(app)]) expect((await a.get(`/api/shootouts/${mine.token}`).expect(410)).body.code).toBe('shootout_closed');
  });

  it('never lets out what is sealed before it is answered', async () => {
    const [abel, sara] = [await fan(app, prisma), await fan(app, prisma)];
    const picks = { shots: ['high_left', 'high_left', 'high_left', 'high_left', 'high_left'], dives: ['low_right', 'low_right', 'low_right', 'low_right', 'low_right'] };
    const { body } = await abel.a.post('/api/shootouts', { picks }).expect(201);
    const spots = (x: unknown) => JSON.stringify(x).match(/high_left|low_right/g) ?? [];
    expect(spots(body)).toEqual([]);
    expect(spots(await look(sara.a, body.token))).toEqual([]);
    expect(spots(await join(sara.a, body.token))).toEqual([]);
    expect(spots(await kick(sara.a, body.token, 0, 'middle'))).toEqual(['high_left']);
    expect(spots(await kick(sara.a, body.token, 1, 'middle'))).toEqual(['high_left', 'low_right']);
    expect(spots((await sara.a.get('/api/shootouts').expect(200)).body)).toEqual([]);
    // Not in her copy of her data either; his own are in his.
    expect(spots(((await sara.a.get('/api/me/export')).body as { shootouts: unknown }).shootouts)).toEqual([]);
    expect(spots(((await abel.a.get('/api/me/export')).body as { shootouts: unknown }).shootouts)).toHaveLength(10);
  });

  it('takes a pick once: sending it again, changing it or answering out of turn does nothing', async () => {
    const [abel, sara, other] = [await fan(app, prisma), await fan(app, prisma), await fan(app, prisma)];
    const { token } = await start(abel);
    expect((await abel.a.post(`/api/shootouts/${token}/kicks`, { n: 0, spot: 'middle' }).expect(409)).body.code).toBe('not_your_turn');
    await join(sara.a, token);
    // Two taps at once, one of them somewhere else: the first counts.
    const both = await Promise.all([sara.a.post(`/api/shootouts/${token}/kicks`, { n: 0, spot: 'middle' }), sara.a.post(`/api/shootouts/${token}/kicks`, { n: 0, spot: 'low_left' })]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(both[0]!.body.kicks).toHaveLength(1);
    expect(both[1]!.body.kicks).toEqual(both[0]!.body.kicks);
    const first = both[0]!.body.kicks[0];
    expect((await kick(sara.a, token, 0, 'high_right')).kicks).toEqual([first]);
    // Skipping ahead, somebody else's turn, and somebody else altogether.
    expect((await sara.a.post(`/api/shootouts/${token}/kicks`, { n: 2, spot: 'middle' }).expect(409)).body.code).toBe('not_your_turn');
    await sara.a.post(`/api/shootouts/${token}/seal`, PICKS).expect(409);
    await sara.a.post(`/api/shootouts/${token}/kicks`, { n: 1, spot: 'over_the_bar' }).expect(400);
    for (const path of ['kicks', 'seal', 'seen']) await other.a.post(`/api/shootouts/${token}/${path}`, { n: 1, spot: 'middle', ...PICKS }).expect(404);
    await other.a.delete(`/api/shootouts/${token}`).expect(404);
    expect((await look(sara.a, token)).kicks).toEqual([first]);
  });

  it('goes to sudden death the other way round, and can end level', async () => {
    const [abel, sara] = [await fan(app, prisma), await fan(app, prisma)];
    const { token } = await start(abel);
    await join(sara.a, token);
    const level = await answer(sara.a, token, NO, YES);
    expect(level).toMatchObject({ status: 'level', move: 'seal', winner: null });
    expect(level.kicks).toHaveLength(10);
    // She seals five; he hears of it once.
    const sealed = { shots: ['middle', 'low_left', 'low_left', 'low_left', 'low_left'], dives: ['high_right', 'high_left', 'high_left', 'high_left', 'high_left'] };
    const waiting = (await sara.a.post(`/api/shootouts/${token}/seal`, sealed).expect(200)).body as ShootoutDto;
    expect(waiting).toMatchObject({ status: 'sudden_death', move: 'wait' });
    await sara.a.post(`/api/shootouts/${token}/seal`, sealed).expect(409);
    expect(await told(abel.id)).toEqual([{ title: `Level with ${await name(sara)}: sudden death`, body: 'It’s your turn now. One miss can end it.', href: `/shootout/${token}` }]);

    const his = await look(abel.a, token);
    expect(his).toMatchObject({ move: 'watch' });
    expect(JSON.stringify(his.kicks.slice(10))).toBe('[]');
    expect(await seen(abel.a, token, 10)).toMatchObject({ move: 'answer' });
    // Both score in the first round, so it goes on; then he misses and she doesn't.
    expect((await kick(abel.a, token, 10, 'low_left')).kicks[10]).toMatchObject({ by: 'challenger', shot: 'low_left', dive: 'high_right', goal: true });
    expect((await kick(abel.a, token, 11, 'low_left')).kicks[11]).toMatchObject({ by: 'friend', shot: 'middle', dive: 'low_left', goal: true });
    // What he does stays out of her sight until it is over.
    expect((await look(sara.a, token)).kicks).toHaveLength(10);
    await kick(abel.a, token, 12, 'high_left');
    const over = await kick(abel.a, token, 13, 'high_left');
    expect(over).toMatchObject({ status: 'over', winner: 'friend', record: { won: 0, lost: 1, drawn: 0 } });
    expect((await told(sara.id)).map((t) => t.title)).toEqual([`${await name(abel)} finished your penalty shootout`]);
    expect(await look(sara.a, token)).toMatchObject({ move: 'watch', seen: 10 });

    // And one that nobody wins.
    const again = await start(sara, { rematchOf: token });
    await join(abel.a, again.token);
    expect(await answer(abel.a, again.token, YES, NO)).toMatchObject({ status: 'level' });
    await abel.a.post(`/api/shootouts/${again.token}/seal`, sealed).expect(200);
    await seen(sara.a, again.token, 10);
    let s = await look(sara.a, again.token);
    for (let i = 0; i < 10; i++) s = await kick(sara.a, again.token, 10 + i, i % 2 === 0 ? 'low_right' : 'high_right');
    expect(s).toMatchObject({ status: 'over', winner: null, record: { won: 1, lost: 0, drawn: 1 } });
    expect(s.kicks).toHaveLength(20);
  });
});

describe('who may take it up', () => {
  it('the first with the link, and only one of them', async () => {
    const [abel, sara, dawit] = [await fan(app, prisma), await fan(app, prisma), await fan(app, prisma)];
    const { token } = await start(abel);
    const both = await Promise.all([sara.a.post(`/api/shootouts/${token}/join`), dawit.a.post(`/api/shootouts/${token}/join`)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 410]);
    expect(both.find((r) => r.status === 410)!.body.code).toBe('shootout_closed');
    // Joining your own changes nothing.
    expect(await join(abel.a, token)).toMatchObject({ me: 'challenger' });
  });

  it('only the follower it was sent to; a rematch goes to the other fan, follower or not', async () => {
    const [abel, sara, dawit] = [await fan(app, prisma), await fan(app, prisma, { language: 'am' }), await fan(app, prisma)];
    expect((await abel.a.post('/api/shootouts', { picks: PICKS, friendId: sara.id }).expect(403)).body.code).toBe('not_a_follower');
    await abel.a.post('/api/shootouts', { picks: PICKS, friendId: abel.id }).expect(400);
    await follow(sara, abel);
    const { token, sent } = await start(abel, { friendId: sara.id });
    expect(sent).toBe(true);
    expect(await told(sara.id)).toEqual([{ title: `${await name(abel)} በፍጹም ቅጣት ምት ይፈትኑዎታል`, body: 'ለእያንዳንዳችሁ አምስት ምት። የት እንደሚመቱ መገመት ይችላሉ?', href: `/shootout/${token}` }]);
    expect(((await sara.a.get('/api/shootouts').expect(200)).body as ShootoutListItemDto[])[0]).toMatchObject({ token, move: 'join', me: 'friend' });
    expect(await look(dawit.a, token)).toMatchObject({ move: null, me: null });
    for (const a of [dawit.a, agent(app)]) await a.post(`/api/shootouts/${token}/join`).expect(410);
    await join(sara.a, token);
    // No rematch before it is over, nor of somebody else's.
    expect((await sara.a.post('/api/shootouts', { picks: PICKS, rematchOf: token }).expect(409)).body.code).toBe('no_rematch');
    await answer(sara.a, token, YES, YES);
    await dawit.a.post('/api/shootouts', { picks: PICKS, rematchOf: token }).expect(409);
    // Abel doesn't follow Sara, but they have played.
    const again = await start(sara, { rematchOf: token });
    expect(again).toMatchObject({ sent: true, friend: { user: { username: abel.username } } });
    expect(await look(abel.a, again.token)).toMatchObject({ move: 'join' });
    // Turned down.
    await abel.a.delete(`/api/shootouts/${again.token}`).expect(200);
    expect(await look(sara.a, again.token)).toMatchObject({ status: 'cancelled', move: null });
    await abel.a.post(`/api/shootouts/${again.token}/join`).expect(410);
  });

  it('a visitor without an account, who keeps it when they sign up', async () => {
    const abel = await fan(app, prisma);
    const { token } = await start(abel);
    const visitor = agent(app);
    expect((await visitor.post(`/api/shootouts/${token}/join`, { name: 'kill yourself' })).status).toBe(422);
    await visitor.post(`/api/shootouts/${token}/join`, { name: '<b>Hi</b>' }).expect(400);
    const res = await visitor.post(`/api/shootouts/${token}/join`, { name: 'Kebede' }).expect(200);
    const cookie = String(res.headers['set-cookie']);
    expect(cookie).toMatch(/^rv_so=/);
    expect(cookie).toContain(`Path=/api/shootouts/${token}`);
    expect(cookie).toMatch(/HttpOnly/i);
    // The key itself is nowhere else: not in the answer, and only hashed in the database.
    const secret = /rv_so=([\w-]+)/.exec(cookie)![1]!;
    expect(JSON.stringify(res.body)).not.toContain(secret);
    expect((await prisma.shootout.findUniqueOrThrow({ where: { token } })).guestKeyHash).not.toContain(secret);
    expect(res.body).toMatchObject({ me: 'friend', move: 'answer', claimable: false, friend: { user: null, name: 'Kebede' } });

    // Another visitor isn't them.
    await agent(app).get(`/api/shootouts/${token}`).expect(410);
    expect(await answer(visitor, token, YES, YES)).toMatchObject({ status: 'over', winner: 'friend' });
    expect((await told(abel.id)).map((t) => t.title)).toEqual(['Kebede finished your penalty shootout']);
    // Nobody to send a rematch to yet.
    expect((await abel.a.post('/api/shootouts', { picks: PICKS, rematchOf: token }).expect(409)).body.code).toBe('no_rematch');

    // They sign up in the same browser: it says so, and joining again puts it in their account.
    const email = `keb${Date.now()}@example.test`;
    await visitor.post('/api/auth/register', { email, username: `keb_${Date.now().toString(36)}`, displayName: 'Kebede T', password: PASSWORD, acceptTerms: true }).expect(202);
    const { id } = await prisma.user.update({ where: { email }, data: { emailVerifiedAt: new Date() } });
    await visitor.post('/api/auth/login', { email, password: PASSWORD }).expect(200);
    expect(await look(visitor, token)).toMatchObject({ me: 'friend', claimable: true });
    const claimed = await visitor.post(`/api/shootouts/${token}/join`).expect(200);
    expect(claimed.body).toMatchObject({ me: 'friend', claimable: false, friend: { user: { displayName: 'Kebede T' } }, record: { won: 1, lost: 0, drawn: 0 } });
    expect(String(claimed.headers['set-cookie'])).toMatch(/rv_so=;/);
    expect(await prisma.shootout.findUniqueOrThrow({ where: { token } })).toMatchObject({ friendId: id, guestName: null, guestKeyHash: null });
  });

  it('nobody, once it is called off, out of date, or the challenger is gone', async () => {
    const [abel, sara] = [await fan(app, prisma), await fan(app, prisma)];
    const off = await start(abel);
    await abel.a.delete(`/api/shootouts/${off.token}`).expect(200);
    await sara.a.get(`/api/shootouts/${off.token}`).expect(410);
    await agent(app).get(`/api/shootouts/${off.token}/preview`).expect(410);

    const old = await start(abel);
    await prisma.shootout.update({ where: { token: old.token }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await sara.a.post(`/api/shootouts/${old.token}/join`).expect(410);
    expect(await look(abel.a, old.token)).toMatchObject({ status: 'expired', move: null });

    const suspended = await start(abel);
    await prisma.user.update({ where: { id: abel.id }, data: { suspendedAt: new Date() } });
    await sara.a.get(`/api/shootouts/${suspended.token}`).expect(410);
    await agent(app).get(`/api/shootouts/${suspended.token}/preview.jpg`).expect(410);
    await agent(app).get('/api/shootouts/nonsense').expect(404);
    await agent(app).get('/api/shootouts').expect(401);
    await agent(app).post('/api/shootouts', { picks: PICKS }).expect(401);
  });

  it('a limited number at a time', async () => {
    const abel = await fan(app, prisma);
    await prisma.shootout.createMany({ data: Array.from({ length: MAX_OPEN_SHOOTOUTS }, (_, i) => ({ token: `${abel.id.slice(-12)}${String(i).padStart(12, '0')}`, challengerId: abel.id, first: PICKS, expiresAt: new Date(Date.now() + 86_400_000) })) });
    expect((await abel.a.post('/api/shootouts', { picks: PICKS }).expect(409)).body.code).toBe('too_many_shootouts');
    await prisma.shootout.updateMany({ where: { challengerId: abel.id }, data: { status: 'CANCELLED' } });
    await start(abel);
  });
});

describe('the link', () => {
  it('shows who is asking, in their language, and never how it stands', async () => {
    const [abel, sara] = [await fan(app, prisma, { language: 'am' }), await fan(app, prisma)];
    const { token } = await start(abel);
    const before = (await agent(app).get(`/api/shootouts/${token}/preview`).expect(200)).body;
    expect(before).toMatchObject({ title: `${await name(abel)} በፍጹም ቅጣት ምት ይፈትኑዎታል`, language: 'am', image: `/api/shootouts/${token}/preview.jpg` });
    const jpeg = await agent(app).raw.get(before.image).buffer(true).expect('Content-Type', 'image/jpeg').expect(200);
    expect(await sharp(jpeg.body as Buffer).metadata()).toMatchObject({ format: 'jpeg', width: before.width, height: before.height });
    await join(sara.a, token);
    await answer(sara.a, token, YES, YES);
    expect((await agent(app).get(`/api/shootouts/${token}/preview`).expect(200)).body).toEqual(before);
  });
});

describe('the video of it', () => {
  const make = (f: Fan, token: string, body: object = { language: 'en' }) => f.a.post(`/api/video/shootouts/${token}`, body);

  it('fits the plan, shows the kicks that mattered, and names nobody in its words', () => {
    const kicks = Array.from({ length: 20 }, (_, n) => ({ n, by: n % 2 ? ('friend' as const) : ('challenger' as const), shot: SHOTS[n % 5]!, dive: n % 3 ? DIVES[n % 5]! : SHOTS[n % 5]!, goal: n % 3 !== 0 }));
    const state = { kicks, challenger: 6, friend: 7, stage: 'over' as const, turn: null, winner: 'friend' as const };
    for (const max of [15, 30, 60]) {
      for (const lang of ['en', 'am'] as const) {
        const scenes = shootoutScenes(state, 'friend', lang, max);
        expect(scenes.reduce((a, s) => a + s.durationMs, 0)).toBeLessThanOrEqual(max * 1000);
        expect(scenes.length).toBeLessThanOrEqual(12);
        expect(scenes.length).toBeGreaterThanOrEqual(5);
        expect(scenes.at(-1)!.part).toMatchObject({ kind: 'end', winner: 'hero' });
        expect(scenes.every((s) => s.durationMs >= 1500 && s.caption.trim())).toBe(true);
        // Every save is a save in words too, and no goal is.
        for (const s of scenes.slice(0, -1)) if (s.part.kind === 'kick' && lang === 'en') expect(/save|caught|book|not today|hands/i.test(s.caption)).toBe(isSaved(s.part.shot, s.part.dive));
        expect(new Set(scenes.map((s) => /[ሀ-፿]/.test(s.caption)))).toEqual(new Set([lang === 'am']));
      }
    }
  });

  it('is made free from the kicks, for each of the two, once, and renders', async () => {
    const [abel, sara, other] = [await fan(app, prisma), await fan(app, prisma, { club: 'tottenham-hotspur', rival: 'arsenal' }), await fan(app, prisma)];
    await prisma.userPreference.update({ where: { userId: abel.id }, data: { fan: { ...DEFAULT_FAN } } });
    const { token } = await start(abel);
    await join(sara.a, token);
    await make(sara, token).expect(409);
    await answer(sara.a, token, [true, false, true, true, true], YES);
    // He hasn't watched it yet.
    expect((await make(abel, token).expect(409)).body.code).toBe('shootout_not_over');
    await make(other, token).expect(404);
    await agent(app).post(`/api/video/shootouts/${token}`, { language: 'en' }).expect(401);

    const before = (await sara.a.get('/api/me')).body.credits;
    const both = await Promise.all([make(sara, token), make(sara, token)]);
    expect(both.map((r) => r.status)).toEqual([201, 201]);
    const video = both[0]!.body as VideoProjectDto;
    expect(both[1]!.body.id).toBe(video.id);
    expect((await sara.a.get('/api/me')).body.credits).toBe(before);
    expect(video).toMatchObject({
      title: 'Penalty shootout 3–1',
      status: 'READY',
      language: 'en',
      names: { hero: await name(sara), villain: await name(abel) },
      friend: { status: 'accepted', friend: { username: abel.username } },
      settings: { aspectRatio: '9:16', screenText: 'clean' },
    });
    expect(video.scenes.every((s) => s.image && s.transition === 'cut' && s.simulation?.shootout)).toBe(true);
    expect(video.scenes.at(-1)!.simulation!.shootout).toMatchObject({ kind: 'end', winner: 'hero' });
    expect(video.scenes.reduce((a, s) => a + s.durationMs, 0)).toBeLessThanOrEqual(15_000);
    // The words have no names in them: they are on the board only.
    for (const f of [abel, sara]) expect(JSON.stringify(video.scenes)).not.toContain(await name(f));
    expect(await look(sara.a, token)).toMatchObject({ videoId: video.id });
    expect((await look(abel.a, token)).videoId).toBeNull();

    // The kick stays the same kick: with another camera, drawn again, and copied.
    const url = `/api/video/projects/${video.id}`;
    const scene = video.scenes[0]!;
    const shootout = scene.simulation!.shootout;
    const at = (dto: VideoProjectDto, i: number) => dto.scenes[i]!.simulation;
    expect(at((await sara.a.patch(`${url}/scenes/${scene.id}`, { camera: 'close' }).expect(200)).body, 0)).toMatchObject({ camera: 'close', shootout });
    expect(at((await sara.a.post(`${url}/scenes/${scene.id}/animate`, {}).expect(201)).body, 0)).toMatchObject({ camera: 'close', shootout });
    expect(at((await sara.a.post(`${url}/scenes/${scene.id}/duplicate`).expect(201)).body, 1)).toMatchObject({ shootout });
    // Another animation chosen on purpose replaces it.
    const swapped = (await sara.a.post(`${url}/scenes/${(await sara.a.get(url)).body.scenes[1].id}/animate`, { moment: 'street_party' }).expect(201)).body as VideoProjectDto;
    expect(at(swapped, 1)).toMatchObject({ moment: 'street_party' });
    expect(at(swapped, 1)!.shootout).toBeUndefined();
    await sara.a.delete(`${url}/scenes/${swapped.scenes[1]!.id}`).expect(200);
    // No writer rewrites what happened.
    expect((await sara.a.post(`${url}/storyboard`, {}).set('Idempotency-Key', `so-${token}`).expect(409)).body.code).toBe('shootout_script');

    await grant(prisma, sara.id, 100);
    const job = (await sara.a.post(`${url}/render`).set('Idempotency-Key', `so-render-${token}`).expect(201)).body;
    await worker.get(RenderProcessor).process(job.id, 1, 2);
    const done = (await sara.a.get(`/api/jobs/${job.id}`)).body;
    expect(done.status).toBe('SUCCEEDED');
    const media = worker.get(MediaService);
    const file = `/tmp/sceneai-shootout-${job.id}.mp4`;
    await media.downloadTo(await prisma.mediaAsset.findUniqueOrThrow({ where: { id: done.output.id } }), file);
    const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString());
    // Voices and all, it keeps to the plan's 15 seconds, so it can always be made again.
    expect(seconds).toBeGreaterThan(10);
    expect(seconds).toBeLessThan(15.5);

    // Posted, it credits his fan; and he can take himself out, name and all.
    const post = (await sara.a.post('/api/posts', { body: '', projectId: video.id, language: 'en' }).expect(201)).body;
    expect(post.project.friend).toMatchObject({ username: abel.username });
    const { token: part } = await prisma.fanInvite.findFirstOrThrow({ where: { projectId: video.id } });
    await abel.a.post(`/api/fan-invites/${part}/leave`).expect((r) => expect(r.status).toBeLessThan(300));
    expect((await sara.a.get(url)).body).toMatchObject({ names: { hero: await name(sara), villain: null }, friend: null });
  }, 180_000);

  it('uses the plan’s time, speaks Amharic, and plays against a visitor by their name', async () => {
    const abel = await fan(app, prisma, { language: 'am' });
    const { token } = await start(abel);
    const visitor = agent(app);
    await join(visitor, token, 'አበበ');
    await answer(visitor, token, NO, [true, false, false, false, false]);
    await seen(abel.a, token, 10);
    const video = (await make(abel, token, { language: 'am', aspectRatio: '1:1' }).expect(201)).body as VideoProjectDto;
    expect(video).toMatchObject({ title: expect.stringMatching(/^ፍጹም ቅጣት ምት \d–\d$/), language: 'am', names: { hero: await name(abel), villain: 'አበበ' }, friend: null, settings: { aspectRatio: '1:1' } });
    expect(video.scenes.every((s) => /[ሀ-፿]/.test(s.caption))).toBe(true);
    // Deleted, it can be made again.
    await abel.a.delete(`/api/studio/projects/${video.id}`).expect((r) => expect(r.status).toBeLessThan(300));
    expect((await look(abel.a, token)).videoId).toBeNull();
    expect((await make(abel, token, { language: 'en' }).expect(201)).body.id).not.toBe(video.id);
  });
});

describe('afterwards', () => {
  it('goes with a closed account; the other’s video stays, without the name', async () => {
    const [abel, sara] = [await fan(app, prisma), await fan(app, prisma)];
    const { token } = await start(abel);
    await join(sara.a, token);
    await answer(sara.a, token, YES, YES);
    const video = (await sara.a.post(`/api/video/shootouts/${token}`, { language: 'en' }).expect(201)).body as VideoProjectDto;
    await abel.a.delete('/api/me', { password: PASSWORD, confirm: 'DELETE' }).expect((r) => expect(r.status).toBeLessThan(300));
    expect(await prisma.shootout.count({ where: { token } })).toBe(0);
    await sara.a.get(`/api/shootouts/${token}`).expect(404);
    const left = (await sara.a.get(`/api/video/projects/${video.id}`).expect(200)).body as VideoProjectDto;
    expect(left.scenes).toHaveLength(video.scenes.length);
    expect(JSON.stringify(left)).not.toContain(`Fan ${abel.username.slice(4)}`);
  });

  it('is swept a month after nobody finished it; finished ones stay', async () => {
    const [abel, sara] = [await fan(app, prisma), await fan(app, prisma)];
    const [stale, recent, done] = [await start(abel), await start(abel), await start(abel)];
    await join(sara.a, done.token);
    await answer(sara.a, done.token, YES, YES);
    const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
    await prisma.shootout.updateMany({ where: { token: { in: [stale.token, done.token] } }, data: { expiresAt: ago(31) } });
    await prisma.shootout.update({ where: { token: recent.token }, data: { expiresAt: ago(29) } });
    expect(await worker.get(ShootoutsService).sweep()).toBeGreaterThanOrEqual(1);
    expect((await prisma.shootout.findMany({ where: { challengerId: abel.id }, select: { token: true } })).map((r) => r.token).sort()).toEqual([recent.token, done.token].sort());
  });
});
