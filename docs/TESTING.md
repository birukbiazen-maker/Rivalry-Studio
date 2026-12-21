# Testing

## Suites

| Suite | Command | What it covers | Last result |
|---|---|---|---|
| Shared unit | `pnpm -F @rivalry/shared test` | Ethiopic detection & wrapping, meme compositor escaping for all templates, spec validation, timeline/duration fitting, credit estimates, auth schema | **7 / 7 passed** |
| API integration | `pnpm -F @rivalry/api test` | Real PostgreSQL + Redis + FFmpeg + espeak-ng. Auth (cookies, CSRF, rotation & reuse detection, logout), authorization (anonymous, roles, ownership, suspension), onboarding & moderation, credit ledger (idempotency, cross-account key guard, no negatives under concurrency, refunds, DB-level immutability, monthly grant), daily quota under concurrency, ideas (EN/AM script checks, idempotent replay, fixture fact grounding, blocked briefs), memes (render, export, signed/tampered URLs, plan limits), football availability, video (storyboard charge, plan length limit, scene edit/reorder/add/delete guards, **real MP4 render with Amharic captions verified by ffprobe**, idempotent render charge, cancel & refund, permanent-failure refund), battles (windows, eligibility, own-entry & new-account vote blocks, concurrent double-vote, hidden counts, idempotent finalisation, prize points & badges, prediction settlement only from a finished fixture, community-plan gate), reports auto-hide & restore, posting moderation, reactions & feed, Chapa checkout → signed webhook → verified fulfilment exactly once, unverified payment not fulfilled, unconfigured providers, Stripe signature + replay window, account deletion, password reset (single use, sessions revoked) | **51 / 51 passed** |
| S3 driver | `S3_TEST_ENDPOINT=http://localhost:9500 pnpm -F @rivalry/api test test/s3-storage.test.ts` | Put/get/presign/delete against any S3-compatible endpoint | **1 / 1 passed** against moto (skipped when no endpoint) |
| E2E (Playwright) | `PW_CHROMIUM_PATH=… pnpm -F @rivalry/web test:e2e` | Full stack in a browser: sign-up → onboarding → feed; Amharic ideas → meme editor → save → publish → profile; video wizard → storyboard → caption edit → render → playback/download; vote once + API replay refused; billing honesty with no providers; report → moderator queue → dismiss; signed-out public post; mobile nav, create sheet, no horizontal overflow on 4 screens (desktop + Pixel 7) | **9 / 9 passed** |
| Typecheck | `pnpm typecheck` | Strict TS across all packages | clean |
| Production build | `pnpm -F @rivalry/web build` | 27 routes | succeeds |

## Running the integration suite

Needs PostgreSQL with a `rivalry_test` database owned by the app user, Redis, FFmpeg and espeak-ng. Global setup runs `prisma migrate deploy` (non-destructive); tests create uniquely named data, so runs are repeatable without resetting. `TEST_DATABASE_URL` / `TEST_REDIS_URL` override the defaults. Tests run serially against real services — nothing in the critical paths (ledger, voting, payments, rendering) is mocked. External HTTP to Chapa is stubbed with `vi.spyOn(fetch)` in payment tests; that verifies our signature/verification/fulfilment logic, not Chapa itself.

## Running E2E

Start the API (with `RATE_LIMIT_MULTIPLIER=50` so repeated sign-ins don't trip the login limiter), the worker and the web app against a demo-seeded database, then run Playwright. Tests are re-runnable on the same database.

## Visual & responsive review

Screens were captured at 1440×900 and 390×844 with Playwright and reviewed (landing, auth, onboarding, home, studio, meme editor, video wizard/editor/render, creations, explore, battles + detail, communities + detail, profile, notifications, settings, billing, admin, public post). Defects found and fixed are listed in PROGRESS.md.

## Not yet covered

Load/perf tests for the render worker; accessibility audit with a screen reader; live-provider contract tests (Claude, OpenAI Images, Azure Speech, API-Football, Chapa, Stripe, Resend) — these need credentials; Playwright E2E and Docker builds in CI (CI currently runs typecheck, unit + integration tests and the web build — `.github/workflows/ci.yml`).
