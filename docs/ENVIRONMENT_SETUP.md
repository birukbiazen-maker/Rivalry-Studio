# Environment setup

## Prerequisites

| Tool | Version | Why |
|---|---|---|
| Node.js | 22.x | API, worker, web |
| pnpm | 10.x | Workspace package manager (`corepack enable`) |
| PostgreSQL | 16 | Primary database |
| Redis | 7 | BullMQ queues, rate limiting, job progress pub/sub |
| FFmpeg | 6+ built with `libass`, `libfreetype`, `libharfbuzz` | Video rendering, captions, music synthesis |
| espeak-ng | 1.51+ | Development voice provider (English + Amharic) |
| Noto fonts | `fonts-noto-core` | Ethiopic fallback for libass (fonts are also bundled in `assets/fonts`) |

On Ubuntu/Debian: `apt-get install ffmpeg espeak-ng fonts-noto-core postgresql-16 redis-server`.

## Configuration

All configuration is environment-based and validated at boot (`apps/api/src/config/env.ts`). Misconfiguration fails fast with a list of problems. Copy `.env.example` to `.env` and set at least:

- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `MEDIA_SIGNING_SECRET` — 32+ random characters each (`openssl rand -hex 32`).
- `DATABASE_URL`, `REDIS_URL`.

### Provider switches

| Variable | Values | Production requirement |
|---|---|---|
| `AI_TEXT_PROVIDER` | `anthropic` \| `dev` | `anthropic` (+ `ANTHROPIC_API_KEY`); `dev` is refused |
| `AI_TEXT_MODEL` | default `claude-opus-5-5` | any Claude model id |
| `AI_IMAGE_PROVIDER` | `openai` \| `dev` | `openai` recommended (+ `OPENAI_API_KEY`) |
| `AI_SPEECH_PROVIDER` | `azure` \| `espeak` | `azure` recommended (+ `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION`) for natural am-ET voices |
| `AI_MODERATION_PROVIDER` | `rules` \| `anthropic` | `anthropic` recommended (layers a model classifier over the rules) |
| `FOOTBALL_PROVIDER` | `api-football` \| `football-data` \| `sample` | real provider + key; `sample` is refused |
| `STORAGE_DRIVER` | `local` \| `s3` | `s3` (+ bucket/credentials); `local` is refused |
| `S3_PUBLIC_ENDPOINT` | URL | set when the API reaches storage on an internal hostname |
| `MAIL_PROVIDER` | `resend` \| `log` | `resend` (+ `RESEND_API_KEY`); `log` is refused |
| `CHAPA_SECRET_KEY` / `CHAPA_WEBHOOK_SECRET` | | enables Birr payments |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` | | enables USD card payments (merchant eligibility applies) |
| `METRICS_TOKEN` | | required in production; protects `/api/metrics` |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | | enables OpenTelemetry traces |
| `SENTRY_DSN` | | enables error forwarding |
| `COOKIE_SECURE` | `true` in production | enforced |
| `RATE_LIMIT_MULTIPLIER` | default `1` | must be `1` in production (tests raise it) |

## Running locally

```bash
pnpm install
pnpm -F @rivalry/shared build
pnpm -F @rivalry/api build
pnpm db:migrate              # prisma migrate deploy
pnpm -F @rivalry/api db:seed # reference data only (leagues, clubs, plans, badges)
pnpm -F @rivalry/api db:seed:demo   # + development demo content
```

Then run `pnpm dev:api`, `pnpm dev:worker` and `pnpm dev:web` in separate terminals. The web app proxies `/api/*` to the API (`API_URL`, default `http://localhost:4000`) so cookies stay first-party.

## Docker

`docker compose up --build` starts Postgres, Redis, MinIO (S3), the API, the worker and the web app. Then:

```bash
docker compose run --rm api npx prisma migrate deploy
```

```bash
docker compose run --rm api node dist/seed/seed.js --demo
```

The Dockerfiles and compose file are written but were **not built** in the development environment (no Docker daemon was available) — verify in CI before relying on them.

## Production checklist (summary)

Run `prisma migrate deploy` as a release step, run at least one `worker` alongside the API, put the web app and API behind one origin (or keep the Next.js `/api` rewrite), configure every provider above, set `COOKIE_SECURE=true`, and point the payment providers’ webhooks at `https://<host>/api/billing/webhooks/{chapa|stripe}`. See RELEASE_READINESS.md for blockers.
