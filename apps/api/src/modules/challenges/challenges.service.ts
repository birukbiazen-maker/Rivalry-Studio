import { Injectable } from '@nestjs/common';
import {
  type ChallengeDto,
  type ChallengeEntryDto,
  type ChallengePhase,
  CHALLENGE_TYPE_META,
  type ChallengeType,
  type CreateChallengeInput,
  createChallengeSchema,
  slugify,
  type SubmitEntryInput,
} from '@sceneai/shared';
import { randomBytes } from 'node:crypto';
import { AuditService } from '../../common/audit.service';
import { AppError, badRequest, conflict, forbidden, notFound, secondStepNeeded } from '../../common/errors';
import { logger } from '../../common/logger';
import { PrismaService } from '../../common/prisma.service';
import { Prisma, type Challenge, type Fixture } from '../../generated/prisma/client';
import { postInclude, PostsService } from '../community/posts.service';
import { clubDto, clubInclude } from '../football/club.mapper';
import { FootballService } from '../football/football.service';
import { GamificationService, POINTS } from '../gamification/gamification.service';
import { MediaService } from '../media/media.service';
import { NotificationsService } from '../notifications/notifications.service';
import { userSummary, userSummaryInclude } from '../users/user.mapper';
import { PlansService } from '../billing/plans.service';

const include = {
  fixture: { include: { league: true, homeClub: { include: clubInclude }, awayClub: { include: clubInclude } } },
  homeClub: { include: clubInclude },
  awayClub: { include: clubInclude },
  community: { select: { id: true, slug: true, name: true } },
} satisfies Prisma.ChallengeInclude;
type Row = Prisma.ChallengeGetPayload<{ include: typeof include }>;

const PRIZE_SPLIT = [1, 0.6, 0.3];
/** Accounts younger than this cannot vote (anti-sockpuppet). */
const MIN_VOTER_AGE_MS = 60 * 60 * 1000;

export function phaseOf(c: Pick<Challenge, 'status' | 'type' | 'opensAt' | 'submissionClosesAt' | 'votingClosesAt'>, now = new Date()): ChallengePhase {
  if (c.status === 'CANCELLED') return 'CANCELLED';
  if (c.status === 'FINALIZED') return 'COMPLETED';
  if (now < c.opensAt) return 'UPCOMING';
  if (now < c.submissionClosesAt) return 'SUBMISSIONS';
  if (c.type === 'score_prediction') return 'AWAITING_RESULT';
  if (c.votingClosesAt && now < c.votingClosesAt) return 'VOTING';
  return 'AWAITING_RESULT';
}

function outcome(h: number, a: number) {
  return Math.sign(h - a);
}

@Injectable()
export class ChallengesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly posts: PostsService,
    private readonly football: FootballService,
    private readonly gamification: GamificationService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly plans: PlansService,
  ) {}

  private async dto(c: Row, viewerId: string | null): Promise<ChallengeDto> {
    const [myEntry, myVote] = viewerId
      ? await Promise.all([
          this.prisma.challengeEntry.findUnique({ where: { challengeId_userId: { challengeId: c.id, userId: viewerId } } }),
          this.prisma.vote.findUnique({ where: { challengeId_voterId: { challengeId: c.id, voterId: viewerId } } }),
        ])
      : [null, null];
    return {
      id: c.id,
      slug: c.slug,
      title: c.title,
      description: c.description,
      rules: c.rules,
      type: c.type as ChallengeType,
      phase: phaseOf(c),
      opensAt: c.opensAt.toISOString(),
      submissionClosesAt: c.submissionClosesAt.toISOString(),
      votingClosesAt: c.votingClosesAt?.toISOString() ?? null,
      prizePoints: c.prizePoints,
      fixture: c.fixture ? await this.football.fixtureDto(c.fixture) : null,
      homeClub: c.homeClub ? clubDto(c.homeClub) : null,
      awayClub: c.awayClub ? clubDto(c.awayClub) : null,
      community: c.community,
      entryCount: c.entryCount,
      voteCount: c.voteCount,
      myEntryId: myEntry?.id ?? null,
      myVoteEntryId: myVote?.entryId ?? null,
      createdAt: c.createdAt.toISOString(),
    };
  }

  async list(viewerId: string | null, q: { phase?: string; communityId?: string }) {
    const where: Prisma.ChallengeWhereInput = {};
    if (q.communityId) where.communityId = q.communityId;
    const now = new Date();
    if (q.phase === 'active') Object.assign(where, { status: 'ACTIVE', opensAt: { lte: now } });
    if (q.phase === 'upcoming') Object.assign(where, { status: 'ACTIVE', opensAt: { gt: now } });
    if (q.phase === 'completed') Object.assign(where, { status: 'FINALIZED' });
    const rows = await this.prisma.challenge.findMany({
      where,
      include,
      orderBy: q.phase === 'completed' ? { finalizedAt: 'desc' } : [{ submissionClosesAt: 'asc' }],
      take: 40,
    });
    return Promise.all(rows.map((r) => this.dto(r, viewerId)));
  }

  async get(slug: string, viewerId: string | null) {
    const c = await this.prisma.challenge.findUnique({ where: { slug }, include });
    if (!c) throw notFound('That battle');
    return this.dto(c, viewerId);
  }

  async entries(slug: string, viewerId: string | null): Promise<ChallengeEntryDto[]> {
    const c = await this.prisma.challenge.findUnique({ where: { slug } });
    if (!c) throw notFound('That battle');
    const phase = phaseOf(c);
    const rows = await this.prisma.challengeEntry.findMany({
      where: { challengeId: c.id, user: { deletedAt: null } },
      include: { user: { include: userSummaryInclude }, post: { include: postInclude } },
      orderBy: phase === 'COMPLETED' ? [{ rank: 'asc' }, { voteCount: 'desc' }, { createdAt: 'asc' }] : [{ createdAt: 'desc' }],
      take: 200,
    });
    // Vote counts stay hidden until results to avoid bandwagon voting; predictions stay hidden until entries close.
    const revealVotes = phase === 'COMPLETED';
    const revealPredictions = phase !== 'SUBMISSIONS' && phase !== 'UPCOMING';
    return Promise.all(
      rows
        .filter((e) => !e.post || (!e.post.deletedAt && e.post.status === 'PUBLISHED'))
        .map(async (e) => ({
          id: e.id,
          user: await userSummary(e.user, this.media),
          post: e.post ? await this.posts.dto(e.post, viewerId) : null,
          prediction: e.predictedHome !== null && (revealPredictions || e.userId === viewerId) ? { homeScore: e.predictedHome, awayScore: e.predictedAway! } : null,
          voteCount: revealVotes ? e.voteCount : null,
          rank: e.rank,
          pointsAwarded: e.pointsAwarded,
          createdAt: e.createdAt.toISOString(),
          isMine: e.userId === viewerId,
        })),
    );
  }

  async create(actor: { id: string; role: string; staffLocked?: boolean }, raw: CreateChallengeInput) {
    const input = createChallengeSchema.parse(raw);
    if (!input.communityId && actor.staffLocked) throw secondStepNeeded();
    if (input.communityId) {
      const m = await this.prisma.communityMember.findUnique({ where: { communityId_userId: { communityId: input.communityId, userId: actor.id } } });
      const staff = actor.role !== 'USER';
      if (!staff && (!m || m.role === 'MEMBER')) throw forbidden('Only community admins can start battles here.');
      if (!staff && (await this.plans.effective(actor.id)).plan.code !== 'community') {
        throw new AppError(402, 'plan_limit', 'Running your own community battles is part of the Community plan.');
      }
    } else if (actor.role === 'USER') {
      throw forbidden('Only staff can create platform-wide battles.');
    }
    let fixture: Fixture | null = null;
    if (input.fixtureId) {
      fixture = await this.prisma.fixture.findUnique({ where: { id: input.fixtureId } });
      if (!fixture) throw badRequest('Unknown match.');
      if (input.type === 'score_prediction' && input.submissionClosesAt > fixture.kickoffAt) {
        throw badRequest('Predictions must close at or before kick-off.');
      }
    }
    const slug = `${slugify(input.title)}-${randomBytes(3).toString('hex')}`;
    const c = await this.prisma.challenge.create({
      data: {
        slug,
        title: input.title,
        description: input.description,
        rules: input.rules,
        type: input.type,
        fixtureId: input.fixtureId,
        communityId: input.communityId,
        homeClubId: input.homeClubId ?? fixture?.homeClubId ?? null,
        awayClubId: input.awayClubId ?? fixture?.awayClubId ?? null,
        opensAt: input.opensAt,
        submissionClosesAt: input.submissionClosesAt,
        votingClosesAt: input.type === 'score_prediction' ? null : input.votingClosesAt,
        prizePoints: input.prizePoints,
        createdById: actor.id,
      },
      include,
    });
    await this.audit.log({ actorId: actor.id, action: 'challenge.created', targetType: 'challenge', targetId: c.id });
    return this.dto(c, actor.id);
  }

  async submit(userId: string, slug: string, input: SubmitEntryInput) {
    const c = await this.prisma.challenge.findUnique({ where: { slug } });
    if (!c) throw notFound('That battle');
    const phase = phaseOf(c);
    if (phase !== 'SUBMISSIONS') {
      throw new AppError(409, 'window_closed', phase === 'UPCOMING' ? 'Entries are not open yet.' : 'Entries for this battle have closed.');
    }
    const kind = CHALLENGE_TYPE_META[c.type as ChallengeType].submission;
    if (kind !== input.kind) throw badRequest(kind === 'prediction' ? 'This battle needs a score prediction.' : 'This battle needs a post entry.');
    if (c.communityId) {
      const m = await this.prisma.communityMember.findUnique({ where: { communityId_userId: { communityId: c.communityId, userId } } });
      if (!m) throw forbidden('Join the community to enter this battle.');
    }
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.onboardedAt) throw forbidden('Finish setting up your profile before entering battles.');

    let postId: string | null = null;
    if (input.kind === 'post') {
      const post = await this.prisma.post.findUnique({ where: { id: input.postId }, include: { project: true } });
      if (!post || post.deletedAt || post.status !== 'PUBLISHED') throw notFound('That post');
      if (post.authorId !== userId) throw forbidden('You can only enter your own posts.');
      if (post.createdAt < new Date(c.opensAt.getTime() - 7 * 86400000)) throw badRequest('Enter something fresh — posts from the last week only.');
      if (c.type === 'funniest_video' && post.project?.kind !== 'VIDEO') throw badRequest('This battle is for videos.');
      if (c.type === 'funniest_meme' && !(post.project?.kind === 'MEME' || post.project?.kind === 'IMAGE')) throw badRequest('This battle is for memes.');
      postId = post.id;
    }
    try {
      const entry = await this.prisma.$transaction(async (tx) => {
        const e = await tx.challengeEntry.create({
          data: {
            challengeId: c.id,
            userId,
            postId,
            predictedHome: input.kind === 'prediction' ? input.homeScore : null,
            predictedAway: input.kind === 'prediction' ? input.awayScore : null,
          },
        });
        await tx.challenge.update({ where: { id: c.id }, data: { entryCount: { increment: 1 } } });
        await this.gamification.award({ userId, kind: 'challenge_entry', points: POINTS.challenge_entry, refType: 'challenge', refId: c.id }, tx);
        return e;
      });
      await this.gamification.awardBadge(userId, 'derby_debut', c.id);
      return { entryId: entry.id };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw conflict(postId ? 'That post (or you) is already entered.' : "You've already entered this battle.", 'already_entered');
      }
      throw err;
    }
  }

  async vote(userId: string, slug: string, entryId: string) {
    const c = await this.prisma.challenge.findUnique({ where: { slug } });
    if (!c) throw notFound('That battle');
    if (phaseOf(c) !== 'VOTING') throw new AppError(409, 'window_closed', 'Voting is not open for this battle.');
    const entry = await this.prisma.challengeEntry.findUnique({ where: { id: entryId } });
    if (!entry || entry.challengeId !== c.id) throw notFound('That entry');
    if (entry.userId === userId) throw forbidden("You can't vote for your own entry.");
    const voter = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!voter.onboardedAt || Date.now() - voter.createdAt.getTime() < MIN_VOTER_AGE_MS) {
      throw forbidden('New accounts can vote after their first hour — thanks for keeping battles fair.');
    }
    try {
      await this.prisma.$transaction(async (tx) => {
        // Unique (challengeId, voterId) guarantees one vote per fan per battle, even under concurrency.
        await tx.vote.create({ data: { challengeId: c.id, entryId, voterId: userId } });
        await tx.challengeEntry.update({ where: { id: entryId }, data: { voteCount: { increment: 1 } } });
        await tx.challenge.update({ where: { id: c.id }, data: { voteCount: { increment: 1 } } });
        await this.gamification.award({ userId, kind: 'vote_cast', points: POINTS.vote_cast, refType: 'challenge', refId: c.id }, tx);
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw conflict("You've already voted in this battle.", 'already_voted');
      throw err;
    }
    const votes = await this.prisma.vote.count({ where: { voterId: userId } });
    if (votes >= 5) await this.gamification.awardBadge(userId, 'fair_play');
    return { ok: true, entryId };
  }

  async cancel(actorId: string, slug: string) {
    const c = await this.prisma.challenge.findUnique({ where: { slug } });
    if (!c) throw notFound('That battle');
    if (c.status !== 'ACTIVE') throw conflict('Only active battles can be cancelled.');
    await this.prisma.challenge.update({ where: { id: c.id }, data: { status: 'CANCELLED' } });
    await this.audit.log({ actorId, action: 'challenge.cancelled', targetType: 'challenge', targetId: c.id });
    return { ok: true };
  }

  /** Idempotent: only the caller that flips ACTIVE → FINALIZED awards anything. */
  async finalize(challengeId: string): Promise<'finalized' | 'waiting' | 'cancelled' | 'skipped'> {
    const c = await this.prisma.challenge.findUnique({ where: { id: challengeId }, include: { fixture: true } });
    if (!c || c.status !== 'ACTIVE') return 'skipped';
    const phase = phaseOf(c);
    if (phase !== 'AWAITING_RESULT') return 'skipped';

    let fixture = c.fixture;
    if (c.type === 'score_prediction') {
      if (!fixture) return 'skipped';
      if (fixture.status === 'CANCELLED' || fixture.status === 'POSTPONED') {
        await this.prisma.challenge.updateMany({ where: { id: c.id, status: 'ACTIVE' }, data: { status: 'CANCELLED' } });
        return 'cancelled';
      }
      // Only real, provider-confirmed results settle predictions.
      if (fixture.status !== 'FINISHED' || fixture.homeScore === null || fixture.awayScore === null) return 'waiting';
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.challenge.updateMany({ where: { id: c.id, status: 'ACTIVE' }, data: { status: 'FINALIZED', finalizedAt: new Date() } });
      if (claimed.count !== 1) return null;
      const entries = await tx.challengeEntry.findMany({ where: { challengeId: c.id }, orderBy: [{ voteCount: 'desc' }, { createdAt: 'asc' }] });
      const awards: { userId: string; rank: number; points: number; exact?: boolean }[] = [];
      if (c.type === 'score_prediction' && fixture) {
        const scored = entries
          .map((e) => {
            const exact = e.predictedHome === fixture!.homeScore && e.predictedAway === fixture!.awayScore;
            const right = outcome(e.predictedHome ?? -1, e.predictedAway ?? -1) === outcome(fixture!.homeScore!, fixture!.awayScore!);
            return { e, exact, pts: exact ? POINTS.prediction_exact : right ? POINTS.prediction_outcome : 0 };
          })
          .sort((a, b) => b.pts - a.pts || a.e.createdAt.getTime() - b.e.createdAt.getTime());
        let rank = 0;
        let prev = -1;
        for (const [i, s] of scored.entries()) {
          if (s.pts !== prev) rank = i + 1;
          prev = s.pts;
          await tx.challengeEntry.update({ where: { id: s.e.id }, data: { rank, pointsAwarded: s.pts } });
          if (s.pts > 0) {
            await this.gamification.award({ userId: s.e.userId, kind: s.exact ? 'prediction_exact' : 'prediction_outcome', points: s.pts, refType: 'challenge', refId: c.id }, tx);
            awards.push({ userId: s.e.userId, rank, points: s.pts, exact: s.exact });
          }
        }
      } else {
        for (const [i, e] of entries.entries()) {
          const pts = i < PRIZE_SPLIT.length && e.voteCount > 0 ? Math.round(c.prizePoints * PRIZE_SPLIT[i]!) : 0;
          await tx.challengeEntry.update({ where: { id: e.id }, data: { rank: i + 1, pointsAwarded: pts } });
          if (pts > 0) {
            await this.gamification.award({ userId: e.userId, kind: 'challenge_prize', points: pts, refType: 'challenge', refId: c.id }, tx);
            awards.push({ userId: e.userId, rank: i + 1, points: pts });
          }
        }
      }
      return { awards, entrants: entries.map((e) => e.userId) };
    });
    if (!result) return 'skipped';

    for (const a of result.awards) {
      if (a.rank === 1 && c.type !== 'score_prediction') await this.gamification.awardBadge(a.userId, 'derby_champion', c.id);
      if (a.exact) await this.gamification.awardBadge(a.userId, 'oracle', c.id);
    }
    for (const userId of new Set(result.entrants)) {
      const mine = result.awards.find((a) => a.userId === userId);
      await this.notifications.create({
        userId,
        type: 'challenge',
        message: { key: 'challenge_result', challenge: c.title, rank: mine?.rank ?? null, points: mine?.points ?? 0 },
        href: `/battles/${c.slug}`,
        dedupeKey: `challenge-result:${c.id}:${userId}`,
      });
    }
    logger.info({ challengeId: c.id, winners: result.awards.length }, 'challenge finalized');
    return 'finalized';
  }

  /** Called every minute by the maintenance worker. */
  async tick() {
    const now = new Date();
    const due = await this.prisma.challenge.findMany({
      where: {
        status: 'ACTIVE',
        OR: [
          { type: { not: 'score_prediction' }, votingClosesAt: { lte: now } },
          { type: 'score_prediction', submissionClosesAt: { lte: now } },
        ],
      },
      select: { id: true },
      take: 50,
    });
    const results: Record<string, number> = {};
    for (const d of due) {
      const r = await this.finalize(d.id).catch((err) => {
        logger.error({ err, challengeId: d.id }, 'finalize failed');
        return 'error' as const;
      });
      results[r] = (results[r] ?? 0) + 1;
    }
    return results;
  }
}
