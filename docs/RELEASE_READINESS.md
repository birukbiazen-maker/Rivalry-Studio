# Release readiness report

_Assessment date: 2026-12-21 · Scope: full platform (API, worker, web, data, infrastructure)_

**Verdict: ready for a closed beta on development providers; not ready for a public launch** until the external blockers below are cleared. The core product, data integrity, security model and render pipeline are implemented and tested end-to-end; what remains is mostly credentials, live verification against real vendors, and operational setup.

## Release blockers (must clear before public launch)

| # | Area | Issue | Type | Action |
|---|---|---|---|---|
| B1 | AI text | Claude adapter never called live; production refuses the dev provider | External (credentials) | Set `AI_TEXT_PROVIDER=anthropic` + key; run a live smoke test of ideas and storyboards in both languages |
| B2 | Amharic quality | No native-speaker review of comedy output | Product | Build a ≥100-prompt evaluation set graded by Amharic editors; tune prompts; re-check moderation on real output |
| B3 | Football data | Real providers never called; sample data refused in production | External (credentials) | Configure API-Football (covers Ethiopian PL) and verify league/team IDs in the seed; confirm sync and table accuracy |
| B4 | Payments | Chapa and Stripe never run against live/test accounts | External (merchant accounts) | Run Chapa test-mode checkout → webhook → verify → fulfil; confirm the webhook signature header format against current Chapa docs; confirm Stripe merchant eligibility before enabling |
| B5 | Email | Resend adapter untested; production requires a mail provider | External | Configure domain + key; verify verification, password-reset and notification email delivery |
| B6 | Storage | Only tested on local disk and the moto S3 emulator | External | Verify on the production bucket (R2/S3), including presigned playback of MP4 with Range requests |
| ~~B7~~ | Containers/CI | **Cleared 2026-12-22:** CI builds both images, migrates and seeds inside the API image, boots the compose stack and smoke-tests it, and runs Playwright against the full stack — all green | Ops | Make `test`, `e2e` and `docker` required checks on `main` |
| B8 | Legal | Privacy notice, community rules and terms of service are product drafts | Legal | Counsel review per launch market (operating entity, governing law, minimum age, refunds) |

## High priority (fix early in beta)

| # | Area | Issue | Status |
|---|---|---|---|
| H1 | Voices | espeak-ng voices are robotic | Configure Azure Speech (`am-ET` neural voices); adapter ready |
| H2 | Images | Procedural illustrator lacks variety | Configure OpenAI Images; adapter ready with guardrailed prompts |
| H3 | Moderation | Model classifier not live; rules cover clear cases only | Enable `AI_MODERATION_PROVIDER=anthropic`; staff the moderation queue |
| H4 | CSP | `'unsafe-inline'` scripts required by the current Next.js setup | Move to nonce-based CSP |
| H5 | Email verification | Implemented and tested with the log mailer | Verify delivery once B5 is configured |
| H6 | Render capacity | No load test; render concurrency is static | Load-test a 60 s 1080p render; size worker CPU; add queue-depth autoscaling and alerting |
| H7 | Observability | OTel and Sentry seams never pointed at real backends | Configure exporters; add alerts on job failure rate, webhook errors, queue depth, AI cost/day |

## Medium

- Feed ranking computes scores over 400 recent candidates per request — add a precomputed score table at scale.
- Registration reveals whether an email exists (rate limited) — consider an email-first flow.
- Push notifications (email notifications are implemented).
- Accessibility audit with a screen reader (keyboard, focus and labels have been designed in, not audited).
- Backups and point-in-time recovery for PostgreSQL; lifecycle rules for media storage.

## Areas examined

| Area | Findings | Fixed in this pass |
|---|---|---|
| Security | argon2id; httpOnly SameSite cookies; refresh rotation with reuse detection; CSRF header; per-route Redis rate limits; role guards; ownership checks on every project, scene, job and asset; signed media URLs; upload decoding/re-encoding with EXIF stripping and pixel limits; helmet; secrets only via env; webhook signatures + dedupe + server-side re-verification + amount check | Access tokens now die with security-revoked sessions; password reset added; metrics protected; CSP added |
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

59 automated tests passing (7 shared unit, 51 API integration on real Postgres/Redis/FFmpeg, 1 S3 driver on moto) and 9 Playwright journeys passing against the running stack — details in TESTING.md. Production web build succeeds.
