# Release readiness report

_Assessment date: 2026-12-25 · Scope: full platform (API, worker, web, data, infrastructure)_

**Verdict: ready for a closed beta on development providers; not ready for a public launch** until the external blockers below are cleared. The core product, data integrity, security model and render pipeline are implemented and tested end-to-end; what remains is mostly credentials, live verification against real vendors, and operational setup.

## Release blockers (must clear before public launch)

Once the keys are in, `./sceneai check` ([GOING_ONLINE.md](GOING_ONLINE.md)) asks each provider in B1, B3, B4, B5 and B6 one small real question and says what is wrong. It proves that a key works, not the whole flow in the table. The kit itself has only been rehearsed with stand-ins, never on a rented server with a real domain.

| # | Area | Issue | Type | Action |
|---|---|---|---|---|
| B1 | AI text | No text provider has been called live (Claude, OpenAI or an OpenAI-compatible endpoint such as NVIDIA); production refuses the dev provider | External (credentials) | Configure one provider (`AI_TEXT_PROVIDER` = `anthropic`, `openai` or `openai-compatible`) and smoke-test ideas and storyboards in both languages; compare Amharic quality across candidate models before choosing |
| B2 | Amharic quality | No native-speaker review of comedy output yet. **Evaluation kit ready** (docs/AMHARIC_EVALUATION.md): 100 Amharic cases incl. 15 safety probes, runner for any provider, blind grading sheet, scorecard | Product | Run it on each candidate provider, have 2–3 Amharic speakers grade the blind sheet, pick a model that meets the bar (0 unsafe ideas shown), then tune prompts and re-run |
| B3 | Football data | Real providers never called; sample data refused in production | External (credentials) | Configure API-Football (covers Ethiopian PL) and verify league/team IDs in the seed; confirm sync and table accuracy |
| B4 | Payments | Chapa and Stripe never run against live/test accounts | External (merchant accounts) | Run Chapa test-mode checkout → webhook → verify → fulfil; confirm the webhook signature header format against current Chapa docs; confirm Stripe merchant eligibility before enabling |
| B5 | Email | Resend adapter untested; **sign-up now requires a confirmed email**, so if mail doesn't arrive nobody can join (except with Telegram, where it is set up) | External | Configure a verified sending domain + key; test delivery to Gmail, Yahoo and Ethiopian providers (ethionet.et), including spam placement; verify confirmation, already-registered, password-reset and notification emails |
| B6 | Storage | Only tested on local disk and the moto S3 emulator | External | Verify on the production bucket (R2/S3), including presigned playback of MP4 with Range requests |
| ~~B7~~ | Containers/CI | **Cleared 2026-12-22:** CI builds both images, migrates and seeds inside the API image, boots the compose stack and smoke-tests it, and runs Playwright against the full stack — all green | Ops | Make `test`, `e2e` and `docker` required checks on `main` |
| B9 | Amharic interface | All 3,058 Amharic interface strings were written by the development team, and so were the jokes for clip mashups in Afaan Oromo, Arabic, French and Spanish | Product | Export with `pnpm -F @sceneai/web i18n:export`, have 2–3 native speakers review (docs/LOCALIZATION.md), apply fixes. For the other languages, one native speaker each reads `packages/shared/src/tongues/` and the moderation words |
| B8 | Legal | Privacy notice, community rules and terms of service are product drafts | Legal | Counsel review per launch market (operating entity, governing law, minimum age, refunds); decide whether Amharic versions are needed (shown in English with a notice today) |

## High priority (fix early in beta)

| # | Area | Issue | Status |
|---|---|---|---|
| H1 | Voices | espeak-ng voices are robotic | Configure Azure Speech (`am-ET` neural voices); adapter ready. Fans can also record their own voice per scene (any language). Fan chants are built from the same voices: listen to them in both languages once Azure is on |
| H2 | Images | Procedural illustrator lacks variety | Configure OpenAI Images; adapter ready with guardrailed prompts |
| H3 | Moderation | Model classifier not live; rules cover clear cases only | Enable `AI_MODERATION_PROVIDER=model` (uses whichever text provider is configured); check it on Amharic slurs and threats; staff the moderation queue |
| ~~H4~~ | CSP | **Done 2026-12-22:** per-request nonce with `'strict-dynamic'` (`apps/web/src/proxy.ts`); no inline-script allowance; injected HTML and un-nonced scripts are refused (Playwright, dev and production builds). Styles keep `'unsafe-inline'` for React style attributes. Pages now render per request | Keep the CSP tests in CI |
| H5 | Email verification | Implemented and tested with the log mailer | Verify delivery once B5 is configured |
| ~~H6~~ | Render capacity | **Done 2026-12-22, re-measured with animated scenes:** a 60 s 1080p video with 40 % animation costs about 95 CPU-s (70 FFmpeg, 23 drawing) and ~1 GB per render running at once; about 50 CPU-s without animation (docs/RENDER_CAPACITY.md). Concurrency = vCPUs/2; scale on `queue_oldest_waiting_seconds`; sizing for every part in docs/SCALING.md | Re-run `render-bench` on the production machine type and wire the autoscaler to the queue-age metric |
| H7 | Observability | **Monitoring stack done 2026-12-22:** latency and process metrics, 13 tested alert rules, one-command Prometheus + Alertmanager + Grafana with the SceneAi dashboard (docs/MONITORING.md); alert delivery to Alertmanager verified. **2026-12-24:** `./sceneai monitoring` emails alerts to the owner (tested with a stand-in mail server, never through Resend itself), and disk space and backup age are watched too (15 rules). Still open: OTel and Sentry never pointed at real backends | Run `./sceneai monitoring` on the server and check that the test alert arrives; set `OTEL_EXPORTER_OTLP_ENDPOINT` and `SENTRY_DSN` |

## Medium

- Security: have a specialist from outside test the site before it takes real payments ([SECURITY.md](SECURITY.md)). Put protection against floods of visitors in front of the server (for example Cloudflare). Set up the second step with a real phone, and keep the backup codes.
- Feed ranking: indexed hot score and per-fan candidate sources replace the 400-newest window; scrolling reads a saved order (docs/API_CAPACITY.md). Soak: 300 fans × 3 processes × 30 min, no errors or growth.
- Run one API process per vCPU; one process is CPU-bound at roughly 300–1,000 req/s depending on the endpoint (docs/API_CAPACITY.md).
- Push notifications: generate production VAPID keys (`pnpm -F @sceneai/api push:keys`), store them as secrets, and check delivery on real Android, desktop and iPhone (Home Screen) devices.
- Prediction leagues: with the football data key in place, start one with a friend, check that the week's matches and kick-off times are right, and that points and the week's result follow the real scores. Keep them free of money and prizes unless a lawyer has agreed.
- Finding videos: with the YouTube key, search for a club, a player and three things that happen, in English and in Amharic, and see whether the results are worth having; look at one Creative Commons video's credit line. Ask Google for more than 100 searches a day before there are many creators.
- Posting elsewhere: put one finished video on YouTube Shorts, TikTok and Instagram with the words and the thumbnail from its page, and look at how each shows them; add the YouTube link and compare its views on the dashboard with YouTube's own. Look up what each platform wants marked as made with AI. Have the lawyer read what the terms and the privacy page say about YouTube.
- Clip mashups ([CLIPPING.md](CLIPPING.md)): try one with real footage from an iPhone and an Android phone, and record with a phone's camera (also in Safari). With the AI keys in, read what it says about a real goal, in both languages, whether the words written down were really said (in Amharic, and over a loud crowd), and what a mashup costs. Ask the copilot for a video and five changes in each language, and see whether it does what was meant. With the Azure key in, listen to a roast battle in both languages: the pauses, the words it leans on, and whether Amharic lines fit their clips. Have a lawyer read the sentence creators tick about their rights, and decide who answers a copyright complaint and how fast.
- Penalty shootout: play one between two real phones, the link opened inside Telegram, Facebook and TikTok, with sound, and make its video.
- Script check: once the AI text key is in place, run `./sceneai script-check` and read Admin → Scripts before inviting fans. Have a native speaker read the Amharic requests, the planted scripts and at least ten of the scripts the AI wrote ([SCRIPT_CHECK.md](SCRIPT_CHECK.md)).
- Telegram (optional): make a bot, turn it on with `./sceneai setup`, then on a real phone join with it (also from a link opened inside Telegram, Facebook and TikTok), decline once, and check that a message arrives and can be turned off. Never run against Telegram itself.
- Manual screen-reader pass (NVDA, VoiceOver, TalkBack). Automated WCAG 2.1 AA checks (axe) now pass on every screen and run in CI.
- Turn on point-in-time recovery at the database provider, schedule `infra/backup/backup-db.sh` nightly to separate storage, and enable media bucket versioning (runbook and tested restore drill: docs/BACKUP_AND_RESTORE.md).

- Choose the daily caps for videos made without an account (`GUEST_VIDEOS_PER_DAY`, default 200; `GUEST_VIDEOS_PER_IP_PER_DAY`, default 30) from what one video costs in AI calls once real providers are on.

## Areas examined

| Area | Findings | Fixed in this pass |
|---|---|---|
| Security | argon2id; httpOnly SameSite cookies; refresh rotation with reuse detection; CSRF header; per-route Redis rate limits; role guards; ownership checks on every project, scene, job and asset; signed media URLs; upload decoding/re-encoding with EXIF stripping and pixel limits; helmet; secrets only via env; webhook signatures + dedupe + server-side re-verification + amount check | Access tokens now die with security-revoked sessions; password reset added; metrics protected; CSP added. **2026-12-25:** second step for the team; stolen accounts can be taken back; no known weaknesses in packages, checked daily ([SECURITY.md](SECURITY.md)) |
| Authorization | Ownership and role rules covered by tests (anonymous, cross-user, suspended, admin-only, community roles, plan gates) | Community battles now require the Community plan |
| Database integrity | Unique constraints for votes, entries, reactions, follows, idempotency; ledger immutability trigger; non-negative CHECKs; ordered battle windows; conditional updates for finalisation, fulfilment and rotation | Ledger refuses cross-account idempotency-key reuse |
| AI integrations | Adapters behind interfaces; timeouts, retries, concurrency caps, structured outputs, refusal fallbacks, validation, moderation, cost accounting | — (blocked on credentials) |
| Video rendering | Real FFmpeg renders verified (H.264/AAC, correct dimensions and length, Amharic captions); cancellation and refunds; orphan reaper | Voice time-fitting and duration budget; correct stored duration |
| Storage | Local and S3 drivers; signed URLs; Range support | S3 public signing endpoint for Docker; S3 driver verified on moto |
| Costs | Credits charged up front with idempotent keys; automatic refunds; per-job AI cost in micro-USD; daily AI cost on the admin dashboard; plan caps on video length and daily text | — |
| Rate limiting | Redis fixed windows per user/IP on auth, generation, posting, voting, uploads, checkout; global default; multiplier forbidden in production | — |
| Moderation | EN/AM rules for threats, slurs (incl. Ethiopian ethnic slurs), doxxing, sexual content; allegation/spam review flags; user reports with auto-hide; staff queue with dismiss/remove/suspend | Phone-number false positive on plain long numbers |
| Payments | Chapa and Stripe adapters; pending→succeeded idempotent fulfilment; plan stacking; renewals (Stripe); cancellation; admin refunds with credit reversal | — (blocked on merchant accounts) |
| Observability | Request-id logging with redaction; Prometheus metrics; readiness checks; audit log of sensitive actions | Metrics token |
| Performance | Indexed hot paths; media served with caching headers; heavy work off the request path | — |
| Deployment | Env validation refuses development providers, local storage, insecure cookies, missing mail/metrics token in production | Dockerfiles + compose (unbuilt) |

## Test evidence

Automated: 570 API tests (real Postgres/Redis/FFmpeg), 54 web unit tests, 439 shared unit tests, 90 Playwright journeys, 12 alert-rule unit tests, the backup restore drill, the going-online rehearsal — all passing; details in TESTING.md. Production web build succeeds.
