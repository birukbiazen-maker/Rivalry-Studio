# Database schema

PostgreSQL 16 via Prisma 7 (`apps/api/prisma/schema.prisma`, migrations in `apps/api/prisma/migrations`). Ids are cuid strings; table names are snake_case plurals.

## Domains and tables

| Domain | Tables | Notes |
|---|---|---|
| Identity | `users`, `user_preferences`, `user_rival_clubs`, `sessions`, `password_resets`, `email_verifications`, `email_changes`, `telegram_accounts`, `second_steps` | Unique email/username; `second_steps` holds a team member's authenticator key (encrypted), the last code used and hashes of the backup codes; `sessions.secondStepAt` when this browser gave a code; `email_changes.oldEmail` and `undoTokenHash` let the old address take a confirmed change back for 7 days (`outcome` `undone`); `email_verifications.signUp` keeps the names and password hash of the sign-up a link was sent for, emptied once an address is confirmed; `users.email` is null for someone who joined with Telegram and added no address; `telegram_accounts` holds one Telegram per user (`telegramId` unique): the number, name and username Telegram gave, whether they want messages and since when they refuse them (`refusedAt`), only ever sent to its owner; `users.guest` marks a visitor making one video without an account (never a password; `claimedById` once it moved to an account; swept after 7 days), `email_verifications.guestId` the one a sign-up will claim; `deletedAt` soft delete + anonymisation; refresh, reset, verification and email-change (confirm and cancel) tokens stored only as hashes; one open email change per user (older ones closed as `superseded`); sessions grouped in rotation families. `user_preferences.fan` (JSON, optional) holds the person's cartoon fan as choices from fixed lists; it is read through a schema, only its owner is sent it, and it is cleared when the account is deleted |
| Football | `leagues`, `clubs`, `fixtures`, `match_events`, `standings`, `provider_syncs` | `fixtures` unique on `(provider, externalId)`; every row has `retrievedAt`; `isSample` flags development data; `fixtures.awarded` marks a result decided without playing; `remindedFor` (the kick-off fans were reminded of) and `resultSentAt` say what the clubs' fans have been told |
| Community | `communities`, `community_members`, `posts`, `comments`, `reactions`, `follows` | Reaction PK `(postId, userId)` = one reaction per fan per post; follow PK `(followerId, followingId)`; denormalised counters on posts/communities; `posts.replyToId` is the post it answers, `posts.forUserId` the fan whose turn it is (private to the two), `posts.turnPassedAt` their "Not now"; `content_projects.replyToId` is what a creation is being made to answer |
| Saved voices | `voice_profiles` | One in use per user (`activeUserId` unique). Biometric data: the consent recording is kept while the voice exists, the sample only until it is made; a deleted voice loses its name, sentence and files at once and stays as `REMOVING` until the voice service has deleted its copy, then the row goes |
| Friends' fans | `fan_invites` | One invitation for a friend's fan to play the rival in a video. `token` unique; `liveProjectId` unique and null once ended = at most one open or accepted per video; `friendId` set on the yes; `status` `PENDING` → `ACCEPTED` → `LEFT` (by the friend) or `CANCELLED` (by the creator); `rivalVoiceId` the voice the yes chose, to undo it; `renderedAt` when a finished render last showed them. No copy of the design is stored: it is read from the friend's preferences while accepted |
| Creation | `content_projects`, `content_scenes`, `media_assets`, `generation_jobs`, `render_jobs` | Jobs unique on `(userId, idempotencyKey)`; cost/tokens/provider recorded per job; project holds the full editable video definition (settings JSON + ordered scenes); `content_scenes.simulation` (JSONB, null for pictures) marks an animated scene as `{ moment, beat, camera }`; `content_scenes.lines` (JSONB, null for a narrator) is a conversation, `[{ speaker, text }]`; `content_scenes.chant` (JSONB, null for none; never together with `lines`) is a fan chant, `{ lines: [{ by, text }], pace, times }`; `media_assets.speech` (JSONB) is a voice-over's loudness over time and when each line is said, for the characters' mouths |
| Competition | `challenges`, `challenge_entries`, `votes`, `point_events`, `leaderboard_entries`, `badges`, `user_badges` | Entry unique `(challengeId, userId)` and `(challengeId, postId)`; vote unique `(challengeId, voterId)`; point event unique `(userId, kind, refId)`; leaderboard unique `(period, periodKey, scope, userId)` |
| Prediction leagues | `prediction_leagues`, `prediction_league_members`, `predictions` | `token` is the invitation link's secret (unique; replaced when the link changes or a member is taken out); `toldWeek` the last week whose result the members heard; a member's `joinedAt` is where their points start, `teasing` whether others may make videos about them; a prediction is one per fan and match, whatever leagues they are in, with goals CHECK-constrained to 0–15 and `guessedAt`, after kick-off worth nothing; points are never stored; `leagues.guessRemindedFor` is the first kick-off of the matches fans were last reminded of; `content_projects.teaseLeagueId`, `teaseWeek`, `teaseFriendId` say who a video is about |
| Penalty shootouts | `shootouts` | `token` is the link's secret (unique); `first` and `second` (JSONB) hold the sealed shots and dives, `firstAnswers` and `secondAnswers` the answers in order: who scored is worked out from those by the shared rules, `winner` and the goals are written once it is over; `guestKeyHash` is the SHA-256 of a visitor's cookie key, cleared when the shootout moves into an account; `expiresAt` is 14 days after the last step, and unfinished ones are deleted 30 days after that; a deleted account takes its shootouts along; `content_projects.shootoutId` says which one a video is of |
| Script check | `script_check_runs`, `script_ratings` | A run holds one model's scripts for the fixed requests, with measurements and the judge's scores (JSON), and `casesVersion` and the judge it was scored with, because only like runs are compared; `label` unique. A rating belongs to the job that wrote the script (primary key `jobId`, deleted with it), so a rewrite has a rating of its own |
| Monetization | `plans`, `credit_packs`, `credit_costs`, `subscriptions`, `credit_accounts`, `credit_ledger`, `payment_transactions`, `webhook_events`, `usage_counters` | Ledger `idempotencyKey` unique; payment `providerRef` unique; webhook `(provider, eventId)` unique |
| Trust & safety | `moderation_reports`, `notifications`, `audit_logs` | Report unique `(reporterId, targetType, targetId)`; notification `dedupeKey` unique; `notifications.emailStatus`, `pushStatus` and `telegramStatus` are email, push and Telegram outboxes (`PENDING` → `SENDING` → `SENT`/`FAILED`, CHECK-constrained); `push_subscriptions` holds one browser endpoint + keys per device (endpoint unique), deleted on 404/410 or 5 consecutive failures |

## Integrity rules enforced in the database

Defined in the `init` migration (raw SQL Prisma can't express):

- `credit_ledger_no_update` trigger: `UPDATE`/`DELETE` on `credit_ledger` raise an error — the ledger is append-only; corrections are reversing entries.
- `posts_hot_score` trigger: sets `posts.hotScore` = ln(1 + reactions + 2·comments + 3·shares) + hours since 1970 / 12 on insert and whenever those counts change (the app never writes it). One unit of engagement equals 12 hours of freshness, so the order holds over time and is indexed; the feed's "top of the site" candidates are an index scan on it.
- `credit_accounts_balance_non_negative` CHECK.
- `challenge_entries_vote_count_non_negative` CHECK.
- `challenges_windows_ordered` CHECK: submissions close after opening; voting closes after submissions.

## Concurrency-sensitive paths

| Operation | Mechanism |
|---|---|
| Credit charge/refund/grant | Row lock on `credit_accounts` + unique idempotency key + CHECK |
| Daily text quota | `INSERT … ON CONFLICT … DO UPDATE … RETURNING` then compensating decrement |
| Voting | Unique `(challengeId, voterId)` inside a transaction that also increments counters |
| Battle finalisation | Conditional `UPDATE … WHERE status='ACTIVE'` — only one finaliser wins |
| Payment fulfilment | Conditional `PENDING → SUCCEEDED` update; ledger keys per transaction |
| Refresh rotation | Conditional revoke of the presented session; reuse revokes the family |

## Indexes

Feeds: `posts(createdAt)`, `posts(authorId, createdAt)`, `posts(communityId, createdAt)`, `posts(hotScore DESC)`, `posts(projectId)`, `posts(replyToId, createdAt)`, `posts(forUserId, createdAt)`, `content_projects(clubId)`, `content_projects(rivalClubId)`. Fixtures: `(kickoffAt)`, `(homeClubId, kickoffAt)`, `(awayClubId, kickoffAt)`. Jobs: `(userId, createdAt)`, `(status, updatedAt)`. Leaderboards: `(period, periodKey, scope, points)`. Moderation: `(status, createdAt)`. Audit: `(action, createdAt)`, `(targetType, targetId)`.

## Retention & deletion

Account deletion anonymises `users`, revokes sessions, deletes pending email changes, verification/reset tokens, push subscriptions and the connected Telegram, soft-deletes posts/comments/projects/media (and removes stored files), deletes follows, reactions, memberships, notifications and rival links, and clears `posts.forUserId` on what others made for them. Their guesses and league memberships are deleted; a league they ran passes to its longest-standing member, or goes when nobody is left. `credit_ledger` and `payment_transactions` are retained for accounting.
