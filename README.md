# SceneAi

**Your football rivalry. Your creativity. Your entertainment.**

SceneAi is an AI-powered football entertainment platform for fans in Ethiopia and the diaspora. Fans pick their club and their rivals, then create memes, banter and short videos in **Amharic or English**, publish them to a ranked social feed, and battle rival fans in derby competitions for points and badges (never money).

| | |
|---|---|
| **SceneAi Studio** | AI ideas for memes, captions, jokes, comparisons, posters and social posts; meme editor with server-identical export |
| **Video Studio** | Idea → AI script & storyboard → scene editor → animated scenes starring your own cartoon fan, talking characters, fan chants & voiceover → FFmpeg render (15–60 s, 9:16 / 1:1 / 16:9) |
| **Community** | Ranked feed, comments, reactions, follows, club communities, reporting & moderation |
| **Derby battles** | Score predictions and community-voted content battles with server-enforced windows, one vote per fan, points, badges, leaderboards |
| **Ready for other platforms** | For every finished video: the title, description, hashtags, thumbnail and file the way YouTube Shorts, TikTok and Instagram Reels take them; where each went; and a dashboard of what you made, used and which jokes went down well |
| **Clip mashup** | Your own football videos, recordings and reactions, cut into moments and put together as one joke: ten comedy formats and your own, commentators who roast it, replays and marks, a timeline to change anything, and a copilot that changes it when asked. Finds moments in the videos you added before, and links on YouTube. In English, Amharic, Afaan Oromo, Arabic, French or Spanish |
| **Penalty shootout** | Five kicks each against a friend, by a link that works without an account; it ends as an animated video |
| **Monetization** | Plans, immutable credit ledger, Chapa (ETB) and Stripe (USD) adapters, admin pricing |

## Monorepo

```
apps/api        NestJS modular monolith (REST + SSE), Prisma/PostgreSQL, BullMQ media worker
apps/web        Next.js 16 App Router, Tailwind v4, Radix primitives, TanStack Query
packages/shared Zod contracts & DTOs, meme compositor, crest generator, pricing, timeline maths
assets/fonts    OFL fonts (Archivo, Anton, Archivo Black, Noto Sans Ethiopic) and DejaVu Sans, used by web, meme and video renderers
docs/           Architecture, PRD, schema, API, AI, design system, setup, testing, monitoring, localization, progress, release readiness
infra/docker    Container images; docker-compose.yml at the root
infra/production  The stack behind ./sceneai: HTTPS front door, nightly backups, rehearsal
```

## Quick start with Docker (one command)

```bash
docker compose up -d --build
```

Builds and starts the database, Redis, storage, API, worker and web app, migrates and seeds the demo content. Open http://localhost:3000 and sign in as `admin@sceneai.local` / `SceneAi-demo-2026`. If another project already uses a port, set `SCENEAI_DB_PORT`, `SCENEAI_S3_PORT` and the like in `.env` (see [docs/ENVIRONMENT_SETUP.md](docs/ENVIRONMENT_SETUP.md#docker)).

## Going online

`./sceneai` puts SceneAi on your own server with your own domain: it asks for the keys, gets the HTTPS certificate, runs the database migrations, tests every key, backs up every night and updates to new versions. Step by step, for people who don't run servers: [docs/GOING_ONLINE.md](docs/GOING_ONLINE.md).

```bash
./sceneai setup
```

## Quick start without Docker (local, no external credentials)

Requires Node 22, pnpm 10, PostgreSQL 16, Redis 7, FFmpeg (with libass) and espeak-ng. Full instructions: [docs/ENVIRONMENT_SETUP.md](docs/ENVIRONMENT_SETUP.md).

```bash
pnpm install
```

```bash
cp .env.example .env   # then set the three secrets (see the file)
```

```bash
pnpm -F @sceneai/shared build && pnpm -F @sceneai/api build && pnpm db:migrate
```

```bash
pnpm -F @sceneai/api db:seed:demo
```

Run each in its own terminal:

```bash
pnpm dev:api
```

```bash
pnpm dev:worker
```

```bash
pnpm dev:web
```

Open http://localhost:3000 and sign in as `admin@sceneai.local` / `SceneAi-demo-2026` (development seed only), or create an account. **Admin** asks you to set up a code from an authenticator app first, as on a live site.

Without credentials the app runs on clearly labelled **development providers**: an offline bilingual comedy engine, a procedural illustrator, espeak-ng voices and sample football data. They are refused when `NODE_ENV=production`. Connecting real providers is a configuration change — see [docs/AI_ORCHESTRATION.md](docs/AI_ORCHESTRATION.md).

## Status

See [docs/PROGRESS.md](docs/PROGRESS.md) for what is fully implemented, what is mocked or pending credentials, and test results, and [docs/RELEASE_READINESS.md](docs/RELEASE_READINESS.md) for the prioritised release report.

## Documents

[Architecture](docs/ARCHITECTURE.md) · [PRD](docs/PRD.md) · [Implementation plan](docs/IMPLEMENTATION_PLAN.md) · [Database schema](docs/DATABASE_SCHEMA.md) · [API](docs/API_SPECIFICATION.md) · [AI orchestration](docs/AI_ORCHESTRATION.md) · [Design system](docs/DESIGN_SYSTEM.md) · [Environment setup](docs/ENVIRONMENT_SETUP.md) · [Testing](docs/TESTING.md) · [Script check](docs/SCRIPT_CHECK.md) · [Security](docs/SECURITY.md) · [Monitoring](docs/MONITORING.md) · [Scaling](docs/SCALING.md) · [Localization](docs/LOCALIZATION.md) · [Progress](docs/PROGRESS.md) · [Release readiness](docs/RELEASE_READINESS.md)

> SceneAi is an independent fan platform, not affiliated with the Premier League, the Ethiopian Football Federation or any club. Crests are generated artwork; AI jokes are fiction, not statements of fact.
