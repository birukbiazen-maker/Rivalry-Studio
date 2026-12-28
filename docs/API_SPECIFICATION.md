# API specification

Base path `/api`. JSON over HTTPS. Auth via `rv_at` access cookie (15 min JWT) with `rv_rt` refresh cookie (30 days, path `/api/auth`, rotated); a `Bearer` header is also accepted. Signing in also sets `rv_sess` ("signed in on this browser", no secret): when it is present but the access token is missing or expired, the app's own requests (`X-Requested-With: sceneai`) answer `401 session_expired` instead of a signed-out response, so the client refreshes and retries rather than briefly treating the fan as a visitor. A failed refresh clears it. All mutating requests must send `X-Requested-With: sceneai` (except signed webhooks). Generation endpoints accept `Idempotency-Key` (8–80 chars `[A-Za-z0-9_-]`).

Errors: `{ "statusCode": 4xx|5xx, "code": "snake_case", "message": "user-safe text", "details"?: … }`. Notable codes: `validation_failed`, `unauthorized`, `session_expired` (401, refresh and retry), `signup_required` (403, a guest reached for something that needs an account), `guest_limit` (429), `forbidden`, `not_found`, `already_exists`, `email_taken`, `username_taken`, `insufficient_credits` (402), `plan_limit` (402), `project_limit` (402), `quota_exceeded` (429), `rate_limited` (429 + `Retry-After`), `moderation_blocked` (422), `window_closed` (409), `already_voted`, `already_entered`, `payments_unavailable` (503), `email_unverified` (403), `already_verified`, `invalid_token`, `same_email`, `email_unavailable`, `already_changed`, `invalid_signature`, `email_needed` (409, an account without an email address wants to buy), `confirm_with_telegram` (403), `telegram_unavailable` (503), `telegram_expired` (410), `telegram_taken`, `telegram_already_connected`, `telegram_not_connected`, `telegram_only_way_in`, `telegram_refused` (409), `telegram_no_answer` (503).

Request/response shapes are the Zod schemas and DTOs in `packages/shared/src/schemas.ts` and `dto.ts`.

## Auth — `/auth`
| Method | Path | Notes |
|---|---|---|
| POST | `/register` | `registerSchema` → **202** `{ ok, next: "verify_email" }` with **no session**, identical whether or not the email is registered. New or unconfirmed address: confirmation link emailed. Confirmed address: the owner gets a "you already have an account" email. `username_taken` (409) is checked before the email. 5/5 min per IP |
| POST | `/guest` | Public. Starts a session without an account, for one video (see **Guests**), or answers with the caller's own if they have one. 429 `guest_limit` when the day's allowance (`GUEST_VIDEOS_PER_DAY`, `GUEST_VIDEOS_PER_IP_PER_DAY`) is used |
| POST | `/login` | `loginSchema`; with `connectTelegram: true` it also connects the Telegram this browser just came from and answers `telegram: true\|false`; 20/5 min per IP, 8/15 min per email. Correct password on an unconfirmed address → 403 `email_unverified` |
| POST | `/refresh` | Rotates refresh token; reuse revokes the session family |
| POST | `/logout`, `/logout-all` | |
| POST | `/password` | Change password; signs out other sessions |
| POST | `/forgot` | Always 200; emails a 30-minute single-use link |
| POST | `/verify-email` | Public. `{ token }` → confirms the address **and signs in** (sets cookies; single use, 48 h) |
| POST | `/email-change` | Signed in. `{ newEmail, password }` (without a password on the account: see **Telegram**) → 202 `{ ok, pendingEmail, expiresAt }`; same answer whether or not the address is free. New address gets a 24 h confirm link (or, if another account uses it, an "in use" notice); old address gets a cancel link. Replaces any earlier pending change. `invalid_password`, `same_email`; 5/h |
| POST | `/email-change/confirm` | Public. `{ token }` → switches the email, marks it confirmed, revokes every session and signs in here. `invalid_token`; `email_unavailable` (409) if another account took the address meanwhile |
| POST | `/email-change/cancel` | Public. `{ token }` from an email to the old address → `{ ok, undone }`. Still open: cancels it and revokes every session. Confirmed at most 7 days ago (`undone: true`): the old address is back, the password no longer works, every session ends, a Telegram or second step connected since is removed, and a reset link is emailed. Later: `already_changed` (409). `email_unavailable` (409) if another confirmed account has the address by then |
| POST | `/email-change/withdraw` | Signed in. Withdraws your own pending change |
| POST | `/verify-email/request` | Public. `{ email }` → always 200; sends a new link only if that address is registered and unconfirmed (3/h per email, 20/h per IP) |
| POST | `/verify-email/resend` | Signed in; 3 per hour; `already_verified` if confirmed |
| POST | `/reset` | `{ token, password }`. Signs out everywhere; closes every other reset link and a pending email change |

**Second step — `/auth/second-step`.** For admins and moderators only (`403` for others). Until this browser has given a code, and again 12 hours later, they are treated as a fan everywhere, and staff routes answer 403 `second_step_needed` (see [SECURITY.md](SECURITY.md)).

| Method | Path | Notes |
|---|---|---|
| GET | `/` | → `SecondStepDto` `{ on, since, openUntil, backupCodesLeft }` |
| POST | `/setup` | `{ password }` (without a password on the account: confirm with Telegram first), and `code` as well when moving to a new phone → `{ key, uri }` for the authenticator app, valid for 15 minutes. 10/h |
| POST | `/confirm` | `{ code }` from the app → turns it on, opens the staff tools here and answers ten backup codes, shown only this once |
| POST | `/open` | `{ code }` from the app, or a backup code → opens the staff tools in this browser for 12 hours. `wrong_code`, `code_used`; 8 wrong codes in 15 minutes or 40 a day → 429 |
| POST | `/backup-codes` | `{ code }` → ten new backup codes; the old ones stop working |

**Guests.** A guest is a `users` row with `guest = true`, no password and no usable email. Every signed-in route refuses them with 403 `signup_required` unless it is marked `@AllowGuest()`: `GET /me`, `/video/*`, `/jobs/*` and `POST /media/upload`. Public routes treat them as signed out. They get one video (a script that failed doesn't count), at most 15 s, with the watermark, and 25 credits once. Downloading, publishing and everything social needs an account. `GET /me` answers `guest: { projectId }`, or `null` for a fan.

Signing up sends the guest's id along with the confirmation; confirming the email on any device, or signing in from the guest's browser, moves the video, its media and its jobs to the account. A render still running finishes there. Guests nobody claims are deleted with their files after 7 days.

**Telegram — `/auth/telegram`.** Off unless `TELEGRAM_PROVIDER` is set. OpenID Connect with PKCE: the browser leaves for Telegram, comes back to `/callback`, and the API checks the signed answer.

| Method | Path | Notes |
|---|---|---|
| GET | `/config` | Public. `{ enabled, botUrl }` |
| POST | `/start` | Public. `{ next? }` → `{ url }` to go to. 30/5 min per IP |
| GET | `/callback` | Where Telegram sends people back; always answers with a redirect. A known Telegram is signed in and goes to `next`; someone new goes to `/signup/telegram`; anything else to `/login?telegram=` or `/settings?telegram=` with `cancelled`, `expired`, `failed`, `busy`, `suspended`, `taken` or `other`. Works once, for ten minutes, only in the browser that asked |
| GET | `/newcomer` | Public. `{ displayName, username, next }` suggested to someone new; 410 `telegram_expired` after 30 minutes |
| POST | `/sign-up` | Public. `telegramSignUpSchema` → 201 `{ ok, next }` and a session: an account without an email address or a password. A guest's video moves along |
| POST | `/connect` | Signed in. `{ password }` → `{ url }`: connects Telegram to this account |
| POST | `/confirm` | Signed in. `{ for: "email" \| "delete" }` → `{ url }`: for accounts without a password. Coming back with the account's own Telegram allows `POST /auth/email-change` or `DELETE /me` without a password for ten minutes, in this session only (`confirm_with_telegram` otherwise) |
| POST | `/messages` | Signed in. `{ on }` → `TelegramLinkDto`. Turning them on sends a first message; `telegram_refused` when the person has not let the bot write |
| POST | `/disconnect` | Signed in. `telegram_only_way_in` until the account has a confirmed email address |

Telegram messages are sent by the worker from the notification outbox: the same notices as push except badges, subject to the same per-type settings, to fans who left messages on. `GET /me` answers `email` (`null` without one), `hasPassword` and `telegram` `{ name, username, messages, refused }`; nobody else is sent any of it.

## Users
| GET | `/me` | `MeDto` (grants monthly credits lazily) |
|---|---|---|
| POST | `/me/onboarding` | `onboardingSchema` |
| GET | `/me/voice` | the caller's saved voice: `{ available, development, company, voice: { status: PENDING\|READY\|FAILED, language, speakerName, error, createdAt } \| null }`; the voice service's id is never returned, and there is no route to anyone else's |
| POST | `/me/voice` | multipart: `consent` and `sample` recordings (as for a scene's own voice; 2.5–30 s and 10–90 s after trimming), `speakerName`, `language` (`en`, `am`), `ownVoice=true`; replaces the saved voice and makes the new one in a job; free, 10 a day. 400: `my_voice_unavailable`, `voice_consent`, `my_voice_name`, `voice_missing`, `voice_unreadable`, `my_voice_consent_length`, `my_voice_sample_length` |
| GET | `/me/voice/test?language=en\|am` | a fixed line in the saved voice (WAV); 409 `my_voice_not_ready`; 30 an hour |
| DELETE | `/me/voice` | deletes the recordings at once and the voice service's copy in the background, retried until it is gone |
| PUT | `/me/fan` | `myFanSchema`: the person's own cartoon fan (`skin`, `hair`, `hairColour`, `beard`, `glasses`, `headwear`, `headwearColour`, `top`, `bottoms`, `scarf`, `voice: male\|female\|mine`), our fixed choices only → `MeDto` (`fan`). `mine` needs a ready saved voice (409 `my_voice_not_ready`). Only `/me`, the owner's videos, their open invitations and a friend's video they said yes to return the design; 120 an hour |
| DELETE | `/me/fan` | deletes the design, and takes it out of friends' videos → `MeDto` |
| GET | `/me/fan/parts` | friends' videos the person's fan plays the rival in: `FanPartDto[]` (`token`, `title`, `from`, `rivalClub`, `since`, `postId`) |
| POST | `/video/projects/:id/friend` | the video's invitation link for a friend's fan, made if there is none → `VideoFriendDto`; 409 `friend_in_video` when someone already plays; 40 an hour |
| DELETE | `/video/projects/:id/friend` | withdraws the invitation or takes the friend out → `{ ok }` |
| PUT | `/video/projects/:id/scripts/:jobId/rating` | what the fan thinks of the script the AI wrote: `{ liked, reasons? }`, reasons from `not_funny`, `unnatural`, `off_idea`, `wrong_facts`, `too_long`, `hurtful` (dropped when liked) → `ProjectScriptDto`. `jobId` is the project's `script.jobId`; 404 for a script that isn't this video's or isn't written |
| DELETE | `/video/projects/:id/scripts/:jobId/rating` | takes it back → `ProjectScriptDto` |
| GET | `/fan-invites/:token` | public. The invitation → `FanInviteDto`: who asks, the clubs, their fan, the video's words, `you: owner\|friend\|guest`. 410 `invite_closed` when withdrawn, run out (14 days), left, or accepted by someone else |
| POST | `/fan-invites/:token/accept` | the signed-in person's fan plays the rival → `FanInviteDto`; the first to say yes takes it; 409 `fan_needed` without a saved fan, 400 for one's own; 40 an hour |
| POST | `/fan-invites/:token/leave` | the friend takes their fan out → `{ ok }`; 404 for anyone else |
| GET | `/fan-invites/:token/preview`, `/fan-invites/:token/preview.jpg` | public. Title and 1200×630 picture for links in other apps |
| POST | `/me/fan/photo` | draws the saved fan's portrait in the favourite club's colour and makes it the profile picture → `MeDto`; 400 without a saved fan; 30 an hour |
| PATCH | `/me/profile`, `/me/preferences` | turning on `notifications.email` needs a verified email (403 `email_unverified`) |
| GET | `/me/export` | JSON data export |
| DELETE | `/me` | `{ password, confirm: "DELETE" }` |
| GET | `/users/search?q=`, `/users/:username`, `/users/:username/followers`, `/users/:username/following`, `/users/:username/posts` | public |
| POST/DELETE | `/users/:username/follow` | |

## Football — `/football` (public)
`GET /leagues`, `/clubs?leagueId=`, `/clubs/:slug`, `/fixtures?clubId=&leagueId=&window=upcoming|recent|live|all&limit=`, `/fixtures/:id`, `/leagues/:id/standings`; `POST /sync` (admin). Responses carry `source { provider, label, retrievedAt, isSample, stale }` and `availability`. A fixture with `awarded: true` has a result that was decided without playing it out (a walkover, points awarded).

Fans are told about their club's matches by the worker (`match` notifications, switch `notifications.matchReminders`): in the hour before kick-off, and the score at full time. Both link to `/studio/video/new?fixture=<id>`.

## Studio — `/studio`
| POST | `/ideas` | `generateIdeasSchema` → `GenerationResultDto` (daily quota) |
|---|---|---|
| POST | `/images` | Queues an illustration (credits) → `JobDto` |
| GET | `/images/:id` | Job + signed URL of the result |
| POST | `/memes/render` | `MemeSpec` → PNG (plan watermark rules applied) |
| GET/POST | `/projects` | List (cursor) / create text or meme project |
| GET/PUT/DELETE | `/projects/:id` | |
| GET | `/projects/:id/export` | PNG / MP4 / TXT download |

## Video — `/video`
`GET /music/:track` (public preview) · `POST /projects` (storyboard job, credits) · `GET/PATCH /projects/:id` · `GET /projects/:id/estimate` · `PATCH /projects/:id/scenes/:sceneId` · `POST /projects/:id/moments` `{ moment, afterSceneId, talk?, chant? }`: a pitch moment (`penalty_miss|screamer|tackle|keeper_save|open_goal_miss|var_offside|corner_header|own_goal|nutmeg|red_card|late_winner`, three animated scenes) or a fan scene (`buna_watch|sofa_scream|pundit_desk|terrace_drums|minibus_ride|street_party`, one), or with `talk: true` a ready-made conversation there (`buna_watch|sofa_scream|pundit_desk|minibus_ride` only, 400 elsewhere), or with `chant: true` a ready-made fan chant (`terrace_drums|street_party` only, 400 elsewhere), with poster frames, free; 400 past 12 scenes · `POST /projects/:id/scenes/:sceneId/animate` `{ moment?, beat? }` (turns the scene into an animation in place, free: the one named, or with an empty body the one its description, caption and voiceover describe; a fan scene's beat is always 0; keeps the scene's words and camera; at least the animation's length) · `POST /projects/:id/scenes/:sceneId/voice` (multipart: `file`, and `ownVoice=true` confirming it is the fan's own voice; free; 60 an hour) records the fan's own voice-over: a browser recording (WebM, MP4) or MP3, M4A, WAV, OGG, up to 10 MB and 20 s of sound. It is decoded only from those containers (local file, no network, no playlists or concat lists), trimmed of silence at both ends, levelled to −20 LUFS (the generated voices' loudness) and stored as WAV; the scene grows to fit it while the video stays within its length. Errors: `voice_consent`, `voice_missing`, `voice_unreadable`, `voice_no_sound`, `voice_too_long` (all 400) · `DELETE /projects/:id/scenes/:sceneId/voice` takes a scene's voice-over off · `POST /projects/:id/scenes` (add) · `POST /projects/:id/scenes/reorder` · `POST /projects/:id/scenes/:sceneId/duplicate` · `DELETE /projects/:id/scenes/:sceneId` · `POST /projects/:id/storyboard` (rewrite) · `POST /projects/:id/assets` · `POST /projects/:id/scenes/:sceneId/regenerate` `{ what: image|voice|clip }` (`clip`: an AI video clip of the scene, a `SCENE_CLIP` job charged up front at its length × `scene_clip_second` credits, the length being the shortest of 4, 8 or 12 s that covers the scene; refunded if the service fails; 400 `clips_unavailable` when no AI video service is set up) · `POST /projects/:id/render` · `GET /projects/:id/renders`.

**Conversations.** A scene's `lines` is `null` (one narrator reads `narration`) or 1–4 of `{ speaker: hero|villain, text }` (at most 100 characters each; `hero` is the fan's side). `PATCH …/scenes/:sceneId { lines }` sets them; `narration` then becomes the same words, every line is moderated, and a generated voice-over is cleared if the words or who says them changed (the fan's own recording stays). `lines: null` gives the words back to a narrator; a new `narration` on its own also ends the conversation. The voice-over is one file: hero lines in `voiceId`, villain lines in `rivalVoiceId` (settings: a built-in voice, or `auto`, the default: the free one of the other gender), one voice-over credit. `speech` on a scene is how its voice-over sounds over time: `loudness`, a string of digits 0–9 at `rate` a second, and `spans`, when each line is said (`fromMs`, `toMs`; empty for a recording, whose pauses are used instead); `null` for a narrator's generated voice-over. The renderer and the preview move the mouths from it. `speechBubbles` (settings, default on) shows the words beside the speaker in place of the caption, in the four places above; anywhere else the conversation is only heard.

**Fan chants.** A scene's `chant` is `null` or `{ lines: [{ by: leader|crowd, text }], pace: steady|fast, times: 1–3 }`: 1–4 lines of at most 40 characters, and at most 20 s in all (400 otherwise). `PATCH …/scenes/:sceneId { chant }` sets it; `narration` becomes the same words, every line is moderated, and a generated voice-over is cleared if the words, the pace or the repeats changed. A scene has `lines` or a `chant`, never both (400): setting one ends the other, and so does a new `narration` on its own. Unless `durationMs` is sent too, the scene becomes as long as the chant needs. The voice-over is one file, one voice-over credit: the leader's words in `voiceId`, the crowd's in the language's two free voices, each word spoken once and set on the drum's beat (`speech.loudness` moves the mouths; `spans` is empty). The drum, claps and cheer are sound effects, so `soundEffects: false` leaves only the voices; the music stops while a chant plays. In the stand and the street the crowd is seen chanting and, with `speechBubbles` on, the words light up in place of the caption; anywhere else the chant is only heard. With the fan's own recording the words follow the recording, once through, without the drum and claps.

`myFan` (settings, on by default) stars the creator's own fan in the video's animated scenes; the project's `fan` is their design as it is now, or `null` when the switch is off or they have none. A new video's `voiceId` starts as their fan's voice.

**A friend's fan.** The project's `friend` is `null`, an open invitation (`status: invited`) or the friend whose fan plays the rival (`accepted`, with their `fan` as it is now). It is read live by previews, posters and renders, and only while accepted. On accepting, a `rivalVoiceId` of `auto` becomes the built-in voice of the kind the friend's fan was designed with, never their own; it goes back when they leave. When someone leaves or is taken out after a render that shows them, the project goes from `RENDERED` to `READY`, so it can't be newly posted until it is rendered again. A post's `project.friend` names the friend while they are in and the latest render shows them.

`voiceId` (settings) is a built-in narrator or `my_voice`: the project owner's own saved voice. Choosing it, or starting work that needs new voice-overs in it, answers 409 `my_voice_not_ready` without a ready voice. A render whose voice-over is a saved voice carries an AI VOICE label for its whole length, on every plan. Each scene carries `clip`: its AI video clip (a `VIDEO` media ref, MP4), or `null`; a scene with a clip plays it as its footage, full-frame, at the scene's length (the last frame holds if the clip is shorter), without the clip's own sound, badged AI VIDEO; its `image` is a frame of the clip and its `simulation` is `null`. Duplicating keeps the clip; `…/animate`, an AI picture or the fan's own picture replaces it. The project DTO's `aiClips` says whether clips can be made (`available`), whether by a development stand-in (`development`), and `creditsPerSecond`. Each scene also carries `ownVoice` (its voice-over is the fan's own recording: kept when the script or the video's voice changes, while a generated voice-over is cleared) and `simulation`: `null` for a picture scene, or `{ moment, beat, camera }` (beat 0 set-up, 1 the action, 2 the reaction; camera `match`, `close` or `wide`) for an animated one, whose `image` is its poster frame. `PATCH …/scenes/:sceneId { camera }` reframes an animated scene (400 for a picture scene). `visuals` (settings: `animated`, the default, or `pictures`) says how scenes without a picture get their visual, in `POST …/assets` (Visuals & voice) and in a render: animated from their words like `…/animate` (free; each scene grows to its animation's length while the video stays within its length), or an AI picture (credits per scene, as `…/regenerate { what: image }`); `GET …/estimate` prices visuals only for `pictures`. `screenText` (settings: `full`, the default, or `clean`) is how much text the matchday look puts over the video: every overlay, or the captions only (no ticker, labels, VAR stamp or "tag a rival"). An animated scene longer than its beat plays the moment's following beats in it (the strike after the set-up, the reaction after the strike) while at least a second is left, unless the next scene already shows them. `bannerAssetId` (settings) is the fan's banner, a picture uploaded with `POST /media/upload?purpose=banner` (stored as JPEG, or PNG when it has transparency, at most 1024 px: the frame rasteriser cannot draw WebP); only the fan's own banner upload is accepted (400 for another kind of picture, 403 for someone else's); `null` takes it down. The project DTO carries it as `banner` (a media ref) for the editor's preview. The video's settings hold the fan's player for every animated scene: `heroNumber` (1–99, or `null` to pick one) and `celebration` (`auto`, `arms_up`, `knee_slide`, `airplane`, `shush`, `dance`). `soundEffects` (default on) and `soundVolume` (0–1.5) control the action's sounds. A settings edit changes only the fields it sends. Pitch moments, fan scenes and the storyboard's on-pitch and fan scenes are animated, and `moment` is any of the 17 above; duplicating keeps the animation; `…/animate` makes any scene animated (the editor's Redraw); an AI picture (`…/regenerate { what: image }`) or your own picture (`PATCH … { imageAssetId }`) turns it into a picture scene.

## Clip mashups — `/mashups`
Accounts only (guests get 403). Every answer is the whole `MashupDto`: sources with their moments, clips, choices, settings, limits, prices and the running jobs. How it works: [CLIPPING.md](CLIPPING.md).

`POST /` `{ title?, aspectRatio, language: en|am|om|ar|fr|es }` · `GET/PATCH /:id` `{ title?, choices?: { mode: similar|opposite|chaotic, format?, voices: none|one|two, style: deadpan|hype|sarcastic|elder, comedy: 1–3, targetSec }, settings? }`. `format` is a ready-made key (`expectation`, `meanwhile`, `commentary`, `fan`, `battle`, `comparison`, `rivalry`, `worst`, `fails`, `unexpected`), `own:<id>` or null. A saved voice of one's own in a language it can't speak: 422 `voice_language`. `ai.speaks` in the answer says whether the commentators sound natural in the video's language

**Sources.** `POST /:id/sources/youtube` `{ url }` (400 `youtube_link`, 422 `youtube_unavailable`/`youtube_restricted`, 409 `youtube_twice`) → a source that `needs_file` · `POST /:id/sources/copy` `{ sourceId }`: a video from another of the creator's mashups, with its file and moments, free (403 when it isn't theirs, 409 `source_busy`/`source_twice`) · `POST /:id/sources` `{ type: upload|recording, name, bytes, role?, rights: true }` → `{ sourceId, mashup }` · `POST /:id/sources/:sourceId/file` `{ name, bytes, rights: true }`: the file for a link, or another one instead of the old · `PUT …/parts/:n` (raw bytes, 4 MB each, any order, again if unsure) · `POST …/complete` starts preparing (credits only if an AI watches) · `POST …/retry` · `PATCH …/:sourceId` `{ title?, role? }` · `DELETE …/:sourceId` also removes its clips and file · `PUT /:id/sources/order` `{ sourceIds }` · `PATCH /:id/moments/:momentId` `{ category?, emotion?, description?, hidden? }`. Too long, too big or no room: 402 `source_too_long`, `source_too_big`, `storage_full`.

**Timeline.** `POST /:id/plan` (Idempotency-Key, credits): a job; the clips it makes replace the timeline · `PUT /:id/timeline` `{ version, clips }` → `{ version, clips, voices }`; 409 `timeline_changed` when `version` isn't the latest · `POST /:id/render` (Idempotency-Key, credits) → `RenderJobDto`. A clip: `{ id?, sourceId, momentId?, fromMs, durationMs, speed, effect: none|zoom|punch|slowmo|shake|freeze, spot: { x, y }|null, mark: none|circle|arrow, replay, transition, caption, look: plain|shout|meme, say, by: a|b, sound, volume, fit: fill|fit, role? }`.

**Copilot.** `POST /:id/copilot` (Idempotency-Key) `{ text, clipId? }` or `{ action: funnier|ending|replace|react|sharper|shorten|restory, clipId? }` or `{ action: language, language: en|am|om|ar|fr|es }` → the mashup. Changing the language keeps the clips and analyses nothing again. `copilot` in every answer: `{ messages: [{ id, from: creator|copilot, text, action, clip, notes: [{ what, n?, key? }], canUndo, createdAt }], job, cost }`. Where an AI answers, `job` runs and the reply comes with it (1 credit, given back when nothing changed); otherwise the reply is there at once, and only a whole new cut costs credits. 409 `mashup_planning` while a plan or another request is being worked on; 422 `no_moments` · `POST /:id/copilot/:messageId/undo` takes the last answer back; 409 `cant_undo` once the timeline has changed since.

### Finding videos (`/discovery`)

Accounts only. `for` is the mashup being filled (its owner's; 403 otherwise): with it, `here` says what that mashup already has.

`GET /discovery/mine?q=&for=` → `{ moments: [{ moment, source: { id, title, type, durationMs, video }, project: { id, title }, here }], total, videos, youtube: { here, used, limit, words, url } }`: the creator's own moments that answer, best first, 24 at most (all of them by comedy without `q`); `youtube.here` says whether results can be shown (a key is set), `words` and `url` are the same search on YouTube.

`POST /discovery/youtube` `{ q (2–120), for?, length: any|short|medium|long, reusable? }` → `{ words, url, videos: [{ id, url, title, channel, thumbnail, durationMs, publishedAt, reusable, chapters: [{ atMs, label, url }], problem: live|age|too_long|null, mine, here }], used, limit }`, 12 at most, in YouTube's order. `mine` is a source to copy when they gave that video's file before. 429 `quota_exceeded` (the plan's searches today), 503 `youtube_search_off` (no key), `youtube_searches_used` (the site's searches today), `youtube_unreachable`. Only an answer YouTube really gave counts; the same search within six hours doesn't.

### Posting elsewhere (`/posting`)

About a project's newest finished video, mashup or cartoon; 409 `not_made_yet` without one. Accounts only.

`GET /posting/:id` → `{ projectId, video: FinishedVideo, pack, credit, ai: { writes, used, limit }, cover, pictures: [ms], uprightCredits, readsViews }`. `pack`: `{ title, description, hashtags, titles, headlines, language, by: rules|ai|you }`. `credit`: the line that names reused (Creative Commons) videos whose clips are in it, or null · `POST /:id/write` (Idempotency-Key) other words; with an AI one of the day's texts, 503 `generation_failed` when the AI can't be reached · `PUT /:id` `{ title (100), description (1,000), hashtags (5) }` · `POST /:id/cover` `{ renderId, atMs, headline (40), look: shout|label, place: top|bottom }`, `DELETE /:id/cover` · `POST /:id/exports` `{ renderId, to: file|youtube|tiktok|instagram }` counts one more time taken there · `PUT /:id/link` `{ renderId, url }`, 422 `not_a_post_link`; `POST /:id/unlink` `{ renderId, to }`. With a `renderId`: 409 `made_again` when there is a newer video, 409 `file_gone` when the file no longer exists.

`FinishedVideo`: `{ renderId, project, file, thumbnail, bytes, resolution, finishedAt, exports: [{ id, to, times, lastAt, url, counts: { views, likes, comments, at }|null }] }`.

`GET /posting/history?cursor=` → `{ items: FinishedVideo[], nextCursor }`, 12 at a time · `GET /posting/dashboard` → `{ months: [6], all, usage, templates, results }`; `results` is null for plans without creator analytics.

**Commentary.** `POST /:id/voices` (Idempotency-Key, credits) `{ clipIds? }` → a job that speaks the lines (`say`) that have no voice yet, 1 credit each; 409 `voices_busy` while another one does. `voices` in the answer lists what is spoken, `voiceJob` the job. A render speaks what is still missing, at the same price. Lines are kept by their words, voice and manner, and never charged twice.

**Own formats — `/mashup-formats`.** `GET /` · `POST /` `{ name, recipe }` (409 `too_many_formats` past 20) · `PUT/DELETE /:id`. A recipe: `{ arc, sides, pace, effects, look, voices, style, music, favours[], first, second, opening, ending }`.

A mashup is a project of kind `VIDEO` with `mashup: true`: listing, publishing, sharing, downloading and deleting are the routes above. `/video/projects/:id` reads it, and answers 409 `mashup` to changes.

## Jobs — `/jobs`
`GET /:id` (generation or render), `POST /:id/cancel`, `GET /:id/events` (SSE stream of `JobDto`).

## Media — `/media`
`POST /upload?purpose=avatar|background|scene` (multipart `file`, ≤8 MB, decoded and re-encoded) · `GET /:id?exp=&sig=` (local driver, HMAC-signed, Range support).

## Community
`GET /feed?tab=for_you|following|latest|trending&cursor=` (for `for_you` and `trending` the cursor is opaque — `<saved ranking>.<offset>` — and pages through the order saved when the feed was opened; pass back `nextCursor` as is) · `POST /posts` · `GET /posts/search?q=` · `GET/DELETE /posts/:id` · `POST /posts/:id/share` · `POST/DELETE /posts/:id/reactions` · `GET/POST /posts/:id/comments` · `DELETE /comments/:id` · `POST /reports` · `GET/POST /communities` · `GET /communities/:slug`, `/communities/:slug/posts`, `/communities/:slug/members` · `POST /communities/:slug/join|leave|roles`.

**Shared posts:** `GET /posts/:id/preview` (public) → `{ title, description, language, image, width, height, indexable }`, what a link to the post shows in other apps; the web page `/p/:id` turns it into Open Graph and Twitter tags in the post's own language. `GET /posts/:id/preview.jpg` (public, 300 a minute per IP) is the picture, 1200×630 JPEG at a permanent address: the meme or video poster, with a play button for a video, or the post's words on a card. Both answer 404 as soon as a post is removed, hidden or its author suspended, and `POST /posts/:id/share` no longer counts those. A post's `project` carries `clubId` and `rivalClubId`, so a reply can take the other side. `POST /auth/register` and `POST /auth/verify-email/request` accept `next`, a path inside the app to continue to; it travels in the confirmation link, and anything that isn't a plain path here is dropped.

**Friend replies:** `POST /studio/projects` and `POST /video/projects` accept `replyToId`, the post the creation is made to answer; projects return it as `replyTo` `{ id, title, kind, author }` (`null` once that post can't be seen). `POST /posts` links the post to it unless `asReply: false`, or, when it answers nothing, takes `sendToId`: a fan who follows the author (403 `not_a_follower` otherwise). Posts carry `replyTo`, `replyCount`, `sentTo` (only for the author and that fan, `null` for everyone else) and `forYou` (the viewer's turn to answer). `GET /posts/:id/banter` (public) → `{ line, at, cut, others }`: the back-and-forth in order, where this post is in it, whether something before it can't be shown, and up to 12 other answers to this post. `GET /posts/turns` → up to three posts of the last seven days waiting for the signed-in fan's answer; `POST /posts/:id/pass` takes one off that list. `GET /me/followers?q=` finds the followers something can be sent to. The other fan is told by a `reply` notification (switch `notifications.replies`).

**Prediction leagues — `/predictions`** (signed in, not for guests). A week is named by its Tuesday (`2026-12-22`) and runs to Monday, Addis Ababa time.

| Method | Path | Notes |
|---|---|---|
| GET | `/` | `PredictionsOverviewDto`: my leagues with my place, how many matches are left to guess and when the first starts, and the football leagues one can be started for |
| GET | `/matches?week=` | The week's matches in all my leagues, with my guess and its points |
| PUT | `/matches/:fixtureId` | `{ homeScore, awayScore }`, 0–15. 409 `guess_closed` from kick-off, `match_off` when postponed or cancelled |
| POST | `/leagues` | `{ name, competitionId }` → `PredictionLeagueDto`. 409 `too_many_leagues` (20) |
| GET | `/leagues/:id?week=` | Members only (404 otherwise): the week's matches, everyone's guesses once a match has started, the week's table and the whole one, and the last finished week's result |
| PATCH, DELETE | `/leagues/:id` | Whoever runs it: `{ name }`, or gone for everyone |
| POST | `/leagues/:id/link` | Whoever runs it: a new link; the old one stops working |
| POST | `/leagues/:id/leave` | Whoever has been in it longest takes over from an owner; the last one out closes it |
| DELETE | `/leagues/:id/members/:userId` | Whoever runs it; also changes the link |
| PUT | `/leagues/:id/teasing` | `{ teasing }`: whether others may make a video about me |
| GET | `/leagues/:id/tease?week&friendId` | What a video about whoever came last can start from: their points, mine and the guess that went most wrong. 409 `no_tease` unless the week is over (at most two weeks ago), they came last, I did better, and they don't mind |

`GET /prediction-invites/:token` (public) → `LeagueInviteDto`; 410 `league_closed` once the link has changed. `POST /prediction-invites/:token/join` → `{ leagueId }`, 409 `league_full` (50). `GET /prediction-invites/:token/preview` and `/preview.jpg` (public) are what other apps show for the link. `POST /video/projects` accepts `tease: { leagueId, week, friendId }`; the project then carries `about`, its script may state only the real points, guess and result, and posting it sends it to that friend, who needn't follow the author (409 `tease_ended` if they left the league or switched such videos off meanwhile). Members are told by `league` notifications (switch `notifications.predictions`).

**Penalty shootouts — `/shootouts`.** The challenger seals five shots and five dives; a friend answers them kick by kick; level after five, the friend seals five more and the challenger answers. Spots are `low_left`, `high_left`, `middle`, `high_right`, `low_right`; a shot is saved only at its exact spot. `:token` is the link's secret. Routes marked *public* also work for a visitor without an account, who goes on with a key in an `httpOnly` cookie (`rv_so`) that is sent to that shootout's routes only.

| Method | Path | Notes |
|---|---|---|
| GET | `/` | My shootouts, those where it's my move first |
| POST | `/` | `{ picks: { shots, dives }, friendId?, rematchOf? }` → `ShootoutDto`. 403 `not_a_follower`, 409 `too_many_shootouts` (20 open), 409 `no_rematch` |
| GET | `/:token` | *Public.* `ShootoutDto`: whose move it is and the kicks the asker may see. Sealed picks are never in it. 410 `shootout_closed` for everyone but the two once it is taken, called off or out of date |
| POST | `/:token/join` | *Public.* `{ name? }`: take it up. Joining again after signing up moves a visitor's shootout into the account |
| POST | `/:token/kicks` | *Public.* `{ n, spot }`: the answer to kick `n`. Sending the same one again changes nothing; 409 `not_your_turn` |
| POST | `/:token/seal` | *Public.* `{ shots, dives }`: five more for sudden death |
| POST | `/:token/seen` | *Public.* `{ n }`: how many kicks they have watched |
| DELETE | `/:token` | *Public.* Call it off, until it is over |
| GET | `/:token/preview`, `/:token/preview.jpg` | *Public.* What other apps show for the link; never how it stands |

`POST /video/shootouts/:token` `{ language, aspectRatio? }` (signed in) → the player's own video project of a finished shootout, made from its kicks, or the one they already have; 409 `shootout_not_over`. Its scenes carry `simulation.shootout`, the project `names` for the board (the opponent's only while they are in the video). `POST /video/projects/:id/storyboard` refuses such a project with 409 `shootout_script`. The other one is told by a `challenge` notification (switch `notifications.challenges`) when they are challenged, when it is level and when it is over, never how it ended.

## Battles
`GET/POST /challenges` · `GET /challenges/:slug` · `GET/POST /challenges/:slug/entries` · `POST /challenges/:slug/votes` · `POST /challenges/:slug/cancel` (staff) · `GET /leaderboards?period=week|month|all&clubId=`.

## Notifications — `/notifications`
`GET /`, `GET /unread-count`, `POST /read` `{ ids: string[] | "all" }`.

## Push — `/push`
`GET /config` (public) → `{ enabled, publicKey }` (VAPID public key; push is off unless the server has keys) · `POST /subscriptions` `{ endpoint, keys: { p256dh, auth } }` (signed in; endpoints must be HTTPS on a browser push service — FCM, Mozilla, Apple, Microsoft — else 400 `invalid_endpoint`; a device moves to whichever account subscribes it last; 503 `push_unavailable` when off) · `DELETE /subscriptions` `{ endpoint }` (removes your own device). Pushes are sent by the worker from the notification outbox: render, battle/badge, comment, follow, billing, moderation and match notices, subject to the per-type settings; reactions stay in-app.

## Billing — `/billing`
`GET /plans` (public) · `GET /overview` · `POST /checkout` `checkoutSchema` → `{ checkoutUrl }` (409 `email_needed` without an email address, 403 `email_unverified` until it is confirmed) · `POST /confirm?ref=` (server-to-server verification on return) · `POST /cancel` · `POST /webhooks/chapa|stripe` (signature-verified, deduplicated, re-verified with the provider, idempotent fulfilment).

## Admin — `/admin` (MODERATOR+; some ADMIN-only)
Every route needs the second step (403 `second_step_needed`). A moderator can't suspend someone on the team, nor handle a report about themselves (403).

`GET /stats`, `GET /reports?status=`, `POST /reports/:id/resolve` `{ action: dismiss|remove_content|suspend_user }`, `GET /users`, `PATCH /users/:id` (admin), `POST /credits` (admin), `GET /pricing`, `PATCH /plans/:code`, `PATCH /costs/:action`, `GET /jobs`, `GET /payments`, `POST /payments/:id/refund`, `GET /audit`.

**Script check — `/admin/script-check`** (admin): `GET /` → `ScriptCheckOverviewDto` (runs, comparisons, advice, what fans say), `GET /cases` (the 60 requests with every run's score), `GET /cases/:id` (one request with every run's script), `DELETE /runs/:id`. Runs are started on the server with `./sceneai script-check` ([SCRIPT_CHECK.md](SCRIPT_CHECK.md)).

## Health
`GET /health` (liveness), `GET /health/ready` (DB, Redis, queue depth; 503 when degraded), `GET /metrics` (Prometheus text with `# TYPE` lines; `Authorization: Bearer $METRICS_TOKEN` when configured, 404 otherwise). The worker serves the same format at `GET :WORKER_METRICS_PORT/metrics` for job, render and AI counters.
