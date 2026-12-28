# Scaling SceneAi

_Starting on one server? [GOING_ONLINE.md](GOING_ONLINE.md) sets it up. This page is about what comes after._

_Planning guide, 2026-12-23. Per-part figures were measured on one 4 vCPU machine (docs/API_CAPACITY.md, docs/RENDER_CAPACITY.md, and the web test below). The sizing arithmetic turns them into estimates; it is not a measurement of real traffic. Re-measure on the machines you deploy to._

## The parts

```
browser ──► load balancer ──► web (Next.js)          pages; also passes /api calls on to the API
                         └──► API (NestJS)  /api/*    ──► PostgreSQL · Redis · S3/R2
              Redis queues ──► workers                renders: FFmpeg + animation drawing (CPU)
                                                      media: scripts, pictures, voices (AI services)
                                                      maintenance: football sync, emails, push, clean-up
```

One worker process takes all three queues by default. With `WORKER_QUEUES` a worker takes only some (`render`, or `media,maintenance`), so render capacity and AI capacity can be scaled separately; maintenance can run on any number of workers.

No app process keeps state of its own: sessions are in PostgreSQL (cookies carry the tokens), rate limits, saved feed orders and the job queues in Redis, media in S3/R2. Any API, web or worker process can be added or removed at any time. Workers finish their running jobs on SIGTERM (give them at least 2 minutes).

## What each part can do

| Part | Limited by | Measured on 4 vCPU |
|---|---|---|
| **API** | CPU, one core per process | ~400 fans actively using the app per core (300 fans, 30 min, 0 errors); a feed call costs 4 ms of CPU; ~350 feed requests/s per process |
| **Web** | CPU; every page is rendered per request (it carries a fresh CSP nonce) | a page costs 3.5–9 ms of CPU: home feed and post pages ≈ 3.7 ms (≈ 270 per core per second), sign-in 5 ms, the landing page 9 ms (≈ 110); an API call passed through the web's `/api` proxy costs it 0.15–0.5 ms |
| **Render worker** (`WORKER_QUEUES=render`) | CPU | 60 s 1080p video, 40 % animated: 59 s each, 122 an hour, two at a time; ≈ 7,300 seconds of 1080p video an hour (≈ 14,000 at 720p); pictures only: 241 an hour; ~1 GB memory per render running at once |
| **Media worker** (`WORKER_QUEUES=media,maintenance`) | The AI services' speed, rate limits and price | runs `MEDIA_CONCURRENCY` jobs at once (default 4); throughput = that ÷ the average job time, which comes from the AI service |
| **PostgreSQL** | Connections first | mostly idle under all the load above; each API or worker process opens up to `DATABASE_POOL_MAX` connections (default 20), and PostgreSQL allows 100 by default |
| **Redis** | Memory | 8 MB with 300 active fans (queues, feed orders, rate limits) |
| **S3/R2** | — | scales by itself; serve media through a CDN |

Web measurement (2026-12-23, `apps/api/load/web-load.mjs` against `next start`, 10 s per scenario at 10 and 50 connections, 0 errors):

| Request | req/s @10 | req/s @50 | p50 @50 | Web CPU per request | API CPU per request |
|---|---|---|---|---|---|
| Landing page, signed out | 135 | 142 | 331 ms | 9.0 ms | — |
| Sign-in page | 226 | 232 | 207 ms | 5.2 ms | — |
| Public post page | 306 | 320 | 151 ms | 3.6 ms | — |
| Home feed page, signed in | 302 | 304 | 161 ms | 3.7 ms | — |
| `/api/health` through the web | 5,607 | 6,795 | 7 ms | 0.17 ms | 0.17 ms |
| Feed through the web, signed in | 284 | 274 | 179 ms | 0.54 ms | 4.0 ms |

Pages render on the server only as a shell; the data comes from API calls the browser makes afterwards, so a page view costs the web a few milliseconds and the API the real work.

## When to add or remove capacity

| Part | Add when | Remove when | Alert |
|---|---|---|---|
| API | CPU above ~70 % per process, or p97.5 latency rising | CPU below ~30 % | `SceneAiApiSlow`, `SceneAiApiErrorRate` |
| Web | CPU above ~70 % | CPU below ~30 % | — (watch response time at the load balancer) |
| Render workers | oldest waiting render above 60 s for 5 min (`queue_oldest_waiting_seconds{queue="render"}`) | it has been 0 for 20 min and fewer renders are running than the fleet can hold | `RenderQueueBacklog` |
| Media workers | oldest waiting media job rising, and the AI services aren't the ones rate-limiting | queue empty for 20 min | `MediaQueueBacklog`, `AiDailySpendHigh` |
| PostgreSQL | connections near the server's limit; then CPU or slow queries | — | — |

Per process: `WORKER_QUEUES` to split render and AI work; `RENDER_CONCURRENCY` = half a render worker's CPUs; `MEDIA_CONCURRENCY` higher for bursts if the AI services' rate limits allow; `DATABASE_POOL_MAX` so that (API processes + worker processes) × it stays below PostgreSQL's limit.

## Sizing worksheet

- **API cores** ≈ peak fans active at once ÷ 400.
- **Web cores** ≈ API cores ÷ 3. An estimate: per fan, the API needs about 2.3 ms of CPU per second (soak test); the web about 0.6 ms, assuming one page or screen change every 10 s (not measured) plus ~0.5 ms per proxied API call. Routing `/api` past the web (below) lowers it further.
- **Render workers (4 vCPU)** ≈ peak seconds of video per hour ÷ 7,300 at 1080p (÷ 14,000 at 720p). The free plan already renders at 720p, 15 s at most.
- **Media workers** ≈ AI jobs you want running at once ÷ `MEDIA_CONCURRENCY`, within the AI services' rate limits.
- **Database connections** = (API processes + worker processes) × `DATABASE_POOL_MAX`. The web doesn't connect. Past ~80, put PgBouncer (transaction mode) in front or lower the pool.

### Example: launch

500 fans active at the busiest moment, 200 thirty-second videos in the busiest hour.

- API: 500 ÷ 400 → 2 processes (one per core; two also give redundancy).
- Web: 1–2 processes.
- Workers: 200 × 30 s = 6,000 s ÷ 7,300 → 1 worker with 4 vCPU and 4 GB, taking all queues.
- Connections: 3 processes × 20 = 60, within PostgreSQL's default 100.
- A small managed PostgreSQL and Redis; R2 or S3 with a CDN.

### Example: derby day

5,000 fans active at once, 1,000 thirty-second videos in the peak hour.

- API: 5,000 ÷ 400 ≈ 13 cores → four 4 vCPU machines (16 processes).
- Web: ≈ 4–5 cores → two machines.
- Render workers (`WORKER_QUEUES=render`): 30,000 s ÷ 7,300 → 4–5 at 1080p (2–3 if most videos are 720p). Fans wait about as long as their video lasts, plus queue time; autoscaling on queue age adds workers as the queue grows.
- Media workers (`WORKER_QUEUES=media,maintenance`): 2–3 with `MEDIA_CONCURRENCY` 8–16, if the AI services allow that many requests at once.
- Connections: ~23 processes × 20 = 460: PgBouncer, or `DATABASE_POOL_MAX` 4 (≈ 90 connections).
- The likely limit on the day is the AI services (speed, rate limits, spend), not these machines: set provider limits and the daily spend alert before match day.

## Stretching capacity

- **Send `/api` straight to the API at the load balancer** (path-based routing on the same domain, so cookies stay first-party). Each API call then skips the web's proxy: about 0.5 ms of web CPU and one network hop saved per call.
- **Media through a CDN**, so playback and downloads never touch the API.
- **Lower resolution or length per plan** if render queues grow: 720p costs about half of 1080p.
- **Scale render workers on queue age, not CPU**: a busy worker at 100 % CPU is healthy; a growing queue is what fans feel.

## Not proven yet

- Several machines with a separate database server; every test ran on one machine, at most 300 fans active at once.
- How often fans change pages or screens (the web estimate assumes every 10 s).
- Playback and Range requests from the production bucket (`B6` in RELEASE_READINESS.md).
- Real AI services' job times and rate limits under load.
