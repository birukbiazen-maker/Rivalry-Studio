# Architecture

## Shape

A **modular monolith** with an isolated media worker — no premature microservices.

```
 Browser ──HTTPS──▶ Next.js web (apps/web)
                     │  /api/* rewrite (same origin, first-party cookies)
                     ▼
                  NestJS API (apps/api, main.ts) ───────────┐
                     │  Prisma            │ BullMQ enqueue   │ Redis pub/sub (job progress → SSE)
                     ▼                    ▼                  │
                 PostgreSQL            Redis ◀──────────────┘
                     ▲                    │
                     │                    ▼
                  Media worker (apps/api, worker.ts)
                     │  AI providers (text / image / speech) via adapters
                     │  FFmpeg render pipeline
                     ▼
                 Object storage (local disk in dev, S3/R2 in prod, moto in Docker Compose)
```

The API and worker share one codebase and one `CoreModule` of services; they differ only in entry point. Heavy work (illustrations, voiceovers, storyboards, renders, football sync, battle finalisation) never runs on the request path except quick, bounded text generation for ideas.

## Modules (apps/api/src/modules)

| Module | Responsibility |
|---|---|
| `auth` | Registration, login, refresh rotation with reuse detection, logout/logout-all, password change & reset, global `AuthGuard` (cookie or bearer JWT + CSRF header + role + session revocation), the staff's second step |
| `telegram` | Joining and messages through a bot: a gateway to Telegram (OpenID Connect and Bot API) or a labelled development stand-in, and the outbox that sends within Telegram's limits; the sign-in flow itself is in `auth` |
| `users` | `/me`, onboarding, profile, preferences, follows, search, data export, account deletion (anonymise) |
| `football` | Provider abstraction (API-Football, football-data.org, dev sample), sync into cache tables, fixtures/standings, **context facts with source + retrieval time** for AI grounding |
| `shootouts` | Penalty shootouts between two fans, or a fan and a visitor: sealed picks, whose move it is, what each may see, link previews. The rules and the drawing are in `packages/shared` (`shootout.ts`, `shootout-scene.ts`), used by the API, the game and the renderer; `video/shootout-video.ts` turns a finished one into scenes |
| `predictions` | Prediction leagues: guesses until kick-off, points and tables worked out from results in SQL, invitations by link, reminders and week results (worker, every 5 min), and what a script may say about whoever came last |
| `ai` | Provider-independent interfaces and adapters: text (Claude / dev engine), image (OpenAI / procedural illustrator), speech (Azure / espeak-ng), video clips (none wired); resilience helpers |
| `moderation` | Deterministic rules (EN + AM) + optional model classifier; `assertAllowed` used on every user and AI text surface |
| `studio` | Idea generation (quota, grounding, validation, idempotency), the script writer with its checks and second try (used by the worker and the script check), illustration jobs, meme rendering, saved projects, export |
| `video` | Video projects, scene CRUD, estimates, asset generation, storyboard rewrites, render requests |
| `mashup` | Clip mashups ([CLIPPING.md](CLIPPING.md)): a creator's own footage uploaded in parts, recorded, or added to a YouTube link; moments found by sound and movement and, with an AI that sees, named; plans in three directions or as one of ten comedy formats (and the creators' own); commentators' lines spoken over it; a versioned timeline; a copilot that edits it on request, with an AI or by rules; six languages for the video; clips cut for the renderer. The rules for timelines, the matcher, the formats and the look of every effect are in `packages/shared` (`mashup*.ts`, `commentary.ts`), used by the API and the editor |
| `discovery` | Finding videos: a creator's own moments across their mashups, and links on YouTube, with its search limits kept per plan and for the site. What a search means, the words YouTube is asked with and the moments a description lists are in `packages/shared` (`discovery.ts`) |
| `posting` | A finished video on its way out: its words (by rules or an AI) and thumbnail, what fits each platform, where it was taken and the post it became, YouTube's public counts, and the creator's dashboard. The platforms' rules, the ready-made words and the thumbnail's drawing are in `packages/shared` (`posting*.ts`) |
| `script-check` | How good the AI's scripts are ([SCRIPT_CHECK.md](SCRIPT_CHECK.md)): 60 fixed requests, measurements, a second AI as judge that is itself tested with planted scripts, comparisons between models; Admin → Scripts. Runs are started from the server only |
| `render` | Worker processors: `MediaProcessor` (storyboard, scene assets, illustrations), `RenderProcessor` (FFmpeg), `MaintenanceProcessor` (football sync, scores every two minutes for leagues that are playing, match reminders and full-time messages, battle ticks, stale-job reaper), music synthesis, ASS captions |
| `jobs` | BullMQ queues, job status, cancellation, SSE stream |
| `media` | Storage drivers, signed URLs, hardened uploads: images decoded, re-encoded and stripped of EXIF; banners (pictures shown inside animations) re-encoded to JPEG or PNG at most 1024 px; voice recordings probed, decoded only from whitelisted audio containers with FFmpeg limited to the local file, then trimmed, levelled and re-encoded to WAV (`voice-intake.ts`) |
| `community` | Posts, answers and whose turn it is (one recursive query up and one down for a back-and-forth), comments, reactions, shares, reports (auto-hide), ranked feed, communities |
| `challenges` | Battles with server-enforced phases, entries, votes, prediction settlement, idempotent finalisation, leaderboards |
| `gamification` | Idempotent points with daily caps, denormalised leaderboards, badges |
| `billing` | Plans, credit ledger, quotas, Chapa/Stripe adapters, checkout, webhooks, refunds |
| `notifications` | In-app notifications honouring per-type preferences |
| `admin` | Stats, moderation queue, users, pricing, jobs, payments, audit log |
| `mail` | Transactional email adapter (Resend / dev log) |
| `health` | Liveness, readiness (DB, Redis, queue depth), Prometheus metrics |

## Key decisions

1. **Shared contracts.** Zod schemas and DTO types live in `packages/shared` and are used by both the API (validation pipe) and the web (forms, typed fetch). The meme compositor is also shared, so the browser preview and the server PNG export are produced by the same code.
2. **Same-origin API.** The web app rewrites `/api/*` to the API, so auth cookies are first-party `httpOnly`, `SameSite=Lax`. Mutations additionally require an `X-Requested-With: sceneai` header (CSRF defence). Payment webhooks are exempt and authenticated by signature. The one GET that signs someone in, Telegram's way back, only works with a one-time cookie of the browser that started it (state and PKCE).
3. **Money-like state is transactional.** Credits move only through `CreditsService.apply`, which locks the account row (`SELECT … FOR UPDATE`), is idempotent per key (and refuses cross-account key reuse), never goes negative (also a DB `CHECK`), and appends to an immutable ledger (DB trigger blocks `UPDATE`/`DELETE`).
4. **Idempotent generation.** Every generation/render request carries an `Idempotency-Key`; jobs are unique per `(user, key)`, BullMQ jobs reuse the DB id, and charges use `charge:<jobId>` keys. Failed/cancelled jobs refund automatically (partial refunds for partly-completed batches).
5. **Honest data.** Football facts are only ever stated from provider data with source and retrieval time. AI output must cite fact ids it uses; unknown ids are rejected, and so is a score that comes from neither the facts nor the fan's own words when a text is about a real match. Sample data is flagged end-to-end and refused in production.
6. **Video pipeline is hybrid, and everything moves.** Animated scenes come from a simulation engine in `packages/shared/src/sim.ts` (cartoon players with posed, interpolated limbs and live run/celebrate/despair cycles; a ball on curved flights with spin and a shadow; effects; camera zoom, pan and shake; crowds that cheer or groan). The same code draws the editor's live preview and, on worker threads, every frame of the render, streamed as raw pixels into FFmpeg. Animated scenes also make their own sound: `packages/shared/src/sound.ts` derives cues from the same script (kicks, touches, the net, the whistle, the crowd) and synthesises them, so the preview (Web Audio) and the render (one sound-effects track, mixed with the music under the voice) agree. Off the pitch, the same engine draws fan scenes (a coffee house, a sofa, a pundit desk, a terrace, a minibus, a street party) whose TVs play a pitch moment inside the frame. Redraw turns any scene into the animation its words describe (`animationFromText` in `apps/api/src/modules/video/moments.ts`). Picture scenes are AI stills: in the Matchday look a sticker that pops in and floats over the club colours, in the classic look Ken Burns motion. Then crossfades/slides/wipes, libass captions (Ethiopic-aware), per-scene voiceover time-fitted to the scene, and original procedurally-synthesised music ducked under the voice. Generative video clips are behind an adapter (none wired by default).
7. **Observability.** Structured pino logs with request ids and redaction; OpenTelemetry (HTTP, Express, pg, ioredis) when an OTLP endpoint is configured; Sentry envelope forwarding when a DSN is set; Prometheus-format metrics for HTTP, AI jobs, renders, moderation decisions, payment webhooks, queue depth and queue age, served by the API (`/api/metrics`) and separately by each worker (`:WORKER_METRICS_PORT/metrics`, since job counters live in the worker process); database-derived gauges for 24 h AI spend and football-data freshness; alert rules in `infra/monitoring`; per-job AI cost accounting in `generation_jobs`.
8. **Content Security Policy.** `apps/web/src/proxy.ts` issues a fresh nonce per page request with `'strict-dynamic'` and no inline-script allowance; Next.js stamps the nonce on its scripts, so every page renders per request. Zod runs jitless in the browser so validation never needs `eval`.
9. **Staff powers need a second step, enforced in one place.** `AuthGuard` hands the rest of the app the role `USER` for someone on the team until their browser has given a code from an authenticator app (`sessions.secondStepAt`, 12 hours). Role checks anywhere need no knowledge of it, and a new staff route can't forget it ([SECURITY.md](SECURITY.md)).

## Request lifecycle

`pino-http` (request id) → `helmet` → `cookie-parser` → `AuthGuard` (session, CSRF, roles) → `RateLimitGuard` (Redis fixed window, per user or IP) → controller → `ZodPipe` validation → service → `AllExceptionsFilter` (stable `{ statusCode, code, message, details }`, no stack traces).

## Job lifecycle

`QUEUED` → `RUNNING` → (`SUCCEEDED` | `FAILED` | `CANCELLED`), with `CANCEL_REQUESTED` checked at checkpoints and during FFmpeg progress. Retryable provider errors are retried by BullMQ with exponential backoff; on the final attempt the job fails and refunds. A maintenance reaper fails and refunds jobs orphaned by a crashed worker. Progress updates are written to the DB and published on Redis; `/api/jobs/:id/events` streams them as SSE and the client falls back to polling.
