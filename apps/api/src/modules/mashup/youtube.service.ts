import { Injectable } from '@nestjs/common';
import { youtubeUrl } from '@sceneai/shared';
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
}

const oembedSchema = z.object({ title: z.string(), author_name: z.string().optional(), thumbnail_url: z.string().optional() });
const listSchema = z.object({
  items: z
    .array(
      z.object({
        snippet: z.object({ title: z.string(), channelTitle: z.string().optional(), liveBroadcastContent: z.string().optional(), thumbnails: z.record(z.string(), z.object({ url: z.string(), width: z.number().optional() })).optional() }),
        contentDetails: z.object({ duration: z.string().optional(), contentRating: z.object({ ytRating: z.string().optional() }).optional() }).optional(),
        status: z.object({ privacyStatus: z.string().optional(), uploadStatus: z.string().optional() }).optional(),
      }),
    )
    .default([]),
});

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

const unavailable = () => new AppError(422, 'youtube_unavailable', 'YouTube has no video at that link that everyone can see. It may be private or deleted.');
const restricted = (why: string) => new AppError(422, 'youtube_restricted', why);

/**
 * Looks a YouTube link up: title, channel, picture, and with a Data API key its length and
 * whether it is private, age-restricted or live. That is all this app ever takes from
 * YouTube: the video itself stays there, and the creator adds their own file of it.
 * The addresses are fixed settings, so a pasted link can't send the server anywhere else.
 */
@Injectable()
export class YoutubeService {
  async details(id: string): Promise<YoutubeDetails> {
    return env.YOUTUBE_API_KEY ? this.fromDataApi(id, env.YOUTUBE_API_KEY) : this.fromOembed(id);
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
    const url = new URL(`${env.YOUTUBE_API_URL.replace(/\/$/, '')}/videos`);
    url.searchParams.set('part', 'statistics');
    url.searchParams.set('id', ids.slice(0, 50).join(','));
    url.searchParams.set('key', env.YOUTUBE_API_KEY);
    const answer = await this.get(url, 'statistics').catch(() => null);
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

  private async get(url: URL, name: string): Promise<{ status: number; body: unknown }> {
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(8000) });
      const text = (await res.text()).slice(0, 200_000);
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
    return { id, title: parsed.data.title, channel: parsed.data.author_name ?? null, thumbnailUrl: picture(parsed.data.thumbnail_url), durationMs: null };
  }

  private async fromDataApi(id: string, key: string): Promise<YoutubeDetails> {
    const url = new URL(`${env.YOUTUBE_API_URL.replace(/\/$/, '')}/videos`);
    url.searchParams.set('part', 'snippet,contentDetails,status');
    url.searchParams.set('id', id);
    url.searchParams.set('key', key);
    const { status, body } = await this.get(url, 'data-api');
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
    const best = Object.values(video.snippet.thumbnails ?? {}).sort((a, b) => (b.width ?? 0) - (a.width ?? 0))[0];
    return { id, title: video.snippet.title, channel: video.snippet.channelTitle ?? null, thumbnailUrl: picture(best?.url), durationMs: isoDurationMs(video.contentDetails?.duration) };
  }
}
