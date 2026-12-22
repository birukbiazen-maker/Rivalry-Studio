# Testing

## Suites

| Suite | Command | What it covers | Last result |
|---|---|---|---|
| Shared unit | `pnpm -F @rivalry/shared test` | Ethiopic detection & wrapping, meme compositor escaping for all templates, spec validation, timeline/duration fitting, credit estimates, auth schema | **7 / 7 passed** |
| API integration | `pnpm -F @rivalry/api test` | Real PostgreSQL + Redis + FFmpeg + espeak-ng. Auth (cookies, CSRF, rotation & reuse detection, logout), authorization (anonymous, roles, ownership, suspension), onboarding & moderation, credit ledger (idempotency, cross-account key guard, no negatives under concurrency, refunds, DB-level immutability, monthly grant), daily quota under concurrency, ideas (EN/AM script checks, idempotent replay, fixture fact grounding, blocked briefs), memes (render, export, signed/tampered URLs, plan limits), football availability, video (storyboard charge, plan length limit, scene edit/reorder/add/delete guards, **real MP4 render with Amharic captions verified by ffprobe**, idempotent render charge, cancel & refund, permanent-failure refund), battles (windows, eligibility, own-entry & new-account vote blocks, concurrent double-vote, hidden counts, idempotent finalisation, prize points & badges, prediction settlement only from a finished fixture, community-plan gate), reports auto-hide & restore, posting moderation, reactions & feed, Chapa checkout → signed webhook → verified fulfilment exactly once, unverified payment not fulfilled, unconfigured providers, Stripe signature + replay window, account deletion, password reset (single use, sessions revoked), confirm-before-sign-in (no session at sign-up, unconfirmed sign-in refused, link signs in), account-enumeration resistance (identical sign-up answers for new/registered emails, owner notified, username check independent of email, public resend), email verification (single use, expiry, resend, purchase and email-opt-in gates), notification email outbox (who gets what, send once, retry then give up), metrics (typed output, queue age, AI spend, token), OpenAI-compatible text provider against a stubbed server (request shape per vendor, JSON modes, reasoning/fence stripping, repair turn, retries, auth/refusal errors, config rules, Studio ideas and model moderation end to end) | **70 / 70 passed** |
| S3 driver | `S3_TEST_ENDPOINT=http://localhost:9500 pnpm -F @rivalry/api test test/s3-storage.test.ts` | Put/get/presign/delete against any S3-compatible endpoint | **1 / 1 passed** against moto (skipped when no endpoint) |
| E2E (Playwright) | `E2E_API_LOG=<api log> PW_CHROMIUM_PATH=… pnpm -F @rivalry/web test:e2e` | Full stack in a browser: sign-up → check-inbox (no session; sign-in refused until confirmed) → emailed link confirms and signs in → onboarding → feed; sign-up with a registered email looks identical and emails the owner; Amharic ideas → meme editor → save → publish → profile; video wizard → storyboard → caption edit → render → playback/download; vote once + API replay refused; billing honesty with no providers; report → moderator queue → dismiss; signed-out public post; mobile nav, create sheet, no horizontal overflow on 4 screens (desktop + Pixel 7); CSP (fresh nonce per request, no inline-script allowance, nonce on every server-rendered script, no violations across signed-in screens, injected HTML and un-nonced scripts refused) ; accessibility (axe WCAG 2.1 A/AA on 26 screens, the create sheet, Studio results, report dialog and onboarding, desktop and Pixel 7) | **20 / 20 passed** against `next dev` (and in CI) |
| Typecheck | `pnpm typecheck` | Strict TS across all packages | clean |
| Production build | `pnpm -F @rivalry/web build` | 29 routes | succeeds |
| Alert rules | `promtool test rules infra/monitoring/alerts.test.yml` | rule syntax; render/API/webhook/backlog/AI-spend/stale-data/target-down alerts fire when they should and stay quiet on low volume | **SUCCESS** |
| Restore drill | `DATABASE_URL=… infra/backup/restore-drill.sh` | backup → restore into a scratch DB; exact row counts per table from the same snapshot, migrations, ledger trigger, CHECK constraints; refuses non-empty targets and tampered dumps | **passed** (43 tables, 1,444 rows) |
| Render capacity | `node dist/scripts/render-bench.js` | real 60 s renders at 1/2/4 concurrency; durations checked with ffprobe | see RENDER_CAPACITY.md |
| CI | `.github/workflows/ci.yml` | `test`, `e2e` (Playwright on the full stack) and `docker` (image builds + compose smoke test) | see the PR checks |

## Running the integration suite

Needs PostgreSQL with a `rivalry_test` database owned by the app user, Redis, FFmpeg and espeak-ng. Global setup runs `prisma migrate deploy` (non-destructive); tests create uniquely named data, so runs are repeatable without resetting. `TEST_DATABASE_URL` / `TEST_REDIS_URL` override the defaults. Tests run serially against real services — nothing in the critical paths (ledger, voting, payments, rendering) is mocked. External HTTP to Chapa is stubbed with `vi.spyOn(fetch)` in payment tests; that verifies our signature/verification/fulfilment logic, not Chapa itself.

## Running E2E

Start the API (with `RATE_LIMIT_MULTIPLIER=50` so repeated sign-ins don't trip the login limiter) with its output redirected to a file, the worker and the web app against a demo-seeded database, then run Playwright with `E2E_API_LOG` pointing at that file: the sign-up journey reads the verification link the development mailer logged. Without it, that one step is skipped. Tests are re-runnable on the same database. CI runs exactly this in the `e2e` job.

## Visual & responsive review

Screens were captured at 1440×900 and 390×844 with Playwright and reviewed (landing, auth, onboarding, home, studio, meme editor, video wizard/editor/render, creations, explore, battles + detail, communities + detail, profile, notifications, settings, billing, admin, public post). Defects found and fixed are listed in PROGRESS.md.

## Not yet covered

Load tests of the HTTP API; a manual screen-reader pass; live-provider contract tests (Claude, OpenAI Images, Azure Speech, API-Football, Chapa, Stripe, Resend) — these need credentials.
