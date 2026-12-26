# Progress

_Last updated: 2026-12-26_

## Status legend
**Implemented & tested** — built and covered by automated tests that ran and passed. **Implemented, not integration-tested** — real adapter written against the vendor's documented API but never called live (no credentials here). **Development stand-in** — offline substitute used without credentials, flagged in the UI and refused in production. **Pending** — not built.

## Feature status

| Area | Status | Notes |
|---|---|---|
| Registration, login, refresh rotation, logout(-all), CSRF, rate limits | Implemented & tested | argon2id; reuse detection; revoked sessions rejected immediately |
| Joining, signing in and messages with Telegram | Implemented & tested | with a stand-in that signs its answers like Telegram; **never run against Telegram itself** (needs the owner's bot and an https domain) |
| Second sign-in step for admins and moderators | Implemented & tested | codes checked against the published test values and the QR code with an independent reader; not with each authenticator app on a real phone |
| Taking back an account that was moved to another email address | Implemented & tested | 7 days, from the old address |
| Password reset | Implemented & tested | Single-use hashed tokens; email via Resend adapter (**not integration-tested**) or dev log mailer |
| Email verification | Implemented & tested | **Required before first sign-in.** Sign-up answers the same for new and registered emails and issues no session; the emailed link (single use, 48 h) confirms and signs in; unconfirmed sign-in → "confirm your email" with a public resend that never reveals accounts; owners of registered emails get an "already have an account" notice. Delivery via Resend **not integration-tested** |
| Email change | Implemented & tested | Password re-check; confirm link to the new address (24 h), cancel link and notices to the old one; confirming revokes every session; enumeration-safe for taken addresses; race-safe if the address is taken meanwhile. Delivery via Resend **not integration-tested** |
| Onboarding, profile, preferences, privacy, data export, account deletion | Implemented & tested | |
| Football provider abstraction, sync, cache, attribution, context facts | Implemented & tested | with sample provider |
| API-Football / football-data.org adapters | Implemented, not integration-tested | need API keys; provider IDs in seed should be re-verified |
| Sample football data | Development stand-in | badged "Sample data"; refused in production |
| SceneAi Studio ideas (EN/AM), validation, grounding, quotas, idempotency | Implemented & tested | with the dev text provider |
| Claude text provider (`claude-opus-5-5`, structured outputs, refusal fallbacks) | Implemented, not integration-tested | needs `ANTHROPIC_API_KEY` |
| OpenAI / OpenAI-compatible text provider (OpenAI, NVIDIA NIM, vLLM…) | Implemented, tested against a stubbed server | JSON modes, Zod validation with one repair turn, retries, refusals, cost; Studio ideas and model moderation end to end. **Never run against OpenAI or NVIDIA** |
| Dev comedy engine | Development stand-in | bilingual templates; Amharic awaiting native review |
| Meme editor, compositor, server export, uploads, AI illustration jobs | Implemented & tested | |
| OpenAI Images adapter | Implemented, not integration-tested | |
| Procedural illustrator | Development stand-in (usable) | original art; less varied than a generative model |
| Video: storyboard, scene editor, assets, voice, music, captions, FFmpeg render, SSE progress, cancel, refunds, render screen | Implemented & tested | real MP4s rendered in tests and E2E |
| Azure Speech adapter (am-ET voices) | Implemented, not integration-tested | |
| espeak-ng voices | Development stand-in | robotic but real audio in both languages |
| Going online on one server (`./sceneai`: setup, HTTPS, migrations, service checks, first admin, nightly backups with an off-server copy, restore, update, rollback) | Implemented & tested | Rehearsed end to end in Docker with stand-ins for storage and AI; **not run on a rented server, with a real domain, or against real providers** |
| Generative video clips | Pending (by design) | adapter interface only |
| Feed ranking, posts, comments, reactions, shares, follows, search, communities | Implemented & tested | stored hot score (database trigger, indexed); per-fan candidates from follows, communities, clubs and rivals; saved order for stable paging across processes (docs/API_CAPACITY.md) |
| Reports, auto-hide, moderation queue, suspension | Implemented & tested | |
| Model-based moderation (Claude) | Implemented, not integration-tested | rules layer always on and tested |
| Battles, predictions, voting, finalisation, points, badges, leaderboards | Implemented & tested | |
| Notifications (in-app) | Implemented & tested | |
| Match reminders and full-time messages, with a video idea for the result | Implemented & tested | with sample matches; real ones need the football data key |
| Friend replies: answers linked to what they answer, videos made for a friend, the back-and-forth played as one | Implemented & tested | the comeback script with the dev text provider only |
| Prediction leagues: guessing with friends, tables, reminders, the week's result, a video for whoever came last | Implemented & tested | with sample matches; real ones need the football data key; the script with the dev text provider only |
| Penalty shootout: five kicks each against a friend or a visitor, sudden death, rematches, an animated video of it | Implemented & tested | not yet on real phones |
| Clip mashups: own footage from uploads, the camera and YouTube links with their file; moments found; three directions and ten comedy formats, own formats; commentary by one or two voices; effects, marks and instant replays; an editable timeline; a copilot that edits it on request; in six languages; rendered | Implemented & tested | with footage made for the tests, not a real match; naming moments, writing down speech and the copilot's AI only against stand-ins (need AI keys); **never run against YouTube itself** |
| Ready for other platforms: words, thumbnail and file for YouTube Shorts, TikTok and Instagram Reels; export history; the creator's dashboard | Implemented & tested | the AI writer and YouTube's counts only against stand-ins; **nothing was posted to the platforms**, and SceneAi doesn't post there for the creator |
| Finding videos: one's own moments across all mashups, used again without another analysis; links on YouTube by team, player, match or what happens; credit for reused videos | Implemented & tested | YouTube's results only against a stand-in; **never run against YouTube itself** (needs a key; without one, the page opens the search on YouTube) |
| Script check: 60 test requests in both languages, measured and scored by a second AI, models compared in Admin; fans rate their scripts | Implemented & tested | with stand-in writers and judges only; **no real model has been scored**. The Amharic requests need a native speaker |
| Notification emails | Implemented & tested | Transactional outbox on `notifications`, drained by the worker every minute with up to 5 attempts. Receipts and moderation notices go to every verified address; renders and battle results only when the user opts in; social activity stays in-app. Delivery via Resend **not integration-tested** |
| Push notifications | Implemented & tested | Web Push (VAPID, no vendor account): service worker, per-device opt-in in Settings, push outbox drained by the worker every 10 s, subscriptions limited to real push services (SSRF guard), dead ones pruned. Tested: real encrypted/signed delivery to a local push endpoint (decrypted in tests), the full Settings → follow → worker → push-service chain in Chromium, and the service worker displaying a pushed notification. **Not tested through Google/Mozilla/Apple push services** (needs a real device) |
| Terms of service | Draft | `/terms`, linked from sign-up, landing and Settings; needs counsel review like the privacy notice |
| Plans, credits ledger, quotas, packs, admin pricing, refunds (ledger side) | Implemented & tested | |
| Chapa checkout/webhook/verify/refund | Implemented, partly tested | our webhook + verification logic tested with stubbed HTTP; **never run against Chapa** |
| Stripe checkout/webhook/refund | Implemented, partly tested | signature verification tested; **never run against Stripe**; merchant-country eligibility applies |
| Local storage + signed URLs | Implemented & tested | |
| S3-compatible storage | Implemented & tested against moto | unit test plus the CI compose stack (seeding writes media to S3); not yet against AWS or R2 |
| Admin dashboard | Implemented, E2E-tested (moderation) | |
| Observability: logs, metrics, OTel, Sentry seam | Implemented; OTel/Sentry not integration-tested | API metrics at `/api/metrics`, worker metrics at `:9464/metrics`; request latency histogram, memory, CPU and event-loop lag per process; queue age, AI spend (24 h) and football freshness gauges; metrics endpoint tested |
| Alerting | Implemented & tested | 13 Prometheus rules (`infra/monitoring/alerts.yml`) with promtool unit tests, run in CI. Verified end to end locally: stopping the worker fired SceneAiTargetDown into Alertmanager after 2 min and it cleared on restart. **No receiver configured yet** (email/Telegram/Slack examples in `alertmanager.yml`) |
| Monitoring stack | Implemented & tested | `docker compose -f infra/monitoring/docker-compose.yml up -d`: Prometheus, Alertmanager and Grafana with the 35-panel SceneAi dashboard (docs/MONITORING.md); every query checked against live data; a test fails if the dashboard or an alert uses a metric the code doesn't produce |
| Amharic evaluation kit | Implemented & tested (dev provider only) | 100-case set (core, fictional-fixture context, fan briefs, safety probes), `eval:amharic run/sheet/score`, blind grading CSV, scorecard; **no real model evaluated yet** |
| Amharic interface | Implemented & tested; **Amharic not yet reviewed by native speakers** | Language switch (cookie, browser, profile), every fan-facing screen, API errors/validation/job messages, notifications and their emails in the recipient's language, Abyssinica SIL font; admin and legal text stay English. docs/LOCALIZATION.md |
| API capacity | Measured | `pnpm -F @sceneai/api load:test` on 20k posts; feed 5× faster after fixes; results and sizing in docs/API_CAPACITY.md |
| Render capacity | Measured | `render-bench` script; results and sizing in docs/RENDER_CAPACITY.md |
| Web capacity | Measured | `pnpm -F @sceneai/api load:web` against a production build; results in docs/SCALING.md |
| Scaling plan | Written | every part's limit, signals, a sizing worksheet and launch / derby-day examples: docs/SCALING.md |
| Accessibility (WCAG 2.1 AA, automated) | Implemented & tested | axe on 27 screens plus dialogs, desktop and mobile, in CI; manual screen-reader pass not done |
| Backups and restore | Scripts, runbook and drill tested | `infra/backup/`; drill verifies row counts, migrations, ledger trigger and constraints, runs in CI; scheduling and PITR are deployment tasks |
| Content Security Policy | Implemented & tested | nonce + `'strict-dynamic'` per request; 5 Playwright checks on dev and production builds |
| Docker images & compose | Implemented & tested in CI | the `docker` job builds both images, migrates and seeds inside the API image, boots the stack (Postgres, Redis, moto S3, API, worker, web) and smoke-tests API readiness, the web→API rewrite, FFmpeg/libass, espeak-ng and worker start. Not tested on a production host |
| CI pipeline | Implemented | GitHub Actions: `test` (typecheck, unit + integration tests on Postgres/Redis, web build), `e2e` (Playwright against API, worker and a production web build) and `docker` (image builds + compose smoke test) |

## Security hardening (2026-12-25)

What protects the site and what to do when something goes wrong is in [SECURITY.md](SECURITY.md).

- **Second sign-in step for the team.** Admins and moderators need a code from an authenticator app before any staff tool opens, in each browser, every 12 hours. It covers every way of signing in, because one place decides it for the whole app. Ten backup codes for a lost phone; `./sceneai second-step-reset` for an admin who lost both.
- **Packages.** `pnpm audit` named 12 known weaknesses in packages of other people (2 critical, 2 high, 8 moderate); now none. GitHub checks every day and whenever packages change, and emails when there is a new one.
- **Found in our own code, and fixed:**
  - Someone who knew a fan's password could move the account to their own email address for good. The old address can now take it back for 7 days.
  - Someone who signed up with your address before you did decided the password of the account you then confirmed. Each link now confirms its own sign-up.
  - After "sign out everywhere" or a password reset, access that had been renewed shortly before went on for up to 15 minutes.
  - A new password left older reset links and a pending email change working.
  - A moderator could suspend an admin through a report, and close reports about themselves.
  - A payment was compared by amount but not by currency.
  - The live site would have started with the example secrets from this repository.
  - The app's containers ran with more rights than they need; the development database and storage could be reached from the same network.
  - A picture that was cut off answered "something went wrong on our side" instead of saying what is wrong.
- **Two tests that keep watch:** one tries every route that takes an id as a stranger, from the app's own list of routes; the other types markup into every meme, bubble, chant and banner.
- **`./sceneai start` waits up to 15 seconds** for a port that is taken, before it gives up. The `docker` check on main failed after the script check was merged because something on GitHub's machine held port 443 for a moment.

## Script check (2026-12-25)

Which AI writes the best scripts for the money? Until now only a person reading many scripts could tell. The guide is [SCRIPT_CHECK.md](SCRIPT_CHECK.md).

- **`./sceneai script-check`** has the AI write 60 scripts, 30 in each language, the way fans get theirs. The program measures them (too many words for the time, wrong length, no action, the result missing…), and a second AI scores how funny, natural, true to the idea and well built they are, and whether they are disrespectful or make up facts.
- **The judge is tested first,** with a good script and five spoiled ones in each language. If it misses the insult, or two of the others, its scores in that language don't count.
- **Admin → Scripts** names the model to use, compares the runs, says what keeps a model from being ready for fans, and shows the scripts side by side. A difference that could be luck is called too close to call, and then the clearly cheaper model wins.
- **It can't run up a bill:** it stops at $10 or whatever `--max-usd` says, stops when the AI service keeps failing, and can't be started from the page. A run that was cut short is never called ready.
- **Fans rate their own script** in the video editor, in both languages, and without an account too. Admin sees counts only. Ratings are in the data export and go with the account.
- The app and the check now share one script writer, so the check can't drift away from what fans get.
- Found by the check itself: the development stand-in sometimes opened a match-result video with a conversation and left the score out. Fixed.
- Checked with stand-in models that differ in quality and price, with judges that are right, partly wrong and useless, and in the browser on a phone and a desktop. **Not yet tried** with a real AI, which needs the text key.

## Penalty shootout (2026-12-25)

Two friends, five kicks each. One hides where they shoot and where they dive and sends a link; the other answers kick by kick and sees each one played out by both their cartoon fans. The result becomes an animated video either of them can share. A reason to come back between matches, and it needs no outside service.

- **No luck in it.** Five spots; the keeper saves a shot only by going to exactly that spot. It ends as soon as one can't be caught. Level after five: the friend hides five more and the challenger answers. After ten each it can stay level.
- **Nothing gives it away.** What someone has hidden never leaves the server before the other has answered it. The challenger is told that it is over, not how, and watches the kicks first.
- **Without an account.** Whoever gets the link plays at once, with a name if they like. Signing up afterwards in the same browser puts the shootout into the account. A link is taken by the first person who plays; one sent to a follower is for that follower alone.
- **Where it is:** Battles, the Create button, the menu on a desktop, and "Your turn" on the home page. Messages come in the app, by push and in Telegram; the "Battles & badges" switch in Settings turns them off.
- **The video** is set up free from the real kicks: all of them, or those that mattered when the plan's length is too short, then the winner under confetti. Rendering costs the usual credits. Caption and commentary wait until the ball is there. Each of the two makes their own; both names are on the board, and someone who leaves the video or closes their account is no longer named. The words can be changed, the kicks can't.
- **Just for fun:** no money, no prizes, no points or badges.
- Limits: 20 open for each fan; one waits 14 days for the next step.
- Found on the way: a voice-over could make a video longer than the plan allows, because the room left was counted as if every scene faded into the next. Fixed.
- Checked with two fans and a visitor on 360-pixel phone screens and on a desktop, in both languages, by keyboard and with reduced motion, and with rendered videos in both languages. **Not yet tried** on real phones.

## Prediction league (2026-12-25)

Friends guess the scores of a football league's matches every week, and a table shows who knows football. Whoever comes last may get a video about it, made by one of the others.

- **Starting one** takes a name and a football league. Friends join with a link, which shows who asks, how it works and what joining means before they say yes; it works for people without an account too. Up to 50 in a league, 20 leagues for each fan.
- **Guessing** is tapping + and − until kick-off; it saves itself. One guess counts in all of a fan's leagues. 3 points for the exact score, 1 for the right result. Nobody sees another's guess before the match has started.
- **A week** runs from Tuesday to Monday, Addis Ababa time, so a weekend's matches and a Monday one belong together. Points are worked out from the results each time, never stored, so a corrected score corrects the table. Matches from before someone joined, postponed ones and ones decided without playing don't count.
- **Messages**, in the app, by push and in Telegram: about three hours before the first match that is still to guess (at most twice a week, never when everything is guessed), and how the week went once its last match is over. One switch in Settings turns them off.
- **The video.** Those who guessed and did better can make one for whoever came last, for two weeks. The form starts with the friend's real guess and the real result; the script may state only those. When posted, it goes to that friend, who can answer. **Anyone can switch off videos about themselves**, league by league, and the join page says so before they join.
- **Just for fun:** no money, no entry fee, no prizes, and the pages say so. Adding any would make it gambling in the eyes of the law; ask a lawyer first.
- The owner of a league can rename it, change its link, take someone out or delete it. When the owner leaves, whoever has been in it longest takes over.
- The demo content has such a league, with a finished week of sample matches.
- Checked with two fans on 360-pixel phone screens, and on a desktop, in both languages. **Not yet tried** with real matches or on real phones.

## Telegram sign-in (2026-12-25)

"Continue with Telegram" is the first choice on the sign-up and sign-in pages and in the box that asks a visitor to sign up before downloading or publishing. One tap, a name, and they are in: no email address, no password, no confirmation email. Email stays as the second choice. Off until the owner makes a bot.

- **The free video comes along.** A visitor who made a video and then joins with Telegram lands back at it, able to download and publish.
- **Messages in Telegram**, in the fan's language, with a picture and a button that opens the right page: a friend's answer, a finished video, match reminders and the result, and the rest of what push sends (badges stay in the app). The same switches in Settings apply, plus one for Telegram as a whole. If someone blocks the bot, nothing more is tried and Settings says how to turn it on again.
- **Fans who already have an account** connect Telegram in Settings with their password, or on the way in: tapping the button on a new phone and choosing "I have an account" connects the two.
- **Without a password**, changing the email address and deleting the account ask Telegram again who it is. An email address can be added at any time (needed to buy something, for the receipt), and a password after that. Telegram can't be disconnected while it is the only way in.
- **Safety:** only an answer Telegram signed for this site, minutes ago, to the browser that asked, once. The number, name and username are shown to nobody else, are in the fan's data export and go when the account or the link does. Photos and phone numbers are not asked for.
- Checked in a browser with a stand-in for Telegram, in both languages, and in the full production rehearsal. **Not tried:** Telegram itself, real phones, and browsers inside other apps (Telegram, Facebook, TikTok).

## Friend replies (2026-12-25)

Fans can tease each other back and forth with videos and memes. When posting, a fan can pick a friend it is for; the friend is told, finds it under "Your turn" on the home page and answers with a video of their own. The post page shows the whole back-and-forth and plays it through as one, ending with an invitation to keep it going.

- **Answers are linked.** A creation started from "Make your own reply" remembers the post it answers, also when a visitor signs up in between. It can still be posted on its own. If that post has been removed meanwhile, or is the fan's own, it is simply posted without the link.
- **Only to people who want it.** A video can be sent only to someone who follows the fan; unfollowing ends it. Who it was for is shown to the two of them and nobody else. "Not now" takes it off the home page without telling anyone, and it leaves by itself after seven days. One switch in Settings turns the messages off.
- **One message for each creation**, in the friend's language, in the app and (if they turned it on) on their phone. It is not emailed.
- **The line.** Up to 30 posts before and after the one opened. Where a post has several answers the line follows the fan whose turn it was, else the most liked one; the rest are listed as other answers. Hidden and removed posts, and those of suspended fans, are left out and the line stops there.
- **The script writer knows what it is answering:** the words of the video as it was posted (not later edits), treated as another fan's text: nothing in it counts as an instruction or a fact.
- Checked with two fans on phone screens from the first video to the answer, in both languages. **Not yet tried on real phones**, where the browser decides whether the next video may start by itself; if not, its play button is there.

## Final whistle (2026-12-24)

Fans hear about their own club's matches: a reminder in the hour before kick-off and the score at full time, in their language, in the app and (if they turned it on) on their phone. One tap opens a video about that match with both clubs, the real score and an idea that fits: a roast after a win, excuses after a defeat, an argument over coffee after a draw. The home page leads with the result for a day.

- **Nothing is made up.** The score comes from the football data only. A script about a match opens with its real score; one that names another score (not in the match data, nor in the fan's own words) is sent back once and then refused, with the credits returned. The same check covers memes and captions about a match.
- **Quiet when it should be.** No message for postponed, cancelled or awarded matches, for a match whose data is more than 45 minutes old (reminders), or for a result more than six hours after kick-off. One switch in Settings covers both messages.
- **Nobody hears it twice.** Messages go out 500 fans at a time; a run that breaks off is repeated and skips whoever was told. A match moved to another day gets a new reminder, one put back an hour doesn't.
- **Soon after the whistle.** While a league is playing its scores are fetched every two minutes (before: every ten). Phone notifications go out ten at a time.
- The switch "Match reminders" in Settings had been there from the start, but nothing ever sent one. It is now called "Matches" and does what it says.
- Found by the accessibility check on the way: the play button of a video in the feed showed its length but didn't tell screen readers. Fixed.
- Checked with the running worker on sample matches: reminder, final score, home page and video, on a phone in both languages. **Not yet tried with a real football data service** (needs the owner's key).

## Alerts by email (2026-12-24)

`./sceneai monitoring` now tells the owner: every alert goes to the address given at setup, through Resend with the site's own key, and a test alert shows at once whether that works. Two new rules watch what fails silently on a single server: a full disk (`disk_free_ratio`) and missed backups, on the server or in the backup bucket (`backup_age_seconds`). Restarts and updates by `./sceneai` don't cause emails. Tested with a stand-in mail server that requires encryption and the right key; **never sent through Resend itself**.

## Going-online kit (2026-12-24)

`./sceneai` and `infra/production/` put SceneAi on one server ([GOING_ONLINE.md](GOING_ONLINE.md)). Found and fixed on the way:

- `restore-db.sh` could not check a dump's checksum inside the database's own (Alpine) container, so restoring there always failed.
- With the web app itself open to the internet (as in the local stack), the API sees one address for everyone, or whatever address a visitor claims, so the limits on sign-ins and free videos don't hold. The front door sets the real address.
- A new site had no way to get its first admin (`make-admin.js`).
- Resend's explanation of a refused email was thrown away; it is now logged.
- `.env.example` said the built-in illustrator is refused in production; it is allowed.
- Two changes made quickly in the video editor were saved at the same time; on a slow connection the first one's late answer put the old scene length back on screen. The editor now saves one change after another.
- `backup-db.sh` left its half-written file behind when it failed, which would fill a full disk further.

## Screens (20 required)
Landing · Sign-up/Login (+ forgot/reset) · Onboarding · Home feed · Explore · Communities · Community detail · Battles · Battle detail · Profile · SceneAi Studio · Meme editor · Video wizard · Video editor · Render progress · My creations · Plan & credits · Notifications · Settings · Admin — **all implemented and wired to the API**, plus public post page, community rules, privacy, 404 and error pages.

## Changes on 2026-12-22

Built email verification, notification emails (outbox) and a draft terms page; added Playwright and Docker jobs to CI. Fixed while doing so: the API image could not write its storage/music cache as the `node` user; the web image ran pnpm through corepack at container start (network download); the Prisma CLI was a dev dependency, so `migrate deploy` in the image would have fetched an unpinned version; development logs were pretty-printed even into files (now JSON when not a terminal); Docker Compose ignored most provider settings. The first CI runs then caught three more, all fixed: `next build` refused the job-level `NODE_ENV=development`; `minio/minio` is no longer on Docker Hub (replaced by moto plus an `ensure-bucket` script); and the API image's build and runtime stages detected different OpenSSL versions, so `prisma migrate deploy` tried to download an engine at runtime.

## Try first, sign up later (2026-12-24)

Anyone can make and watch one short video without an account. Signing up is asked for when they want to download, share or publish it.

- **The way in:** the front page's buttons open the video wizard directly, in both languages. A shared video can be answered the same way. No session or cookie is made until they ask for the script.
- **What they get:** one video of up to 15 seconds, with the watermark and 25 credits to make and change it. A script that fails doesn't count.
- **What asks for an account:** download, share, publish, a second video, their own fan, their own voice and everything outside the video pages. The server refuses these too, not only the screen.
- **Nothing is lost:** the idea is kept in the browser, and the finished video moves to the account when the email is confirmed, even on another device, or when they sign in. Videos nobody claims are deleted with their files after 7 days.
- **What it can cost:** two settings cap free videos a day, for everyone (200) and per network address (30). `GUEST_VIDEOS_PER_DAY=0` turns the whole thing off.
- **Admin overview:** how many tried this week, and how many of them signed up.
- One new database migration.

**Limits:** the page has no download button for them and the server refuses the download, but a video that can be watched can be saved by someone technical; it carries the watermark. Clearing cookies gives another free video, within the daily caps. Someone who signs up later in a browser that has forgotten them can't claim the video.

## Fan chants: a crowd shouts your words (2026-12-24)

A scene can now be a **fan chant**: write a short call and answer, and a crowd of cartoon fans shouts and claps it to a drum, with the words lighting up on the beat. Your own fan leads with a megaphone.

- **Editor:** Narrator, Conversation or Chant per scene. Each line is the leader's or everyone's; the drum is steady or fast; the chant repeats up to three times. The scene becomes as long as the chant needs, and the editor says so when one is too long. A narrator's words turn into call and answer where they are short enough.
- **One tap:** "They chant" in Animated scene adds a ready-made one (5 in each language, our own words) in the stand or the street, to change.
- **A new format, Fan chant:** the script ends with a chant (60-second and 45-second videos have two).
- **Hear it first:** the editor's preview plays the same drum, claps and voices as the video.
- **Voices:** made by our own code from the built-in voices, so there is no new service or key; one voice-over credit, as before. The fan's own recording and My voice (as the leader) work too.
- One new database migration.

Fixed on the way: the threat filter missed "kill the referee" (and players, coaches, linesmen); it now blocks them, and still lets "that goal killed the game" through.

**Limits:** shouted in rhythm, not sung. The offline voices are robotic, and a crowd of them is a rough, buzzing roar; Azure's voices should sound more human (not tried: no key). Away from the stand and the street a chant is heard, not seen.

**To check:** by ear, by a native speaker, that Amharic words keep their right stress on the beat; so far the timing has been measured, not listened to. The ready-made Amharic chants need the same review as the rest.

## A friend's fan: argue with a real rival (2026-12-24)

A creator can now invite a friend to play the rival in a video. If the friend says yes, their own cartoon fan plays the other side in every animated scene, so the two of them argue on screen.

- **Inviting:** Video settings → A friend as the rival gives a link to send in any app (it shows a picture with the creator's fan). There is no search for people inside the app, so nobody can be pestered there. One invitation per video, for one friend, for 14 days; the creator can withdraw it.
- **Saying yes:** the invitation page (`/invite/<token>`) works without an account and shows who asks, a moving preview, the video's words now, and what a yes means. New people come back to it after signing up, designing their fan or signing in. Nothing joins by itself: the friend taps yes, with their own fan in the preview.
- **What the creator gets:** the design in that video only. No photo, and never the friend's own saved voice: a built-in voice of the kind the friend's fan was designed with speaks.
- **Leaving:** the friend can leave at any time (My fan → In friends' videos), and the creator can take them out. Their name goes from posts, previews and new renders are made without them, and a finished video that shows them must be rendered again before it can be posted. Copies already made or posted still show the fan, and the page says so before the yes. Deleting the fan or the account leaves every video.
- **In the feed:** a post whose video shows the friend names them, with a link to their profile, and they are told when it is posted.
- When both fans speak with the same built-in voice, the rival's lines are said a little lower so they can be told apart.
- Free, with no new service or key. One new database migration.

**Limits:** scenes without a rival in them (the minibus of our own fans, for one) don't show the friend; AI pictures and AI clips never do.

**To check:** the invitation's Amharic, by a native speaker; the phone's own share sheet, on real phones.

## My fan: star in your own videos (2026-12-24)

Everyone can now design their own cartoon fan once (**My fan**, `/studio/fan`), and that fan plays the lead on their side in every animated scene: the scorer, the keeper, the one at the coffee table, on the minibus, at the pundit desk, and the one who does the talking.

- **Choices:** 8 skin tones, 9 hairstyles (shuruba and locs among them) in 6 colours, beard, glasses, headwear (cap, beanie, kufi, headscarf, netela), top (club shirt, hoodie, jacket, Habesha cotton), bottoms, a club scarf and a voice. A preview moves while you choose, in the street and on the pitch; Surprise me picks one.
- **Everywhere at once:** the design is saved once and read live, so changing it changes every video's preview and next render. Finished videos stay as they are. Each video can switch the fan off (Video settings → My fan).
- **On the pitch** they wear the club's kit; a headscarf stays on, with long sleeves and leggings. Club colours always come from the video's club.
- **Voice:** new videos start with the fan's voice: a man's, a woman's, or the creator's own saved one.
- **Profile picture:** one tap draws the fan's portrait in the club's colours.
- **Where it is offered:** the Create menu, the new-video steps (what was typed is kept while designing), Video settings and Settings.
- Free, with no new service or key. The editor's timeline now draws animated scenes live, so it follows the fan, the shirt number and the celebration at once.

**Limits:** AI pictures and AI video clips are drawn by an outside service and don't show the fan. The fan is a cartoon made from fixed choices: no photo of anyone goes in.

**To check:** the Amharic names of hairstyles and clothes need a native speaker's eye.

## Talking characters (2026-12-23)

Cartoon fans now talk to each other. A scene can be a **conversation** between your fan and a rival instead of a narrator: up to 4 short lines, each in its speaker's own voice. In four places (coffee house, sofa, pundit desk, inside the minibus) they are seen talking: mouths move with the actual sound, the listener blinks, nods, laughs or shakes their head, and the words appear in a speech bubble with the speaker's club as they are said. The camera goes to whoever is speaking.

- **Scripts** end with the two fans talking, in every length; a Character episode is conversations all the way round the action.
- **Editor:** Narrator or Conversation per scene; who says what, line by line; "They talk" in Animated scene adds a ready-made exchange (32 written, English and Amharic) to change; the rival's voice and speech bubbles in Video settings. The preview shows the same mouths and bubbles as the video.
- **Voices:** the rival speaks in the free voice of the other gender unless one is chosen. The fan's own recording and My voice work too: the mouths follow whatever is heard. One voice-over credit per scene, as before. No new service or key.
- Videos have fewer, longer scenes (3 in 15 seconds, 5 in 30, 7 in 45), so a conversation has time to land, and the time it needs is taken evenly from the picture scenes. The wizard's price uses the same rule, so shorter videos cost a little less in voice-overs.

Fixed on the way: in square and wide videos a caption could cover part of the SIMULATION badge; and the editor's preview of a square video was cut off at the sides on phones.

**To check:** the built-in voices are still robotic until Azure Speech is set up, which matters more now that characters speak. The Amharic lines need a native speaker's eye, like the rest.

## Sharing that brings people in (2026-12-23)

A shared post used to look the same as every other SceneAi link: the general title, no picture. Now Telegram, WhatsApp, Facebook, X and other apps show the post's own title, words and picture, in its language, and nothing once it is removed or hidden. Finished videos and memes can go straight to other apps from the phone's share sheet (render page, My creations, meme editor), not only by downloading. And a shared post has a **Make your own reply** button: it opens the Studio or video wizard with the rivalry already set, from the other side, and something to answer. A new fan who follows it ends up there after signing up, even when the confirmation email opens in a different browser than the link, which is usual on phones.

Fixed on the way: a sign-in link could send people to another site (`/login?next=/\evil.example` passed the old check); shares of removed posts were still counted; and a signed-out fan sent to sign in lost the rest of the address (`?reply=…`).

**To check once the site is online:** the real apps can't reach a computer at home, so send a post to yourself in Telegram and WhatsApp. If a preview looks old, Telegram's @WebpageBot refreshes it. Set `APP_URL` for the web app to the public address.

## My voice: save your voice once (2026-12-23)

Creators can save their own voice once and have AI speak their scripts in it, in Amharic and English (**Settings → My voice**, then "My voice" as the narrator). They record a consent sentence and a short text live, on a phone or computer; the voice service makes a copy; every new voice-over in that video uses it, for the same credits as any voice-over. Only the project's owner can use their voice. Videos say AI VOICE. The sample is deleted as soon as the copy exists. Deleting the voice, replacing it or deleting the account deletes the recordings at once and the service's copy in the background, retried until it is gone.

It is off by default (`AI_VOICE_PROVIDER=none`). With `azure` it uses Azure personal voice, which Microsoft must approve first. In development a robot stand-in speaks. **Not tried against the live service.** Open questions only the live service can answer: whether it accepts a consent sentence read in Amharic (no official wording was found; ours is a translation, and creators are told to record in English if it is refused), how natural the Amharic sounds, and the price. The spoken voice can't sing; lyrics can be spoken over a beat.

**Fixed on the way, in the recorder that was already live:** a recording of 3 s or more with no silence at its ends (talking at once, or a noisy room) was refused after 30 s as unreadable. FFmpeg 6 never finishes when trimming and levelling run together; they now run one after the other.

## Renamed to SceneAi; the video editor on phones (2026-12-23)

The product is now **SceneAi** everywhere, in both languages (it was Chewie AI, and Rivalry in the code). People see it in the logo, page titles, install name, emails, notifications, video and meme watermarks, downloads, payments, legal pages and the AI writer's instructions. In the code it is the package names (`@sceneai/…`), services, queues, metrics, alerts, the Grafana dashboard, `SCENEAI_…` settings, the database, the storage bucket and the demo logins. "Rivalry" stays only as the ordinary word (a football rivalry, the *rivalry joke* content type). Existing local stacks: see "Moving a local stack from the old name" in ENVIRONMENT_SETUP.md. Kept on purpose: the `rv_` cookie names and payment reference prefix, so nobody is signed out and old payments still match. The Amharic sentences now carry the name in Latin letters and need a native speaker's review.

On phones, the video editor's "Your last render is ready" card no longer squeezes its text into a narrow column, the logo is a ball again (it showed as a square), scene lengths in the timeline aren't covered by the "Animated" label, and the header fits a 360 px screen.

## AI video clips per scene (2026-12-23)

Scenes can now be real AI video, not only animations and pictures. Where an AI video service is set up (`AI_VIDEO_PROVIDER=openai`, OpenAI's Sora), a scene's **AI video clip** button films the scene from its words: a 4, 8 or 12-second clip, whichever is the shortest that covers the scene, for 8 credits a second (an admin can change the price). It starts from the scene's own drawing, so the clip keeps the video's cartoon cast and colours. It never starts from a photo a fan uploaded, and the prompt forbids real people, likenesses, crests, logos, text and dialogue. A clip plays as the scene's footage in the preview and the render: full-frame, cut to the scene's length, without its own sound (the video's voice-over, music and effects play over it), and badged **AI VIDEO**. The credits are charged up front and refunded if the service fails or declines the scene. Only the request that starts a clip is retried, never one that would make a second, paid clip. Without a service the button is hidden (`none`, the default). In development a labelled test pattern stands in (`dev`, refused in production), so the whole flow can be built and tested without a key. **The OpenAI adapter is tested against a stubbed service only: it has not been run against the live API**, which needs a key and, at OpenAI, a verified organisation. Real players' photos are not supported: making a real person do or say something they didn't is a deepfake, and the service refuses real people's likenesses anyway.

## Action to the last second; a cleaner screen (2026-12-23)

An animation used to stop at the end of its beat (about 3 s) while scenes run up to 6 s, so for the rest of the scene the frame held still under the captions and ticker. Now a longer scene goes on to the moment's next beat: the shot, then the scorer's celebration and the beaten keeper. It skips a beat the next scene already shows and never starts one with less than a second left. The render, the editor's preview and the sound effects all play the same sequence. After a script ends, the camera keeps pushing in slowly, so no animated frame is ever frozen. **Video settings → Screen text → Clean** removes the ticker, labels, VAR stamp and "tag a rival" from the matchday look and keeps the captions. The editor's preview also stopped playing the sticker pop on animated scenes, which the render already didn't. Fixed on the way: the home feed's LIVE badge pulsed its text down to 2.4:1 contrast (WCAG AA needs 4.5:1), which the axe audit caught only when it sampled mid-pulse; the text now stays at 5.35:1 and a dot beside it pulses.

## Every scene animated by default (2026-12-23)

A whole video is now a simulation by default. **Visuals & voice** animates every scene that has no picture yet from its words, the same way as Redraw (a shot plays the shot; with nothing to go on, the fans' reaction to the video's own moment), for free: only the voice-overs cost credits, and the button says "free" when that's all there is. A render animates whatever is still missing the same way. AI pictures stay a choice: **Video settings → Scene visuals → AI pictures** (credits per scene, with the illustration style), and the estimate, the wizard's cost breakdown and the button price follow the choice. Scenes grow to their animation's length only while the video stays within its length (the rule voice-overs already used). Fixed on the way: in a render, a scene's voice-over was made from a stale copy of the scene, so a short line could shrink a scene that animating had just lengthened; a test shows it failing before the fix (1500 ms) and passing after.

## Animations fill the frame (2026-12-23)

Animated scenes now fill the video's shape. Before, the matchday look (the default) put an animation in a small tilted card on the club-colours backdrop, and in a portrait or landscape frame the square stage left flat bands of colour. Now the engine works out which part of the world each frame shows and draws the set out to it: a portrait frame sees a tall stand above the pitch, a landscape one a long stand; walls and floors, the street's houses, the skyline and the terrace's back rows (behind a flag that now runs the full width) all reach the edges. In the matchday look an animation plays over the whole frame under the labels, captions and ticker, with the SIMULATION badge above the ticker; picture scenes keep their sticker and its pop. The editor's preview does the same. Rendering got faster: a 20 s 1080×1920 video of six animated scenes takes 20.1 s instead of 25.6–26.0 s.

## Your banner in the animations (2026-12-23)

Fans can hang their own picture inside the animations. **Video settings → Your banner** takes one picture per video, and it appears in every animated scene where a real banner would be: over the front of our stand in every pitch moment, under the café TV, above the sofa, on the studio's side screen, held up by the terrace crowd, on the side of the minibus, strung across the street. Never on a person: it is drawn behind every player and fan, and not on the TV inside a scene. Its frame takes the picture's shape inside each spot, so a word banner shows whole; the studio screen letterboxes it. Upload, change or take it down at any time; the preview, new scene pictures and the render all use it. The settings say plainly: only pictures you have the right to use (no official crests, sponsor logos or other people's photos without permission).

Found on the way: the frame rasteriser (resvg 2.6) draws PNG and JPEG but silently draws nothing for WebP, which is how scene pictures are stored; banners are therefore stored as JPEG (PNG when transparent). Only an embedded PNG/JPEG or a web address is ever drawn (a `javascript:` or SVG address is ignored), and addresses are escaped.

## Your own voice (2026-12-23)

Fans can now voice a scene themselves. **Record my voice** opens a recorder with the scene's line to read (Amharic or English): the fan confirms it is their own voice (nobody else's, no impersonation), records up to 20 s with a timer and a level meter, plays the take back, and uses it or records again; or uploads a recording (MP3, M4A, WAV, OGG, WebM). The server trims the silence at both ends, levels it to the generated voices' loudness (−20 LUFS) so it sits the same under the music and the action, and stores it as WAV; the scene grows to fit the line where the video's length allows, and the renderer speeds up (at most 1.5×) whatever still overruns. It's free. A recording stays when the script is edited or the video's voice changes (a generated voice-over is cleared, as before); **Remove** takes it off; **Generate · 1 cr** still makes a synthetic one.

Safety: the fan's confirmation is required by the API and recorded in the audit log. Files are read only from five audio containers, with FFmpeg restricted to the local file: a playlist or concat list that points at other files, an image or text is refused, as are silence, over-long takes and other people's videos (all tested). Fixed on the way: the site's `Permissions-Policy` header turned the microphone off on every page, so recording could never have worked; it now allows the site itself (`microphone=(self)`), still not embeds. The intake trims silence with peak detection: FFmpeg 6's default RMS detector trimmed MP3s (which begin with encoder padding) to nothing.

## Off the pitch, and Redraw animates (2026-12-23)

Videos leave the pitch. Six **fan scenes** act out where fans actually live the game: a coffee-house watch party round the jebena (the TV plays the goal; their fan sprays his coffee), two friends on a sofa (popcorn everywhere), a pundit desk (ours laughs at the replay, theirs gives up), the terrace (a drummer on the beat, scarves, a giant flag), a minibus of fans on the way to the match, and a street party with confetti while a rival slinks past. Same original cartoon people, same SIMULATION badge, the clubs' own colours. The TVs are real: they play a pitch moment with the same engine, and its sounds come through the set while the room cheers, groans, drums and honks on cue. The editor's **Animated scene** dialog now has *On the pitch* (three scenes) and *Off the pitch* (one); the AI writer adds a fan scene to videos of 4+ scenes (the offline writer picks one that suits the moment: a goal sends the street out, a rival blunder sets the sofa off).

**Redraw animates.** Redraw (and Draw on an empty scene) no longer makes a still picture: it reads the scene's description, caption and voiceover and turns it into the animation that shows it, free and instantly. A shot plays the shot with the keeper and crowd reacting; a corner set-up plays the set-up; a coffee house plays the watch party; with nothing to go on, the fans' reaction to the video's own moment. Every animation's own words map back to it exactly (78/78 in English and Amharic, tested), and the new **Animation** menu changes any animated scene to another. AI pictures are still made for scenes without one when the fan generates the video's visuals.

Fixed on the way: resvg (the rasteriser) crashed the process on some frames, first with the stage's clip path, then with any faded (`opacity`) layer at the frame's edge; the engine now paints over the overflow and fades with fill and stroke opacity, and a test forbids the attribute. CI's media toolchain step once hung for 10 minutes on a stalled Ubuntu mirror; apt now times out each request after 30 s and retries.

## The action makes its sound (2026-12-23)

Animated scenes now sound like football: the kick, the header, the glove, the net, the referee's whistle, the dribbler's touches, and the crowd roaring or groaning as the moment turns, each on the frame it belongs to. The cues come from the animation itself and every sound is synthesised in the app (no samples), so the editor's preview plays exactly what the video will. In the render they form one effects track, mixed with the music under the voice; fans can switch them off or change their volume in Video settings. Cost: a 60 s 1080p video with 40 % animation renders in 60.5 s two at a time (59 s without), i.e. no meaningful change.

## Fan choices in pitch moments (2026-12-23)

Fans make the moments theirs. In **Video settings → Your player in pitch moments** they pick their player's shirt number (1–99, or automatic) and celebration: arms up, knee slide, airplane, shush the rival fans, or a dance. It applies to every animated scene in the video, so the player looks the same in every beat. Each animated scene also has a **camera**: match view, close-up on their player, or wide. The preview shows every choice at once, and the render uses the same choices. A number, never a name, on purpose: a name in a club's colours could pass for a real player. The settings tab is now called "Video settings" (it was "Voice, music & captions", which no longer described it). Poster frames (timeline thumbnails) are drawn when a moment is added; they don't redraw when the choices change later.

CI caught two older bugs while testing this, both fixed: changing any one video setting reset the look to Matchday (and now the shirt number to automatic), because an edit was checked against a copy of the settings schema that filled in defaults for fields it didn't send; and two settings saved at the same moment could undo each other (now read and written under a row lock).

## Five more pitch moments (2026-12-23)

**Corner header**, **own goal**, **nutmeg**, **red card** and **last-minute winner** join the six earlier moments in the editor's picker and the AI writer's choices; each plays as three animated beats in English or Amharic. The engine learned what they need: jumping and heading, a knee slide, walking, pointing and laughing; a referee who dresses apart from both clubs and raises a red card; passes that end at a moving player's feet; a corner flag; and words that read the same in every language ("OLÉ!", a 90+4' clock that stays on screen). Team-mates now wear different numbers. Each was checked frame by frame and in a real render.

## Scaling plan and settings (2026-12-23)

docs/SCALING.md says how each part grows, what to watch and how big to go, with worked examples for a launch and a derby day. The web app's capacity was measured for the first time: a page costs 3.5–9 ms of server CPU, and passing an API call through the web's `/api` proxy about 0.5 ms (routing `/api` straight to the API at the load balancer saves it). Three settings make the plan possible:
- `WORKER_QUEUES` lets a worker take only renders, or only AI jobs, so the two scale apart (one worker took every queue before).
- `MEDIA_CONCURRENCY` sets how many script, picture and voice jobs a worker runs at once (fixed at 4 before).
- `DATABASE_POOL_MAX` sets each process's database connections (fixed at 20, so PostgreSQL's default 100 ran out at the sixth process).
`RENDER_CONCURRENCY` and the new settings are now passed through Docker Compose; before, setting them in `.env` had no effect in Docker.

## Movement first: animated scenes (2026-12-22)

Scenes are no longer only pictures. A **simulation engine** (`packages/shared/src/sim.ts`) acts out football with original cartoon players: posed limbs that blend from one pose into the next (a wind-up swings into a kick), running, celebrating and despair as live cycles, a ball on curved flights with spin, trail and shadow (or at a dribbler's feet), impact bursts, a "?" for a miss, a flash for a goal, camera zoom, pan and shake, and crowds that cheer or groan by club. The six pitch moments are now three animated beats each.

- **In the video:** the render worker draws every frame of an animated scene on worker threads and streams it into FFmpeg; in the Matchday look the animation plays inside the sticker. Every picture scene moves too: its sticker pops in and floats. Measured cost: a minute of 1080p with 40 % animation takes about a minute to render two at a time on 4 vCPU; without animation, the same as before (docs/RENDER_CAPACITY.md).
- **In the editor:** the preview plays animations live with the same engine, colours and cast as the render, and stickers pop and float as they will. Animated scenes are marked in the timeline; drawing a picture or using your own replaces the animation.
- **From the storyboard:** the AI writer puts one scene on the pitch (two in longer videos): that scene becomes the moment's key beat, animated, with its poster drawn for free (one fewer picture to pay for). Always framed as an imagined, labelled simulation, never as something that happened or about a real player.

## Pitch moments (2026-12-22)

In the video editor, **Pitch moment** adds three scenes after the selected one (set-up, the moment, the reaction) for a simulated penalty miss, screamer, last-ditch tackle, keeper save, open-goal miss or VAR offside. They are drawn in the app (free, no AI service) with **original cartoon players** in the video's club and rival colours: your club plays the hero, the rival takes the blame. No real people, faces, names or crests; every picture carries a SIMULATION badge (ምናባዊ ትዕይንት in Amharic videos), and captions and narration come in the video's language. Uploading a real player's photo to make them appear to do or say something was deliberately not built: it would create fake footage of real, identifiable people.

## Matchday Slam: the default video look (2026-12-22)

Every video now has a signature look, built in the renderer (FFmpeg + an ASS overlay script) and mirrored in the editor's preview: the video's club and rival colours split along the brand's lime slash, each scene's picture as a tilted sticker, captions that slam in word by word with the last word highlighted, a slash wipe between scenes, a live-banter label with the clubs, per-scene progress bars, a banter ticker, a "VAR check" card before the punchline and a "Tag a rival" call at the end, in English or Amharic. It adapts to any club: colours too close together (or close to the slash's lime) give way to the rival's second colour, chalk or ink; a video with no club uses the brand's green and ink. "Classic" (full-frame pictures, plain captions) stays available per video. The design directions were compared on a canvas before choosing.

## Any image service (2026-12-22)

- **Images:** `AI_IMAGE_PROVIDER=openai-compatible` works with any service that offers OpenAI's Images API (`AI_IMAGE_BASE_URL`, `AI_IMAGE_API_KEY`, `AI_IMAGE_MODEL`), for when OpenAI's organisation verification isn't possible. Pictures may come back inline or as a link; refusals log the service's reason and the setting to check.
- **Video editor:** the "N visuals … still to make · you have N" line now updates as soon as a scene is drawn or credits are spent.

## Followed posts keep their place (2026-12-22)

On a busy feed, a post from someone you follow dropped below the ranked cut after about 15 hours, behind any brand-new post. Followed posts now age more slowly, and a fan's latest 30 from the last 48 hours always make the ranking. Also: OpenAI image errors now log OpenAI's reason and what to check (organisation verification, model name, key) instead of "The AI service is having a moment".

## Soak test (2026-12-22)

300 different fans used the app for 30 minutes across three API processes (≈150 requests/s, 269,160 requests): no errors, no memory or Redis growth, steady response times (feed p95 31 ms). It found one real bug, now fixed: when a fan's 15-minute access token expired, public pages answered as if they were signed out until the next request, which made scrolling repeat posts; the API now asks the app to refresh first (`session_expired`). Details in docs/API_CAPACITY.md.

## Feed ranking (2026-12-22)

The feed no longer ranks only the 400 newest posts: a database-maintained, indexed hot score finds the best posts site-wide, each fan also gets the latest from people they follow, their communities, their club and rivals, and opening the feed saves the order so scrolling never repeats or skips (docs/API_CAPACITY.md has before/after figures). Found while load-testing it: the first version saved a new copy of the ranking on every open (≈1.5 GB in Redis per 10 minutes at full load) — now one copy per fan; and the "Latest" tab loaded each fan's follows and clubs without using them.

## Monitoring stack (2026-12-22)

One command now runs Prometheus, Alertmanager and Grafana with a ready dashboard (docs/MONITORING.md). Added request-latency and process metrics (memory, CPU, event-loop lag), two alerts (slow API, stalled process) with tests, and CI checks for the Alertmanager config, both Prometheus configs and the compose file. Found while building it: Node's event-loop sampler reports the sampling interval itself (an idle process read 20 ms of "lag"), now subtracted; and an error-rate panel showed "No data" instead of 0% when nothing failed.

## Amharic interface (2026-12-22)

The whole fan-facing web app now runs in Amharic or English (docs/LOCALIZATION.md); 1,383 strings, exportable as a CSV for native-speaker review. Every email (sign-up confirmation, password reset, email change, notifications) and push message follows the recipient's language; sign-up records the language the person was using. Interface font is Abyssinica SIL; captions keep Noto so exports don't change. Found and fixed along the way: Zod's eval probe ran before its no-eval setting in the production bundle, a CSP violation on sign-in caught by CI (now set by an inline nonce'd script before any bundle); the Amharic font rule was forced on every descendant and overrode meme-preview fonts; a battle entry without a vote count showed "null votes"; the logo's accessible name lost its visible word in Amharic (axe).

## Push notifications (2026-12-22)

Web Push for renders, battles, comments, follows, receipts and moderation notices. Found and fixed while building it: the strict CSP (`'strict-dynamic'`) would have blocked the service worker — browsers ignore `'self'` for workers under it — so the CSP now has an explicit `worker-src 'self'`; and subscription endpoints are client-supplied URLs the worker POSTs to, so they are restricted to the real browser push services; and the app had no web app manifest, which iPhones require (installed to the Home Screen as a standalone app) before they allow push — added, with 192/512 px icons.

## Amharic evaluation kit (2026-12-22)

Built the tooling for B2 (docs/AMHARIC_EVALUATION.md). Exercised end to end with the offline provider (run of 100 cases, blind sheet from two runs, scorecard from synthetic grades). Real results need provider keys and native-speaker graders.

## API load test (2026-12-22)

First load test of the HTTP API (docs/API_CAPACITY.md). Found and fixed: the feed issued two queries per post and loaded 400 full rows per request (now batched, slim-selected and cached briefly: "For you" went from 62 to 355 req/s at 50 connections); simultaneous first reactions by one fan returned 409 (now an atomic insert, with a regression test that fails on the old code).

## Email change (2026-12-22)

Users can change their email from Settings. Found and fixed while building it: the account-deletion cleanup for the new table was first inserted into the onboarding transaction (the same anchor line appears in both), which would have deleted pending changes and verification and reset links whenever someone finished onboarding; a test caught it before commit.

## Account enumeration closed (2026-12-22)

Sign-up no longer reveals whether an email is registered (previously 409 `email_taken`). Found and fixed while doing it: a username-taken check that ran only for new emails would have reintroduced the leak (an existing email with someone else's username answered differently), so usernames are now checked before the email is looked at.

## Launch hardening (2026-12-22)

H4, H6 and H7 from RELEASE_READINESS.md. Found and fixed on the way: job, render, AI and football-sync counters were recorded in the worker process but only the API served metrics, so alerts on them could never fire (the worker now serves its own `/metrics`); the 24 h AI cost query had no supporting index on `generation_jobs.createdAt`; Zod's JIT probe would have reported a CSP `eval` violation on every page (Zod now runs jitless in the browser); a Playwright test had the base URL hardcoded.

## A port that is taken during the start (2026-12-24)
- Found by the `docker` check on main after the alerts were merged: Docker could not open port 443 because something on GitHub's machine held it for a moment. The same commit passed on a second run; which program it was is not known, because the log did not say.
- `./sceneai start` now looks for programs on every address of the server (before: only 127.0.0.1), names the one that uses the port, and tries again for about 30 seconds.
- Found while testing that: after such a failure Docker later starts the front door without its ports, so a second `./sceneai start` said "ready" while nobody could reach the site. The front door is now made anew in that case. Its certificates are kept.
- Found by the `docker` check on that fix: the nightly backup service sometimes (about 2 in 100 starts) missed that a fresh backup was there and made one more. Harmless, and fixed.
- The rehearsal takes the port on purpose, before and during the start. By hand: with the port taken all the time, the start gives up after about a minute and says why; the next start works.

## Audit log (2026-12-21 milestone)

**Design quality gate** — reviewed every screen at 1440×900 and 390×844. Fixed: landing hero overflow on desktop and mobile (grid `min-w-0`), headline highlight spanning wrapped lines, live-preview badge covering meme text, responsive utility conflicts leaking desktop buttons onto phones (added `tailwind-merge` to `cn()`), animatic preview collapsing to zero height, cramped fixture cards in the right rail (short codes + icon sample marker), ragged creations grid (uniform thumbnails), half-empty community page (About + rules rail), crushed editor titles on mobile, meme watermark overflow and collision with the headline template, small video captions.

**Functionality audit** — traced registration → onboarding → creation → video → render → publish → community → battles → billing → admin in Playwright. Fixed: missing illustration-result endpoint and saved-background preview, missing storyboard rewrite, no music preview, video length overrun from long voiceovers (time-fitting + duration budget), wrong stored video duration, dead links prevented (community rules & privacy pages), community battles not gated to the Community plan as advertised.

**Production readiness** — see RELEASE_READINESS.md. Fixed in this pass: cross-account idempotency-key reuse in the ledger, access tokens surviving logout-everywhere/password reset, password reset missing, phone-number moderation false positive, unprotected metrics, missing CSP, S3 presign host inside Docker.

## Database changes this milestone
`init` (all domains + ledger trigger + CHECKs), `payment_external_ids`, `user_points`, `password_resets`.

## Known issues
- Amharic comedy quality and the Amharic interface text are unverified by native speakers.
- Two OpenAI models that are still the defaults no longer exist, by [OpenAI's list](https://developers.openai.com/api/docs/deprecations): `gpt-image-1` for pictures (since 23 October 2026) and `sora-2` for AI video clips (since 24 September 2026, with no successor). With OpenAI, pictures need a current model in `OPENAI_IMAGE_MODEL`, and AI video clips don't work. The built-in illustrator and animations are not affected.
- Prediction battles settle only when the provider reports a final result; with the sample provider this happens on its synthetic schedule.

## Next priorities
1. Owner: provision credentials and run live checks for an AI text provider, API-Football, Chapa, Resend and S3/R2 (then Azure Speech and OpenAI Images).
2. Owner: native-speaker review of the Amharic comedy (evaluation kit) and the Amharic interface (`pnpm -F @sceneai/web i18n:export`); legal review.
3. Owner: on the server, run `./sceneai monitoring` and check that the test alert arrives.
4. Engineering: render-worker autoscaling once hosting is chosen; OTel/Sentry backends; a load test against the production hosting once chosen.

## Clip mashups (2026-12-25)

A creator's own football videos become one funny video: upload files, record a reaction, start from a YouTube link, pick the kind of joke, change anything on a timeline, make the video. The guide, with what comes next, is [CLIPPING.md](CLIPPING.md).

- **Three kinds of source, one list.** MP4, MOV, WebM and AVI in parts of 4 MB, so an upload that stops goes on where it was. The camera with pause, a second take and a preview. A YouTube link brings its title and picture; the file comes from the creator, because YouTube forbids downloading.
- **Moments** are found by what can be measured: roars, sudden noise, movement, camera changes, the close-up after a big moment. An AI that sees and one that listens add what happens and what is said, when their keys are there. Without them the page says so, and the creator can name moments.
- **Similar, opposite, chaotic** really give three different videos from the same moments. A reaction goes right after the most embarrassing one. Another cut never uploads or analyses anything again.
- **The timeline** is what gets made: order, length, speed, zoom, freeze, transitions, captions, effects, each clip's sound. Undo, saving by itself, and two open tabs that can't overwrite each other.
- **Rights first.** Nothing is taken before the creator says they may use it. Nobody is named from their looks, no scores are made up, and nobody's face is changed.
- Found on the way and fixed: cancelling a job that was still waiting now gives the credits back at once instead of when its turn came.
- Found by comparing the preview with the finished video: captions came out a third smaller than shown, the slow zoom went into a corner, and after a jump the preview could show the picture from before. All three are fixed; the caption fix also makes the video editor's own preview show the size that is rendered.
- Found by testing what phones really store: HDR footage came out grey and dark, and HD footage got a slight tint next to a camera recording. Every video is now brought to the same colours first.
- **Not yet tried** with real match footage, a real AI, YouTube itself, or a real phone.

## Comedy formats and voices for mashups (2026-12-26)

The third phase of [CLIPPING.md](CLIPPING.md): not only which clips, but how the joke is told.

- **Ten formats,** each with its own story, order, words, pace and look, from "Expectation vs reality" to a countdown to the week's worst moment. Any of them can be changed and kept as one's own.
- **Commentators.** One who has had enough, or two who argue round by round until the verdict. Every line can be rewritten and heard before the video is made; it is paid for once. They are narrators, never a real player or coach.
- **More to do with a clip:** jump in, slow motion on the moment, shake, a circle or an arrow, an instant replay, shouted and meme captions, and one point per clip that says where to look. "Do what suits it" picks by what happens.
- **Reactions where they fit:** the editor compares what is said and felt in a recording with every clip and offers the best places.
- Found by comparing the preview with the finished video: every straight cut made the video a frame shorter than its timeline, and a caption changed too early in a transition. Both are fixed; the lengths now agree to the frame.
- Found by measuring colours: a clip with a circle, an arrow or the replay sign came out darker than its neighbours. The picture now stays as it is, and only the drawing is converted.
- Found by measuring the voices: Amharic lines took half as long again as expected, so some were cut off. Their length is now estimated by syllable. Real voices will differ a little; the editor warns when a line doesn't fit.
- **Not yet tried** with Azure's voices, a real match, or a native speaker's ear for the Amharic jokes.

## The copilot for mashups (2026-12-26)

The first part of the fourth phase of [CLIPPING.md](CLIPPING.md): asking for changes instead of making them.

- **One sentence makes a first cut,** and the next ones change it: funnier, a better ending, another moment, shorter, two commentators, no music, these words on that clip. In English and Amharic.
- **It edits the real timeline.** The answer lists what was done and what couldn't be; everything can be taken back, and what is on the timeline is what gets rendered.
- **It works without an AI,** by the app's own rules, for nothing. With one it also writes new words; a request then costs 1 credit, and nothing when nothing changed.
- **It never makes or posts the video by itself,** and never touches words a creator wrote unless asked to.
- Found by the tests: "Take back" stayed on the page after a change by hand, though it couldn't work any more; "end on the fans' reaction" in Amharic ended on any reaction; adding a clip on a plan's longest video shortened the others without saying so. All three are fixed.
- **Not yet tried** with a real AI, or by a native speaker of Amharic, whose way of asking the rules may not know.

## More languages for mashups (2026-12-26)

The second part of the fourth phase of [CLIPPING.md](CLIPPING.md#languages): the same cut, told for somebody else.

- **Six languages:** English, Amharic, Afaan Oromo, Arabic, French and Spanish, whatever language the creator reads the app in. Each has its own captions, commentary lines and sayings instead of a translation.
- **Changed at any time,** in Style, by asking the copilot, or by its button. The clips stay as they are, nothing is analysed again, and what a creator wrote stays in the language they wrote it in. It can be taken back.
- **Spoken, too.** Azure has natural voices for all but Afaan Oromo; that one is spoken by the built-in robot voice, and the page says so.
- **Arabic** runs from right to left in the captions, the preview, the timeline, the finished video and the post.
- Found by looking at the first Arabic video: the usual Arabic font, Noto Sans Arabic, draws an empty box in every "لا" when FFmpeg writes it. Captions in Arabic are in DejaVu Sans now, and the image check looks for it.
- Found by the browser test, and older than this change: up to 45% of planned cuts came out one to four milliseconds longer than asked for. Where that was all the plan allows, "Make the video" stayed switched off until something was trimmed by hand. Cuts now end at or before the limit, and the tests no longer allow for more.
- **Not yet tried** with native speakers. The words were written by the development team; Afaan Oromo above all needs one before it is promoted.

## Updates nobody notices (2026-12-26)

`./sceneai update` promises that visitors wait a moment instead of seeing an error. GitHub's check of the last merge found one who did see one. Three causes, all measured before and after:

- **The API closed its database before its door.** Whoever came in between got an error page. It now closes last.
- **The web server often didn't stop** until it was killed ten seconds later, with somebody's page half sent: in 3 of 8 restarts under constant visits. The front door kept connections open for the next visitors; it now opens one for each. 8 of 8 restarts then took a fifth of a second and nobody noticed.
- **Whoever watched a video being made kept the API from stopping.** That stream is now ended, and their page goes on asking by itself.

The rehearsal now also fails when any part has to be killed, and says which visit failed.

## Ready for other platforms, and the dashboard (2026-12-26)

The third part of the fourth phase of [CLIPPING.md](CLIPPING.md#ready-for-other-platforms). For every finished video, not only mashups.

- **Under the finished video:** whether it fits YouTube Shorts, TikTok and Instagram Reels, with one button to make it upright; a title, description and hashtags in the video's language; a thumbnail with a few big words; the file; and the link of the post it became.
- **Free without an AI.** With one, new words count as one of the day's texts, and made-up scores are refused.
- **A dashboard** of what was made, how long it took, what it used, favourite templates and where every video went. Creator Pro and Community see which comedy format goes down best.
- **YouTube's views, likes and comments** for linked posts, where the site has a key, under YouTube's rules: as they are, and gone after 29 days unless read again. The terms and the privacy page now say so, and link to YouTube's and Google's own, which YouTube asks of every app that uses its API.
- Found by looking at the first thumbnails: the captions burnt into the video showed through behind the big words. Thumbnails of mashups now come from the creator's own footage.
- Found by the browser test: after "Make it upright", the new video's page said it was the old one.
- **Not built:** posting for the creator. Each platform wants an app it has approved, with the creator's sign-in.
- **Not yet tried:** a real post on each platform with these words, and the words in the five languages other than English by somebody who speaks them.

## Finding videos (2026-12-26)

The last part of the fourth phase of [CLIPPING.md](CLIPPING.md#finding-videos), and with it of the whole plan there.

- **One search, two answers kept apart:** moments in the creator's own videos, whose files are here, and links on YouTube, whose files are not. In English and Amharic, understood by rules: clubs by every name fans use, what happens, moods, names.
- **A video used again** in another mashup brings its file, its moments and the labels its creator gave them. Nothing is uploaded, analysed or charged again.
- **YouTube allows a site 100 searches a day,** so they are asked for by a button, remembered for six hours, limited per plan and counted for the whole site before they are spent. The dashboard shows how many are left.
- **Free to reuse:** videos under Creative Commons are marked, and the words a finished video is posted with name the ones in it.
- **What YouTube says is kept for a month at most,** in line with its rules; before this, titles and pictures of linked videos were kept as long as the mashup.
- Found by the tests: "ባዶ ጎል የተሳቱ" was read as one word about a miss and one unknown word; "ዳኞች" (referees) wasn't known at all. Found by looking: a time in a video read "42s" instead of "0:42".
- **Not yet tried:** YouTube's real results, above all for searches made in Amharic.

## Writing down speech after Whisper (2026-12-26)

OpenAI switches `whisper-1` off on 26 February 2027. SceneAi now uses its successor, `gpt-transcribe`.

- **Each moment's sound is sent on its own,** because the new model doesn't say when something was said. Silence is not sent.
- **Servers with Whisper go on as before,** with the whole sound once and times. One that gives no times used to give every moment everything said in the video; now it is asked moment by moment.
- **When the service fails halfway,** the moments already written down keep their words, and no more are sent.
- **`./sceneai check`** names the model in use and says when it is one OpenAI is about to switch off.
- **Not yet tried:** the real service, above all in Amharic and over a loud crowd. The new model doesn't say whether it heard speech or only noise.
