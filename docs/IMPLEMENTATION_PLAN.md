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
| 7 Quality | API/unit tests, Playwright journeys, responsive screenshot review, design fixes, production hardening, docs | Done |
| 8 Accounts & CI | Email verification, notification emails (outbox), terms draft; CI runs Playwright on the full stack and builds/boots the Docker images | Done (2026-12-22) |
| 9 Launch hardening | Nonce-based CSP (H4), render benchmark and sizing (H6), worker metrics, queue-age signal and Prometheus alerts with unit tests (H7) | Done (2026-12-22) |
| 10 Reach | Web Push notifications; confirm-before-sign-in and email change; API load test and feed speed-up; Amharic evaluation kit | Done (2026-12-22) |
| 11 Amharic interface | Every fan-facing screen, errors, job messages, notifications and all emails in Amharic or English; Abyssinica SIL font; review export | Done (2026-12-22); needs native-speaker review |
| 12 Monitoring | Process and latency metrics; one-command Prometheus + Alertmanager + Grafana with the SceneAi dashboard; 15 tested alert rules | Done (2026-12-22) |
| 13 Feed at scale | Indexed hot score kept by a database trigger; per-fan candidate sources; saved rankings for stable paging; load-tested | Done (2026-12-22) |
| 14 Soak test | 300 fans × 3 API processes × 30 min; fixed public pages treating fans with an expired token as signed out | Done (2026-12-22) |
| 15 Final whistle | Match reminders and the score at full time; a video idea ready for each result; scripts held to the real score | Done (2026-12-24); needs the football data key for real matches |
| 16 Friend replies | Answers linked to the post they answer; videos made for a friend; "Your turn"; the back-and-forth played as one; comeback scripts | Done (2026-12-25) |
| 17 Telegram | Joining and signing in with one tap, without an email or a password; messages in Telegram; connecting it to an existing account | Done (2026-12-25); needs the owner's bot and domain |
| 18 Prediction league | Leagues of friends who guess the scores each week; tables; reminders and the week's result; a video for whoever came last | Done (2026-12-25); needs the football data key for real matches |
| 19 Script check | An AI writes 60 test scripts in both languages, a second AI scores them, models compared in Admin; fans rate their own scripts | Done (2026-12-25); needs the AI text key for real scores |
| 20 Security hardening | Second sign-in step for the team; package warnings fixed and checked daily; weak spots in the app's own code fixed; [SECURITY.md](SECURITY.md) | Done (2026-12-25); an outside test is still advised |
| 21 Penalty shootout | Two friends, five kicks each, by a link that works without an account; sudden death; rematches; an animated video of it | Done (2026-12-25) |
| 22 Clip mashups | Own footage from uploads, recordings and YouTube links with their file; moments found; similar, opposite and chaotic cuts; an editable timeline; rendered ([CLIPPING.md](CLIPPING.md), phases 1 and 2) | Done (2026-12-25); naming moments and writing down speech need the AI keys |
| 23 Comedy formats and voices for mashups | Storylines per format, own formats, commentary and roast voices, reactions placed by what is in them, more effects (phase 3 there) | Done (2026-12-26); Azure's voices with pauses and emphasis need a key to hear |
| 24 Comedy copilot | Changes asked for in words or with a button, done on the real timeline, with an AI or by rules (phase 4a there) | Done (2026-12-26); how well a real AI does it needs a key to see |
| 25 Languages for mashups | Videos in Afaan Oromo, Arabic, French and Spanish too, changed without analysing again (phase 4b there) | Done (2026-12-26); native speakers should read the jokes |
| 26 Ready for other platforms | Words, thumbnails and files for YouTube Shorts, TikTok and Instagram Reels; export history; the creator's dashboard (phase 4c there) | Done (2026-12-26); posting for the creator needs apps the platforms approve |
| 27 Finding videos | One's own moments from every mashup, used again without another analysis; links to football videos on YouTube by team, player, match or what happens (phase 4d there) | Done (2026-12-26); results on the page need a YouTube key |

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
See RELEASE_READINESS.md. **Needs the owner:** live verification of an AI text provider, API-Football, Chapa/Stripe, Resend and S3/R2 with real keys; native-speaker review of the Amharic comedy and interface; legal review; an alert receiver (email, Telegram or Slack) in `infra/monitoring/alertmanager.yml`. **Engineering, no keys needed:** render-worker autoscaling on the queue-age signal once the hosting is chosen; OTel/Sentry backends; a manual screen-reader pass. **Credential-gated quality upgrades:** Azure voices, OpenAI images, model moderation (H1–H3).
