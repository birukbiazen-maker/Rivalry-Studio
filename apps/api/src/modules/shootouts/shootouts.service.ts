import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  appLanguage,
  type CreateShootoutInput,
  type FanInvitePreviewDto,
  type JoinShootoutInput,
  lookBrand,
  parseFan,
  type SealedPicks,
  sealedPicksSchema,
  SHOOTOUT_KICKS,
  SHOOTOUT_OPEN_DAYS,
  type ShootoutDto,
  type ShootoutKickInput,
  type ShootoutListItemDto,
  type ShootoutPlayerDto,
  type ShootoutSide,
  type ShootoutSpot,
  type ShootoutState,
  shootoutState,
  otherSide,
} from '@sceneai/shared';
import { AuditService } from '../../common/audit.service';
import { AppError, badRequest, conflict, moderationBlocked, notFound } from '../../common/errors';
import { PrismaService, type Tx } from '../../common/prisma.service';
import { Prisma, type ShootoutStatus } from '../../generated/prisma/client';
import { Semaphore } from '../ai/resilience';
import { PREVIEW } from '../community/post-preview';
import { MediaService } from '../media/media.service';
import { ModerationService } from '../moderation/moderation.service';
import type { NotificationMessage } from '../notifications/messages';
import { NotificationsService } from '../notifications/notifications.service';
import { userSummary, userSummaryInclude } from '../users/user.mapper';
import { shootoutPreviewJpeg } from './shootout-preview';

const DAY = 86_400_000;
/** Challenges one fan may have open at once, unanswered or half played. */
export const MAX_OPEN_SHOOTOUTS = 20;
/** Shootouts nobody finished are deleted this long after they ran out. */
const KEEP_UNFINISHED_DAYS = 30;
const OPEN: ShootoutStatus[] = ['OPEN', 'PLAYING', 'LEVEL', 'SUDDEN_DEATH'];

const closed = () => new AppError(410, 'shootout_closed', 'This shootout is no longer open. Start one of your own.');
const tooMany = () => conflict(`You have ${MAX_OPEN_SHOOTOUTS} shootouts waiting. Finish one or call it off first.`, 'too_many_shootouts');
const hash = (key: string) => createHash('sha256').update(key).digest('hex');
const nextWeeks = () => new Date(Date.now() + SHOOTOUT_OPEN_DAYS * DAY);

const include = {
  challenger: { include: userSummaryInclude },
  friend: { include: userSummaryInclude },
  invited: { include: userSummaryInclude },
} satisfies Prisma.ShootoutInclude;
type Row = Prisma.ShootoutGetPayload<{ include: typeof include }>;
type Person = Row['challenger'];

/** Who asks: a signed-in fan, or whoever holds a visitor's key (the cookie of someone who played without an account). */
export interface Asker {
  userId: string | null;
  key: string | null;
}

const picksOf = (r: Pick<Row, 'first' | 'firstAnswers' | 'second' | 'secondAnswers'>) => ({
  first: sealedPicksSchema.parse(r.first),
  firstAnswers: r.firstAnswers as ShootoutSpot[],
  second: r.second ? sealedPicksSchema.parse(r.second) : null,
  secondAnswers: r.secondAnswers as ShootoutSpot[],
});

/**
 * Penalty shootouts between two friends (rules: packages/shared/src/shootout.ts). One seals
 * their picks in advance, the other answers them kick by kick. The server keeps what is
 * sealed to itself: each pick is stored before the kick it answers is shown, and can't be
 * taken back. Whoever gets the link can play, with or without an account.
 */
@Injectable()
export class ShootoutsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly media: MediaService,
    private readonly moderation: ModerationService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  /* ------------------------------------------------------------- who and what */

  private async row(token: string): Promise<Row> {
    const r = /^[\w-]{24}$/.test(token) ? await this.prisma.shootout.findUnique({ where: { token }, include }) : null;
    if (!r) throw notFound('That shootout');
    return r;
  }

  private side(r: Row, who: Asker): ShootoutSide | null {
    if (who.userId === r.challengerId) return 'challenger';
    if (who.userId && who.userId === r.friendId) return 'friend';
    return !r.friendId && r.guestKeyHash && who.key && hash(who.key) === r.guestKeyHash ? 'friend' : null;
  }

  private status(r: Row): ShootoutDto['status'] {
    if (OPEN.includes(r.status) && r.expiresAt <= new Date()) return 'expired';
    return r.status === 'FINISHED' ? 'over' : (r.status.toLowerCase() as ShootoutDto['status']);
  }

  /** How many kicks this side may see: its own as it plays them, the other's once that five is over. */
  private shown(r: Row, me: ShootoutSide, state: ShootoutState): number {
    if (r.status === 'FINISHED') return state.kicks.length;
    const five = SHOOTOUT_KICKS * 2;
    if (r.status === 'PLAYING') return me === 'friend' ? state.kicks.length : 0;
    if (r.status === 'LEVEL') return five;
    return r.status === 'SUDDEN_DEATH' ? (me === 'challenger' ? state.kicks.length : five) : 0;
  }

  private move(r: Row, me: ShootoutSide | null, who: Asker, unseen: boolean): ShootoutDto['move'] {
    const status = this.status(r);
    if (status === 'expired' || status === 'cancelled') return null;
    if (!me) return r.status === 'OPEN' && (!r.invitedId || r.invitedId === who.userId) ? 'join' : null;
    // Nobody goes on before they know how it stands.
    if (unseen) return 'watch';
    if (r.status === 'FINISHED') return null;
    if (r.status === 'PLAYING') return me === 'friend' ? 'answer' : 'wait';
    if (r.status === 'LEVEL') return me === 'friend' ? 'seal' : 'wait';
    if (r.status === 'SUDDEN_DEATH') return me === 'challenger' ? 'answer' : 'wait';
    return 'wait';
  }

  private async player(u: Person | null, name: string | null): Promise<ShootoutPlayerDto> {
    if (!u) return { user: null, name, fan: null, club: null };
    const summary = await userSummary(u, this.media);
    const c = summary.favoriteClub ? u.preference?.favoriteClub : null;
    return { user: summary, name: summary.displayName, fan: parseFan(u.preference?.fan), club: c ? { primaryColor: c.primaryColor, secondaryColor: c.secondaryColor, shortName: c.shortName } : null };
  }

  private async dto(r: Row, who: Asker): Promise<ShootoutDto> {
    const me = this.side(r, who);
    const status = this.status(r);
    // For anyone else it is only there while it can still be taken up.
    if (!me && (status !== 'open' || r.challenger.deletedAt || r.challenger.suspendedAt)) throw closed();
    const state = shootoutState(picksOf(r));
    const shown = me ? this.shown(r, me, state) : 0;
    const seen = Math.min(shown, me === 'challenger' ? r.challengerSeen : r.friendSeen);
    const [challenger, friend, record, video] = await Promise.all([
      this.player(r.challenger, null),
      me && (r.friendId || r.guestKeyHash) ? this.player(r.friend, r.guestName) : me === 'challenger' && r.invited ? this.player(r.invited, null) : null,
      me && r.friendId && who.userId ? this.record(who.userId, me === 'challenger' ? r.friendId : r.challengerId) : null,
      me && who.userId ? this.prisma.contentProject.findFirst({ where: { shootoutId: r.id, ownerId: who.userId, deletedAt: null }, orderBy: { createdAt: 'desc' }, select: { id: true } }) : null,
    ]);
    return {
      token: r.token,
      status,
      me,
      challenger,
      friend,
      move: this.move(r, me, who, seen < shown),
      kicks: state.kicks.slice(0, shown),
      seen,
      winner: status === 'over' && me ? (r.winner as ShootoutSide | null) : null,
      sent: !!r.invitedId,
      claimable: me === 'friend' && !r.friendId && !!who.userId,
      record,
      videoId: video?.id ?? null,
      expiresAt: r.expiresAt.toISOString(),
    };
  }

  /** Everything the two have played to the end, from `userId`'s side. */
  private async record(userId: string, otherId: string) {
    const played = await this.prisma.shootout.groupBy({
      by: ['challengerId', 'winner'],
      where: { status: 'FINISHED', OR: [{ challengerId: userId, friendId: otherId }, { challengerId: otherId, friendId: userId }] },
      _count: true,
    });
    const total = { won: 0, lost: 0, drawn: 0 };
    for (const p of played) total[p.winner === null ? 'drawn' : (p.winner === 'challenger') === (p.challengerId === userId) ? 'won' : 'lost'] += p._count;
    return total;
  }

  async view(token: string, who: Asker): Promise<ShootoutDto> {
    return this.dto(await this.row(token), who);
  }

  /** The fan's own shootouts, those waiting for them first. */
  async mine(userId: string): Promise<ShootoutListItemDto[]> {
    const who = { userId, key: null };
    const rows = await this.prisma.shootout.findMany({
      where: {
        AND: [{ OR: [{ challengerId: userId }, { friendId: userId }, { invitedId: userId, status: 'OPEN', challenger: { deletedAt: null, suspendedAt: null } }] }, { OR: [{ status: 'FINISHED' }, { status: { in: OPEN }, expiresAt: { gt: new Date() } }] }],
      },
      orderBy: { updatedAt: 'desc' },
      take: 60,
      include,
    });
    const items = await Promise.all(
      rows.map(async (r): Promise<ShootoutListItemDto> => {
        const me = this.side(r, who);
        const as = me ?? 'friend';
        const state = shootoutState(picksOf(r));
        const shown = me ? this.shown(r, me, state) : 0;
        const unseen = shown > (as === 'challenger' ? r.challengerSeen : r.friendSeen);
        const other = as === 'friend' ? r.challenger : (r.friend ?? r.invited);
        const over = r.status === 'FINISHED' && !unseen;
        return {
          token: r.token,
          status: this.status(r),
          me: as,
          move: this.move(r, me, who, unseen),
          other: other ? { user: await userSummary(other, this.media), name: null } : r.guestKeyHash ? { user: null, name: r.guestName } : null,
          score: over ? { mine: as === 'challenger' ? r.challengerGoals : r.friendGoals, theirs: as === 'challenger' ? r.friendGoals : r.challengerGoals, result: r.winner === null ? 'drawn' : r.winner === as ? 'won' : 'lost' } : null,
          updatedAt: r.updatedAt.toISOString(),
        };
      }),
    );
    const waiting = (i: ShootoutListItemDto) => (i.move && i.move !== 'wait' ? 0 : 1);
    return items.sort((a, b) => waiting(a) - waiting(b));
  }

  /* -------------------------------------------------------------------- play */

  /** Seals five shots and five dives, for whoever gets the link or for one fan. */
  async create(userId: string, input: CreateShootoutInput): Promise<ShootoutDto> {
    const invitedId = input.rematchOf ? await this.opponentIn(userId, input.rematchOf) : (input.friendId ?? null);
    if (invitedId === userId) throw badRequest('Send it to someone else.');
    if (invitedId && !input.rematchOf && !(await this.prisma.follow.count({ where: { followerId: invitedId, followingId: userId, follower: { deletedAt: null, suspendedAt: null, guest: false } } })))
      throw new AppError(403, 'not_a_follower', 'You can only send it to someone who follows you.');
    const token = randomBytes(18).toString('base64url');
    const made = await this.prisma.$transaction(async (tx) => {
      // One at a time per fan, so the limit holds.
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
      if ((await tx.shootout.count({ where: { challengerId: userId, status: { in: OPEN }, expiresAt: { gt: new Date() } } })) >= MAX_OPEN_SHOOTOUTS) throw tooMany();
      return tx.shootout.create({ data: { token, challengerId: userId, invitedId, first: input.picks, expiresAt: nextWeeks() }, include });
    });
    await this.audit.log({ actorId: userId, action: 'shootout.created', targetType: 'shootout', targetId: made.id, metadata: { sent: !!invitedId } });
    if (invitedId) await this.tell(invitedId, made, { key: 'shootout_sent', actor: made.challenger.displayName }, userId);
    return this.dto(made, { userId, key: null });
  }

  /** The other fan in a finished shootout, for a rematch: they have played each other, so no need to follow. */
  private async opponentIn(userId: string, token: string): Promise<string> {
    const r = await this.row(token);
    const other = r.status !== 'FINISHED' ? null : r.challengerId === userId ? r.friend : r.friendId === userId ? r.challenger : null;
    if (!other || other.deletedAt || other.suspendedAt) throw conflict('There is nobody there for a rematch. Start a new one and share the link.', 'no_rematch');
    return other.id;
  }

  /**
   * Takes a shootout up. A visitor without an account gets a key, kept in a cookie, to go on
   * with; once they sign up or log in, joining again puts the shootout in their account.
   */
  async join(token: string, who: Asker, input: JoinShootoutInput): Promise<{ shootout: ShootoutDto; key: string | null }> {
    const r = await this.row(token);
    const me = this.side(r, who);
    if (me === 'friend' && !r.friendId && who.userId) return { shootout: await this.claim(r, who.userId, who.key!), key: null };
    if (me) return { shootout: await this.dto(r, who), key: null };
    if (this.status(r) !== 'open' || r.challenger.deletedAt || r.challenger.suspendedAt || (r.invitedId && r.invitedId !== who.userId)) throw closed();
    const guestName = who.userId ? null : input.name?.trim() || null;
    if (guestName) await this.assertName(guestName);
    const key = who.userId ? null : randomBytes(24).toString('base64url');
    // The first to take it up has it.
    const { count } = await this.prisma.shootout.updateMany({
      where: { id: r.id, status: 'OPEN', expiresAt: { gt: new Date() } },
      data: { status: 'PLAYING', friendId: who.userId, guestName, guestKeyHash: key && hash(key), expiresAt: nextWeeks() },
    });
    if (!count) throw closed();
    await this.audit.log({ actorId: who.userId, action: 'shootout.joined', targetType: 'shootout', targetId: r.id });
    return { shootout: await this.view(token, { userId: who.userId, key: key ?? who.key }), key };
  }

  private async claim(r: Row, userId: string, key: string): Promise<ShootoutDto> {
    const { count } = await this.prisma.shootout.updateMany({ where: { id: r.id, friendId: null, guestKeyHash: hash(key), challengerId: { not: userId } }, data: { friendId: userId, guestName: null, guestKeyHash: null } });
    if (count) await this.audit.log({ actorId: userId, action: 'shootout.claimed', targetType: 'shootout', targetId: r.id });
    return this.view(r.token, { userId, key: null });
  }

  /** A visitor's name is shown to the challenger, and maybe on their video: no more allowed there than anywhere else. */
  private async assertName(name: string) {
    const mod = await this.moderation.assertAllowed(name, { surface: 'community' });
    if (mod.action !== 'allow') throw moderationBlocked(mod.reason ?? 'that name');
  }

  /** One of the two, with the row locked: picks made at the same moment go one after the other. */
  private async locked<T>(token: string, who: Asker, act: (tx: Tx, r: Row, me: ShootoutSide) => Promise<T>): Promise<T> {
    const before = await this.row(token);
    if (!this.side(before, who)) throw notFound('That shootout');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM shootouts WHERE id = ${before.id} FOR UPDATE`;
      const r = await tx.shootout.findUniqueOrThrow({ where: { id: before.id }, include });
      const me = this.side(r, who);
      if (!me) throw notFound('That shootout');
      const status = this.status(r);
      if (status === 'expired' || status === 'cancelled') throw closed();
      return act(tx, r, me);
    });
  }

  /** The next kick's spot: a dive for the other's shot, or a shot at their keeper. Stored for good, then shown. */
  async kick(token: string, who: Asker, input: ShootoutKickInput): Promise<ShootoutDto> {
    const done = await this.locked(token, who, async (tx, r, me) => {
      const picks = picksOf(r);
      const before = shootoutState(picks);
      const sudden = me === 'challenger';
      // The same pick sent again (a slow line, a second tap) is the kick already taken.
      const mine = before.kicks[input.n];
      if (mine && input.n >= SHOOTOUT_KICKS * 2 === sudden) return null;
      if (r.status !== (sudden ? 'SUDDEN_DEATH' : 'PLAYING') || before.stage !== 'answer' || before.turn !== me) throw conflict('It isn’t your turn.', 'not_your_turn');
      if (input.n !== before.kicks.length) throw conflict('That kick has been taken. Reload to go on.', 'not_your_turn');
      const answers = [...(sudden ? picks.secondAnswers : picks.firstAnswers), input.spot];
      const after = shootoutState(sudden ? { ...picks, secondAnswers: answers } : { ...picks, firstAnswers: answers });
      const status: ShootoutStatus = after.stage === 'over' ? 'FINISHED' : after.stage === 'seal' ? 'LEVEL' : r.status;
      await tx.shootout.update({
        where: { id: r.id },
        data: {
          ...(sudden ? { secondAnswers: answers, challengerSeen: after.kicks.length } : { firstAnswers: answers, friendSeen: after.kicks.length }),
          challengerGoals: after.challenger,
          friendGoals: after.friend,
          status,
          winner: after.winner,
          finishedAt: status === 'FINISHED' ? new Date() : null,
          expiresAt: nextWeeks(),
        },
      });
      return { r, me, over: status === 'FINISHED' };
    });
    if (done?.over) {
      const { r, me } = done;
      await this.audit.log({ actorId: who.userId, action: 'shootout.finished', targetType: 'shootout', targetId: r.id });
      // Who isn't here hears that it is over, not how it ended.
      const other = me === 'friend' ? r.challengerId : r.friendId;
      if (other) await this.tell(other, r, { key: 'shootout_over', actor: this.nameOf(r, me) }, who.userId);
    }
    return this.view(token, who);
  }

  /** Level: the friend seals five more, and it is the challenger's turn to answer. */
  async seal(token: string, who: Asker, picks: SealedPicks): Promise<ShootoutDto> {
    const r = await this.locked(token, who, async (tx, row, me) => {
      if (me !== 'friend' || row.status !== 'LEVEL') throw conflict('It isn’t your turn.', 'not_your_turn');
      await tx.shootout.update({ where: { id: row.id }, data: { second: picks, status: 'SUDDEN_DEATH', expiresAt: nextWeeks() } });
      return row;
    });
    await this.tell(r.challengerId, r, { key: 'shootout_level', actor: this.nameOf(r, 'friend') }, who.userId);
    return this.view(token, who);
  }

  /** They have watched up to kick `n`. */
  async seen(token: string, who: Asker, n: number): Promise<ShootoutDto> {
    await this.locked(token, who, async (tx, r, me) => {
      const shown = this.shown(r, me, shootoutState(picksOf(r)));
      const field = me === 'challenger' ? 'challengerSeen' : 'friendSeen';
      const to = Math.min(n, shown);
      // Watching doesn't move it up the list.
      if (to > r[field]) await tx.shootout.update({ where: { id: r.id }, data: { [field]: to, updatedAt: r.updatedAt } });
    });
    return this.view(token, who);
  }

  /** The challenger calls it off, or the fan it was sent to turns it down. A finished one stays. */
  async callOff(token: string, who: Asker): Promise<{ ok: true }> {
    const r = await this.row(token);
    if (!this.side(r, who) && !(r.invitedId && r.invitedId === who.userId)) throw notFound('That shootout');
    const { count } = await this.prisma.shootout.updateMany({ where: { id: r.id, status: { in: OPEN } }, data: { status: 'CANCELLED' } });
    if (count) await this.audit.log({ actorId: who.userId, action: 'shootout.cancelled', targetType: 'shootout', targetId: r.id });
    return { ok: true };
  }

  /* ----------------------------------------------------------------- messages */

  private nameOf(r: Row, side: ShootoutSide): string | null {
    return side === 'challenger' ? r.challenger.displayName : (r.friend?.displayName ?? r.guestName);
  }

  private async tell(userId: string, r: Row, message: Extract<NotificationMessage, { key: `shootout_${string}` }>, actorId: string | null) {
    await this.notifications.create({ userId, type: 'challenge', message, href: `/shootout/${r.token}`, actorId, dedupeKey: `${message.key}:${r.id}` });
  }

  /* -------------------------------------------------------------- link preview */

  private readonly previews = new Map<string, Buffer>();
  private readonly drawing = new Semaphore(2);

  private async inviting(token: string) {
    const r = await this.row(token);
    if (r.challenger.deletedAt || r.challenger.suspendedAt || r.status === 'CANCELLED') throw closed();
    const { preference } = r.challenger;
    return { name: r.challenger.displayName, language: appLanguage(preference?.language ?? 'en'), fan: parseFan(preference?.fan), club: preference?.showClubOnProfile === false ? null : (preference?.favoriteClub ?? null) };
  }

  /** What the link shows in Telegram, WhatsApp and others, in the challenger's language. Never how it stands. */
  async preview(token: string): Promise<FanInvitePreviewDto> {
    const { name, language } = await this.inviting(token);
    const am = language === 'am';
    return {
      title: am ? `${name} በፍጹም ቅጣት ምት ይፈትኑዎታል` : `${name} challenges you to a penalty shootout`,
      description: am ? 'ለእያንዳንዳችሁ አምስት ምት። የት እንደሚመቱ መገመት ይችላሉ?' : 'Five kicks each. Can you guess where they shoot?',
      language,
      image: `/api/shootouts/${token}/preview.jpg`,
      ...PREVIEW,
    };
  }

  async previewImage(token: string): Promise<Buffer> {
    const { name, language, fan, club } = await this.inviting(token);
    const brand = lookBrand(club, null, language);
    const key = JSON.stringify([brand, name, fan]);
    const kept = this.previews.get(key);
    if (kept) return kept;
    const jpeg = await this.drawing.run(() => shootoutPreviewJpeg({ brand, name, fan }));
    if (this.previews.size >= 100) this.previews.delete(this.previews.keys().next().value!);
    this.previews.set(key, jpeg);
    return jpeg;
  }

  /* ------------------------------------------------------------------- video */

  /** A finished shootout for the video of one of its two, who has watched how it ended. */
  async finished(userId: string, token: string) {
    const r = await this.row(token);
    const me = this.side(r, { userId, key: null });
    if (!me) throw notFound('That shootout');
    const state = shootoutState(picksOf(r));
    if (r.status !== 'FINISHED' || (me === 'challenger' ? r.challengerSeen : r.friendSeen) < state.kicks.length) throw conflict('Watch how it ended first.', 'shootout_not_over');
    const club = (u: Person | null) => (u && !u.deletedAt && u.preference?.showClubOnProfile !== false ? (u.preference?.favoriteClubId ?? null) : null);
    const people = { challenger: r.challenger, friend: r.friend };
    const other = people[otherSide(me)];
    const clubId = club(people[me]);
    const rivalClubId = club(other);
    return {
      id: r.id,
      me,
      state,
      clubId,
      // Two fans of one club: the other side gets its second colours.
      rivalClubId: rivalClubId === clubId ? null : rivalClubId,
      names: { hero: this.nameOf(r, me), villain: this.nameOf(r, otherSide(me)) },
      friend: other && !other.deletedAt && !other.suspendedAt ? { id: other.id, fan: parseFan(other.preference?.fan) } : null,
    };
  }

  /* ----------------------------------------------------------------- clean-up */

  /** For the fan's copy of their data: their own picks and the scores, never what a friend sealed. */
  async exportFor(userId: string) {
    const rows = await this.prisma.shootout.findMany({ where: { OR: [{ challengerId: userId }, { friendId: userId }] }, orderBy: { createdAt: 'asc' } });
    return rows.map((r) => {
      const mine = r.challengerId === userId;
      return {
        createdAt: r.createdAt,
        finishedAt: r.finishedAt,
        status: r.status,
        startedByMe: mine,
        myPicks: mine ? { sealed: r.first, suddenDeath: r.secondAnswers } : { answers: r.firstAnswers, sealedForSuddenDeath: r.second },
        ...(r.status === 'FINISHED' ? { myGoals: mine ? r.challengerGoals : r.friendGoals, theirGoals: mine ? r.friendGoals : r.challengerGoals } : {}),
      };
    });
  }

  /** A closed account's shootouts go with it. */
  async forget(tx: Tx, userId: string) {
    await tx.shootout.deleteMany({ where: { OR: [{ challengerId: userId }, { friendId: userId }, { invitedId: userId }] } });
  }

  /** Run by the worker: deletes shootouts nobody finished, a month after they ran out or were called off. */
  async sweep(now = new Date()) {
    const cutoff = new Date(now.getTime() - KEEP_UNFINISHED_DAYS * DAY);
    const { count } = await this.prisma.shootout.deleteMany({ where: { OR: [{ status: { in: OPEN }, expiresAt: { lt: cutoff } }, { status: 'CANCELLED', updatedAt: { lt: cutoff } }] } });
    return count;
  }
}
