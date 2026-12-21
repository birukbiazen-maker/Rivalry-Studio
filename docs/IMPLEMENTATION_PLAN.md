# Implementation plan

| Phase | Scope | Status |
|---|---|---|
| 0 Audit | Repository was empty; greenfield monorepo chosen (NestJS + Next.js + Prisma + BullMQ). Tooling verified: Node 22, Postgres 16, Redis 7, FFmpeg 6 (libass/harfbuzz), espeak-ng (Amharic) | Done |
| 1 Foundations | Workspace, shared contracts, env validation, design tokens, UI kit, app shell, landing | Done |
| 2 Core | Schema + migrations, auth (rotation, CSRF, revocation), onboarding, profiles, football providers + sync + facts, feed shell | Done |
| 3 AI creation | Provider adapters, prompts, validation, moderation, ideas, meme compositor & editor, illustrations, saved projects, export | Done (live AI vendors pending credentials) |
| 4 Video | Storyboard jobs, scene model & editor, assets, voice, music beds, ASS captions, FFmpeg renderer, progress SSE, cancellation, refunds, render screen | Done |
| 5 Community | Posts, comments, reactions, follows, ranked feed, communities, reports, moderation queue, battles, voting, points, badges, leaderboards, notifications | Done |
| 6 Monetization | Plans, ledger, quotas, packs, Chapa/Stripe adapters, webhooks, refunds, admin pricing | Done (live payments pending merchant accounts) |
| 7 Quality | 59 API/unit tests, 9 Playwright journeys, responsive screenshot review, design fixes, production hardening, docs | Done for this milestone |

## Feature dependency map

```
shared contracts ─┬─▶ auth ─▶ users/onboarding ─▶ feed ranking (club affinity)
                  ├─▶ football ─▶ context facts ─▶ studio prompts / storyboard prompts / predictions
                  ├─▶ media storage ─▶ uploads, illustrations, voice, renders, exports
                  ├─▶ billing (plans, credits) ─▶ every paid generation, plan gates
                  ├─▶ moderation ─▶ profile, posts, comments, AI inputs & outputs, communities
                  └─▶ jobs/queues ─▶ worker processors ─▶ video editor & render screen
gamification ◀── posts, reactions, battles      notifications ◀── social, battles, renders, billing
```

## Next priorities
See RELEASE_READINESS.md — credentials and live verification for AI, payments, football data and email; native Amharic evaluation; CI pipeline; load testing the render worker.
