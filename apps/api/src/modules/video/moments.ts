import { type AnimatedScene, braidsFor, type Chant, chantScene, type ChantScene, chantTrack, FAN_SCENE_MS, type FanScene, isChantScene, isFanScene, isTalkScene, type LookBrand, mouthAt, type PitchMoment, posterT, type SceneLine, type SimChoice, type SimFrameOptions, simFrameSvg, simSceneMs, simSceneOf, type TalkScene, talkScene, talkTrack } from '@sceneai/shared';
import { svgToPng } from '../media/raster';

/**
 * Pitch moments: simulated football moments, animated by the shared simulation
 * engine (packages/shared/src/sim.ts) with ORIGINAL cartoon players in the two
 * clubs' colours. No real people, faces, names or crests; every frame carries a
 * SIMULATION badge. This file holds each beat's words and timing; the
 * animation scripts live in packages/shared/src/moment-scripts.ts.
 */

export interface MomentBeat {
  caption: { en: string; am: string };
  narration: { en: string; am: string };
  visualPrompt: string;
  durationMs: number;
  motion: 'zoom_in' | 'zoom_out' | 'still';
}

/** Captions, narration and timing for each beat. Fiction about generic players; no names. */
export const MOMENT_BEATS: Record<PitchMoment, [MomentBeat, MomentBeat, MomentBeat]> = {
  penalty_miss: [
    { caption: { en: 'Penalty. Big moment.', am: 'ፍፁም ቅጣት ምት። ትልቅ ጊዜ።' }, narration: { en: 'Penalty. One kick. The whole city is watching.', am: 'ፍፁም ቅጣት ምት። አንድ ምት። ከተማው በሙሉ እያየ ነው።' }, visualPrompt: 'Cartoon: a footballer in the rival kit stands over the ball at the penalty spot, a goalkeeper waits on the line, packed stands. Flat comic style, generic characters, no real people, no logos, no text.', durationMs: 3000, motion: 'zoom_in' },
    { caption: { en: 'Row Z says thanks.', am: 'ኳሷ ወደ ሰማይ ሄደች።' }, narration: { en: 'And that ball is still climbing.', am: 'ኳሷ አሁንም ወደ ላይ እየወጣች ነው።' }, visualPrompt: 'Cartoon: the penalty taker strikes and the ball flies high over the crossbar into the crowd. Flat comic style, motion lines, generic characters, no real people, no text.', durationMs: 2600, motion: 'still' },
    { caption: { en: 'Practise. Please.', am: 'እባክህ ተለማመድ።' }, narration: { en: 'Maybe next season. Maybe.', am: 'ምናልባት በሚቀጥለው ዓመት።' }, visualPrompt: 'Cartoon: the penalty taker holds their head in despair while the goalkeeper grins and fans cheer. Flat comic style, generic characters, no real people, no text.', durationMs: 3200, motion: 'zoom_out' },
  ],
  screamer: [
    { caption: { en: 'From way out there?', am: 'ከዚያ ርቀት?' }, narration: { en: 'Surely not from way out there.', am: 'ከዚያ ርቀት ሊመታ ነው?' }, visualPrompt: 'Cartoon: a footballer runs with the ball far from goal, a defender chasing. Flat comic style, generic characters, no real people, no text.', durationMs: 3000, motion: 'zoom_in' },
    { caption: { en: 'TOP. CORNER.', am: 'ከላይኛው ጥግ!' }, narration: { en: 'Top corner. The keeper had no chance.', am: 'ከላይኛው ጥግ! በረኛው ምንም ማድረግ አልቻለም።' }, visualPrompt: 'Cartoon: a long-range shot rockets into the top corner while the goalkeeper dives too late. Flat comic style, motion lines, generic characters, no real people, no text.', durationMs: 2600, motion: 'still' },
    { caption: { en: 'Frame it.', am: 'ይህን በፍሬም ስቀሉት።' }, narration: { en: 'Somebody frame that one.', am: 'ይህንን ጎል በፍሬም ስቀሉት።' }, visualPrompt: 'Cartoon: the scorer celebrates with arms up while the goalkeeper lies stunned on the grass. Flat comic style, generic characters, no real people, no text.', durationMs: 3200, motion: 'zoom_out' },
  ],
  tackle: [
    { caption: { en: 'Clear run on goal…', am: 'ወደ ግብ ነፃ ሩጫ…' }, narration: { en: 'A clear run on goal. Or so they thought.', am: 'ወደ ግብ ነፃ ሩጫ። እንደዚያ መስሏቸው ነበር።' }, visualPrompt: 'Cartoon: an attacker dribbles towards goal while a defender closes in from behind. Flat comic style, generic characters, no real people, no text.', durationMs: 3000, motion: 'zoom_in' },
    { caption: { en: 'Not today.', am: 'ዛሬ አይሆንም።' }, narration: { en: 'Not today. Clean as you like.', am: 'ዛሬ አይሆንም። ንፁህ ቅልበሳ።' }, visualPrompt: 'Cartoon: the defender makes a clean sliding tackle and wins the ball; the attacker is in mid-air. Flat comic style, impact burst, generic characters, no real people, no text.', durationMs: 2600, motion: 'still' },
    { caption: { en: 'Ball first. Always.', am: 'መጀመሪያ ኳሱ።' }, narration: { en: 'Ball first. Every single time.', am: 'ሁልጊዜ መጀመሪያ ኳሱ።' }, visualPrompt: 'Cartoon: the defender celebrates while the attacker sits on the grass, shocked. Flat comic style, generic characters, no real people, no text.', durationMs: 3200, motion: 'zoom_out' },
  ],
  keeper_save: [
    { caption: { en: 'Shot incoming!', am: 'ምት እየመጣ ነው!' }, narration: { en: 'Here comes the shot.', am: 'ምቱ እየመጣ ነው።' }, visualPrompt: 'Cartoon: an attacker shoots at goal, the goalkeeper set on the line. Flat comic style, generic characters, no real people, no text.', durationMs: 3000, motion: 'zoom_in' },
    { caption: { en: 'SAVED.', am: 'አዳነ!' }, narration: { en: 'Saved! What a stop.', am: 'አዳነ! እንዴት ያለ ማዳን።' }, visualPrompt: 'Cartoon: the goalkeeper flies across the goal and stops the ball with their gloves. Flat comic style, impact burst, generic characters, no real people, no text.', durationMs: 2600, motion: 'still' },
    { caption: { en: 'Brick wall.', am: 'የጡብ ግድግዳ።' }, narration: { en: 'Nothing gets past today.', am: 'ዛሬ ምንም አያልፍም።' }, visualPrompt: 'Cartoon: the goalkeeper celebrates while the shooter holds their head. Flat comic style, generic characters, no real people, no text.', durationMs: 3200, motion: 'zoom_out' },
  ],
  open_goal_miss: [
    { caption: { en: 'Empty net. Easy.', am: 'ባዶ ግብ። ቀላል።' }, narration: { en: 'Empty net. The easiest goal of the season.', am: 'ባዶ ግብ። የዓመቱ ቀላሉ ጎል።' }, visualPrompt: 'Cartoon: an attacker alone in front of an empty goal, the goalkeeper lying far away. Flat comic style, generic characters, no real people, no text.', durationMs: 3000, motion: 'zoom_in' },
    { caption: { en: '…how?', am: '…እንዴት?' }, narration: { en: 'How? Just how?', am: 'እንዴት? በእውነት እንዴት?' }, visualPrompt: 'Cartoon: the attacker shoots and the ball goes wide of the empty goal. Flat comic style, motion lines, generic characters, no real people, no text.', durationMs: 2600, motion: 'still' },
    { caption: { en: 'Still thinking about it.', am: 'ሳምንቱን ሙሉ ያስቡበታል።' }, narration: { en: "They'll be thinking about this one all week.", am: 'ይህን ሳምንቱን ሙሉ ያስቡበታል።' }, visualPrompt: 'Cartoon: the attacker holds their head in despair while fans in the stands laugh. Flat comic style, generic characters, no real people, no text.', durationMs: 3200, motion: 'zoom_out' },
  ],
  var_offside: [
    { caption: { en: "They think they've scored.", am: 'ጎል ያገቡ መስሏቸዋል።' }, narration: { en: "They think they've scored. Look at that celebration.", am: 'ጎል ያገቡ መስሏቸዋል። ደስታቸውን ተመልከቱ።' }, visualPrompt: 'Cartoon: a footballer celebrates wildly, the ball in the net behind them. Flat comic style, generic characters, no real people, no text.', durationMs: 3000, motion: 'zoom_in' },
    { caption: { en: 'VAR is checking…', am: 'VAR እያጣራ ነው…' }, narration: { en: 'Hold on. VAR is checking.', am: 'ቆይ። VAR እያጣራ ነው።' }, visualPrompt: 'Cartoon: a video review monitor shows two offside lines across a pitch. Flat comic style, no real people, no logos.', durationMs: 2600, motion: 'still' },
    { caption: { en: 'Offside. Sit down.', am: 'ከጨዋታ ውጪ። ተቀመጡ።' }, narration: { en: 'Offside. You can sit down now.', am: 'ከጨዋታ ውጪ። አሁን መቀመጥ ትችላላችሁ።' }, visualPrompt: 'Cartoon: the celebrating footballer freezes in shock while a defender looks smug. Flat comic style, generic characters, no real people, no text.', durationMs: 3200, motion: 'zoom_out' },
  ],
  corner_header: [
    { caption: { en: 'Corner. Everyone in the box.', am: 'ኮርነር። ሁሉም ሳጥን ውስጥ።' }, narration: { en: 'Corner kick. Every head in the box is waiting.', am: 'የማዕዘን ምት። ሳጥኑ ውስጥ ያለው ሁሉ እየጠበቀ ነው።' }, visualPrompt: 'Cartoon: a footballer stands over the ball at the corner flag while players jostle in the penalty box. Flat comic style, generic characters, no real people, no logos, no text.', durationMs: 3000, motion: 'zoom_in' },
    { caption: { en: 'HEADER. GOAL.', am: 'በጭንቅላት! ጎል!' }, narration: { en: 'Up, up, and a bullet header into the net.', am: 'በጭንቅላት የተገጨ ኳስ ቀጥታ ወደ መረብ!' }, visualPrompt: 'Cartoon: a footballer leaps above a defender and heads the ball into the net. Motion lines. Flat comic style, generic characters, no real people, no logos, no text.', durationMs: 2600, motion: 'still' },
    { caption: { en: 'Slide of the season.', am: 'የዓመቱ ምርጥ ደስታ።' }, narration: { en: 'Knee slide, all the way to the corner flag.', am: 'ደስታው እስከ ማዕዘኑ ባንዲራ ድረስ።' }, visualPrompt: 'Cartoon: the scorer knee-slides with arms wide while a team-mate runs to join. Flat comic style, generic characters, no real people, no logos, no text.', durationMs: 3200, motion: 'zoom_out' },
  ],
  own_goal: [
    { caption: { en: 'Just a cross…', am: 'ቀላል ቅብብል ብቻ…' }, narration: { en: 'Nothing to worry about. Just a cross into the box.', am: 'ምንም የሚያሳስብ የለም። ወደ ሳጥኑ የተላከ ቅብብል ብቻ ነው።' }, visualPrompt: 'Cartoon: a winger dribbles down the flank while a defender sprints back toward goal. Flat comic style, generic characters, no real people, no logos, no text.', durationMs: 3000, motion: 'zoom_in' },
    { caption: { en: 'WRONG NET.', am: 'የተሳሳተ መረብ!' }, narration: { en: 'Oh no. Straight into their own net.', am: 'ወይኔ! ኳሷ በራሳቸው መረብ ውስጥ ገባች።' }, visualPrompt: 'Cartoon: a sliding defender turns the ball into their own goal while the keeper dives the wrong way. Flat comic style, generic characters, no real people, no logos, no text.', durationMs: 2600, motion: 'still' },
    { caption: { en: 'Thanks for the help.', am: 'ስለ እርዳታው እናመሰግናለን።' }, narration: { en: 'Thank you very much. We will take it.', am: 'በጣም እናመሰግናለን። እንቀበለዋለን።' }, visualPrompt: 'Cartoon: the defender kneels in despair while an opponent points and laughs. Flat comic style, generic characters, no real people, no logos, no text.', durationMs: 3200, motion: 'zoom_out' },
  ],
  nutmeg: [
    { caption: { en: 'One on one…', am: 'አንድ ለአንድ…' }, narration: { en: 'One on one. The defender thinks this is easy.', am: 'አንድ ለአንድ። ተከላካዩ ቀላል መስሎታል።' }, visualPrompt: 'Cartoon: a dribbler runs at a crouching defender, one on one. Flat comic style, generic characters, no real people, no logos, no text.', durationMs: 3000, motion: 'zoom_in' },
    { caption: { en: 'NUTMEG. OLÉ!', am: 'በእግሮቹ መሃል! ኦሌ!' }, narration: { en: 'Straight through the legs. Olé!', am: 'በቀጥታ በእግሮቹ መሃል! ኦሌ!' }, visualPrompt: 'Cartoon: the ball rolls between the defender\'s legs as the dribbler runs around them. Flat comic style, generic characters, no real people, no logos, no text.', durationMs: 2600, motion: 'still' },
    { caption: { en: 'Still looking for it.', am: 'አሁንም ኳሷን እየፈለገ ነው።' }, narration: { en: 'Somebody tell them where the ball went.', am: 'ኳሷ የት እንደሄደች አንድ ሰው ይንገረው።' }, visualPrompt: 'Cartoon: the defender sits dazed with a question mark overhead while the dribbler grins. Flat comic style, generic characters, no real people, no logos, no text.', durationMs: 3200, motion: 'zoom_out' },
  ],
  red_card: [
    { caption: { en: 'That is a late one…', am: 'ይህ የዘገየ ጥፋት ነው…' }, narration: { en: 'Oh, that is late. Very, very late.', am: 'ወይ! ይህ በጣም የዘገየ ጥፋት ነው።' }, visualPrompt: 'Cartoon: a defender slides in late from behind and trips a dribbler. Flat comic style, generic characters, no real people, no logos, no text.', durationMs: 3000, motion: 'zoom_in' },
    { caption: { en: 'RED CARD.', am: 'ቀይ ካርድ!' }, narration: { en: 'Straight red. No discussion.', am: 'ቀጥታ ቀይ ካርድ። ክርክር የለም።' }, visualPrompt: 'Cartoon: a referee holds a red card high while the guilty defender clutches their head. Flat comic style, generic characters, no real people, no logos, no text.', durationMs: 2600, motion: 'still' },
    { caption: { en: 'Early shower.', am: 'ቀድሞ ወደ መልበሻ ክፍል።' }, narration: { en: 'Off you go. Mind the steps.', am: 'ውጣ! ደረጃውን ተጠንቀቅ።' }, visualPrompt: 'Cartoon: the sent-off defender walks off with head down while the referee keeps the card raised. Flat comic style, generic characters, no real people, no logos, no text.', durationMs: 3200, motion: 'zoom_out' },
  ],
  late_winner: [
    { caption: { en: '90+4. One last chance.', am: '90+4። የመጨረሻ ዕድል።' }, narration: { en: 'Stoppage time. One last chance.', am: 'የተጨማሪ ሰዓት። የመጨረሻ ዕድል።' }, visualPrompt: 'Cartoon: a footballer races toward goal with a tired defender chasing, the match clock showing 90+4. Flat comic style, generic characters, no real people, no logos, no text.', durationMs: 3000, motion: 'zoom_in' },
    { caption: { en: 'LAST-MINUTE WINNER!', am: 'የመጨረሻ ደቂቃ ጎል!' }, narration: { en: 'In the very last minute. Bottom corner. Winner!', am: 'በመጨረሻው ደቂቃ! ከታችኛው ጥግ! የአሸናፊነት ጎል!' }, visualPrompt: 'Cartoon: a low shot beats the diving goalkeeper into the bottom corner. Motion lines. Flat comic style, generic characters, no real people, no logos, no text.', durationMs: 2600, motion: 'still' },
    { caption: { en: 'Scenes. Absolute scenes.', am: 'ስታዲየሙ ፈነዳ!' }, narration: { en: 'Absolute scenes. They will talk about this one for years.', am: 'ስታዲየሙ ፈነዳ! ስለዚህ ጎል ለዓመታት ይወራል።' }, visualPrompt: 'Cartoon: the scorer knee-slides as team-mates pile in and fans go wild. Flat comic style, generic characters, no real people, no logos, no text.', durationMs: 3200, motion: 'zoom_out' },
  ],
};

/**
 * Fan scenes (one scene each, off the pitch): their words. Fiction about generic
 * fans of the two clubs; no names. The TV in a scene shows a simulated moment.
 */
export const FAN_SCENE_TEXT: Record<FanScene, MomentBeat> = {
  buna_watch: { caption: { en: 'Coffee everywhere.', am: 'ቡናው ተረጨ!' }, narration: { en: 'Coffee ceremony, big screen, and one cup that did not survive the goal.', am: 'የቡና ሥነ ሥርዓት፣ ትልቅ ስክሪን፣ እና ከጎሉ ያልተረፈ አንድ ስኒ።' }, visualPrompt: 'Cartoon: fans of two clubs watch football on TV in a cosy coffee house with a jebena on the table; one side leaps up cheering while a rival fan sprays his coffee. Flat comic style, generic characters, no real people, no logos, no text.', durationMs: FAN_SCENE_MS, motion: 'still' },
  sofa_scream: { caption: { en: 'Popcorn: gone.', am: 'ፋንዲሻው በረረ!' }, narration: { en: 'One missed penalty and the popcorn hits the ceiling.', am: 'አንድ የተሳተ ፍፁም ቅጣት ምት፣ ፋንዲሻው ጣሪያ ደረሰ።' }, visualPrompt: 'Cartoon: two friends in rival shirts on a sofa watching a match; one jumps up as popcorn flies, the other buries his face in his hands. Flat comic style, generic characters, no real people, no logos, no text.', durationMs: FAN_SCENE_MS, motion: 'still' },
  pundit_desk: { caption: { en: 'The studio has opinions.', am: 'ስቱዲዮው ተከፋፈለ።' }, narration: { en: 'Back in the studio, one pundit is loving this a little too much.', am: 'ስቱዲዮ ውስጥ አንዱ ተንታኝ ከልክ በላይ እየተደሰተ ነው።' }, visualPrompt: 'Cartoon: two TV pundits in suits at a studio desk; a replay plays on the screen behind them, one points and laughs, the other shrugs. Flat comic style, generic characters, no real people, no logos, no text.', durationMs: FAN_SCENE_MS, motion: 'still' },
  terrace_drums: { caption: { en: 'The terrace never sits down.', am: 'ደጋፊው አይቀመጥም!' }, narration: { en: 'Drums, scarves, and a flag the size of a house.', am: 'ከበሮ፣ ሻርፕ፣ እና እንደ ቤት የሚያህል ባንዲራ።' }, visualPrompt: 'Cartoon: fans on a stadium terrace drumming, holding scarves high and waving a giant flag in club colours. Flat comic style, generic characters, no real people, no logos, no text.', durationMs: FAN_SCENE_MS, motion: 'still' },
  minibus_ride: { caption: { en: 'Next stop: the stadium.', am: 'ቀጣይ ፌርማታ፦ ስታዲየም!' }, narration: { en: 'Scarves out of every window, horn going all the way.', am: 'ከየመስኮቱ ሻርፕ፣ ጥሩንባው እስከ ስታዲየም ይጮሃል።' }, visualPrompt: 'Cartoon: a blue and white minibus packed with singing fans, scarves out of the windows, driving through the city. Flat comic style, generic characters, no real people, no logos, no text.', durationMs: FAN_SCENE_MS, motion: 'still' },
  street_party: { caption: { en: 'The whole street is out.', am: 'ሰፈሩ በሙሉ ወጣ!' }, narration: { en: 'Flags, confetti, dancing. One rival fan takes the long way home.', am: 'ባንዲራ፣ ወረቀት፣ ጭፈራ። አንድ ተቀናቃኝ ደጋፊ ረጅሙን መንገድ መረጠ።' }, visualPrompt: 'Cartoon: fans dance in a street under bunting with flags and confetti, while a rival fan walks past glumly. Flat comic style, generic characters, no real people, no logos, no text.', durationMs: FAN_SCENE_MS, motion: 'still' },
};

/** The scenes an animated scene adds: a pitch moment's three beats, or a fan scene's one. */
export const animatedBeats = (moment: AnimatedScene): MomentBeat[] => (isFanScene(moment) ? [FAN_SCENE_TEXT[moment]] : MOMENT_BEATS[moment]);

/** The poster frame of one animated scene, as an SVG of W×H. `seed` keeps the same cast across a video. */
export function momentSvg(moment: AnimatedScene, beat: 0 | 1 | 2, W: number, H: number, brand: LookBrand, seed: string, options?: SimFrameOptions): string {
  return simFrameSvg(simSceneOf({ moment, beat }), posterT({ moment, beat }), W, H, brand, seed, options);
}

/** Each scene's length comes from its animation. */
export const beatDurationMs = (moment: AnimatedScene, beat: 0 | 1 | 2) => simSceneMs({ moment, beat });

/** The poster frame of one animated scene as a PNG (the scene's still picture: thumbnails, the feed). */
export const momentPosterPng = (moment: AnimatedScene, beat: 0 | 1 | 2, W: number, H: number, brand: LookBrand, seed: string, options?: SimFrameOptions) =>
  svgToPng(momentSvg(moment, beat, W, H, brand, seed, options));

/** The poster of a conversation: the first speaker mid-word, in the scene's place. No bubble, so new words need no new picture. */
export function talkPosterPng(place: TalkScene, lines: SceneLine[], W: number, H: number, brand: LookBrand, seed: string, voices: { voiceId: string; rivalVoiceId: string }, options?: SimFrameOptions) {
  const track = talkTrack({ lines, durationMs: 8000, bubbles: false, braids: braidsFor(voices, brand.language) });
  const first = track.lines[0]!;
  // The widest-open mouth of the first line's middle, once the camera is there.
  const ts = Array.from({ length: 12 }, (_, i) => Math.min(first.to - 0.05, Math.max(0.5, first.from + (first.to - first.from) * (0.4 + i * 0.03))));
  const t = ts.reduce((best, x) => (mouthAt(track, x) > mouthAt(track, best) ? x : best));
  return svgToPng(simFrameSvg(talkScene(place, track, 8), t, W, H, brand, seed, options));
}

/** The poster of a chant: the crowd on its first beat, fists up. No words on it, so new words need no new picture. */
export function chantPosterPng(place: ChantScene, chant: Chant, W: number, H: number, brand: LookBrand, seed: string, options?: SimFrameOptions) {
  const track = chantTrack({ chant: { ...chant, times: 1 }, words: false });
  const line = track.lines.find((l) => l.by === 'crowd') ?? track.lines[0]!;
  // A beat in, once the camera shows everyone; mouths open just after the beat.
  const word = line.words[1] ?? line.words[0]!;
  return svgToPng(simFrameSvg(chantScene(place, track, track.end + 1), word.from + 0.05, W, H, brand, seed, options));
}

/** A scene's still: a shootout's kick, its conversation or its chant acted out where they can be, else the animation itself. */
export function scenePosterPng(sim: SimChoice, said: { lines: SceneLine[] | null; chant: Chant | null }, W: number, H: number, brand: LookBrand, seed: string, voices: { voiceId: string; rivalVoiceId: string }, options?: SimFrameOptions) {
  if (sim.shootout) return svgToPng(simFrameSvg(simSceneOf(sim), posterT(sim), W, H, brand, seed, options));
  if (said.lines && isTalkScene(sim.moment)) return talkPosterPng(sim.moment, said.lines, W, H, brand, seed, voices, options);
  if (said.chant && isChantScene(sim.moment)) return chantPosterPng(sim.moment, said.chant, W, H, brand, seed, options);
  return momentPosterPng(sim.moment, sim.beat, W, H, brand, seed, options);
}

/**
 * The least each scene needs: an animation its length (`acts`), a conversation or a chant
 * the time to say it (`talks`). When the conversations together don't fit the video, each gives up the
 * same share (at most 30%: its voice-over is then sped up a little, as any long one is).
 */
export function sceneNeeds(acts: (number | null)[], talks: (number | null)[], totalMs: number): (number | null)[] {
  const wanted = talks.reduce<number>((a, t) => a + (t ?? 0), 0);
  const others = acts.reduce<number>((a, act, i) => a + (talks[i] ? 0 : (act ?? 2500)), 0);
  const share = Math.min(1, Math.max(0.7, (totalMs - others) / Math.max(1, wanted)));
  return acts.map((act, i) => (talks[i] ? Math.max(act ?? 0, Math.floor(talks[i]! * share)) : act));
}

/**
 * Gives each scene at least what it needs, taking the time from the longest scenes with
 * some to spare so the video's total length (and the plan's limit) holds.
 */
export function makeRoomForMoments(durations: number[], needs: (number | null)[], floorMs = 1500): number[] {
  const out = [...durations];
  needs.forEach((need, i) => {
    let short = need === null ? 0 : need - out[i]!;
    while (short > 0) {
      const donor = out.reduce((best, d, j) => (d > (needs[j] ?? floorMs) && (best < 0 || d > out[best]!) ? j : best), -1);
      if (donor < 0) break; // nothing left to take from: the scene runs a little long
      // A little from the longest at a time, so the pictures stay about as long as each other.
      const take = Math.min(short, 100, out[donor]! - (needs[donor] ?? floorMs));
      out[donor] = out[donor]! - take;
      out[i] = out[i]! + take;
      short -= take;
    }
    if (short > 0) out[i] = out[i]! + short;
  });
  return out;
}

/** Guesses the pitch moment an idea is about (offline templates); null if it names none. */
export function momentFromText(text: string): PitchMoment | null {
  const t = text.toLowerCase();
  const rules: [RegExp, PitchMoment][] = [
    [/\bvar\b|offside|ቫር|ከጨዋታ ውጪ/, 'var_offside'],
    [/penalt(?!y (?:box|area))|spot.?kick|ፍፁም ቅጣት|ፍጹም ቅጣት|ፔናልቲ/, 'penalty_miss'],
    [/own.?goal|own net|በራስ ላይ ጎል|በራሳቸው መረብ/, 'own_goal'],
    [/red card|sent off|straight red|ቀይ ካርድ/, 'red_card'],
    [/nutmeg|megs|through (?:the|his|her|their) legs|በእግሮቹ መሃል|በእግሮች መሃል/, 'nutmeg'],
    [/corner|header|headed|ኮርነር|የማዕዘን|በጭንቅላት/, 'corner_header'],
    [/last.?minute|stoppage time|injury time|90\+|late winner|የመጨረሻ ደቂቃ|ተጨማሪ ሰዓት/, 'late_winner'],
    [/open goal|sitter|ባዶ ግብ/, 'open_goal_miss'],
    // The ball goes in: a beaten keeper is a goal, not a save.
    [/(?:keeper|goalkeeper) (?:is |was |gets )?beaten|beats? the (?:\w+ )?(?:keeper|goalkeeper)|(?:past|beyond|round) the (?:\w+ )?(?:keeper|goalkeeper)|into the (?:back of the )?net|\bscores?\b/, 'screamer'],
    [/save|keeper|goalkeeper|በረኛ/, 'keeper_save'],
    [/tackle|wins? the ball|ታክል|ቅልበሳ/, 'tackle'],
    [/\bmiss(?:es|ed)?\b|\bwide\b|over the bar|blazes|የሳተ|ሳተ/, 'open_goal_miss'],
    [/screamer|worldie|long.?range|top corner|rocket|\bshoot|\bshot\b|\bstrike|volley|\bscores?\b|ጎል|goal|ምት/, 'screamer'],
  ];
  return rules.find(([re]) => re.test(t))?.[1] ?? null;
}

/** Guesses the fan scene a text is set in (a coffee house, a sofa, the studio…); null if none. */
export function fanSceneFromText(text: string): FanScene | null {
  const t = text.toLowerCase();
  const rules: [RegExp, FanScene][] = [
    [/pundit|studio|analyst|commentator|presenter|ተንታኝ|ስቱዲዮ/, 'pundit_desk'],
    [/coffee|buna|jebena|caf[eé]|ቡና|ጀበና/, 'buna_watch'],
    [/sofa|couch|popcorn|living.?room|ሶፋ|ፋንዲሻ/, 'sofa_scream'],
    [/drum|terrace|chant|ultras|tifo|ከበሮ/, 'terrace_drums'],
    [/minibus|\bbus\b|taxi|road trip|on the road|journey|ሚኒባስ|ታክሲ|አውቶቡስ/, 'minibus_ride'],
    [/street|party|confetti|parade|neighbou?rhood|ሰፈር|ጎዳና|ጭፈራ|ፌሽታ/, 'street_party'],
  ];
  return rules.find(([re]) => re.test(t))?.[1] ?? null;
}

/** The fans' reaction that suits each moment: a goal sends the street out, a rival blunder sets the room off. */
export const FAN_REACTIONS: Record<PitchMoment, [FanScene, FanScene]> = {
  penalty_miss: ['sofa_scream', 'pundit_desk'],
  screamer: ['buna_watch', 'street_party'],
  tackle: ['terrace_drums', 'pundit_desk'],
  keeper_save: ['terrace_drums', 'sofa_scream'],
  open_goal_miss: ['sofa_scream', 'pundit_desk'],
  var_offside: ['pundit_desk', 'buna_watch'],
  corner_header: ['street_party', 'terrace_drums'],
  own_goal: ['pundit_desk', 'buna_watch'],
  nutmeg: ['terrace_drums', 'minibus_ride'],
  red_card: ['pundit_desk', 'sofa_scream'],
  late_winner: ['street_party', 'minibus_ride'],
};

/** Words every picture prompt shares, which say nothing about what a scene shows. */
const STOP = new Set(
  'the and for with from into onto while their them they his her its that this those these are was were has have had who what when then than there here out off over under all any one two very just still some most much more cartoon flat comic style generic character characters real people logo logos text original illustration bold shapes motion lines footballer player players scene frame image picture'.split(' '),
);
/** A text's content words: lower case, no stop words, a light English stem (shoots → shoot, waiting → wait). */
function words(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (!raw || STOP.has(raw)) continue;
    const latin = /^[a-z]+$/.test(raw);
    if (latin && raw.length < 3) continue;
    out.add(latin ? raw.replace(/(?:ing|ed|es|s)$/, '').slice(0, 7) : raw);
  }
  return out;
}

export type Animation = { moment: AnimatedScene; beat: 0 | 1 | 2 };
/** Every animation there is, with the words of its own script (both languages). */
const CANDIDATES: (Animation & { words: Set<string> })[] = [
  ...(Object.keys(MOMENT_BEATS) as PitchMoment[]).flatMap((m) =>
    MOMENT_BEATS[m].map((b, i) => ({ moment: m as AnimatedScene, beat: i as 0 | 1 | 2, words: words([b.visualPrompt, b.caption.en, b.caption.am, b.narration.en, b.narration.am].join(' ')) })),
  ),
  ...(Object.keys(FAN_SCENE_TEXT) as FanScene[]).map((m) => {
    const b = FAN_SCENE_TEXT[m];
    return { moment: m as AnimatedScene, beat: 0 as const, words: words([b.visualPrompt, b.caption.en, b.caption.am, b.narration.en, b.narration.am].join(' ')) };
  }),
];
const SETUP = /stands? over|\bwaits?\b|waiting|about to|steps? up|run.?up|lines? up|one on one|clear run|races? toward|dribbles? (?:towards|down|at)|incoming|here comes|alone in front|build.?up|ዝግጅት|እየጠበቀ/;
const REACTION = /celebrat|despair|holds? (?:their|his|her) head|on the grass|\bgrin|laugh|knee.?slide|walks? off|stunned|dazed|freezes|reaction|kneels?|afterwards|ደስታ|ተስፋ/;

/**
 * The animation that shows what a scene is about, read from its words: a shot plays the
 * shot (keeper, players and crowd reacting), a corner set-up the set-up, a coffee house
 * the watch party. Scenes written from our own scripts match their script exactly; other
 * words are matched by the football words in them. With nothing to go on, the fans'
 * reaction to the video's own pitch moment (or a watch party).
 */
export function animationFromText(text: string, videoMoment: PitchMoment | null = null): Animation {
  const mine = words(text);
  const moment = momentFromText(text);
  const fan = fanSceneFromText(text);
  const t = text.toLowerCase();
  let best: Animation | null = null;
  let bestScore = 0;
  for (const c of CANDIDATES) {
    let score = 0;
    for (const w of c.words) if (mine.has(w)) score += 1;
    if (c.moment === fan) score += 4;
    if (c.moment === moment) score += 3;
    if (c.moment === moment) score += c.beat === 0 && SETUP.test(t) ? 1.5 : c.beat === 2 && REACTION.test(t) ? 1.5 : c.beat === 1 ? 0.5 : 0;
    if (score > bestScore) [best, bestScore] = [{ moment: c.moment, beat: c.beat }, score];
  }
  if (best && bestScore >= 2) return best;
  return { moment: videoMoment ? FAN_REACTIONS[videoMoment][0] : 'buna_watch', beat: 0 };
}

