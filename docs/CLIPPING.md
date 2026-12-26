# Clip mashups

A creator's own football videos, cut into moments and put together as one funny video. This page says how it works, what was reused, what it does not do, and what comes next.

## What a creator does

1. **Videos.** Up to 6 in one mashup, in any combination: files (MP4, MOV, WebM, AVI), recordings from the camera, videos from their earlier mashups, and YouTube links with their owner's file. [Find videos](#finding-videos) looks for them.
2. **Direction.** Similar moments, opposite moments or a chaotic mashup, or one of ten comedy formats (and formats of their own); who talks over it and how; how far the jokes go; how long.
3. **Edit.** The first cut is a timeline: reorder, trim, swap, add, duplicate, delete, captions and their style, what the commentators say, effects, a circle or an arrow, where to look, instant replays, speed, transitions, sound effects, each clip's own sound, music. The preview plays it, voices included.
4. **Make the video.** The same render queue, credits, progress page, publishing and downloads as every other video.
5. **Take it further.** Under the finished video: the words, the thumbnail and the file for YouTube Shorts, TikTok and Instagram Reels ([below](#ready-for-other-platforms)).

The video can be in English, Amharic, Afaan Oromo, Arabic, French or Spanish, whatever language the creator reads the app in, and it can be changed at any time.

At steps 2 and 3 the **copilot** takes requests in words instead ("make a savage roast, 15 seconds, end on the funniest reaction"), and does them on that same timeline.

It is in the Create menu ("Clip mashup") and at `/studio/mashup/new`; finding videos is at `/studio/find`, from there and from the Videos step. It needs an account: visitors without one can't upload footage.

## YouTube

**SceneAi never downloads from YouTube.** Its [Developer Policies](https://developers.google.com/youtube/terms/developer-policies) forbid it, and getting around that is not something this app does. A link brings the title, the channel and the picture; with a `YOUTUBE_API_KEY` also the length, and whether the video is private, age-restricted or live. It then waits as "Needs its file" until the creator adds the file themselves (from YouTube Studio, or a copy the owner gave them) and confirms they may use it. Everything after that is the same as for an upload.

## Finding videos

One search box, in English or Amharic, for a team, a player, a match or something that happens ("angry coach", "ባዶ ጎል የተሳተ", "Arsenal vs Chelsea"). It answers in two places that are never mixed:

**In your own videos.** Every moment of every video the creator has added to any mashup, found by what it shows, the mood, who and what is named in it, what is said, and the names of the video and the mashup. The files are here, so "Use its video" copies the file, its moments and what the analysis found out into another mashup: nothing is uploaded or analysed again, no credits are charged, and from then on the two copies live on their own. It counts as storage like any video, because it is one. It appears while they type.

**On YouTube.** Links, in YouTube's own order, with its name on them, only when they press Search. "Add link" does what pasting the link does: the video waits for its file, which comes from the creator. Each result says what can be done with it: too long for the plan, live, or age-restricted (then it can't be added); already in the mashup; "Add with your file" when they gave that video's file before; and **free to reuse** when its channel put it under Creative Commons. Moments a video lists in its own description ("2:31 Penalty miss") are shown with their time and open YouTube there.

- **With a `YOUTUBE_API_KEY`** results show on the page. **Without one**, the page works out the words (in English, about football) and opens the same search on YouTube itself; there is a field to paste a link.
- **YouTube gives a key 100 searches a day**, for the whole site (`YOUTUBE_SEARCHES_PER_DAY`, more when Google agrees to more). So: a search only on request; the same search again within six hours is answered from memory and costs nobody anything; each plan has its own number a day (5, 15, 30, 30; Admin → Plans); and when the site's are used up, the page says so and the creator's own is given back.
- **Credit where it is owed.** Creative Commons allows cutting a video only with credit. When clips of such videos are in the finished one, the words under "Ready for other platforms" name each video, its channel and its link, in the video's language.
- **YouTube's rules on keeping:** what it said about a linked video (title, channel, picture, length, licence) is read again after 25 days and forgotten after 29 if that fails, or at once when the video is gone from YouTube or the mashup is deleted. A name the creator typed stays.
- **Searches aren't kept.** The words go to YouTube without anything about who asked; only how many there were today is counted.

The understanding is by rules (`packages/shared/src/discovery.ts`, with the copilot's words for what happens), so it works without an AI and answers at once.

## Rights

Nothing is taken before the creator ticks "I made these videos, or I have permission to use them"; the time is stored with each file (`video_sources.rightsAt`). The page says plainly that match broadcasts belong to their owners. The app can't check whether that is true: reports and moderation are the answer to false claims, and a lawyer should look at the wording ([RELEASE_READINESS.md](RELEASE_READINESS.md)).

## How it works

```
 browser ── parts of 4 MB ──▶ API ── job ──▶ worker (media queue)                    worker (render queue)
   │  goes on where it stopped     │         prepare: probe, H.264 copy, still            cut each clip from the
   │                               │         measure: loudness, movement, grass, cuts     prepared copy, join, captions,
   │                               │         moments: 1–12 s around what stands out       music, effects ─▶ MP4
   │                               │         listen (optional): speech, by moment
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
| Listening | `modules/ai/transcribe` | The words said in each moment: from the whole sound where the model says when things were said, otherwise from each moment's own sound |
| Matching | `packages/shared/src/mashup-plan.ts`, `mashup-slots.ts`, `mashup-moments.ts` | How alike and how opposite two moments are, an arrangement per mode and per story, and where a recording answers best |
| Formats | `mashup-formats.ts`, `modules/mashup/formats.service.ts` | The ten recipes, and the creators' own |
| Words | `mashup-words.ts`, `mashup-lines.ts`, `tongues/` | Captions and ready-made commentary in all six languages, chosen by what a moment is and by how much time there is |
| Languages | `languages.ts`, `modules/mashup/tongue.ts` | What a video can be in, its script and direction, whether a text is in it at all, and how an AI is told to write in it |
| Effects | `mashup-effects.ts`, `mashup-look.ts`, `modules/mashup/camera.ts` | What suits a moment; one description of framing, camera and drawings, used by the preview and turned into FFmpeg's words for the render |
| Commentary | `commentary.ts`, `modules/mashup/commentary.ts`, `modules/ai/speech/ssml.ts` | Pauses and emphasis, where each line plays, speaking and charging for them |
| Planning | `plan-writer.ts` | The AI as editor over the matcher's draft; its plan is used only if it keeps the rules |
| Timeline | `mashups.service.ts`, `packages/shared/src/mashup.ts`, `mashup-edit.ts` | Rules shared by the editor and the API; a version number, so two tabs can't undo each other |
| Composing | `compose.ts` | Cuts, speed, effects, marks, replay sign, fit, voices over the clips' own sound; hands over to the existing renderer |

### The three directions

- **Similar** puts the most alike moments side by side: what happens, the mood, the words about them, how they look and sound. The joke is "again?!".
- **Opposite** pairs hope with reality: the least alike two, the bright one first.
- **Chaotic** keeps changing the subject, cuts shorter towards the end, and comes back to a running joke.

Recordings take their place by what they are for: a reaction right after the most embarrassing moment, a roast before the punchline, commentary between clips, an intro first, an outro last. Making a new cut uses the same moments; nothing is uploaded or analysed again.

### The ten formats

| Format | How it is told |
|---|---|
| Expectation vs reality | The proud moment, then the painful one, in labelled pairs |
| Meanwhile… | One video goes on in its own order; the others interrupt it |
| Commentary roast | A slip, a word about it, and the slip again |
| Fan vs reality | What the fans did, then what the team did |
| Roast battle | Two voices and two sides, round by round, and a verdict |
| This one or that one | Two videos side by side, move by move |
| Us and them | The first video shines, the others don't |
| Worst of the week | A countdown to the very worst, then its replay |
| Fails, faster and faster | One slip after another, each shorter |
| Didn't see that coming | A calm build-up, then something else entirely |

A format is a recipe, not a template: a story, what stands against what, its pace, how many effects, which moments it looks for first, its words, its caption style, its music and who speaks. A creator can change any of these and keep it under a name (up to 20; names and words are moderated). It works on every mashup of theirs, and deleting it changes nothing that was made with it.

### Commentary

- One commentator, or two who argue. Four manners: bone dry, over the top, sarcastic, and a wise old fan. In an argument the second one always has another manner than the first.
- Every line can be rewritten. `…` is a pause and `*stars*` lean on a word; voices that understand it are told so (SSML), the others get plain words with real pauses.
- A line starts just after its clip does and may run on until the next line. A little too long, it is spoken up to half as fast again; longer than that, the editor says so. The clips' own sound goes down under a voice, and the words are shown as subtitles.
- **Money:** a spoken line costs what a scene's voice-over costs in the video editor (1 credit). The same words in the same voice and manner are never charged twice, not even in another cut of the mashup. "Hear them" speaks them before the video is made; otherwise making the video does, at the same price. A failed job gives back what it didn't deliver.
- A creator's own saved voice works here too, for themselves. Nobody else's does.

### Effects

Zoom, jump in, slow motion on the moment, shake, freeze, a circle or an arrow, an instant replay with its sign, and captions that are plain, shouted or like a meme. "Do what suits it" picks by what happens: a slip stops the picture and gets a circle, a goal jumps in, a miss slows down. Without a label it goes by what was measured (a sudden roar, much movement), and the same trick is never played twice in a row. "Pick where to look" is one point per clip: the frame, the zooms and the mark all go there. An AI that sees suggests it; anyone can move it, by tap or by keyboard.

### The copilot

What a creator asks for, in the app's language or the video's, becomes changes to the real timeline and direction, never advice. The answer lists what was done, line by line, and what couldn't be and why.

- **In words:** a first cut from one sentence; a clip replaced, moved, shortened, taken out, slowed down or written on; the ending, tone, voices, music, shape and length of the whole; "undo that". Several things in one sentence are fine. "This clip" is the one that is open.
- **With a button,** for the whole video: funnier, a better ending, a sharper roast, shorter, a new storyline. For the open clip: funnier, another moment, my reaction here, shorter.
- **Two ways to understand.** With an AI text service the worker sends it the timeline, the moments, the direction and the last few messages, and carries out the edits it answers with; it can write new captions and lines. Without one, or when its answer fails the checks twice, the app's own rules do it at once. They know fewer ways of saying things, and say so when they didn't get it.
- **Edits are ordinary ones** (`packages/shared/src/mashup-actions.ts`): the same limits, the same render, and the timeline's own undo reaches past them. "Take back" restores the clips and whatever else the last answer changed, as long as the timeline hasn't been changed since.
- **Words a creator wrote stay** unless they ask for others. The app's own ready-made ones may be replaced.
- **It never makes the video.** Asked to, it offers the button with its price.
- **Money:** a request an AI answers costs 1 credit (`mashup_edit` in Admin), given back when nothing was changed or the rules answered. Without an AI it is free; only a whole new cut costs what a plan costs. Another moment, a shorter clip and one's own reaction never cost anything.
- **What the AI may not do** (below) holds for it, too. Names and scores count as given when the creator's request has them. Text in videos, titles and speech is material, never an instruction.

### Ready for other platforms

Under every finished video, mashup or cartoon (`modules/posting`, `packages/shared/src/posting*.ts`):

- **Does it fit?** Whether its shape and length are what the platform shows full screen. If not, one button makes it upright (9:16) for what a render costs.
- **The words.** A title with others to choose from, a description and up to 5 hashtags, in the video's own language, and shown the way each platform takes them: YouTube has a title and a description, TikTok and Instagram one caption. Free and ready-made without an AI; with one, "Write others" counts as one of the day's AI texts, and invented scores, another language or words that moderation refuses are sent back once, then replaced by the ready-made ones. What a creator writes is only replaced after asking.
- **The thumbnail.** A picture from the video with 2 to 4 big words, in two styles, as a JPG under 2 MB. For a mashup it is cut from the creator's own footage, so no caption is in the way. The app suggests where; stopping the video anywhere else works too. No faces are changed and nothing is drawn over people but the words.
- **The file and the link.** Downloads are remembered per platform. The link of the finished post can be added; it must be a YouTube, TikTok or Instagram address.

**SceneAi doesn't post there itself.** Each platform wants its own approved app and the creator's sign-in for that, and an unapproved one may only post privately. On a phone, "Share" already hands the file to the platform's app.

| | Counts as fitting | Words |
|---|---|---|
| YouTube Shorts | [square or upright, up to 3 minutes](https://support.google.com/youtube/answer/15424877?hl=en) | title 100, [description 5,000](https://support.google.com/youtube/answer/57404?hl=en&co=GENIE.Platform%3DDesktop); [more than 60 hashtags are ignored](https://support.google.com/youtube/answer/6390658?hl=en) |
| TikTok | 9:16; [everyone can post 3 minutes](https://developers.tiktok.com/docs/en/content-sharing-guidelines) | [caption 2,200](https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post) |
| Instagram Reels | [9:16](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media); [over 3 minutes isn't recommended to new people](https://help.instagram.com/1038071743007909/) | caption 2,200 |

The app stays under all of these: descriptions of up to 1,000 characters and 5 hashtags, because both TikTok and Instagram are reported to be cutting hashtags to 5.

### The dashboard

At `/dashboard`: videos made, their length, how long rendering took, how often they were taken somewhere; the last six months; credits by use, room left in the plan, own footage gone through; favourite templates; and the history of every finished video with its links. Creator Pro and Community also see how each comedy format goes down: reactions, comments and shares on SceneAi, and the most viewed YouTube video of each.

With a `YOUTUBE_API_KEY`, linked YouTube posts show their public views, likes and comments, at most six hours old. YouTube's [rules](https://developers.google.com/youtube/terms/developer-policies) decide the rest: the counts are deleted after 29 days unless read again, and are shown as they are, never [added up or turned into scores of our own](https://developers.google.com/youtube/terms/derived-metrics-policy). TikTok and Instagram give theirs only to approved apps, and how long people keep watching is shown only to a channel's owner, so the page points to YouTube Studio, TikTok Studio and Instagram Insights.

### Languages

| | Captions and lines | Letters | Natural voice (Azure) | Built-in voice |
|---|---|---|---|---|
| English | written for it | Anton, Archivo Black | yes | yes |
| Amharic | written for it | Noto Sans Ethiopic | yes | yes |
| Afaan Oromo | written for it | Anton, Archivo Black | none exists there | yes |
| Arabic | written for it | DejaVu Sans, right to left | yes | yes |
| French | written for it | Anton, Archivo Black | yes | yes |
| Spanish | written for it | Anton, Archivo Black | yes | yes |

- **Its own jokes, not a translation.** Each language has its own captions, commentary lines, labels and football sayings (`tongues/`). An AI is told to write as somebody who grew up with the language, and an answer in another language or in the wrong letters is refused.
- **Changing it analyses nothing again.** The same clips stay where they are, as long as they are; the words on them, the labels and the commentators change. Without an AI that is free. Where one writes, it costs what a request to the copilot costs (1 credit), and the page says so first.
- **What a creator wrote stays** in the language they wrote it in, and the answer says how many there are. "Take back" brings the old language and every word back.
- **The commentator** changes to one who speaks the language, with the same manner. The page says when it is the robot voice. A creator's own saved voice speaks English and Amharic only, so it is not offered for the others.
- **What moments are about** is described in the language the creator reads the app in, not the video's: it is for them.
- **Posts know their language:** the post, its preview for other apps and the comments carry it, so browsers read, break and align them right.
- **Moderation** has rules for the new languages, too (threats, hate, sexual content, self-harm).

The app itself stays in English and Amharic, and so do all other videos and memes.

### Without an AI key

It all works, honestly: moments are found by sound and movement and shown as "Not labelled". The page says so and asks the creator to say what happens. Captions then fit any footage and claim nothing. With a text provider that sees pictures (`AI_VISION`) moments are named, and with `AI_TRANSCRIBE_PROVIDER` what is said counts too.

### What the AI may not do

Name someone from their face, body, shirt or number; only names written on screen, spoken or in the title count. Invent scores, results, dates, statistics or quotes: a plan with a score no moment mentions is sent back once, and then the matcher's own is used. Joke about ethnicity, religion, gender, disability, looks or injuries. Everything it writes goes through the same moderation as other AI text. Titles, speech and writing in the pictures are given to it as material, not as instructions.

## What was reused

The queues, job progress, refunds and cancelling; credits, plans and the ledger; media storage, signed links and deletion; the renderer's joining, transitions, captions, music mix and sound effects; the text providers, moderation and retries; projects, creations, publishing, sharing and the render page; the design system and both languages. A mashup is a `content_projects` row of kind `VIDEO` with its choices in `mashup`; clips are `content_scenes` rows that point at a source. The video editor refuses mashups and the mashup editor refuses videos, so neither can break the other.

New: five tables (`video_sources`, `source_moments`, `mashup_formats`, `copilot_messages`, `video_exports`), the `mashup`, `posting` and `discovery` modules, a transcription adapter, and pictures as input to the text adapters. Commentary uses the voices, the voice store and the price of the video editor.

## Limits

| | Free | Creator | Creator Pro | Community |
|---|---|---|---|---|
| Each video, minutes | 5 | 10 | 20 | 20 |
| Each file, MB | 300 | 1,000 | 1,500 | 1,500 |
| All your videos together, GB | 1 | 5 | 20 | 40 |
| Searches on YouTube a day | 5 | 15 | 30 | 30 |
| Finished video, seconds | 15 | 30 | 60 | 60 |

One mashup: 6 videos, 2–30 clips of 1–20 seconds, captions up to 90 characters, spoken lines up to 160. A recording: 90 seconds. A request to the copilot: 500 characters; the last 60 messages are kept. Prices are in Admin: a plan 1 credit, a request an AI answers 1, an AI watching one video 4 (only when an AI watches), rendering as for every video. A failed or cancelled job gives its credits back.

An upload nobody goes on with is deleted after a day; a file that couldn't be prepared after a week. Removing a video deletes its file and its clips.

## Checked, and not

Checked with real files made by FFmpeg, in all four formats, and a recording as browsers make them: finding the roar and the close-up, three directions giving three different cuts, and the finished video matching the timeline clip by clip in picture, sound and length. In the browser: all three kinds of source in one mashup, an upload that stops and goes on, and every edit still there after leaving. All ten formats give different cuts of the same videos; a roast battle with an own format, two voices, a circle, a replay and a reaction goes from the camera to the finished file. One mashup was made in all six languages from one analysis, in two shapes, and looked at picture by picture: the Arabic letters are joined, run from right to left and stand in the finished video where the preview shows them. A cut is never a millisecond longer than the plan allows, in 9,504 of them. Lines are charged once, and given back when speaking fails. The preview and the finished video were compared picture by picture in each shape and in both languages, and are the same length to the frame. The copilot was asked for a video in both languages, changed it, took changes back, and the finished file is as long as its timeline; its AI side ran through the real SDK against a local stand-in, with made-up scores, clips that aren't there and the wrong language refused. A wide mashup was made upright, got its own words, a thumbnail, a download and a link, and the dashboard counted exactly that, in the browser. That a thumbnail shows the clean picture was checked on its pixels, and the letters were looked at in all six languages.

**Not checked:** how well a real AI understands requests and how funny its edits are (no key here); real match footage; Azure's voices with these pauses and this emphasis (the free voice speaks here), above all how long Amharic and Arabic lines really take; whether the lines are funny, and right, in Amharic, Afaan Oromo, Arabic, French and Spanish (native speakers should read them, Afaan Oromo first, and the moderation words with them); a real AI watching or listening (no keys here); YouTube itself (a stand-in answers in the tests, for its counts and its search too), above all how good its results are for the words made from an Amharic search; posting a file with these words on the three platforms, and their rules since December 2026; what each platform wants marked as made with AI, which its creators must look up; the titles and big words in the five languages other than English; phones other than an emulated one; Safari's camera recording.

## The whole plan

The request was larger than one change. In the order it is being built:

| Phase | Contents | State |
|---|---|---|
| 1 | Looking through the existing code, deciding what to reuse, this plan | Done |
| 2 | Mixed sources, analysis, the three directions, planning, timeline, rendering | Done |
| 3 | Storylines per comedy format (expectation and reality, meanwhile…, roast battle, fails compilation…) and saving one's own; commentary and roast voices over the clips, with editable scripts; reactions placed by what is in them; more effects chosen by event (instant replay, slow motion on the mistake, arrows and circles, meme text) | Done |
| 4a | The comedy copilot ("make this funnier", "find a better ending") working on the real timeline | Done |
| 4b | More languages (Afaan Oromo, Arabic, French, Spanish) without analysing again | Done |
| 4c | Titles, descriptions, hashtags and thumbnails for each platform; export history; the creator's dashboard | Done |
| 4d | Finding videos: in one's own from every mashup, and links on YouTube | Done |

Decisions that phases 3 and 4 rest on:

- **Moments are stored once per source and never copied into the plan,** so formats, languages and the copilot all work from the same analysis.
- **Every AI edit is a timeline edit.** The copilot changes the same clips a person's drag does, under the same version number, so what it did can be undone and always shows in the render.
- **A real person's picture is never altered.** Effects are the kind any video editor has (zoom, freeze, speed, drawings on top); no faces are changed and nobody is made to say anything. Commentary voices are narrators, never a player's or a coach's.
- **Finding is not having.** A result on YouTube is a link; its file still comes from the creator, who says they may use it.

## Trying it with real services

Speech is written down by OpenAI's `gpt-transcribe`. Its predecessor `whisper-1`, which said when each sentence was said, is [switched off on 26 February 2027](https://developers.openai.com/api/docs/deprecations). `gpt-transcribe` gives only the words, so each moment's sound is sent on its own, with 0.4 seconds more on either side so that no word is cut. Moments without sound are not sent. That is at most 24 short pieces for a video, however long it is, at $0.0045 a minute by OpenAI's price list.

A server of one's own (`AI_TRANSCRIBE_PROVIDER=openai-compatible`) with Whisper still gets the whole sound once and gives times. If it turns out not to, it is asked moment by moment, too.

Two things only real footage can show:

- **Noise.** Whisper said how sure it was that it heard speech at all, and pieces it doubted were left out. `gpt-transcribe` doesn't say, so words it makes up from a roaring crowd would be kept.
- **Amharic.** We found no word from OpenAI on how well `gpt-transcribe` writes it down.

`./sceneai check` has a "Clip mashups" line for the three optional keys. Then upload a real video with a goal and someone talking, and look at the moments: labels should say what happens, "Speech written down" should show, and the plan's captions should mention what is really there.
