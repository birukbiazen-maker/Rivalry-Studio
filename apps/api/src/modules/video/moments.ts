import { type LookBrand, MOMENT_BEAT_MS, MOMENT_SCENES, type PitchMoment, type SimFrameOptions, simFrameSvg } from '@rivalry/shared';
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

/** When in each beat its poster (the scene's still picture) is taken. */
const POSTER_T: [number, number, number] = [1.8, 0.95, 1.4];

/** The poster frame of one beat, as an SVG of W×H. `seed` keeps the same cast across a moment. */
export function momentSvg(moment: PitchMoment, beat: 0 | 1 | 2, W: number, H: number, brand: LookBrand, seed: string, options?: SimFrameOptions): string {
  return simFrameSvg(MOMENT_SCENES[moment][beat], POSTER_T[beat], W, H, brand, seed, options);
}

/** Each beat's length comes from the animation. */
export const beatDurationMs = (beat: 0 | 1 | 2) => MOMENT_BEAT_MS[beat];

/** The poster frame of one beat as a PNG (the scene's still picture: thumbnails, the feed). */
export const momentPosterPng = (moment: PitchMoment, beat: 0 | 1 | 2, W: number, H: number, brand: LookBrand, seed: string, options?: SimFrameOptions) =>
  svgToPng(momentSvg(moment, beat, W, H, brand, seed, options));

/**
 * Gives each animated scene at least its beat's length, taking the time from the
 * longest picture scenes so the video's total length (and the plan's limit) holds.
 */
export function makeRoomForMoments(durations: number[], needs: (number | null)[], floorMs = 1500): number[] {
  const out = [...durations];
  needs.forEach((need, i) => {
    let short = need === null ? 0 : need - out[i]!;
    while (short > 0) {
      const donor = out.reduce((best, d, j) => (needs[j] === null && d > floorMs && (best < 0 || d > out[best]!) ? j : best), -1);
      if (donor < 0) break; // nothing left to take from: the scene runs a little long
      const take = Math.min(short, out[donor]! - floorMs);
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
    [/penalt|spot.?kick|ፍፁም ቅጣት|ፍጹም ቅጣት|ፔናልቲ/, 'penalty_miss'],
    [/own.?goal|own net|በራስ ላይ ጎል|በራሳቸው መረብ/, 'own_goal'],
    [/red card|sent off|straight red|ቀይ ካርድ/, 'red_card'],
    [/nutmeg|megs|through (?:the|his|her|their) legs|በእግሮቹ መሃል|በእግሮች መሃል/, 'nutmeg'],
    [/corner|header|headed|ኮርነር|የማዕዘን|በጭንቅላት/, 'corner_header'],
    [/last.?minute|stoppage time|injury time|90\+|late winner|የመጨረሻ ደቂቃ|ተጨማሪ ሰዓት/, 'late_winner'],
    [/open goal|sitter|ባዶ ግብ/, 'open_goal_miss'],
    [/save|keeper|goalkeeper|በረኛ/, 'keeper_save'],
    [/tackle|defend|ታክል|ተከላካይ/, 'tackle'],
    [/screamer|worldie|long.?range|top corner|rocket|ጎል|goal/, 'screamer'],
  ];
  return rules.find(([re]) => re.test(t))?.[1] ?? null;
}

