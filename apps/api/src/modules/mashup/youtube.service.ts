import { Injectable } from '@nestjs/common';
import { type Chapter, chaptersOf, type VideoLength, youtubeUrl } from '@sceneai/shared';
import { z } from 'zod';
import { AppError, serviceUnavailable } from '../../common/errors';
import { logger } from '../../common/logger';
import { env } from '../../config/env';

/** What YouTube itself says about a video. */
export interface YoutubeDetails {
  id: string;
  title: string;
  channel: string | null;
  thumbnailUrl: string | null;
  /** Known only with a Data API key. */
  durationMs: number | null;
  /** creativeCommon (others may reuse it, with credit) or youtube (they may not). Only with a key. */
  license: string | null;
}
/** One answer to a search. */
export interface YoutubeFind extends YoutubeDetails {
  publishedAt: string | null;
  /** The moments its description lists. */
  chapters: Chapter[];
  problem: 'live' | 'age' | null;
}

const oembedSchema = z.object({ title: z.string(), author_name: z.string().optional(), thumbnail_url: z.string().optional() });
const listSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string(),
        snippet: z.object({ title: z.string(), description: z.string().default(''), publishedAt: z.string().optional(), channelTitle: z.string().optional(), liveBroadcastContent: z.string().optional(), thumbnails: z.record(z.string(), z.object({ url: z.string(), width: z.number().optional() })).optional() }),
        contentDetails: z.object({ duration: z.string().optional(), contentRating: z.object({ ytRating: z.string().optional() }).optional() }).optional(),
        status: z.object({ privacyStatus: z.string().optional(), uploadStatus: z.string().optional(), license: z.string().optional() }).optional(),
      }),
    )
    .default([]),
});
type Listed = z.infer<typeof listSchema>['items'][number];
const searchSchema = z.object({ items: z.array(z.object({ id: z.object({ videoId: z.string().optional() }) })).default([]) });
const RESULTS = 12;

/** YouTube writes its counts as text, and leaves out the ones a channel hides. */
const statisticsSchema = z.object({ items: z.array(z.object({ id: z.string(), statistics: z.object({ viewCount: z.string().optional(), likeCount: z.string().optional(), commentCount: z.string().optional() }).optional() })).default([]) });
export interface YoutubeCounts {
  views: number;
  likes: number | null;
  comments: number | null;
}
const count = (text: string | undefined) => (text !== undefined && /^\d{1,15}$/.test(text) ? Math.min(Number(text), 2_147_483_647) : null);

/** "PT1H2M3S" in milliseconds. */
export function isoDurationMs(iso: string | undefined): number | null {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso ?? '');
  if (!m) return null;
  const [d, h, min, s] = m.slice(1).map((x) => Number(x ?? 0));
  const ms = (((d! * 24 + h!) * 60 + min!) * 60 + s!) * 1000;
  return ms || null;
}

/** Only pictures from YouTube's own picture address are shown. */
function picture(url: string | undefined): string | null {
  try {
    const u = new URL(url ?? '');
    return u.protocol === 'https:' && /(^|\.)ytimg\.com$/.test(u.hostname) ? u.href : null;
  } catch {
    return null;
  }
}

/** YouTube allows no more searches with this key today. */
export class NoSearchesLeft extends Error {}

/** The day's searches are used up; too many at the same moment is something else, and over in a minute. */
const isDayOver = ({ status, body }: { status: number; body: unknown }) => (status === 403 || status === 429) && /quotaExceeded|dailyLimitExceeded|per day/i.test(JSON.stringify(body));

const unavailable = () => new AppError(422, 'youtube_unavailable', 'YouTube has no video at that link that everyone can see. It may be private or deleted.');
const restricted = (why: string) => new AppError(422, 'youtube_restricted', why);

/**
 * Looks a YouTube link up: title, channel, picture, and with a Data API key its length and
 * whether it is private, age-restricted or live. That is all this app ever takes from
 * YouTube, whether a link was pasted or found by searching: the video itself stays there,
 * and the creator adds their own file of it.
 * The addresses are fixed settings, so a pasted link can't send the server anywhere else.
 */
@Injectable()
export class YoutubeService {
  async details(id: string): Promise<YoutubeDetails> {
    return env.YOUTUBE_API_KEY ? this.fromDataApi(id) : this.fromOembed(id);
  }

  /** Searching needs a key. */
  get searches(): boolean {
    return !!env.YOUTUBE_API_KEY && env.YOUTUBE_SEARCHES_PER_DAY > 0;
  }

  get readsCounts(): boolean {
    return !!env.YOUTUBE_API_KEY;
  }

  /**
   * The public counts of up to 50 videos, by id. Videos that are gone or private are left
   * out; null when YouTube can't be asked (no key, no quota, no answer).
   */
  async counts(ids: string[]): Promise<Map<string, YoutubeCounts> | null> {
    if (!env.YOUTUBE_API_KEY || !ids.length) return null;
    const answer = await this.get(this.dataApi('videos', { part: 'statistics', id: ids.slice(0, 50).join(',') }), 'statistics').catch(() => null);
    const parsed = answer?.status === 200 ? statisticsSchema.safeParse(answer.body) : null;
    if (!parsed?.success) {
      logger.warn({ status: answer?.status }, 'youtube gave no counts');
      return null;
    }
    return new Map(
      parsed.data.items.flatMap(({ id, statistics: s }) => {
        const views = count(s?.viewCount);
        return views === null ? [] : [[id, { views, likes: count(s?.likeCount), comments: count(s?.commentCount) }] as const];
      }),
    );
  }

  /** An address of the Data API, with the key. */
  private dataApi(what: 'search' | 'videos', params: Record<string, string>): URL {
    const url = new URL(`${env.YOUTUBE_API_URL.replace(/\/$/, '')}/${what}`);
    for (const [k, v] of Object.entries({ ...params, key: env.YOUTUBE_API_KEY! })) url.searchParams.set(k, v);
    return url;
  }

  private detailsOf(v: Listed): YoutubeDetails {
    const best = Object.values(v.snippet.thumbnails ?? {}).sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0];
    return { id: v.id, title: v.snippet.title, channel: v.snippet.channelTitle ?? null, thumbnailUrl: picture(best?.url), durationMs: isoDurationMs(v.contentDetails?.duration), license: v.status?.license ?? null };
  }

  /** Videos about something, in YouTube's own order, with what it says about each. Needs a key; takes one of the day's searches. */
  async search(words: string, { length, reusable }: { length: VideoLength; reusable: boolean }): Promise<YoutubeFind[]> {
    const unreachable = () => serviceUnavailable('YouTube didn’t answer the search. Try again in a minute, or search on YouTube itself.', 'youtube_unreachable');
    const found = await this.get(
      this.dataApi('search', { part: 'snippet', type: 'video', q: words, maxResults: String(RESULTS), safeSearch: 'strict', videoDuration: length, ...(reusable ? { videoLicense: 'creativeCommon' } : {}) }),
      'search',
    ).catch(() => {
      throw unreachable();
    });
    if (isDayOver(found)) throw new NoSearchesLeft();
    const hits = found.status === 200 ? searchSchema.safeParse(found.body) : null;
    if (!hits?.success) {
      logger.warn({ status: found.status }, 'youtube refused a search');
      throw unreachable();
    }
    const ids = [...new Set(hits.data.items.flatMap((i) => (i.id.videoId && /^[\w-]{11}$/.test(i.id.videoId) ? [i.id.videoId] : [])))];
    if (!ids.length) return [];
    const videos = await this.list(ids);
    if (!videos) throw unreachable();
    return ids.flatMap((id): YoutubeFind[] => {
      const v = videos.get(id);
      // Gone, or made private, since YouTube last looked.
      if (!v || v.status?.privacyStatus === 'private') return [];
      const d = this.detailsOf(v);
      const live = !!v.snippet.liveBroadcastContent && v.snippet.liveBroadcastContent !== 'none';
      return [{ ...d, publishedAt: v.snippet.publishedAt ?? null, chapters: chaptersOf(v.snippet.description, d.durationMs), problem: live ? 'live' : v.contentDetails?.contentRating?.ytRating === 'ytAgeRestricted' ? 'age' : null }];
    });
  }

  /** Up to 50 videos by id; null when YouTube didn't answer. */
  private async list(ids: string[]): Promise<Map<string, Listed> | null> {
    const answer = await this.get(this.dataApi('videos', { part: 'snippet,contentDetails,status', id: ids.slice(0, 50).join(',') }), 'videos').catch(() => null);
    const parsed = answer?.status === 200 ? listSchema.safeParse(answer.body) : null;
    if (!parsed?.success) logger.warn({ status: answer?.status }, 'youtube listed no videos');
    return parsed?.success ? new Map(parsed.data.items.map((v) => [v.id, v])) : null;
  }

  /** What is said about these videos now: null for one that is gone, and nothing for one YouTube didn't answer about. */
  async again(ids: string[]): Promise<Map<string, YoutubeDetails | null>> {
    const out = new Map<string, YoutubeDetails | null>();
    if (env.YOUTUBE_API_KEY) {
      for (let i = 0; i < ids.length; i += 50) {
        const some = ids.slice(i, i + 50);
        const videos = await this.list(some);
        if (!videos) return out;
        for (const id of some) out.set(id, videos.has(id) && videos.get(id)!.status?.privacyStatus !== 'private' ? this.detailsOf(videos.get(id)!) : null);
      }
      return out;
    }
    for (const id of ids.slice(0, 50)) {
      try {
        out.set(id, await this.fromOembed(id));
      } catch (err) {
        if (!(err instanceof AppError) || err.status !== 422) return out;
        out.set(id, null);
      }
    }
    return out;
  }

  private async get(url: URL, name: string): Promise<{ status: number; body: unknown }> {
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(8000) });
      const text = (await res.text()).slice(0, 1_000_000);
      let body: unknown = null;
      try {
        body = JSON.parse(text);
      } catch {
        /* an error page */
      }
      return { status: res.status, body };
    } catch (err) {
      logger.warn({ err, name }, 'youtube lookup failed');
      throw serviceUnavailable('We can’t reach YouTube right now. Try again in a minute, or upload your file instead.', 'youtube_unreachable');
    }
  }

  private async fromOembed(id: string): Promise<YoutubeDetails> {
    const url = new URL(env.YOUTUBE_OEMBED_URL);
    url.searchParams.set('url', youtubeUrl(id));
    url.searchParams.set('format', 'json');
    const { status, body } = await this.get(url, 'oembed');
    if (status === 400 || status === 404) throw unavailable();
    if (status === 401 || status === 403) throw restricted('That video is private, or its owner doesn’t allow it outside YouTube. If it is yours, upload the file instead.');
    const parsed = oembedSchema.safeParse(body);
    if (status !== 200 || !parsed.success) throw serviceUnavailable('YouTube didn’t answer as expected. Try again in a minute, or upload your file instead.', 'youtube_unreachable');
    return { id, title: parsed.data.title, channel: parsed.data.author_name ?? null, thumbnailUrl: picture(parsed.data.thumbnail_url), durationMs: null, license: null };
  }

  private async fromDataApi(id: string): Promise<YoutubeDetails> {
    const { status, body } = await this.get(this.dataApi('videos', { part: 'snippet,contentDetails,status', id }), 'data-api');
    // A used-up quota or a wrong key: the open address still knows the title.
    if (status !== 200) {
      logger.warn({ status }, 'youtube data api refused; using oembed');
      return this.fromOembed(id);
    }
    const video = listSchema.safeParse(body).data?.items[0];
    if (!video) throw unavailable();
    if (video.status?.privacyStatus === 'private') throw unavailable();
    if (video.contentDetails?.contentRating?.ytRating === 'ytAgeRestricted') throw restricted('That video is age-restricted on YouTube, so it can’t be used here.');
    if (video.snippet.liveBroadcastContent && video.snippet.liveBroadcastContent !== 'none') throw restricted('That is a live stream. Add it once it has ended.');
    return { ...this.detailsOf(video), id };
  }
}
