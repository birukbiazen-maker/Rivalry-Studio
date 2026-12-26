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

- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `MEDIA_SIGNING_SECRET` — 32+ random characters each (`openssl rand -hex 32`), all different; production refuses the example values. Staff second steps are encrypted with a key made from `JWT_REFRESH_SECRET`: keep it when you move.
- `DATABASE_URL`, `REDIS_URL`.

### Provider switches

| Variable | Values | Production requirement |
|---|---|---|
| `AI_TEXT_PROVIDER` | `anthropic` \| `openai` \| `openai-compatible` \| `dev` | any real provider; `dev` is refused |
| `AI_TEXT_MODEL` | blank = `claude-opus-5-5` for anthropic | required for `openai` / `openai-compatible` (the id your endpoint serves) |
| `AI_TEXT_BASE_URL`, `AI_TEXT_API_KEY` | URL ending in `/v1`; key | required for `openai-compatible` (key optional for keyless self-hosted servers). `openai` uses `OPENAI_API_KEY` |
| `AI_TEXT_JSON_MODE` | `json_schema` \| `json_object` \| `prompt` | match what the endpoint supports; replies are always validated |
| `AI_TEXT_PRICE_INPUT_PER_MTOK`, `AI_TEXT_PRICE_OUTPUT_PER_MTOK` | USD per million tokens | set for `openai` / `openai-compatible` so AI spend is tracked |
| `AI_IMAGE_PROVIDER` | `openai` \| `openai-compatible` \| `dev` | `openai` (+ `OPENAI_API_KEY`; OpenAI requires organisation verification first), or `openai-compatible` for any service with OpenAI's Images API (+ `AI_IMAGE_BASE_URL`, `AI_IMAGE_MODEL`, usually `AI_IMAGE_API_KEY`). Optional: `AI_IMAGE_PRICE_PER_IMAGE` (USD) for spend tracking, `AI_IMAGE_RESPONSE_FORMAT` (e.g. `b64_json`) if the service needs it. `dev` (allowed in production) picks from a small set of simple built-in drawings by words in the description, so Redraw changes little |
| `AI_VIDEO_PROVIDER` | `openai` \| `none` \| `dev` | `openai` (+ `OPENAI_API_KEY`) to offer AI video clips per scene (credits per second, `scene_clip_second` in Admin), or `none` to hide them; `dev` (a labelled test pattern) is refused. Optional: `AI_VIDEO_MODEL` (`sora-2`, `sora-2-pro`), `AI_VIDEO_PRICE_PER_SECOND` (USD, for spend tracking; 0.10 when blank), `AI_VIDEO_PORTRAIT_SIZE` (`720x1280`; `1024x1792` with sora-2-pro), `AI_VIDEO_START_FROM_PICTURE=false` if the service declines cartoon faces as a first frame |
| `AI_VISION` | `auto` \| `on` \| `off` | optional. Whether the text provider also looks at pictures from creators' videos in clip mashups, to say what happens in each moment (credits per video, `video_analysis` in Admin). `auto`: yes with `anthropic` and `openai`; `on` for an `openai-compatible` model that sees pictures |
| `AI_TRANSCRIBE_PROVIDER` | `none` \| `openai` \| `openai-compatible` | optional. Writes down what is said in those videos: `openai` (+ `OPENAI_API_KEY`), or `openai-compatible` with `AI_TRANSCRIBE_BASE_URL` (ending in `/v1`) and `AI_TRANSCRIBE_API_KEY`. `AI_TRANSCRIBE_MODEL` blank uses `gpt-transcribe` with `openai` and `whisper-1` with `openai-compatible`; a model that gives no times is sent each moment's sound on its own. `AI_TRANSCRIBE_PRICE_PER_MINUTE` for spend tracking |
| `YOUTUBE_API_KEY` | blank or a YouTube Data API v3 key | optional. Adds a link's length and says at once when a video is private, age-restricted or live. Titles and pictures come without it. Also shows the views, likes and comments of finished videos creators linked, and results on "Find videos". Videos are never downloaded |
| `YOUTUBE_SEARCHES_PER_DAY` | `100` | how many searches YouTube allows the key in a day, for the whole site (100 unless Google gave it more: Google Cloud console → YouTube Data API v3 → Quotas) |
| `AI_VOICE_PROVIDER` | `azure` \| `none` \| `dev` | `azure` to let creators save their own voice (Settings → My voice), with `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION`: the resource must be paid (S0), in a personal voice region (`westeurope`, `eastus`, `westus2`, `southeastasia`, `eastasia`) and approved by Microsoft first ([aka.ms/customneural](https://aka.ms/customneural)). `none` hides it; `dev` is refused. `AI_VOICE_COMPANY` is named in the consent sentence creators read aloud and must be the resource's owner. Optional: `AI_VOICE_MODEL`, `AI_VOICE_PRICE_PER_MCHAR` (USD, for spend tracking). **Before switching away from `azure`, let the worker finish deleting removed voices** (it logs any it can no longer reach) |
| `AI_SPEECH_PROVIDER` | `azure` \| `espeak` | `azure` recommended (+ `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION`) for natural am-ET voices |
| `AI_MODERATION_PROVIDER` | `rules` \| `model` | `model` recommended (layers a classifier over the rules, using the text provider; `anthropic` is accepted as a legacy alias) |
| `FOOTBALL_PROVIDER` | `api-football` \| `football-data` \| `sample` | real provider + key; `sample` is refused |
| `STORAGE_DRIVER` | `local` \| `s3` | `s3` (+ bucket/credentials); `local` is refused |
| `S3_PUBLIC_ENDPOINT` | URL | set when the API reaches storage on an internal hostname |
| `MAIL_PROVIDER` | `resend` \| `log` | `resend` (+ `RESEND_API_KEY`); `log` is refused |
| `CHAPA_SECRET_KEY` / `CHAPA_WEBHOOK_SECRET` | | enables Birr payments |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` | | enables USD card payments (merchant eligibility applies) |
| `METRICS_TOKEN` | | required in production; protects `/api/metrics` and the worker's `/metrics` |
| `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`, `WEB_PUSH_SUBJECT` | key pair from `pnpm -F @sceneai/api push:keys`; `mailto:` or `https:` contact | optional; push is off unless both keys are set. Keep the private key secret and stable (changing it invalidates every device's subscription) |
| `TELEGRAM_PROVIDER` | `none` \| `dev` \| `telegram` | `telegram` (+ `TELEGRAM_CLIENT_ID`, `TELEGRAM_CLIENT_SECRET`, `TELEGRAM_BOT_TOKEN` from @BotFather) for "Continue with Telegram" and messages there; `dev` is refused |
| `WORKER_METRICS_PORT` | default `9464`; `0` disables | the worker's metrics port; scrape it alongside the API (`infra/monitoring/prometheus.yml`) |
| `DATABASE_POOL_MAX` | default `20` | database connections each API or worker process may open; keep processes × this below PostgreSQL's limit (100 by default) or use PgBouncer (docs/SCALING.md) |
| `RENDER_CONCURRENCY` | default `2` | videos each worker renders at once; half its CPUs (docs/SCALING.md) |
| `MEDIA_CONCURRENCY` | default `4` | script, picture and voice jobs each worker runs at once; they mostly wait on the AI services, so raise it for bursts if their rate limits allow |
| `GUEST_VIDEOS_PER_DAY` | default `200` | videos people may start without an account each day, all together; this caps what trying costs you in AI calls. `0` turns it off: people sign up first |
| `GUEST_VIDEOS_PER_IP_PER_DAY` | default `30` | the same from one network address; mobile networks share one between many people, so don't set it very low |
| `WORKER_QUEUES` | default `media,render,maintenance` | the queues a worker takes; run render-only and media-only workers to scale video rendering and AI work separately (docs/SCALING.md) |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | | enables OpenTelemetry traces |
| `SENTRY_DSN` | | enables error forwarding |
| `COOKIE_SECURE` | `true` in production | enforced |
| `RATE_LIMIT_MULTIPLIER` | default `1` | must be `1` in production (tests raise it) |

## Running locally

```bash
pnpm install
pnpm -F @sceneai/shared build
pnpm -F @sceneai/api build
pnpm db:migrate              # prisma migrate deploy
pnpm -F @sceneai/api db:seed # reference data only (leagues, clubs, plans, badges)
pnpm -F @sceneai/api db:seed:demo   # + development demo content
```

Then run `pnpm dev:api`, `pnpm dev:worker` and `pnpm dev:web` in separate terminals. New accounts must confirm their email before signing in; with `MAIL_PROVIDER=log` the confirmation link is printed in the API's output (look for `DEV MAIL`). The seeded demo accounts are already confirmed. The web app proxies `/api/*` to the API (`API_URL`, default `http://localhost:4000`) so cookies stay first-party.

## Testing live providers locally

None of the live adapters have been exercised against the real vendors yet (see PROGRESS.md). To test one, set its variables in the root `.env`, then restart **both** `pnpm dev:api` and `pnpm dev:worker` (the worker runs AI, voice and render jobs). The API refuses to start if an enabled provider is missing a required key, and names the variable.

Turn on one provider at a time so a failure points at one adapter. API logs are JSON; failed vendor calls are logged with the vendor's status code.

| Provider | Set in `.env` | How to check it works |
|---|---|---|
| Claude (text) | `AI_TEXT_PROVIDER=anthropic`, `ANTHROPIC_API_KEY` | Studio → generate ideas in Amharic and English. Results should differ from the fixed dev templates, and the job should not fail with a schema error. |
| OpenAI (text) | `AI_TEXT_PROVIDER=openai`, `OPENAI_API_KEY`, `AI_TEXT_MODEL`, prices | As for Claude. If the model rejects `json_schema`, try `AI_TEXT_JSON_MODE=json_object`. |
| NVIDIA / OpenAI-compatible (text) | `AI_TEXT_PROVIDER=openai-compatible`, `AI_TEXT_BASE_URL=https://integrate.api.nvidia.com/v1`, `AI_TEXT_API_KEY=nvapi-…`, `AI_TEXT_MODEL=<catalog id>`, `AI_TEXT_JSON_MODE` | As for Claude, in **both languages** — check the Amharic is in Ethiopic script and reads naturally (many open models are weak in Amharic). Look for `structured output invalid` warnings in the API log: occasional repairs are fine, frequent ones mean the model or JSON mode is a poor fit. |
| Web Push | `WEB_PUSH_*` (generate locally; no vendor account) | Settings → Notifications → "Push notifications on this device", allow notifications, then have another account follow you: a notification should appear within ~10 s (the worker's push cycle). Try Chrome on Android and desktop; on iPhone, add the site to the Home Screen first (iOS 16.4+). Push needs HTTPS in production (localhost is exempt) |
| Telegram | `TELEGRAM_PROVIDER=dev` (a stand-in, no account) | "Continue with Telegram" on the sign-up page opens a page that plays Telegram's part; what the bot "sent" is at `/api/dev-telegram/messages/<number>`. Real Telegram only signs people in on a public https address, so it can't be tried on localhost: use a server and `./sceneai check telegram` (GOING_ONLINE.md) |
| Model moderation | `AI_MODERATION_PROVIDER=model` (uses the text provider) | Publish posts and comments. There should be no `moderation classifier unavailable` warning in the API log (that warning means it fell back to rules only). |
| OpenAI (images) | `AI_IMAGE_PROVIDER=openai`, `OPENAI_API_KEY` | Meme editor → generate a background; Video → render. Images should be photographic rather than the procedural SVG style. |
| OpenAI (video clips) | `AI_VIDEO_PROVIDER=openai`, `OPENAI_API_KEY` | Video editor → a scene → AI video clip → confirm. The clip takes a minute or two; the scene then plays it in the preview and the render (badged AI VIDEO). If it fails, the job says why, the credits come back, and the worker log has the service's own message. Not tried against the live service in development. |
| Another image service | `AI_IMAGE_PROVIDER=openai-compatible`, `AI_IMAGE_BASE_URL`, `AI_IMAGE_API_KEY`, `AI_IMAGE_MODEL` | Video editor → Draw or Redraw a scene; the worker log shows the service's own error message if it refuses (`docker compose logs worker`). Pictures may come back inline or as a link. |
| Clip mashups | `AI_VISION`, `AI_TRANSCRIBE_PROVIDER=openai`, `YOUTUBE_API_KEY` (each optional) | Create → Clip mashup → add a real video with a goal and someone talking. Its moments should say what happens instead of "Not labelled", with "Watched by AI" and "Speech written down" on the video; then make a cut and read the captions. With the YouTube key: Find videos → search for a club → results should show; add one, and it should wait for its file. |
| Azure personal voice | `AI_VOICE_PROVIDER=azure`, `AI_VOICE_COMPANY`, `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` | Settings → My voice → record in English, then Hear it in both languages. Then try an Amharic recording: if it is refused, creators must record in English. Have a native speaker judge the Amharic. Delete the voice and check it is gone from the Azure resource. Not tried against the live service in development. |
| Azure Speech | `AI_SPEECH_PROVIDER=azure`, `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` | Render a video with voice-over in Amharic (am-ET) and English, and a clip mashup with a commentator in Arabic, French and Spanish; listen to the result. |
| API-Football | `FOOTBALL_PROVIDER=api-football`, `API_FOOTBALL_KEY`, `FOOTBALL_SEASON` | Sign in as an admin and `POST /api/football/sync` (or use Admin). Check fixtures and tables on Home, and that the source label reads "API-Football". **Verify the league IDs** in `apps/api/src/seed/reference.ts` (Ethiopian Premier League is set to `363`, Premier League to `39`) and the season value against your API-Football dashboard; Ethiopian club names must match the seeded clubs for fixtures to attach. |
| football-data.org | `FOOTBALL_PROVIDER=football-data`, `FOOTBALL_DATA_KEY` | As above; Premier League only. |
| Chapa (test mode) | `CHAPA_SECRET_KEY` (test key), `CHAPA_WEBHOOK_SECRET` | Billing → buy a credit pack with Chapa's test card/wallet. Chapa returns you to `/billing?checkout=…`, which verifies the payment server-side and credits the account. Check the ledger and Admin → Payments. |
| Stripe (test mode) | `STRIPE_SECRET_KEY` (`sk_test_…`), `STRIPE_WEBHOOK_SECRET` | Billing → pay with card `4242 4242 4242 4242`. For webhooks run `stripe listen --forward-to localhost:4000/api/billing/webhooks/stripe` and use the `whsec_…` it prints. |
| Resend (mail) | `MAIL_PROVIDER=resend`, `RESEND_API_KEY`, `MAIL_FROM` | Forgot password → the reset email should arrive and its link should work. |

**Webhooks** need a public HTTPS URL. Locally, checkout verification on return is enough to test payments; to test webhook delivery, expose the API with a tunnel and point the provider at `https://<tunnel-host>/api/billing/webhooks/{chapa|stripe}`. Set `APP_URL` to the tunnel origin while doing so, because it builds the callback URL.

When an adapter passes, record it in PROGRESS.md (what was tested, with which account mode and date) and re-run `pnpm -F @sceneai/api test` to confirm nothing regressed.

## Monitoring

`infra/monitoring/prometheus.yml` scrapes the API (`/api/metrics`) and every worker (`:9464/metrics`) with the `METRICS_TOKEN` bearer token; `alerts.yml` holds 11 alert rules (targets down, API 5xx rate, render and generation failure rates, render/media queue age, payment webhook errors and bad signatures, daily AI spend, stale football data, failing notification emails). Their unit tests run in CI:

```bash
promtool test rules infra/monitoring/alerts.test.yml
```

Set the AI budget in `AiDailySpendHigh`, route `severity: page` and `severity: ticket` in Alertmanager, and size every part (API, web, workers, database connections) with docs/SCALING.md.

## Docker

One command builds and starts everything — Postgres, Redis, a local S3 emulator, the API, the worker and the web app:

```bash
docker compose up -d --build
```

A one-off `setup` step applies the database migrations and adds the reference data and the demo content before the API and worker start; it runs on every start and skips the demo content once it's there (`SEED_DEMO=false` in `.env` for reference data only). Then open http://localhost:3000 and sign in as `admin@sceneai.local` / `SceneAi-demo-2026`. New accounts' confirmation links are in `docker compose logs api` (look for `DEV MAIL`).

**Ports already in use** (another project's Postgres, Redis or MinIO): set the ports on your computer in `.env` — `SCENEAI_WEB_PORT`, `SCENEAI_API_PORT`, `SCENEAI_DB_PORT`, `SCENEAI_REDIS_PORT`, `SCENEAI_S3_PORT`, `SCENEAI_WORKER_METRICS_PORT` (defaults 3000, 4000, 5432, 6379, 9000, 9464). Only the published ports change; the services still reach each other inside Docker.

```bash
docker compose ps        # setup shows "Exited (0)" when it finished
docker compose logs -f api worker
docker compose down      # stop (add -v to also delete the database)
```

### Moving a local stack from the old name

Before 2026-12-23 the Compose project, database and settings were named `rivalry`. The renamed stack starts with a new, empty database; your old one is kept. In your `.env`, rename any `RIVALRY_…_PORT` setting to `SCENEAI_…_PORT`, and update `DATABASE_URL` and `MAIL_FROM` if you set them. Then, to start fresh, stop the old stack so its ports are free and start the new one:

```bash
docker compose -p rivalry down
docker compose up -d --build
```

To bring your accounts and projects along, copy the database first, while the old stack is still running:

```bash
docker compose -p rivalry exec -T postgres pg_dump -U rivalry --format=custom --no-owner --no-privileges rivalry > move.dump
docker compose -p rivalry down
docker compose up -d --wait postgres
docker compose exec -T postgres pg_restore -U sceneai --no-owner --no-privileges --exit-on-error --single-transaction -d sceneai < move.dump
docker compose up -d --build
```

Demo accounts brought along this way are switched to the current sign-in (`admin@sceneai.local` / `SceneAi-demo-2026`). Media made in the old stack doesn't come along (the local storage is in memory), and videos already rendered keep the name they were made with. The old database stays in the `rivalry_pgdata` volume until you remove it.

The S3 emulator is in memory: media is lost when its container is recreated. Point the `S3_*` settings at a real bucket to keep it. Rebuild after pulling changes with the same `docker compose up -d --build`. CI runs exactly this command on moved ports on every push, checks the demo data is there and that a second start is safe.

## Production

For one server, use `./sceneai` ([GOING_ONLINE.md](GOING_ONLINE.md)): it does everything below and `./sceneai check` tests each provider. For another platform (managed containers, several servers):

- Run `prisma migrate deploy`, then `node dist/seed/seed.js` (clubs, plans and prices, no demo accounts), as a release step.
- Run at least one `worker` alongside the API.
- Put a proxy in front that serves the web app and the API from one origin, `/api/*` preferably straight to the API (it saves the web app the work). The proxy must set `X-Forwarded-For` itself: the API takes the last address in it as the visitor's, and its limits on sign-ins and free videos depend on it. Never open the web app directly to the internet: visitors could then claim any address.
- Configure every provider above, `COOKIE_SECURE=true`, and `METRICS_TOKEN`; don't let `/api/metrics` be reached from outside.
- Point the payment providers' webhooks at `https://<host>/api/billing/webhooks/{chapa|stripe}`.
- Test the keys with `node dist/scripts/check-services.js --mail-to you@example.com`, and make the first admin with `node dist/scripts/make-admin.js you@example.com`.

See RELEASE_READINESS.md for blockers.
