# Progress

_Last updated: 2026-12-21_

## Status legend
**Implemented & tested** — built and covered by automated tests that ran and passed. **Implemented, not integration-tested** — real adapter written against the vendor's documented API but never called live (no credentials here). **Development stand-in** — offline substitute used without credentials, flagged in the UI and refused in production. **Pending** — not built.

## Feature status

| Area | Status | Notes |
|---|---|---|
| Registration, login, refresh rotation, logout(-all), CSRF, rate limits | Implemented & tested | argon2id; reuse detection; revoked sessions rejected immediately |
| Password reset | Implemented & tested | Single-use hashed tokens; email via Resend adapter (**not integration-tested**) or dev log mailer |
| Email verification | Pending | Needs the production mail provider |
| Onboarding, profile, preferences, privacy, data export, account deletion | Implemented & tested | |
| Football provider abstraction, sync, cache, attribution, context facts | Implemented & tested | with sample provider |
| API-Football / football-data.org adapters | Implemented, not integration-tested | need API keys; provider IDs in seed should be re-verified |
| Sample football data | Development stand-in | badged "Sample data"; refused in production |
| Rivalry Studio ideas (EN/AM), validation, grounding, quotas, idempotency | Implemented & tested | with the dev text provider |
| Claude text provider (`claude-opus-5-5`, structured outputs, refusal fallbacks) | Implemented, not integration-tested | needs `ANTHROPIC_API_KEY` |
| Dev comedy engine | Development stand-in | bilingual templates; Amharic awaiting native review |
| Meme editor, compositor, server export, uploads, AI illustration jobs | Implemented & tested | |
| OpenAI Images adapter | Implemented, not integration-tested | |
| Procedural illustrator | Development stand-in (usable) | original art; less varied than a generative model |
| Video: storyboard, scene editor, assets, voice, music, captions, FFmpeg render, SSE progress, cancel, refunds, render screen | Implemented & tested | real MP4s rendered in tests and E2E |
| Azure Speech adapter (am-ET voices) | Implemented, not integration-tested | |
| espeak-ng voices | Development stand-in | robotic but real audio in both languages |
| Generative video clips | Pending (by design) | adapter interface only |
| Feed ranking, posts, comments, reactions, shares, follows, search, communities | Implemented & tested | |
| Reports, auto-hide, moderation queue, suspension | Implemented & tested | |
| Model-based moderation (Claude) | Implemented, not integration-tested | rules layer always on and tested |
| Battles, predictions, voting, finalisation, points, badges, leaderboards | Implemented & tested | |
| Notifications (in-app) | Implemented & tested | email/push notifications pending |
| Plans, credits ledger, quotas, packs, admin pricing, refunds (ledger side) | Implemented & tested | |
| Chapa checkout/webhook/verify/refund | Implemented, partly tested | our webhook + verification logic tested with stubbed HTTP; **never run against Chapa** |
| Stripe checkout/webhook/refund | Implemented, partly tested | signature verification tested; **never run against Stripe**; merchant-country eligibility applies |
| Local storage + signed URLs | Implemented & tested | |
| S3-compatible storage | Implemented & tested against moto | not yet against AWS/R2/MinIO |
| Admin dashboard | Implemented, E2E-tested (moderation) | |
| Observability: logs, metrics, OTel, Sentry seam | Implemented; OTel/Sentry not integration-tested | |
| Docker images & compose | Implemented, **not built** | no Docker daemon in this environment |
| CI pipeline | Implemented | GitHub Actions: typecheck, unit + integration tests on Postgres/Redis service containers, web build. E2E not yet in CI |

## Screens (20 required)
Landing · Sign-up/Login (+ forgot/reset) · Onboarding · Home feed · Explore · Communities · Community detail · Battles · Battle detail · Profile · Rivalry Studio · Meme editor · Video wizard · Video editor · Render progress · My creations · Plan & credits · Notifications · Settings · Admin — **all implemented and wired to the API**, plus public post page, community rules, privacy, 404 and error pages.

## Audit log (this milestone)

**Design quality gate** — reviewed every screen at 1440×900 and 390×844. Fixed: landing hero overflow on desktop and mobile (grid `min-w-0`), headline highlight spanning wrapped lines, live-preview badge covering meme text, responsive utility conflicts leaking desktop buttons onto phones (added `tailwind-merge` to `cn()`), animatic preview collapsing to zero height, cramped fixture cards in the right rail (short codes + icon sample marker), ragged creations grid (uniform thumbnails), half-empty community page (About + rules rail), crushed editor titles on mobile, meme watermark overflow and collision with the headline template, small video captions.

**Functionality audit** — traced registration → onboarding → creation → video → render → publish → community → battles → billing → admin in Playwright. Fixed: missing illustration-result endpoint and saved-background preview, missing storyboard rewrite, no music preview, video length overrun from long voiceovers (time-fitting + duration budget), wrong stored video duration, dead links prevented (community rules & privacy pages), community battles not gated to the Community plan as advertised.

**Production readiness** — see RELEASE_READINESS.md. Fixed in this pass: cross-account idempotency-key reuse in the ledger, access tokens surviving logout-everywhere/password reset, password reset missing, phone-number moderation false positive, unprotected metrics, missing CSP, S3 presign host inside Docker.

## Database changes this milestone
`init` (all domains + ledger trigger + CHECKs), `payment_external_ids`, `user_points`, `password_resets`.

## Known issues
- Amharic comedy quality unverified by native speakers.
- Prediction battles settle only when the provider reports a final result; with the sample provider this happens on its synthetic schedule.
- Feed ranking scores up to 400 recent candidates in memory — fine for launch scale, needs a precomputed score table later.
- Account-existence is revealed on registration ("email already exists") — accepted UX trade-off, rate limited.
- Next.js dev builds require `'unsafe-inline'` scripts in CSP; move to nonces before launch.

## Next priorities
1. Provision credentials and run live contract tests for Claude, OpenAI Images, Azure Speech, API-Football, Chapa, Resend.
2. Native-speaker Amharic evaluation set and prompt tuning.
3. Extend CI with Playwright E2E and Docker image builds.
4. Email verification and email/push notifications.
5. Render worker load test and autoscaling policy.
