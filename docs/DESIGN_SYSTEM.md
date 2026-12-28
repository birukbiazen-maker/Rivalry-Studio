# Design system

SceneAi should feel like a matchday programme crossed with a creator tool: warm chalk paper, ink-black type, a pitch-green and electric-lime brand pair, condensed terrace-poster headlines, and generous, calm layouts. Tokens live in `apps/web/src/app/globals.css` (`@theme`); components in `apps/web/src/components`.

## Colour

| Token | Hex | Use |
|---|---|---|
| `chalk` / `chalk-2` | `#F6F3EC` / `#EFEADF` | App background, quiet fills |
| `paper` | `#FFFDF8` | Cards, sheets, inputs |
| `line` / `line-2` | `#E5DFD2` / `#D6CFBF` | Hairlines, control borders |
| `ink` → `ink-4` | `#14161A` `#3A3F47` `#52575F` `#63686F` | Text hierarchy; `ink` is also the primary button. Every step passes 4.5:1 on `paper`, `chalk` and `chalk-2` (`ink-4` ≥ 4.7:1) |
| `pitch` | `#0E5C3A` | Brand green: headers, selected styles, success |
| `lime` | `#C6F432` | Electric accent: the Create action, highlights, focus ring, progress |
| `flare` | `#FF5A1F` | Heat: live/voting states, unread dots |
| `sky`, `gold`, `danger` | `#2F6FED`, `#E9A800`, `#C21F35` | Facts/info, points & sample-data, errors. `danger` text passes 5.2:1 on `danger-50`; `gold` and `flare` are for icons and fills, not body text (under 3:1 on their tints) |

Rules: lime is reserved for the one most important action on a screen and for "live/creating" signals; never put lime text on chalk (contrast). Club colours appear only inside crests, banners and meme art — never as UI chrome.

## Type

- **Archivo** (variable `wdth` 62–125, `wght` 100–900) for everything. `.display` = 62% width, weight 850, uppercase, tight leading — used for page titles, numbers and scores. Body runs at normal width.
- **Abyssinica SIL** for the Amharic interface (OFL, self-hosted via `@fontsource/abyssinica-sil`, regular weight only — bold is synthesized), falling back to **Noto Sans Ethiopic**. Elements in Amharic (`lang="am"` / `.am`) get line-height 1.6 and are never uppercased. **Meme and video captions keep Noto Sans Ethiopic**, self-hosted from `/public/fonts` with exact family names so browser previews match the server meme and video renderers. See LOCALIZATION.md.
- **Anton / Archivo Black** for meme and caption text only; **DejaVu Sans Bold** for captions in Arabic.

Scale: display 104/88/56/44/36/30; body 15.5–17; meta 11–13. Numbers use `tabular-nums`.

## Shape, depth, motion

Radius: controls `rounded-xl` (12px), cards `--radius-card` (20px), hero panels 28px, pills full. Shadows: `--shadow-card` (hairline), `--shadow-lift` (hover/selected), `--shadow-pop` (dialogs, hero demo). Motion: 150 ms ease-out for state, `animate-rise` (8 px fade-up) for entering content, `active:scale-[0.97]` press feedback; all motion is disabled under `prefers-reduced-motion`.

## Components

`Button` (primary · accent · secondary · ghost · danger · inverse; sm/md/lg; loading), `IconButton` (always labelled), `Card`, `Badge` (tones), `Avatar` (club-colour ring), `ProgressBar`, `Skeleton`, `Stat`, `SectionTitle`, `Field` + `Input`/`Textarea`/`Select`, `Switch`, `Slider`, `Segmented`, `ChoiceCard`, `Checkbox`, `Dialog` (bottom sheet on phones), `Menu`, `Tooltip`, toasts, `EmptyState`/`ErrorState`/`ListSkeleton`, original spot illustrations, `ClubCrest` (generated, never official), `ClubPicker`, `MemePreview`, `PostCard`, `FixtureCard`, `ChallengeCard`, `CommunityCard`, `PublishDialog`, `ReportDialog`.

Class conflicts are resolved with `tailwind-merge` inside `cn()`, so callers can override component defaults safely (e.g. responsive `hidden sm:inline-flex`).

## Charts

The dashboard's columns and bars are one green (`#178a56`, 3:1 against the card) with square feet and 4 px rounded ends, hairline guides and one axis; numbers and names stay in text colours. One measure at a time, chosen above the chart. Every column can be reached with the keyboard and says its month and number; the same numbers are in a table underneath.

## Layout & navigation

Desktop: 264 px sidebar (logo, prominent lime **Create**, primary nav, account nav, profile card) + content (max 1180 px) + optional right rail. Mobile: sticky top bar (logo, credits, notifications) and bottom tab bar (Home, Explore, raised **Create**, Battles, Profile). Create opens a sheet: Banter & memes · Meme editor · Short video.

## States

Every list has a skeleton, an illustrated empty state with a next action, and an error state with retry. Errors are human sentences from the API's `message`; raw exceptions never reach users. Development/sample data is badged ("Sample data", "Development writer").

## Accessibility

Visible lime focus ring with ink halo on every interactive element; labelled icon buttons; `aria-pressed`/`aria-checked`/`aria-current` on toggles, radios and nav; `aria-live` on generation progress and results; dialogs trap focus (Radix); contrast ≥4.5:1 for all text; `lang="am"` on Amharic text for correct screen-reader voices; sliders and progress bars carry their own labels; link names include their visible text.

**Audited 2026-12-22** with axe-core (WCAG 2.1 A/AA) on 26 screens plus dialogs, on desktop and a Pixel 7 — `apps/web/e2e/a11y.spec.ts`, run in CI. The first pass found low-contrast greys (`ink-3` 4.49:1, `ink-4` 2.4:1) and error red on most screens, unlabelled sliders and progress bars, and link names that hid their visible text; all fixed. Not yet done: a manual pass with a screen reader (NVDA/VoiceOver/TalkBack), which automated checks cannot replace.

## Video look: Matchday Slam

The default look for rendered videos (`settings.look = 'matchday'`; `classic` is the alternative). Rules shared by renderer and editor live in `packages/shared/src/look.ts`:

- **Split:** club primary on the left, rival on the right, along the slash (top edge at 62% of the width, bottom at 30% in portrait). The rival side falls back to its second colour, then the club's second colour, ink or chalk when it is within 90 (RGB distance) of the club's colour or of lime. No club: pitch green and ink.
- **Slash:** lime `#C6F432` with an ink edge, 4.3% of the short side wide.
- **Sticker:** white card, ink edge, 38% ink shadow, tilted −3.5° / +3° alternately; 80% of the width in portrait.
- **Captions:** the caption font at 120% of the set size, ink outline and shadow; words appear 140 ms apart; the last word in the highlight colour.
- **Motion:** each scene's sticker pops in (60 % → 110 % → 100 % in 0.32 s), then floats: a bob of 0.65 % and a sideways drift of 0.55 % of the short side (2.4 s and 3.1 s cycles). One formula in `look.ts` (`stickerMotion` for the preview, `STICKER_MOTION_EXPR` for FFmpeg); a test checks they agree.
- **Overlays:** "SceneAi" + "● LIVE BANTER" label and the clubs' short names (top left), watermark (top right), progress bars (top), ticker (bottom), "VAR CHECK" card (orange `#FF5A36`) before the last scene's caption when there are three scenes or more, "TAG A RIVAL" on the sticker's top edge for the last 1.7 s.

## Simulations: animated pitch action

Animated scenes are acted by **original cartoon players** (never real people, faces, names or crests), drawn by `packages/shared/src/sim.ts` from scripts in `moment-scripts.ts`:

- **Players:** ink-outlined figures in the club's kit (light shirts get ink shorts and numbers, dark shirts white), skin tones picked per video so the cast stays the same across a moment's beats; team-mates wear different numbers (2–11; 1 is the keeper's); faces that read on every skin tone (eyes always have whites). Poses: stand, crouch, run, walk, wind-up, kick, slide, dive, fall, jump (a header), knee slide, point, hands on head, on their knees, celebrate, airplane, shush, dance. Keyframes blend one pose into the next (a wind-up into a kick swings the leg); running, walking, celebrating, laughing and despair are live cycles.
- **Referee:** black, yellow or teal, whichever stands apart from both clubs and the keepers' orange; no number; the red card shows only while the arm is raised.
- **Ball:** follows curved flights with spin and a dotted trail, a ground shadow that shrinks and fades with height, or sticks to a dribbler's feet; a kick starts at the kicker's foot and a pass can end at a moving player's feet.
- **Camera and effects:** zoom and pan keyframes, shake on impact, lime or white impact bursts, a "?" for a miss, a white flash for a goal, a corner flag, and words that read the same in every language ("OLÉ!", the 90+4' clock); on-screen ones stay put while the camera moves.
- **Crowd:** the two clubs' halves bob when idle, jump with arms up to cheer, slump to groan.
- **The fan's player:** the hero side's cast 0 in every script (the scorer, the tackler, the dribbler). The fan picks its shirt number (team-mates keep clear of it; keepers keep 1) and its celebration (arms up, knee slide, airplane, shush the rival fans, dance), which replaces the script's own wherever that player celebrates. A number, never a name: a name in club colours could pass for a real player.
- **Camera per scene:** match view as made, close-up (30 % closer, mostly on the fan's player) or wide.
- **Honesty:** every frame is badged SIMULATION (ምናባዊ ትዕይንት in Amharic videos).
- **The frame's shape:** an animation fills the whole frame in both looks, portrait, square or landscape. The engine works out which part of the world each frame shows (its shape, the camera's zoom and position) and draws the set out to it: a tall frame sees more rows of the stand above and more pitch below, a wide one a longer stand, more street, more skyline; walls run up and floors down; the terrace's back rows stand behind the giant flag, which runs the full width. No flat bands, no card. In the matchday look the labels, captions and ticker sit on top of the animation and the SIMULATION badge sits just above the ticker; picture scenes keep their sticker on the club split (and their pop sound).
- **Sharing:** a link to a post shows the post itself in Telegram, WhatsApp and the like: the whole picture in the middle (some apps crop to a square) over a soft blur of itself, a play button low on a video so it doesn't cover faces, and words on a card when there is no picture. On phones that can, **Share the video** or **Share the picture** hands over the file; elsewhere the button isn't shown and Download is. The file is fetched on the tap, to save people's data; if that outlasts what the browser allows, the button says "Ready. Tap to share". Under every shared post, **Make your own reply** opens the Studio (or the video wizard, for a video) on the other side of the same rivalry; someone new keeps that destination through sign-up, the confirmation email and onboarding, even if the email opens in another browser.
- **My fan:** `/studio/fan` designs the cartoon fan who plays the hero side's lead (the same cast slot as the fan's player) in every animated scene. Choices are fixed drawings and colours of ours, never a photo or a name; club colours are not a choice, they follow the video. Pictures show the hairstyles, headwear, beards and glasses on the fan as designed so far; colours are swatches with a tick, not colour alone. Everything is real radio buttons. The moving preview (30 pictures a second, with a pause button, still from the start for people who ask for less motion) stays in sight while choosing, and Save is always in reach. A headscarf covers the hair, so the hair choices step aside and say so. On the pitch caps and shawls come off, a headscarf stays, with long sleeves and leggings; at the pundit desk they wear the suit.
- **A friend's fan:** the friend plays the villain side's lead, one person through a whole moment (the striker who misses, or the keeper who is beaten). The invitation page asks before it sells: who, the preview, the words and what a yes means come before any button, with one main action that follows where the visitor is (join, design a fan, say yes). In the list of words the visitor's own lines carry the lime tag and the word itself, not colour alone. Leaving and taking someone out ask first and say what stays.
- **My voice (optional):** Settings → My voice saves the creator's own voice from two live recordings: a sentence agreeing to an AI copy of their voice, with their name in it, then a short match commentary read with feeling. There is no file upload, so nobody else's voice can be brought in, and nothing is shown to read until they have written their name and ticked that the voice is theirs. Once ready they can hear it in both languages, record it again or delete it (the dialog says what goes and what stays; its other button is "Keep it", because in Amharic "cancel" and "delete" are the same word). "My voice" then joins the narrators in Video settings. Videos using it carry **AI VOICE** (የAI ድምፅ) under the watermark, in the preview and the render, also when the watermark is off and the screen text is Clean.
- **AI video clips (optional, credits):** where an AI video service is set up, a scene's **AI video clip** button opens a confirmation stating the clip's length, its price and the rules (it starts from the scene's own drawing, never from an uploaded photo; original cartoon characters only; labelled AI VIDEO; its own sound left out). The clip then plays in the preview and the render as the scene's footage, full-frame, with an AI VIDEO badge where animations carry SIMULATION; the timeline marks the scene "AI clip", and the panel says what replaces it. A picture's camera move is hidden for clip scenes. In development a labelled test pattern stands in, and the dialog says so.
- **Action to the last second:** a scene longer than its animation goes on to the moment's next beat (the shot, then the scorer's celebration and the beaten keeper), never a held frame, unless the next scene already shows it; a fan scene plays once. After a script ends the camera keeps pushing in slowly (at most 15%). Sounds follow the beats, in the render and the preview.
- **Screen text, Everything or Clean:** in the matchday look, Video settings → Screen text → Clean keeps only the captions (and the progress bars): no ticker, labels, VAR stamp or "tag a rival" over the action; the SIMULATION badge drops to the bottom corner.
- **A whole video animated by default:** Visuals & voice (and a render) animate every scene still without a picture from its words, free, the same way as Redraw; AI pictures are a choice in Video settings (Scene visuals), for credits, with their illustration style shown only then. The wizard prices animated visuals as free.
- **Redraw animates:** Redraw (and Draw on an empty scene) turns the scene into the animation its words describe, free: the description, caption and voiceover are matched against every animation's own script and the football words in them (a shot plays the shot, keeper and crowd reacting; a corner set-up the set-up; a coffee house the watch party). With nothing to go on, it plays the fans' reaction to the video's own pitch moment. The scene's **Animation** menu changes it to any other.

## Off the pitch: fan scenes

Six animated scenes away from the pitch (`fan-scripts.ts`, sets in `sim-world.ts`), one scene each, 3.4 s, the same original cartoon people and the same honesty badge:

| Scene | Set | What happens |
|---|---|---|
| Coffee-house watch party | warm wall, window, zigzag border in both clubs' colours, a jebena with steaming cups | the TV plays the screamer; ours leap off their stools; theirs sprays his coffee, then facepalms |
| Sofa scream | living room, lamp, rug, sofa | the TV shows their penalty flying over; ours jumps up, popcorn everywhere; theirs hides his face |
| Pundit desk | studio with moving light beams, the desk split in the clubs' colours | the screen replays their own goal; our pundit points and laughs, theirs shrugs and gives up |
| Terrace drums | a giant rippling flag over bobbing rows, the rail | a drummer on the beat, scarves up, a flag waving |
| Minibus to the match | sky, parallax city, road | a blue-and-white minibus of our fans, scarves out of the windows, music notes, horn |
| Street party | painted house fronts, bunting | dancing, flags, confetti; one of theirs slinks past |

- **People:** fans wear their club's shirt (a stripe in the trim colour) and jeans, never a number; pundits a dark suit with a tie in their club's colour. Props: a drum (both hands land on its head, on the sound), a flag, a scarf held high, a coffee cup, a popcorn tub; café fans sit on low stools.
- **The TV is real:** a scene with a TV plays a pitch moment inside it with the same engine (the same cast, the fan's number), without its own badge; the room's reactions are timed to it.
- **Effects:** confetti in the clubs' colours, a spray (coffee or popcorn), sung notes.
- **The fan's banner:** one picture per video (Video settings → Your banner), hung in every animated scene where a real banner would be, and never on a person: a cloth over the front of our stand (every pitch moment), a poster under the café TV and above the sofa, the studio's side screen, a banner held up by the terrace crowd, the minibus's side panel, a banner strung across the street. The frame takes the picture's shape inside each spot, so the whole banner shows (words and all); the studio screen letterboxes it. It is drawn behind every person, and not on the TV inside a scene.
- **Rendering note:** nothing fades with an `opacity` attribute (resvg panics on some faded layers at the frame's edge); shapes use `fill-opacity`/`stroke-opacity`, effects shrink out, and the frame's overflow is painted over rather than clipped. A test keeps it that way.


## Conversations: fans who talk

Four places have a talking version (`talk-scripts.ts`, drawn by `sim-talk.ts`, timed by `talk.ts`): the coffee house, the sofa, the pundit desk, and inside the minibus. Two people, your fan and a rival, facing each other.

- **Mouths follow the sound.** The voice-over's loudness (25 steps a second) opens the mouth; a pause shuts it. The same timing drives the render and the preview, including the render's speed-up of a long voice-over.
- **The listener acts too:** blinks and nods, laughs at a good one, shakes their head at a bad one. In the coffee house the rival spits his coffee when your fan has the last word.
- **Camera:** close on whoever speaks, then back to both for the last reaction.
- **Speech bubble** in place of the caption: white, ink outline, the speaker's club code on its corner in the club's colour, words appearing as they are said. It sits above the speaker's head, whole inside the frame in every shape, at one text size per line. Off in Video settings, which brings the caption back.
- **Looks follow the voice:** a character with a woman's voice has braids.
- The honesty badge stays, and nothing covers it.

## Fan chants: a crowd on the beat

The stand and the street have a chanting version (`chant-scripts.ts`, drawn by `sim-chant.ts`, timed by `chant.ts`). Everything follows one grid worked out from the words: two beats of drum, two syllables to a beat, each line filling whole bars of four, clapping where the words leave room (clap, clap, clap-clap-clap to finish), then a cheer. A beat is 0.54 s (steady) or 0.44 s (fast).

- **Who:** your fan leads with a megaphone, a drummer hits every beat, the others answer with a fist in the air and clap overhead, hands meeting on the clap. In the street a rival walks past, sulking.
- **Camera:** closer for the leader's call, back to everyone for the answer, a small push on each beat.
- **The words** sit on a dark board low in the frame, in place of the caption: grey, turning lime as each is shouted, with a dot for every clap. An icon says who shouts (a megaphone, or three heads). Whole inside the frame in every shape. Off with speech bubbles in Video settings, which brings the caption back.
- **The voices** (`apps/api/…/render/chant-voice.ts`): each word is spoken once by a built-in voice, cut to its sound, stretched to its beats without changing pitch, and layered at ten pitches in two voices with small delays and an echo. The leader is one voice through a megaphone. **Shouted in rhythm, not sung: there is no melody.**
- **The mix:** the drum and claps are not lowered under the voices as other effects are, the music stops for the chant, and a limiter keeps the sum from distorting.
- The honesty badge stays, and nothing covers it.

## Sound: the action you can hear

Animated scenes sound like football, from `packages/shared/src/sound.ts`. Nothing is sampled: every sound is synthesised from noise and tones, so there is nothing to license, and the preview and the render use the same code.

- **Cues come from the script:** a kick when the ball leaves a foot (a dead ball struck, a shot after a dribble); a thud when it meets a player mid-flight (a header, a save, a deflection) and silence where it only passes through the air; light taps while a player dribbles; a trap when a pass arrives; the net when it ends in the goal; the referee's whistle when the card goes up or VAR decides; a roar or a groan when a side's crowd turns; a cartoon "boing" for a "?"; a murmur under every animated scene; a pop as each matchday sticker appears.
- **The sounds:** kick (a pitch-dropping thump near 110 Hz with a boot click), thud, trap, net (a swish of high noise with a rattle), whistle (a 2.9 kHz pea whistle with its trill), roar (two bands of swelling noise), groan (an "ohhh" with falling formants), boing, murmur, pop; off the pitch: clap (a crowd's, 26 pairs of hands within a few hundredths of a second), drum (a deep skin falling from 90 to 48 Hz, and the slap), honk (a two-tone horn, 0.3 s blasts), cheer (a room of fans), splash.
- **Off the pitch:** the TV's match is heard through the set (its kicks, net and crowd at 35 %, shifted to when it plays); the room cheers when our fans leap up (once, however many) and groans when theirs give up; the drum sounds on every stroke, twice a second; a script can call any sound at a set volume (the minibus horn before the fans' cheer, so it is heard; the terrace crowd at 45 % under the drum).
- **In the mix:** one effects track for the video, mixed with the music and ducked with it under the voice; the fan can turn it off or change its volume (Video settings → Music).

