import { createServer } from 'node:http';

export interface StandInVideo {
  id: string;
  title: string;
  channel?: string;
  description?: string;
  /** ISO 8601, as YouTube writes it. */
  duration?: string;
  creativeCommons?: boolean;
  live?: boolean;
  private?: boolean;
}

/**
 * A small YouTube Data API: what the app asks of the real one. The API must run with
 * YOUTUBE_API_KEY=e2e and YOUTUBE_API_URL=http://localhost:4019/v3 to ask this one.
 * A search finds every video whose title has one of its words, and is noted in `searches`.
 */
export async function youtubeStandIn(videos: StandInVideo[]) {
  const searches: URLSearchParams[] = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url!, 'http://x');
    const json = (body: unknown) => void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    if (url.pathname === '/v3/search') {
      searches.push(url.searchParams);
      const words = url.searchParams.get('q')!.toLowerCase().split(/\s+/);
      const cc = url.searchParams.get('videoLicense') === 'creativeCommon';
      return json({ items: videos.filter((v) => (!cc || v.creativeCommons) && words.some((w) => v.title.toLowerCase().includes(w))).map((v) => ({ id: { kind: 'youtube#video', videoId: v.id } })) });
    }
    const ids = url.searchParams.get('id')?.split(',') ?? [];
    json({
      items: videos
        .filter((v) => ids.includes(v.id))
        .map((v) => ({
          id: v.id,
          snippet: { title: v.title, channelTitle: v.channel ?? 'A channel', description: v.description ?? '', publishedAt: '2026-05-01T10:00:00Z', liveBroadcastContent: v.live ? 'live' : 'none', thumbnails: { high: { url: `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`, width: 480 } } },
          contentDetails: { duration: v.duration ?? 'PT1M30S' },
          status: { privacyStatus: v.private ? 'private' : 'public', license: v.creativeCommons ? 'creativeCommon' : 'youtube' },
        })),
    });
  });
  await new Promise<void>((done, failed) => server.once('error', failed).listen(4019, done));
  return { searches, stop: () => new Promise((done) => server.close(done)) };
}
