import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { ChallengesService } from '../src/modules/challenges/challenges.service';
import { bootApp, fan, shutdown } from './helpers';

let app: INestApplication;
let prisma: PrismaService;
let svc: ChallengesService;
const H = 3600000;

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  svc = app.get(ChallengesService);
});
afterAll(async () => shutdown(app));

async function admin() {
  const f = await fan(app, prisma, { ageHours: 48 });
  await prisma.user.update({ where: { id: f.id }, data: { role: 'ADMIN' } });
  return f;
}

async function memePost(f: Awaited<ReturnType<typeof fan>>) {
  const p = await f.a.post('/api/studio/projects', { title: 'entry', contentType: 'meme', language: 'en', body: 'entry', clubId: null, rivalClubId: null, fixtureId: null, humorStyle: null, meme: { template: 'reaction', format: 'square', topText: 'Derby day', bottomText: 'Nerves', font: 'anton', textColor: '#FFFFFF', strokeColor: '#14161A', fontScale: 1, topY: 0.1, bottomY: 0.86, align: 'center', uppercase: true, primaryColor: '#0E5C3A', secondaryColor: '#C6F432', homeLabel: 'US', awayLabel: 'THEM', backgroundAssetId: null, visualStyle: 'poster', watermark: true }, sourceGenerationId: null });
  const post = await f.a.post('/api/posts', { body: 'My entry', projectId: p.body.id, language: 'en' });
  expect(post.status).toBe(201);
  return post.body.id as string;
}

describe('derby battles', () => {
  it('enforces submission windows, eligibility and one vote per fan', async () => {
    const boss = await admin();
    const created = await boss.a.post('/api/challenges', {
      title: 'Funniest derby meme test',
      description: 'd',
      rules: 'r',
      type: 'funniest_meme',
      fixtureId: null,
      communityId: null,
      homeClubId: null,
      awayClubId: null,
      opensAt: new Date(Date.now() - H).toISOString(),
      submissionClosesAt: new Date(Date.now() + H).toISOString(),
      votingClosesAt: new Date(Date.now() + 2 * H).toISOString(),
      prizePoints: 100,
    });
    expect(created.status).toBe(201);
    const slug = created.body.slug as string;

    const a = await fan(app, prisma, { ageHours: 48 });
    const b = await fan(app, prisma, { ageHours: 48 });
    const voter = await fan(app, prisma, { ageHours: 48 });
    const newbie = await fan(app, prisma);
    const ea = await a.a.post(`/api/challenges/${slug}/entries`, { kind: 'post', postId: await memePost(a) });
    expect(ea.status).toBe(201);
    expect((await a.a.post(`/api/challenges/${slug}/entries`, { kind: 'post', postId: await memePost(a) })).body.code).toBe('already_entered');
    // Someone else's post can't be entered; wrong submission kind is rejected.
    const stolen = await memePost(b);
    expect((await voter.a.post(`/api/challenges/${slug}/entries`, { kind: 'post', postId: stolen })).status).toBe(403);
    expect((await voter.a.post(`/api/challenges/${slug}/entries`, { kind: 'prediction', homeScore: 1, awayScore: 0 })).status).toBe(400);
    const eb = await b.a.post(`/api/challenges/${slug}/entries`, { kind: 'post', postId: stolen });
    expect(eb.status).toBe(201);

    // Voting is closed during submissions.
    expect((await voter.a.post(`/api/challenges/${slug}/votes`, { entryId: ea.body.entryId })).body.code).toBe('window_closed');
    await prisma.challenge.update({ where: { slug }, data: { submissionClosesAt: new Date(Date.now() - 1000) } });
    expect((await a.a.post(`/api/challenges/${slug}/entries`, { kind: 'post', postId: await memePost(a) })).body.code).toBe('window_closed');

    expect((await a.a.post(`/api/challenges/${slug}/votes`, { entryId: ea.body.entryId })).status).toBe(403); // own entry
    expect((await newbie.a.post(`/api/challenges/${slug}/votes`, { entryId: ea.body.entryId })).status).toBe(403); // too new
    // Concurrent double vote: exactly one succeeds.
    const votes = await Promise.all([
      voter.a.post(`/api/challenges/${slug}/votes`, { entryId: ea.body.entryId }),
      voter.a.post(`/api/challenges/${slug}/votes`, { entryId: eb.body.entryId }),
    ]);
    expect(votes.map((v) => v.status).sort()).toEqual([201, 409]);
    await b.a.post(`/api/challenges/${slug}/votes`, { entryId: ea.body.entryId }).expect(201);
    // Vote counts are hidden until results.
    const during = await voter.a.get(`/api/challenges/${slug}/entries`);
    expect(during.body.every((e: { voteCount: number | null }) => e.voteCount === null)).toBe(true);

    await prisma.challenge.update({ where: { slug }, data: { votingClosesAt: new Date(Date.now() - 1000) } });
    const id = created.body.id as string;
    const [r1, r2] = await Promise.all([svc.finalize(id), svc.finalize(id)]);
    expect([r1, r2].sort()).toEqual(['finalized', 'skipped']);
    const results = (await voter.a.get(`/api/challenges/${slug}/entries`)).body;
    const winner = results.find((e: { rank: number }) => e.rank === 1);
    expect(winner.pointsAwarded).toBeGreaterThan(0);
    const winnerId = winner.user.id as string;
    const badges = await prisma.userBadge.findMany({ where: { userId: winnerId }, include: { badge: true } });
    expect(badges.map((x) => x.badge.code)).toContain('derby_champion');
    const pts = await prisma.pointEvent.count({ where: { userId: winnerId, kind: 'challenge_prize', refId: id } });
    expect(pts).toBe(1);
  });

  it('settles predictions only from a finished fixture result', async () => {
    const boss = await admin();
    const league = await prisma.league.findFirstOrThrow();
    const fx = await prisma.fixture.create({
      data: { leagueId: league.id, provider: 'sample', externalId: `t-${Date.now()}`, homeName: 'Home FC', awayName: 'Away FC', kickoffAt: new Date(Date.now() + 2 * H), status: 'SCHEDULED', isSample: true, retrievedAt: new Date() },
    });
    const created = await boss.a.post('/api/challenges', {
      title: 'Predict test',
      description: '',
      rules: '',
      type: 'score_prediction',
      fixtureId: fx.id,
      communityId: null,
      homeClubId: null,
      awayClubId: null,
      opensAt: new Date(Date.now() - H).toISOString(),
      submissionClosesAt: new Date(Date.now() + H).toISOString(),
      votingClosesAt: null,
      prizePoints: 0,
    });
    expect(created.status).toBe(201);
    const exact = await fan(app, prisma);
    const outcome = await fan(app, prisma);
    const wrong = await fan(app, prisma);
    await exact.a.post(`/api/challenges/${created.body.slug}/entries`, { kind: 'prediction', homeScore: 2, awayScore: 1 }).expect(201);
    await outcome.a.post(`/api/challenges/${created.body.slug}/entries`, { kind: 'prediction', homeScore: 1, awayScore: 0 }).expect(201);
    await wrong.a.post(`/api/challenges/${created.body.slug}/entries`, { kind: 'prediction', homeScore: 0, awayScore: 3 }).expect(201);
    await prisma.challenge.update({ where: { id: created.body.id }, data: { submissionClosesAt: new Date(Date.now() - 1000) } });
    expect(await svc.finalize(created.body.id)).toBe('waiting');
    await prisma.fixture.update({ where: { id: fx.id }, data: { status: 'FINISHED', homeScore: 2, awayScore: 1 } });
    expect(await svc.finalize(created.body.id)).toBe('finalized');
    const entries = await prisma.challengeEntry.findMany({ where: { challengeId: created.body.id } });
    const by = (uid: string) => entries.find((e) => e.userId === uid)!;
    expect(by(exact.id)).toMatchObject({ rank: 1, pointsAwarded: 50 });
    expect(by(outcome.id)).toMatchObject({ rank: 2, pointsAwarded: 20 });
    expect(by(wrong.id)).toMatchObject({ pointsAwarded: 0 });
    expect(await prisma.userBadge.count({ where: { userId: exact.id, badge: { code: 'oracle' } } })).toBe(1);
  });

  it('does not let regular fans create platform battles', async () => {
    const f = await fan(app, prisma);
    const res = await f.a.post('/api/challenges', { title: 'Nope nope', description: '', rules: '', type: 'funniest_meme', fixtureId: null, communityId: null, homeClubId: null, awayClubId: null, opensAt: new Date().toISOString(), submissionClosesAt: new Date(Date.now() + H).toISOString(), votingClosesAt: new Date(Date.now() + 2 * H).toISOString(), prizePoints: 10 });
    expect(res.status).toBe(403);
  });
});

describe('community & moderation', () => {
  it('auto-hides a post after independent reports and lets admins restore it', async () => {
    const author = await fan(app, prisma);
    const post = await author.a.post('/api/posts', { body: 'Spurs fans in August: this is our year.', language: 'en' });
    for (let i = 0; i < 3; i++) {
      const r = await fan(app, prisma);
      await r.a.post('/api/reports', { targetType: 'post', targetId: post.body.id, reason: 'spam' }).expect(201);
    }
    expect((await author.a.get(`/api/posts/${post.body.id}`)).status).toBe(404);
    const boss = await admin();
    const reports = (await boss.a.get('/api/admin/reports')).body.filter((r: { targetId: string }) => r.targetId === post.body.id);
    await boss.a.post(`/api/admin/reports/${reports[0].id}/resolve`, { action: 'dismiss' }).expect(201);
    expect((await author.a.get(`/api/posts/${post.body.id}`)).status).toBe(200);
  });

  it('blocks threats, slurs and doxxing in posts and comments, allows banter', async () => {
    const f = await fan(app, prisma);
    expect((await f.a.post('/api/posts', { body: 'Your defence leaks more than an Addis roof in kiremt.', language: 'en' })).status).toBe(201);
    expect((await f.a.post('/api/posts', { body: 'እገድልሃለሁ ከጨዋታው በኋላ', language: 'am' })).status).toBe(422);
    expect((await f.a.post('/api/posts', { body: 'call him on 0911 234 567 and tell him', language: 'en' })).status).toBe(422);
  });

  it('maintains reaction counts and ranks the feed', async () => {
    const a = await fan(app, prisma);
    const b = await fan(app, prisma);
    const p = await a.a.post('/api/posts', { body: 'Derby day banter incoming.', language: 'en' });
    await b.a.post(`/api/posts/${p.body.id}/reactions`, { kind: 'laugh' }).expect(201);
    const changed = await b.a.post(`/api/posts/${p.body.id}/reactions`, { kind: 'fire' });
    expect(changed.body.reactions).toMatchObject({ laugh: 0, fire: 1 });
    expect(changed.body.myReaction).toBe('fire');
    const feed = await b.a.get('/api/feed?tab=for_you');
    expect(feed.status).toBe(200);
    expect(feed.body.items.length).toBeGreaterThan(0);
    // Batched feed DTOs still carry each post's counts and the viewer's own reaction.
    const latest = await b.a.get('/api/feed?tab=latest');
    const mine = latest.body.items.find((i: { id: string }) => i.id === p.body.id);
    expect(mine).toMatchObject({ reactions: { fire: 1, laugh: 0 }, myReaction: 'fire', isMine: false });
  });

  it('For you shows a new post at once and drops a hidden one at once, despite the candidate cache', async () => {
    const a = await fan(app, prisma);
    const viewer = await fan(app, prisma);
    await viewer.a.get('/api/feed?tab=for_you').expect(200); // warm the cache
    const p = await a.a.post('/api/posts', { body: `Fresh banter ${Date.now()}`, language: 'en' });
    const ids = async () => {
      const ids: string[] = [];
      for (let cursor: string | null = '0'; cursor !== null && ids.length < 400; ) {
        const page: { body: { items: { id: string }[]; nextCursor: string | null } } = await viewer.a.get(`/api/feed?tab=for_you&cursor=${cursor}`);
        ids.push(...page.body.items.map((i) => i.id));
        cursor = page.body.nextCursor;
      }
      return ids;
    };
    expect(await ids()).toContain(p.body.id);
    await prisma.post.update({ where: { id: p.body.id }, data: { status: 'HIDDEN' } });
    expect(await ids()).not.toContain(p.body.id);
  });

  it('counts simultaneous reactions from one fan once (double-tap)', async () => {
    const a = await fan(app, prisma);
    const b = await fan(app, prisma);
    const p = await a.a.post('/api/posts', { body: 'Double tap test.', language: 'en' });
    const results = await Promise.all(Array.from({ length: 6 }, () => b.a.post(`/api/posts/${p.body.id}/reactions`, { kind: 'goal' })));
    expect(results.map((r) => r.status)).toEqual(Array(6).fill(201));
    const post = await prisma.post.findUniqueOrThrow({ where: { id: p.body.id } });
    expect(post.reactionCount).toBe(1);
    expect(await prisma.reaction.count({ where: { postId: p.body.id } })).toBe(1);
  });
});

describe('community battles', () => {
  it('require the Community plan for non-staff admins', async () => {
    const owner = await fan(app, prisma);
    const c = await owner.a.post('/api/communities', { name: `Plan test ${Date.now()}`, slug: `plan-test-${Date.now().toString(36)}`, description: '', clubId: null, visibility: 'public' });
    expect(c.status).toBe(201);
    const body = { title: 'Community meme battle', description: '', rules: '', type: 'funniest_meme', fixtureId: null, communityId: c.body.id, homeClubId: null, awayClubId: null, opensAt: new Date().toISOString(), submissionClosesAt: new Date(Date.now() + H).toISOString(), votingClosesAt: new Date(Date.now() + 2 * H).toISOString(), prizePoints: 10 };
    const denied = await owner.a.post('/api/challenges', body);
    expect(denied.status).toBe(402);
    const plan = await prisma.plan.findUniqueOrThrow({ where: { code: 'community' } });
    await prisma.subscription.update({ where: { userId: owner.id }, data: { planId: plan.id, currentPeriodEnd: new Date(Date.now() + 86400000) } });
    expect((await owner.a.post('/api/challenges', body)).status).toBe(201);
  });
});
