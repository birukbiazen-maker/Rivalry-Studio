import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  type FoundVideoDto, type KnownClub, knownClubs, type OwnFindsDto, pickChapters, scoreMoment, type SearchOwnInput, type SearchYoutubeInput, understandSearch, type YoutubeFindsDto, youtubeSearchUrl, youtubeUrl, youtubeWords,
} from '@sceneai/shared';
import { serviceUnavailable } from '../../common/errors';
import { logger } from '../../common/logger';
import { metrics } from '../../common/observability';
import { PrismaService } from '../../common/prisma.service';
import { RedisService } from '../../common/redis.service';
import { env } from '../../config/env';
import { Prisma } from '../../generated/prisma/client';
import { CreditsService } from '../billing/credits.service';
import { PlansService } from '../billing/plans.service';
import { MashupsService } from '../mashup/mashups.service';
import { momentOf } from '../mashup/rows';
import { NoSearchesLeft, type YoutubeFind, YoutubeService } from '../mashup/youtube.service';
import { MediaService } from '../media/media.service';

/** The moments looked through: the funniest of a creator who has more. */
const MAX_LOOKED_AT = 3000;
const SHOWN = 24;
/** The same search again is answered from here, without asking YouTube. */
const KEPT_SEC = 6 * 3600;

/** YouTube counts a day's searches from midnight in California. */
const youtubeDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());

/**
 * Finding videos. Two things that are never mixed: the creator's own moments, whose files are
 * here and can be used at once; and YouTube's results, which are links and stay links.
 */
@Injectable()
export class DiscoveryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly mashups: MashupsService,
    private readonly youtube: YoutubeService,
    private readonly plans: PlansService,
    private readonly credits: CreditsService,
    private readonly media: MediaService,
  ) {}

  private async clubs(): Promise<KnownClub[]> {
    return knownClubs(await this.prisma.club.findMany({ where: { active: true }, select: { name: true, nameAm: true, nickname: true, nicknameAm: true } }));
  }

  /** What the mashup being filled already has, by file and by link. */
  private async target(userId: string, id: string | undefined) {
    if (!id) return { files: new Set<string>(), links: new Set<string>() };
    await this.mashups.owned(userId, id);
    const rows = await this.prisma.videoSource.findMany({ where: { projectId: id }, select: { youtubeId: true, video: { select: { checksum: true, deletedAt: true } } } });
    return { files: new Set(rows.flatMap((r) => (r.video?.checksum && !r.video.deletedAt ? [r.video.checksum] : []))), links: new Set(rows.flatMap((r) => (r.youtubeId ? [r.youtubeId] : []))) };
  }

  /** The creator's own moments that answer a search, best first; with nothing asked, the funniest. */
  async own(userId: string, { q, for: target }: SearchOwnInput): Promise<OwnFindsDto> {
    const mine: Prisma.VideoSourceWhereInput = { status: 'READY', video: { deletedAt: null }, project: { ownerId: userId, deletedAt: null, mashup: { not: Prisma.DbNull } } };
    const [clubs, has, limits, used, videos, rows] = await Promise.all([
      this.clubs(),
      this.target(userId, target),
      this.plans.limits(userId),
      this.credits.searchUsage(userId),
      this.prisma.videoSource.count({ where: mine }),
      this.prisma.sourceMoment.findMany({
        where: { hidden: false, source: mine },
        orderBy: [{ comedy: 'desc' }, { id: 'asc' }],
        take: MAX_LOOKED_AT,
        select: {
          id: true, category: true, emotion: true, comedy: true, description: true, transcript: true, tags: true, participants: true, startMs: true,
          source: { select: { id: true, title: true, channel: true, video: { select: { checksum: true } }, project: { select: { id: true, title: true } } } },
        },
      }),
    ]);
    const asked = understandSearch(q, clubs);
    const seen = new Set<string>();
    const found = rows
      .flatMap((m) => {
        const text = [m.description, m.transcript, ...m.tags, ...m.participants, m.source.title, m.source.channel ?? '', m.source.project.title].join(' · ');
        const score = scoreMoment(asked, { category: m.category as never, emotion: m.emotion as never, comedy: m.comedy, text });
        return score === null ? [] : [{ m, score, inTarget: m.source.project.id === target }];
      })
      // The same moment of a video used in several mashups is shown once: as the one in this mashup, if it is there.
      .sort((a, b) => b.score - a.score || Number(b.inTarget) - Number(a.inTarget))
      .filter(({ m }) => {
        const key = `${m.source.video?.checksum ?? m.source.id}:${m.startMs}`;
        return !seen.has(key) && seen.add(key);
      });
    const shown = found.slice(0, SHOWN);
    const full = new Map((await this.prisma.sourceMoment.findMany({ where: { id: { in: shown.map((f) => f.m.id) } }, include: { thumbnail: true, source: { include: { video: true, project: { select: { id: true, title: true } } } } } })).map((m) => [m.id, m]));
    const words = youtubeWords(q, clubs);
    return {
      moments: (
        await Promise.all(
          shown.map(async ({ m }) => {
            const row = full.get(m.id);
            if (!row?.source.video) return [];
            const { source } = row;
            const { project } = source;
            return [
              {
                moment: { ...momentOf(row), thumbnail: (await this.media.ref(row.thumbnail))?.url ?? null },
                source: { id: source.id, title: source.title, type: source.type.toLowerCase() as 'upload', durationMs: source.durationMs ?? 0, video: await this.media.ref(source.video) },
                project,
                here: project.id === target || has.files.has(source.video!.checksum ?? '') || (!!source.youtubeId && has.links.has(source.youtubeId)),
              },
            ];
          }),
        )
      ).flat(),
      total: found.length,
      videos,
      youtube: { here: this.youtube.searches, used, limit: limits.dailyVideoSearches, words, url: youtubeSearchUrl(words) },
    };
  }

  /** One of the searches YouTube allows this site in a day: shared by everybody, so it is counted here before it is spent. */
  private async takeOne(): Promise<void> {
    const key = `youtube:searches:${youtubeDay()}`;
    const n = await this.redis.client.incr(key);
    if (n === 1) await this.redis.client.expire(key, 48 * 3600);
    if (n > env.YOUTUBE_SEARCHES_PER_DAY) {
      await this.redis.client.decr(key);
      throw new NoSearchesLeft();
    }
  }

  private async ask(userId: string, words: string, how: Pick<SearchYoutubeInput, 'length' | 'reusable'>): Promise<YoutubeFind[]> {
    const key = `youtube:found:1:${createHash('sha256').update(JSON.stringify([words.toLowerCase(), how.length, how.reusable])).digest('hex')}`;
    const kept = await this.redis.client.get(key);
    if (kept) {
      metrics.inc('youtube_searches_total', { result: 'kept' });
      return JSON.parse(kept) as YoutubeFind[];
    }
    await this.credits.consumeSearch(userId);
    try {
      await this.takeOne();
      const found = await this.youtube.search(words, how);
      await this.redis.client.set(key, JSON.stringify(found), 'EX', KEPT_SEC);
      metrics.inc('youtube_searches_total', { result: 'asked' });
      return found;
    } catch (err) {
      await this.credits.releaseSearch(userId);
      metrics.inc('youtube_searches_total', { result: err instanceof NoSearchesLeft ? 'none_left' : 'error' });
      if (!(err instanceof NoSearchesLeft)) throw err;
      logger.warn({ perDay: env.YOUTUBE_SEARCHES_PER_DAY }, 'no youtube searches left today');
      // YouTube may have fewer left than we counted: nobody else needs to try today.
      await this.redis.client.set(`youtube:searches:${youtubeDay()}`, env.YOUTUBE_SEARCHES_PER_DAY, 'EX', 48 * 3600);
      throw serviceUnavailable('SceneAi has used up its YouTube searches for today. Search on YouTube itself and paste the link here.', 'youtube_searches_used');
    }
  }

  /** YouTube's answer to a search, in its order and its words. */
  async onYoutube(userId: string, { q, for: target, length, reusable }: SearchYoutubeInput): Promise<YoutubeFindsDto> {
    if (!this.youtube.searches) throw serviceUnavailable('Results from YouTube can’t be shown here. Search on YouTube itself and paste the link here.', 'youtube_search_off');
    const [clubs, has, limits] = await Promise.all([this.clubs(), this.target(userId, target), this.plans.limits(userId)]);
    const asked = understandSearch(q, clubs);
    const words = youtubeWords(q, clubs);
    const found = await this.ask(userId, words, { length, reusable });
    const [used, given] = await Promise.all([
      this.credits.searchUsage(userId),
      this.prisma.videoSource.findMany({ where: { youtubeId: { in: found.map((v) => v.id) }, status: 'READY', video: { deletedAt: null }, project: { ownerId: userId, deletedAt: null } }, orderBy: { createdAt: 'desc' }, select: { id: true, youtubeId: true } }),
    ]);
    return {
      words,
      url: youtubeSearchUrl(words),
      used,
      limit: limits.dailyVideoSearches,
      videos: found.map(
        (v): FoundVideoDto => ({
          id: v.id,
          url: youtubeUrl(v.id),
          title: v.title,
          channel: v.channel,
          thumbnail: v.thumbnailUrl,
          durationMs: v.durationMs,
          publishedAt: v.publishedAt,
          reusable: v.license === 'creativeCommon',
          chapters: pickChapters(v.chapters, asked).map((c) => ({ ...c, url: `${youtubeUrl(v.id)}&t=${Math.floor(c.atMs / 1000)}s` })),
          problem: v.problem ?? (v.durationMs && v.durationMs > limits.sourceMinutes * 60_000 ? 'too_long' : null),
          mine: given.find((s) => s.youtubeId === v.id)?.id ?? null,
          here: has.links.has(v.id),
        }),
      ),
    };
  }
}
