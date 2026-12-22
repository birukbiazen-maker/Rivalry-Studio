# API capacity

_Measured 2026-12-22 with `apps/api/load/api-load.mjs` (autocannon)._

## Method

- **Data**: a separate database seeded with the demo content plus `infra/load/seed-load.sql`: 312 users, 20,010 posts (last 20 days, a third in Amharic), ~119,000 reactions, 15,000 comments, demo accounts following 40 fans each.
- **Target**: one API process (`node dist/main.js`, development providers), request logging on, rate limits raised (`RATE_LIMIT_MULTIPLIER=1000`) so the limiter doesn't cap the measurement.
- **Machine**: 4 vCPU / 16 GB, with PostgreSQL 16, Redis and the load generator **on the same machine** — absolute numbers are conservative.
- Each scenario ran 10 s at 10 and at 50 concurrent connections. Signed-in scenarios use a demo account's cookie.

Reproduce:

```bash
psql postgresql://…/postgres -c "create database rivalry_load"
DATABASE_URL=postgresql://…/rivalry_load pnpm -F @rivalry/api db:migrate
DATABASE_URL=postgresql://…/rivalry_load pnpm -F @rivalry/api db:seed:demo
psql postgresql://…/rivalry_load -v users=300 -v posts=20000 -v reactions=120000 -v comments=15000 -f infra/load/seed-load.sql
DATABASE_URL=postgresql://…/rivalry_load API_PORT=4100 RATE_LIMIT_MULTIPLIER=1000 node apps/api/dist/main.js
BASE=http://localhost:4100 pnpm -F @rivalry/api load:test
```

Never point it at production: it writes reactions and signs in repeatedly.

## Results (one API process)

| Scenario | Before: req/s (p50) @10 | Before @50 | **After @10** | **After @50** |
|---|---|---|---|---|
| Feed "For you", signed in | 66 (141 ms) | 62 (790 ms) | **313 (31 ms)** | **355 (137 ms)** |
| Feed "For you", signed out | 98 (97 ms) | 86 (569 ms) | **399 (24 ms)** | **415 (118 ms)** |
| Feed "Latest", signed in | 166 (55 ms) | 169 (279 ms) | **316 (31 ms)** | **350 (142 ms)** |
| `/me` | 624 | 954 | 660 | 886 |
| Fixtures | 510 | 505 | 439 | 495 |
| Post page | 467 | 563 | 501 | 567 |
| Comments | 977 | 1,118 | 1,001 | 1,061 |
| React (write) | 352, **9 errors** | 337 | 310, 0 errors | 340, 0 errors |
| Sign-in (argon2) | 283 | 336 | 275 | 325 |
| Health (framework floor) | 6,187 | 7,292 | 6,210 | 6,751 |

No errors in the final run. The "after" figures for unchanged endpoints are within run-to-run noise.

## Feed ranking rebuilt (2026-12-22, second run)

Same method, database recreated with the same seed, one API process.

| Feed request | Before | **After** |
|---|---|---|
| "For you", signed out | 401 / 415 req/s | **419 / 435** |
| "For you", signed in — opening the feed | 289 / 315 | **246 / 261** |
| "For you", signed in — scrolling (page 2+) | 285 / 315 | **338 / 349** |
| "Latest", signed in | 327 / 371 | **358 / 386** |

(at 10 / 50 connections; no errors.) **What changed and why:** ranking used only the 400 newest posts, so on a busy site (here about 10 hours' worth) older posts from people you follow, your communities or your club could never appear, and pages were cut from a list that changed between requests and differed per API process. Now:

- Each post has a stored `hotScore`, kept current by a database trigger; the site-wide candidates are an index scan on it, so a popular older post still competes.
- Each fan also gets candidates from their own sources — people they follow, their communities, fans of their club and of their rivals, posts about those clubs, matches within 36 hours — each one indexed query capped at 60. Club-based sources are shared by every fan of that club (cached 15 s per process), and loaded score rows are reused for 15 s.
- Opening the feed ranks once and saves the order in Redis for 10 minutes (one copy per fan per tab; signed-out visitors share one per process). Scrolling reads that order, so pages never repeat or skip and every API process agrees.

Opening the feed costs about 16% more than before because it now does real per-fan work; scrolling — most feed requests — is faster, and "Latest" no longer loads the fan's follows and clubs it never used. The first attempt (per-fan queries without sharing, a new saved copy on every open) measured 141 req/s and would have stored about 150,000 copies (≈1.5 GB) in Redis per 10 minutes under the same load; both were fixed before measuring the figures above (3 saved copies, 3.4 MB used).

## What was fixed

1. **Feed: two queries per post.** Building each post issued its own reaction-count query and "my reaction" query — 30 extra queries for a 15-post page. Now two queries per page (`dtoMany`), used by every post list (feed, profile, community, search).
2. **Feed: 400 full rows per request.** Ranking loaded 400 candidates with authors, avatars, projects and media to score them. It now selects only the fields ranking reads, loads full rows for the 15 posts on the page, and caches the candidate list per process for 15 s (one query on expiry, shared by concurrent requests). Scoring stays per viewer. A creating process clears its cache so authors see their post at once; the page is re-checked against visibility on every request, so a hidden or deleted post leaves the feed immediately.
3. **Reactions: double-tap returned 409.** Two simultaneous first reactions by the same fan both inserted; the second failed. The insert is now atomic (`ON CONFLICT DO NOTHING`, then switch the kind). Found by the load test; covered by a regression test that fails on the old code.

## Where the limit is now

One API process is **CPU-bound on a single core** (≈100% of one core under load; PostgreSQL stays mostly idle). The remaining cost is Prisma row mapping, writing responses and garbage collection. Capacity therefore scales with **API processes**, not database size, at this scale:

- Run **one API process per vCPU** (replicas behind the load balancer, or a process manager). Each sustains roughly the figures above.
- A home screen load makes about five API calls (profile, feed, fixtures, battles, leaderboard). As a rough planning figure — not a measurement of real traffic — one process serves on the order of 60–100 home screens a second.
- Keep PostgreSQL connection limits in mind when adding processes (each Prisma client opens a pool).
- Watch p97.5 latency and CPU per API process; add a process when CPU stays above ~70%.

## Not covered

- Real AI providers (Studio requests are dominated by provider latency, not this API).
- Multiple API processes and a separate database host.
- Many distinct fans: the load test signs in one fan, so per-club sharing and score-row reuse are at their most effective; with thousands of different fans, opening the feed does more of its own queries (each a capped index scan).
- Sustained soak tests (memory over hours) and mixed realistic traffic.
