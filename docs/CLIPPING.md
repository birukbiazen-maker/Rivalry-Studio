# Clip mashups

A creator's own football videos, cut into moments and put together as one funny video. This page says how it works, what was reused, what it does not do, and what comes next.

## What a creator does

1. **Videos.** Up to 6 in one mashup, in any combination: files (MP4, MOV, WebM, AVI), recordings from the camera, and YouTube links with their owner's file.
2. **Direction.** Similar moments, opposite moments or a chaotic mashup; how far the jokes go; how long.
3. **Edit.** The first cut is a timeline: reorder, trim, swap, add, duplicate, delete, captions, speed, zoom, freeze, transitions, sound effects, each clip's own sound, music. The preview plays it.
4. **Make the video.** The same render queue, credits, progress page, publishing and downloads as every other video.

It is in the Create menu ("Clip mashup") and at `/studio/mashup/new`. It needs an account: visitors without one can't upload footage.

## YouTube

**SceneAi never downloads from YouTube.** Its [Developer Policies](https://developers.google.com/youtube/terms/developer-policies) forbid it, and getting around that is not something this app does. A link brings the title, the channel and the picture; with a `YOUTUBE_API_KEY` also the length, and whether the video is private, age-restricted or live. It then waits as "Needs its file" until the creator adds the file themselves (from YouTube Studio, or a copy the owner gave them) and confirms they may use it. Everything after that is the same as for an upload.

## Rights

Nothing is taken before the creator ticks "I made these videos, or I have permission to use them"; the time is stored with each file (`video_sources.rightsAt`). The page says plainly that match broadcasts belong to their owners. The app can't check whether that is true: reports and moderation are the answer to false claims, and a lawyer should look at the wording ([RELEASE_READINESS.md](RELEASE_READINESS.md)).

## How it works

```
 browser ── parts of 4 MB ──▶ API ── job ──▶ worker (media queue)                    worker (render queue)
   │  goes on where it stopped     │         prepare: probe, H.264 copy, still            cut each clip from the
   │                               │         measure: loudness, movement, grass, cuts     prepared copy, join, captions,
   │                               │         moments: 1–12 s around what stands out       music, effects ─▶ MP4
   │                               │         listen (optional): speech, with times
   │                               │         watch (optional): 3 pictures per moment
   └── timeline (versioned) ──▶ API ── job ──▶ plan: matcher, then (optional) AI as editor
```

| Part | Where | What it does |
|---|---|---|
| Sources | `modules/mashup/sources.service.ts`, `source-files.ts` | Limits, uploads in parts, order, roles, replacing and removing, cleaning up |
| YouTube details | `youtube.service.ts` | oEmbed or the Data API, at fixed addresses only |
| Preparing | `analysis/prepare.ts` | One FFmpeg run: an H.264 copy the browser can seek in, upright, at 30 frames a second, with every source's colours (HDR too) and loudness brought to the same standard; tiny frames and sound for measuring |
| Finding moments | `analysis/signals.ts` | Roars, bursts, movement, camera changes, share of grass; close-ups right after a roar |
| Watching | `analysis/watch.ts` | An AI that sees names each moment: category, mood, description, tags, who is named on screen or in speech, comedy and confidence |
| Listening | `modules/ai/transcribe` | Speech with times, given to the moment it was said in |
| Matching | `packages/shared/src/mashup-plan.ts` | How alike and how opposite two moments are, and an arrangement per mode |
| Planning | `plan-writer.ts` | The AI as editor over the matcher's draft; its plan is used only if it keeps the rules |
| Timeline | `mashups.service.ts`, `packages/shared/src/mashup.ts`, `mashup-edit.ts` | Rules shared by the editor and the API; a version number, so two tabs can't undo each other |
| Composing | `compose.ts` | Cuts, speed, zoom, freeze, fit; hands over to the existing renderer |

### The three directions

- **Similar** puts the most alike moments side by side: what happens, the mood, the words about them, how they look and sound. The joke is "again?!".
- **Opposite** pairs hope with reality: the least alike two, the bright one first.
- **Chaotic** keeps changing the subject, cuts shorter towards the end, and comes back to a running joke.

Recordings take their place by what they are for: a reaction right after the most embarrassing moment, a roast before the punchline, commentary between clips, an intro first, an outro last. Making a new cut uses the same moments; nothing is uploaded or analysed again.

### Without an AI key

It all works, honestly: moments are found by sound and movement and shown as "Not labelled". The page says so and asks the creator to say what happens. Captions then fit any footage and claim nothing. With a text provider that sees pictures (`AI_VISION`) moments are named, and with `AI_TRANSCRIBE_PROVIDER` what is said counts too.

### What the AI may not do

Name someone from their face, body, shirt or number; only names written on screen, spoken or in the title count. Invent scores, results, dates, statistics or quotes: a plan with a score no moment mentions is sent back once, and then the matcher's own is used. Joke about ethnicity, religion, gender, disability, looks or injuries. Everything it writes goes through the same moderation as other AI text. Titles, speech and writing in the pictures are given to it as material, not as instructions.

## What was reused

The queues, job progress, refunds and cancelling; credits, plans and the ledger; media storage, signed links and deletion; the renderer's joining, transitions, captions, music mix and sound effects; the text providers, moderation and retries; projects, creations, publishing, sharing and the render page; the design system and both languages. A mashup is a `content_projects` row of kind `VIDEO` with its choices in `mashup`; clips are `content_scenes` rows that point at a source. The video editor refuses mashups and the mashup editor refuses videos, so neither can break the other.

New: two tables (`video_sources`, `source_moments`), the `mashup` module, a transcription adapter, and pictures as input to the text adapters.

## Limits

| | Free | Creator | Creator Pro | Community |
|---|---|---|---|---|
| Each video, minutes | 5 | 10 | 20 | 20 |
| Each file, MB | 300 | 1,000 | 1,500 | 1,500 |
| All your videos together, GB | 1 | 5 | 20 | 40 |
| Finished video, seconds | 15 | 30 | 60 | 60 |

One mashup: 6 videos, 2–30 clips of 1–20 seconds, captions up to 90 characters. A recording: 90 seconds. Prices are in Admin: a plan 1 credit, an AI watching one video 4 (only when an AI watches), rendering as for every video. A failed or cancelled job gives its credits back.

An upload nobody goes on with is deleted after a day; a file that couldn't be prepared after a week. Removing a video deletes its file and its clips.

## Checked, and not

Checked with real files made by FFmpeg, in all four formats, and a recording as browsers make them: finding the roar and the close-up, three directions giving three different cuts, and the finished video matching the timeline clip by clip in picture, sound and length. In the browser: all three kinds of source in one mashup, an upload that stops and goes on, and every edit still there after leaving. The preview and the finished video were compared picture by picture in each shape and in both languages.

**Not checked:** real match footage; a real AI watching or listening (no keys here); YouTube itself (a stand-in answers in the tests); phones other than an emulated one; Safari's camera recording.

## The whole plan

The request was larger than one change. In the order it is being built:

| Phase | Contents | State |
|---|---|---|
| 1 | Looking through the existing code, deciding what to reuse, this plan | Done |
| 2 | Mixed sources, analysis, the three directions, planning, timeline, rendering | Done |
| 3 | Storylines per comedy format (expectation and reality, meanwhile…, roast battle, fails compilation…) and saving one's own; commentary and roast voices over the clips, with editable scripts; reactions placed by what is in them; more effects chosen by event (instant replay, slow motion on the mistake, arrows and circles, meme text) | Next |
| 4 | The comedy copilot ("make this funnier", "find a better ending") working on the real timeline; more languages (Afaan Oromo, Arabic, French, Spanish) without analysing again; finding videos; titles, descriptions, hashtags and thumbnails for each platform; the creator's dashboard | After that |

Decisions that phases 3 and 4 rest on:

- **Moments are stored once per source and never copied into the plan,** so formats, languages and the copilot all work from the same analysis.
- **Every AI edit is a timeline edit.** The copilot will send the same `PUT /timeline` a person's drag does, so it can be undone and always shows in the render.
- **A real person's picture is never altered.** Effects are the kind any video editor has (zoom, freeze, speed, drawings on top); no faces are changed and nobody is made to say anything. Commentary voices are narrators, never a player's or a coach's.
- **Finding videos** means finding links (YouTube's search with a key). Their files still come from the creator.

## Trying it with real services

`./sceneai check` has a "Clip mashups" line for the three optional keys. Then upload a real video with a goal and someone talking, and look at the moments: labels should say what happens, "Speech written down" should show, and the plan's captions should mention what is really there.
