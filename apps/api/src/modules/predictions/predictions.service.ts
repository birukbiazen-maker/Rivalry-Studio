import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  appLanguage,
  type CompetitionDto,
  type CreatePredictionLeagueInput,
  type FanInvitePreviewDto,
  guessPoints,
  isPlayed,
  type LeagueInviteDto,
  lookBrand,
  MAX_LEAGUE_MEMBERS,
  MAX_PREDICTION_LEAGUES,
  type PredictionLeagueCardDto,
  type PredictionLeagueDto,
  type PredictionMatchDto,
  type PredictionMatchesDto,
  type PredictionResultDto,
  type PredictionRowDto,
  type PredictionsOverviewDto,
  type PredictionWeekDto,
  rankTallies,
  type ScoreGuess,
  shiftWeek,
  TEASE_DAYS,
  type TeaseDto,
  type TeaseInput,
  weekEnds,
  weekOf,
  weekRange,
} from '@sceneai/shared';
import { AuditService } from '../../common/audit.service';
import { AppError, badRequest, conflict, forbidden, moderationBlocked, notFound } from '../../common/errors';
import { PrismaService, type Tx } from '../../common/prisma.service';
import { addDays } from '../../common/time';
import type { Fixture, Prisma, Prediction, PredictionLeagueMember } from '../../generated/prisma/client';
import { Semaphore } from '../ai/resilience';
import { PREVIEW } from '../community/post-preview';
import { clubInclude } from '../football/club.mapper';
import { type ContextFact, FootballService } from '../football/football.service';
import { MediaService } from '../media/media.service';
import { ModerationService } from '../moderation/moderation.service';
import { NotificationsService } from '../notifications/notifications.service';
import { userSummary, userSummaryInclude, type UserWithSummary } from '../users/user.mapper';
import { leaguePreviewJpeg } from './league-preview';
import { hasNextWeek, type MemberTally, tallies, weekState } from './tallies';
import { mayTease, pointsFact, type TeasedFriend, worstGuessFact } from './tease';

const fixtureInclude = { league: true, homeClub: { include: clubInclude }, awayClub: { include: clubInclude } } satisfies Prisma.FixtureInclude;
type FixtureRow = Prisma.FixtureGetPayload<{ include: typeof fixtureInclude }>;
type Member = PredictionLeagueMember & { user: UserWithSummary };

/** How far ahead a match can be guessed: as far as the match list goes. */
const AHEAD_DAYS = 21;
const closed = () => new AppError(410, 'league_closed', 'This invitation is no longer open. Ask your friend for a new link.');
const newToken = () => randomBytes(18).toString('base64url');
const canGuess = (f: Pick<Fixture, 'status' | 'kickoffAt'>, now: Date) => f.status === 'SCHEDULED' && f.kickoffAt > now;
/** From here on everyone may see what the others said. */
const started = (f: Pick<Fixture, 'status' | 'kickoffAt'>, now: Date) => ['LIVE', 'HALFTIME', 'FINISHED'].includes(f.status) || (f.status === 'SCHEDULED' && f.kickoffAt <= now);
const inTime = (p: Pick<Prediction, 'guessedAt'>, f: Pick<Fixture, 'kickoffAt'>) => p.guessedAt < f.kickoffAt;
const scoreOf = (g: ScoreGuess) => ({ homeScore: g.homeScore, awayScore: g.awayScore });

/**
 * Prediction leagues: friends guess the scores of a football league's matches, for points and
 * bragging rights only. A fan guesses each match once, until it kicks off, and the guess counts in
 * every league they are in. Points are never stored (see tallies.ts).
 */
@Injectable()
export class PredictionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly football: FootballService,
    private readonly media: MediaService,
    private readonly moderation: ModerationService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  private get provider() {
    return this.football.provider.name;
  }

  /** The football leagues there are matches to guess in. */
  async competitions(): Promise<CompetitionDto[]> {
    const rows = await this.prisma.league.findMany({
      where: { active: true, fixtures: { some: { provider: this.provider, kickoffAt: { gte: addDays(new Date(), -7) } } } },
      orderBy: { sortOrder: 'asc' },
      select: { id: true, name: true },
    });
    return rows;
  }

  /* -------------------------------------------------------------- guessing */

  /** The fan's leagues and what they still have to guess, for the home page and the list. */
  async overview(userId: string, now = new Date()): Promise<PredictionsOverviewDto> {
    const rows = await this.prisma.predictionLeagueMember.findMany({
      where: { userId },
      orderBy: { joinedAt: 'asc' },
      include: { league: { include: { competition: { select: { id: true, name: true } }, _count: { select: { members: { where: { user: { suspendedAt: null, deletedAt: null } } } } } } } },
    });
    const scores = await tallies(this.prisma, rows.map((r) => r.leagueId));
    const leagues = rows.map((r) => this.card(r.league, r.league._count.members, userId, scores.filter((s) => s.leagueId === r.leagueId)));
    const competitionIds = [...new Set(rows.map((r) => r.league.competitionId))];
    const open = competitionIds.length
      ? await this.prisma.fixture.findMany({
          where: { provider: this.provider, leagueId: { in: competitionIds }, status: 'SCHEDULED', kickoffAt: { gt: now, lt: addDays(now, 8) } },
          orderBy: { kickoffAt: 'asc' },
          select: { kickoffAt: true, predictions: { where: { userId }, select: { userId: true } } },
        })
      : [];
    // Of the week the next match is in, not further ahead: that can wait.
    const week = open[0] && weekOf(open[0].kickoffAt);
    const missing = open.filter((f) => weekOf(f.kickoffAt) === week && !f.predictions.length);
    return { leagues, toGuess: missing.length, nextKickoffAt: missing[0]?.kickoffAt.toISOString() ?? null, competitions: await this.competitions() };
  }

  private card(l: { id: string; name: string; ownerId: string; competition: CompetitionDto }, members: number, userId: string, scores: MemberTally[]): PredictionLeagueCardDto {
    const mine = rankTallies(scores.filter((s) => s.guesses > 0)).find((s) => s.userId === userId);
    return { id: l.id, name: l.name, competition: { id: l.competition.id, name: l.competition.name }, members, owner: l.ownerId === userId, me: mine ? { rank: mine.rank, points: mine.points } : null };
  }

  /** A week's matches in all the football leagues the fan guesses in. Without a week: the one with the next match to guess. */
  async matches(userId: string, week?: string, now = new Date()): Promise<PredictionMatchesDto> {
    const mine = await this.prisma.predictionLeagueMember.findMany({ where: { userId }, select: { joinedAt: true, league: { select: { competitionId: true } } } });
    const competitionIds = [...new Set(mine.map((m) => m.league.competitionId))];
    const next = week || !competitionIds.length ? null : await this.nextToGuess(competitionIds, now);
    const shown = week ?? weekOf(next ?? now);
    const since = mine.reduce((a, m) => (m.joinedAt < a ? m.joinedAt : a), now);
    const fixtures = await this.fixtures(competitionIds, shown);
    const guesses = await this.prisma.prediction.findMany({ where: { userId, fixtureId: { in: fixtures.map((f) => f.id) } } });
    const byMatch = new Map(guesses.map((g) => [g.fixtureId, g]));
    return {
      week: await this.week(shown, competitionIds, since, now),
      matches: await Promise.all(fixtures.map((f) => this.match(f, byMatch.get(f.id), now))),
    };
  }

  private async nextToGuess(competitionIds: string[], now: Date) {
    return (await this.prisma.fixture.findFirst({ where: { provider: this.provider, leagueId: { in: competitionIds }, status: 'SCHEDULED', kickoffAt: { gt: now, lt: addDays(now, AHEAD_DAYS) } }, orderBy: { kickoffAt: 'asc' }, select: { kickoffAt: true } }))?.kickoffAt ?? null;
  }

  private fixtures(competitionIds: string[], week: string): Promise<FixtureRow[]> {
    const { from, to } = weekRange(week);
    return this.prisma.fixture.findMany({ where: { provider: this.provider, leagueId: { in: competitionIds }, kickoffAt: { gte: from, lt: to } }, orderBy: [{ kickoffAt: 'asc' }, { homeName: 'asc' }], include: fixtureInclude, take: 80 });
  }

  /** `since`: the earliest moment there is anything to look back to. */
  private async week(week: string, competitionIds: string[], since: Date, now: Date): Promise<PredictionWeekDto> {
    const { from, to } = weekRange(week);
    const states = await Promise.all(competitionIds.map((c) => weekState(this.prisma, this.provider, c, week, now)));
    const played = states.filter((s) => s.matches > 0);
    return {
      week,
      from: from.toISOString(),
      to: new Date(to.getTime() - 1).toISOString(),
      over: played.length ? played.every((s) => s.over) : to <= now,
      previous: weekOf(since) < week ? shiftWeek(week, -1) : null,
      next: week <= weekOf(addDays(now, AHEAD_DAYS)) && (await hasNextWeek(this.prisma, this.provider, competitionIds, week)) ? shiftWeek(week, 1) : week < weekOf(now) ? shiftWeek(week, 1) : null,
    };
  }

  private async match(f: FixtureRow, guess: Prediction | undefined, now: Date): Promise<PredictionMatchDto> {
    return {
      fixture: await this.football.fixtureDto(f),
      open: canGuess(f, now),
      guess: guess ? scoreOf(guess) : null,
      points: guess && isPlayed(f) && inTime(guess, f) ? guessPoints(guess, f as ScoreGuess) : null,
      guesses: null,
    };
  }

  /** Says, or changes, what the score will be. Until kick-off. */
  async guess(userId: string, fixtureId: string, score: ScoreGuess, now = new Date()): Promise<PredictionMatchDto> {
    const f = await this.prisma.fixture.findUnique({ where: { id: fixtureId }, include: fixtureInclude });
    if (!f || f.provider !== this.provider || !f.league.active) throw notFound('That match');
    if (f.status === 'POSTPONED' || f.status === 'CANCELLED') throw conflict('This match has been called off for now.', 'match_off');
    if (!canGuess(f, now)) throw conflict('This match has started, so guesses are closed.', 'guess_closed');
    if (f.kickoffAt > addDays(now, AHEAD_DAYS)) throw badRequest('It is too early to guess this match.');
    const data = { ...scoreOf(score), guessedAt: now };
    const saved = await this.prisma.prediction.upsert({ where: { userId_fixtureId: { userId, fixtureId } }, create: { userId, fixtureId, ...data }, update: data });
    return this.match(f, saved, now);
  }

  /* --------------------------------------------------------------- leagues */

  private async membership(userId: string, leagueId: string) {
    const m = await this.prisma.predictionLeagueMember.findUnique({ where: { leagueId_userId: { leagueId, userId } }, include: { league: { include: { competition: true, owner: true } } } });
    if (!m) throw notFound('That league');
    return m;
  }

  private async owned(userId: string, leagueId: string) {
    const { league } = await this.membership(userId, leagueId);
    if (league.ownerId !== userId) throw forbidden('Only the person who runs the league can do that.');
    return league;
  }

  /** Room for one more league; the row lock makes two joins at once count one after the other. */
  private async assertRoomFor(tx: Tx, userId: string) {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
    if ((await tx.predictionLeagueMember.count({ where: { userId } })) >= MAX_PREDICTION_LEAGUES) throw conflict(`You can be in ${MAX_PREDICTION_LEAGUES} leagues at once. Leave one first.`, 'too_many_leagues');
  }

  /** It is shown to whoever gets the link, and nobody looks over doubtful ones: those are refused too. */
  private async assertName(name: string) {
    const mod = await this.moderation.assertAllowed(name, { surface: 'community' });
    if (mod.action !== 'allow') throw moderationBlocked(mod.reason ?? 'that name');
  }

  async create(userId: string, input: CreatePredictionLeagueInput): Promise<PredictionLeagueDto> {
    await this.assertName(input.name);
    if (!(await this.competitions()).some((c) => c.id === input.competitionId)) throw badRequest('There are no matches to guess in that football league right now.');
    const league = await this.prisma.$transaction(async (tx) => {
      await this.assertRoomFor(tx, userId);
      return tx.predictionLeague.create({ data: { name: input.name, token: newToken(), competitionId: input.competitionId, ownerId: userId, members: { create: { userId } } } });
    });
    await this.audit.log({ actorId: userId, action: 'prediction_league.created', targetType: 'prediction_league', targetId: league.id });
    return this.league(userId, league.id);
  }

  async rename(userId: string, leagueId: string, name: string): Promise<{ ok: true }> {
    await this.owned(userId, leagueId);
    await this.assertName(name);
    await this.prisma.predictionLeague.update({ where: { id: leagueId }, data: { name } });
    return { ok: true };
  }

  /** A new invitation link; the old one stops working. */
  async newLink(userId: string, leagueId: string): Promise<{ token: string }> {
    await this.owned(userId, leagueId);
    const { token } = await this.prisma.predictionLeague.update({ where: { id: leagueId }, data: { token: newToken() } });
    return { token };
  }

  async remove(userId: string, leagueId: string): Promise<{ ok: true }> {
    await this.owned(userId, leagueId);
    await this.prisma.predictionLeague.delete({ where: { id: leagueId } });
    await this.audit.log({ actorId: userId, action: 'prediction_league.deleted', targetType: 'prediction_league', targetId: leagueId });
    return { ok: true };
  }

  /** The owner takes someone out. They know the link, so it changes too. */
  async removeMember(userId: string, leagueId: string, memberId: string): Promise<{ ok: true }> {
    await this.owned(userId, leagueId);
    if (memberId === userId) throw badRequest('To leave your own league, use Leave the league.');
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.predictionLeagueMember.deleteMany({ where: { leagueId, userId: memberId } });
      if (!count) throw notFound('That member');
      await tx.predictionLeague.update({ where: { id: leagueId }, data: { token: newToken() } });
    });
    await this.audit.log({ actorId: userId, action: 'prediction_league.member_removed', targetType: 'user', targetId: memberId, metadata: { leagueId } });
    return { ok: true };
  }

  async leave(userId: string, leagueId: string): Promise<{ ok: true }> {
    await this.membership(userId, leagueId);
    await this.prisma.$transaction((tx) => this.leaveIn(tx, userId, leagueId));
    return { ok: true };
  }

  /** Out of the league. One left by its owner goes to whoever has been in it longest; one nobody is in goes away. */
  private async leaveIn(tx: Tx, userId: string, leagueId: string) {
    const [league] = await tx.$queryRaw<{ ownerId: string }[]>`SELECT "ownerId" FROM prediction_leagues WHERE id = ${leagueId} FOR UPDATE`;
    await tx.predictionLeagueMember.deleteMany({ where: { leagueId, userId } });
    if (league?.ownerId !== userId) return;
    const next = await tx.predictionLeagueMember.findFirst({ where: { leagueId, user: { deletedAt: null, suspendedAt: null } }, orderBy: { joinedAt: 'asc' }, select: { userId: true } });
    if (next) await tx.predictionLeague.update({ where: { id: leagueId }, data: { ownerId: next.userId } });
    else await tx.predictionLeague.delete({ where: { id: leagueId } });
  }

  /** A closed account leaves its leagues, and its guesses go. */
  async forget(tx: Tx, userId: string) {
    const member = await tx.predictionLeagueMember.findMany({ where: { userId }, select: { leagueId: true } });
    const owner = await tx.predictionLeague.findMany({ where: { ownerId: userId }, select: { id: true } });
    for (const id of new Set([...member.map((m) => m.leagueId), ...owner.map((l) => l.id)])) await this.leaveIn(tx, userId, id);
    await tx.prediction.deleteMany({ where: { userId } });
  }

  /** Whether others may make videos about them coming last. */
  async setTeasing(userId: string, leagueId: string, teasing: boolean): Promise<{ teasing: boolean }> {
    await this.membership(userId, leagueId);
    await this.prisma.predictionLeagueMember.update({ where: { leagueId_userId: { leagueId, userId } }, data: { teasing } });
    return { teasing };
  }

  private members(leagueId: string): Promise<Member[]> {
    return this.prisma.predictionLeagueMember.findMany({ where: { leagueId, user: { deletedAt: null, suspendedAt: null } }, orderBy: { joinedAt: 'asc' }, include: { user: { include: userSummaryInclude } } });
  }

  /** A league as its members see it, in one week: matches, what everyone said, and the tables. */
  async league(userId: string, leagueId: string, week?: string, now = new Date()): Promise<PredictionLeagueDto> {
    const mine = await this.membership(userId, leagueId);
    const { league } = mine;
    const comp = [league.competitionId];
    let shown = week ?? weekOf(now);
    // Nothing on this week: the next one.
    if (!week && !(await this.fixtures(comp, shown)).length && (await hasNextWeek(this.prisma, this.provider, comp, shown))) shown = shiftWeek(shown, 1);
    const [members, all, inWeek, fixtures, weekDto] = await Promise.all([
      this.members(leagueId),
      tallies(this.prisma, [leagueId]),
      tallies(this.prisma, [leagueId], shown),
      this.fixtures(comp, shown),
      this.week(shown, comp, league.createdAt, now),
    ]);
    const people = new Map(await Promise.all(members.map(async (m) => [m.userId, { summary: await userSummary(m.user, this.media), member: m }] as const)));
    const table = (rows: MemberTally[]): PredictionRowDto[] => {
      const ranked = rankTallies(rows.filter((r) => r.guesses > 0));
      const placed = new Set(ranked.map((r) => r.userId));
      const rest = members.filter((m) => !placed.has(m.userId)).map((m) => ({ userId: m.userId, rank: null, points: 0, exact: 0, right: 0, guesses: 0 }));
      return [...ranked, ...rest].flatMap((r) => {
        const person = people.get(r.userId);
        return person ? [{ user: person.summary, rank: r.rank, points: r.points, exact: r.exact, right: r.right, guesses: r.guesses, owner: r.userId === league.ownerId }] : [];
      });
    };
    const predictions = await this.prisma.prediction.findMany({ where: { fixtureId: { in: fixtures.map((f) => f.id) }, userId: { in: [...people.keys()] } } });
    const last = weekDto.over ? shown : shown >= weekOf(now) && weekOf(league.createdAt) < shown ? shiftWeek(shown, -1) : null;
    return {
      ...this.card(league, members.length, userId, all),
      token: league.token,
      ownerName: league.owner.displayName,
      week: weekDto,
      matches: await Promise.all(
        fixtures.map(async (f) => {
          const said = predictions.filter((p) => p.fixtureId === f.id);
          const own = said.find((p) => p.userId === userId);
          const dto = await this.match(f, own, now);
          return {
            ...dto,
            points: f.kickoffAt >= mine.joinedAt ? dto.points : null,
            guesses: started(f, now)
              ? said
                  .filter((p) => inTime(p, f) && f.kickoffAt >= people.get(p.userId)!.member.joinedAt)
                  .map((p) => ({ user: people.get(p.userId)!.summary, ...scoreOf(p), points: isPlayed(f) ? guessPoints(p, f as ScoreGuess) : null }))
                  .sort((a, b) => (b.points ?? 0) - (a.points ?? 0) || a.user.displayName.localeCompare(b.user.displayName))
              : null,
          };
        }),
      ),
      weekTable: table(inWeek),
      table: table(all),
      result: last ? await this.result(league.competitionId, last, userId, last === shown ? inWeek : await tallies(this.prisma, [leagueId], last), people, now) : null,
      teasing: mine.teasing,
    };
  }

  /** Who won a finished week and who came last in it. */
  private async result(competitionId: string, week: string, userId: string, rows: MemberTally[], people: Map<string, { summary: PredictionRowDto['user']; member: Member }>, now: Date): Promise<PredictionResultDto | null> {
    if (!(await weekState(this.prisma, this.provider, competitionId, week, now)).over) return null;
    const ends = weekEnds(rows.filter((r) => people.has(r.userId)));
    if (!ends) return null;
    const recent = now < addDays(weekRange(week).to, TEASE_DAYS);
    const may = recent && rows.some((r) => r.userId === userId && r.guesses > 0) && !ends.last.some((l) => l.userId === userId);
    return {
      week,
      first: ends.first.map((r) => ({ user: people.get(r.userId)!.summary, points: r.points })),
      last: ends.last.map((r) => ({ user: people.get(r.userId)!.summary, points: r.points, video: may && people.get(r.userId)!.member.teasing })),
    };
  }

  /* ----------------------------------------------------------- invitations */

  private async invited(token: string) {
    const league = /^[\w-]{24}$/.test(token) ? await this.prisma.predictionLeague.findUnique({ where: { token }, include: { competition: true, owner: { include: { ...userSummaryInclude, rivalClubs: { include: { club: true }, take: 1 } } } } }) : null;
    if (!league || league.owner.deletedAt || league.owner.suspendedAt) throw closed();
    return league;
  }

  /** The invitation, for whoever has the link: who asks, and to what. Who else is in it shows once they are in. */
  async invite(token: string, viewerId: string | null): Promise<LeagueInviteDto> {
    const league = await this.invited(token);
    const [members, mine] = await Promise.all([
      this.prisma.predictionLeagueMember.count({ where: { leagueId: league.id } }),
      viewerId ? this.prisma.predictionLeagueMember.findUnique({ where: { leagueId_userId: { leagueId: league.id, userId: viewerId } }, select: { userId: true } }) : null,
    ]);
    return { name: league.name, competition: { id: league.competition.id, name: league.competition.name }, from: await userSummary(league.owner, this.media), members, full: members >= MAX_LEAGUE_MEMBERS, leagueId: mine ? league.id : null };
  }

  async join(userId: string, token: string): Promise<{ leagueId: string }> {
    const league = await this.invited(token);
    const joined = await this.prisma.$transaction(async (tx) => {
      await this.assertNotIn(tx, userId, league.id);
      // One join at a time, so the last place isn't taken twice; and the link must still be this one.
      const [row] = await tx.$queryRaw<{ token: string }[]>`SELECT token FROM prediction_leagues WHERE id = ${league.id} FOR UPDATE`;
      if (row?.token !== token) throw closed();
      if ((await tx.predictionLeagueMember.count({ where: { leagueId: league.id } })) >= MAX_LEAGUE_MEMBERS) throw conflict('This league is full.', 'league_full');
      return (await tx.predictionLeagueMember.createMany({ data: { leagueId: league.id, userId }, skipDuplicates: true })).count > 0;
    }).catch((err: unknown) => {
      if (err instanceof AlreadyIn) return false;
      throw err;
    });
    if (joined) {
      const me = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { displayName: true } });
      await this.audit.log({ actorId: userId, action: 'prediction_league.joined', targetType: 'prediction_league', targetId: league.id });
      await this.notifications.create({ userId: league.ownerId, type: 'league', message: { key: 'league_joined', actor: me.displayName, league: league.name }, href: `/predictions/${league.id}`, actorId: userId, dedupeKey: `league-joined:${league.id}:${userId}` });
    }
    return { leagueId: league.id };
  }

  private async assertNotIn(tx: Tx, userId: string, leagueId: string) {
    if (await tx.predictionLeagueMember.findUnique({ where: { leagueId_userId: { leagueId, userId } }, select: { userId: true } })) throw new AlreadyIn();
    await this.assertRoomFor(tx, userId);
  }

  private readonly previews = new Map<string, Buffer>();
  private readonly drawing = new Semaphore(2);

  /** What the link shows in Telegram, WhatsApp and others, in the owner's language. */
  async preview(token: string): Promise<FanInvitePreviewDto> {
    const league = await this.invited(token);
    const language = appLanguage(league.owner.preference?.language ?? 'en');
    const name = league.owner.displayName;
    return {
      title: language === 'am' ? `${name} በውጤት ግምት ሊወዳደሩዎት ይፈልጋሉ` : `${name} dares you to guess the scores`,
      description: language === 'am' ? `“${league.name}” የግምት ሊግን ይቀላቀሉ። በየሳምንቱ ውጤቶችን ይገምቱ፣ ማን እንደሚመራ ይመልከቱ። ለጨዋታ ብቻ፣ ያለ ገንዘብ።` : `Join the “${league.name}” prediction league. Guess the scores every week and see who knows football. Just for fun, no money.`,
      language,
      image: `/api/prediction-invites/${token}/preview.jpg`,
      ...PREVIEW,
    };
  }

  async previewImage(token: string): Promise<Buffer> {
    const league = await this.invited(token);
    const { preference, rivalClubs } = league.owner;
    const brand = lookBrand(preference?.showClubOnProfile === false ? null : (preference?.favoriteClub ?? null), rivalClubs[0]?.club ?? null, appLanguage(preference?.language ?? 'en'));
    const key = JSON.stringify([brand, league.name]);
    const kept = this.previews.get(key);
    if (kept) return kept;
    const jpeg = await this.drawing.run(() => leaguePreviewJpeg({ brand, name: league.name }));
    if (this.previews.size >= 100) this.previews.delete(this.previews.keys().next().value!);
    this.previews.set(key, jpeg);
    return jpeg;
  }

  /* ------------------------------------------- the video about who came last */

  /**
   * What a video about the friend who came last starts from. Only someone who guessed that week and
   * finished above them can make one, soon after, and only if the friend doesn't mind.
   */
  private async lastPlace(userId: string, t: TeaseInput, now: Date, anyTime = false) {
    const mine = await this.membership(userId, t.leagueId);
    const refuse = () => new AppError(409, 'no_tease', 'You can make this video about someone who came last in a finished week, if they are fine with it.');
    if (!(await mayTease(this.prisma, { leagueId: t.leagueId, userId, friendId: t.friendId }))) throw refuse();
    if (!anyTime && now >= addDays(weekRange(t.week).to, TEASE_DAYS)) throw refuse();
    const { competitionId } = mine.league;
    if (!(await weekState(this.prisma, this.provider, competitionId, t.week, now)).over) throw refuse();
    const rows = await tallies(this.prisma, [t.leagueId], t.week);
    const ends = weekEnds(rows);
    const theirs = ends?.last.find((r) => r.userId === t.friendId);
    const me = rankTallies(rows.filter((r) => r.guesses > 0)).find((r) => r.userId === userId);
    if (!theirs || !me || me.rank >= theirs.rank) throw refuse();
    const { from, to } = weekRange(t.week);
    const [friend, creator, joined, wrong] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({ where: { id: t.friendId }, include: userSummaryInclude }),
      this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { displayName: true } }),
      this.prisma.predictionLeagueMember.findUniqueOrThrow({ where: { leagueId_userId: { leagueId: t.leagueId, userId: t.friendId } }, select: { joinedAt: true } }),
      this.prisma.prediction.findMany({ where: { userId: t.friendId, fixture: { leagueId: competitionId, status: 'FINISHED', kickoffAt: { gte: from, lt: to } } }, include: { fixture: { include: fixtureInclude } } }),
    ]);
    const off = (p: (typeof wrong)[number]) => Math.abs(p.homeScore - p.fixture.homeScore!) + Math.abs(p.awayScore - p.fixture.awayScore!);
    const worst = wrong
      .filter((p) => isPlayed(p.fixture) && inTime(p, p.fixture) && p.fixture.kickoffAt >= joined.joinedAt && off(p) > 0)
      // A wrong result is worse than a wrong score; then the one furthest off.
      .sort((a, b) => guessPoints(a, a.fixture as ScoreGuess) - guessPoints(b, b.fixture as ScoreGuess) || off(b) - off(a) || a.fixture.kickoffAt.getTime() - b.fixture.kickoffAt.getTime())[0];
    return { league: mine.league, friend, creator, me, theirs, worst: worst ?? null };
  }

  /** For the new-video form. */
  async teaseFor(userId: string, t: TeaseInput, now = new Date()): Promise<TeaseDto> {
    const { league, friend, me, theirs, worst } = await this.lastPlace(userId, t, now);
    return { league: league.name, friend: await userSummary(friend, this.media), myPoints: me.points, theirPoints: theirs.points, worst: worst ? { fixture: await this.football.fixtureDto(worst.fixture), guess: scoreOf(worst) } : null };
  }

  /** For the script writer: who it is about, and the facts it may state. */
  async tease(userId: string, t: TeaseInput, opts: { anyTime?: boolean } = {}, now = new Date()): Promise<{ friend: TeasedFriend; facts: ContextFact[] }> {
    const { league, friend, creator, me, theirs, worst } = await this.lastPlace(userId, t, now, opts.anyTime);
    // Names are what people typed: only ever names, on one line.
    const plain = (s: string) => s.replace(/["“”\s]+/g, ' ').trim();
    const them = plain(friend.displayName);
    const mine = plain(creator.displayName);
    const source = 'SceneAi prediction league';
    const { from, to } = weekRange(t.week);
    const day = (d: Date) => d.toLocaleDateString('en-GB', { timeZone: 'Africa/Addis_Ababa', day: 'numeric', month: 'long' });
    const facts: ContextFact[] = [
      { id: 'L1', text: pointsFact({ league: plain(league.name), days: `${day(from)} to ${day(new Date(to.getTime() - 1))}`, me: mine, myPoints: me.points, friend: them, theirPoints: theirs.points }), source, retrievedAt: now.toISOString() },
    ];
    if (worst) {
      const f = worst.fixture;
      facts.push({ id: 'L2', text: worstGuessFact({ friend: them, home: f.homeName, away: f.awayName, guess: [worst.homeScore, worst.awayScore], result: [f.homeScore!, f.awayScore!] }), source: `${source}${f.isSample ? ', sample data (development only)' : ''}`, retrievedAt: f.retrievedAt.toISOString() });
    }
    return {
      facts,
      friend: {
        league: plain(league.name),
        me: mine,
        friend: them,
        myPoints: me.points,
        theirPoints: theirs.points,
        worst: worst
          ? {
              home: { name: worst.fixture.homeName, nameAm: worst.fixture.homeClub?.nameAm ?? null },
              away: { name: worst.fixture.awayName, nameAm: worst.fixture.awayClub?.nameAm ?? null },
              guess: [worst.homeScore, worst.awayScore],
              result: [worst.fixture.homeScore!, worst.fixture.awayScore!],
            }
          : null,
        factIds: facts.map((f) => f.id),
      },
    };
  }
}

/** Someone taps a link to a league they are already in. */
class AlreadyIn extends Error {}
