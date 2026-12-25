import { isClose, isSaved, MAX_SCENES, shootoutEndPart, shootoutHighlights, type ShootoutKickPart, shootoutKickParts, type ShootoutPart, type ShootoutSide, type ShootoutState } from '@sceneai/shared';

type Lang = 'en' | 'am';
interface Line {
  caption: Record<Lang, string>;
  /** Said by the commentator; without one, the crowd does the talking. */
  narration?: Record<Lang, string>;
}

/**
 * What is said over a shootout, short enough for a two-second scene. Nobody is named: the
 * board does that, and only while both of them are in the video.
 */
const SAVED: Line[] = [
  { caption: { en: 'What a save!', am: 'ድንቅ ማዳን!' }, narration: { en: 'What a save!', am: 'ድንቅ ማዳን!' } },
  { caption: { en: 'Read it like a book.', am: 'እንደ መጽሐፍ ተነበበ!' }, narration: { en: 'Read it like a book!', am: 'እንደ መጽሐፍ ተነበበ!' } },
  { caption: { en: 'Not today!', am: 'ዛሬ አይሆንም!' }, narration: { en: 'Not today!', am: 'ዛሬ አይሆንም!' } },
  { caption: { en: 'Big hands, big moment.', am: 'የማይታለፍ ግድግዳ!' }, narration: { en: 'Denied! Big hands!', am: 'ተመለሰ! የማይታለፍ ግድግዳ!' } },
];
const SAVED_MIDDLE: Line = { caption: { en: 'Stood still. Caught it. Ice cold.', am: 'ሳይነቃነቅ ያዘው!' }, narration: { en: 'Stood still, caught it!', am: 'ሳይነቃነቅ ያዘው!' } };
const HIGH: Line[] = [
  { caption: { en: 'Top corner. No chance.', am: 'ላይኛው ጥግ! ማንም አይደርስበትም።' } },
  { caption: { en: 'Pick that one out of the net.', am: 'ኳሷን ከመረቡ ያውጡ!' } },
];
const LOW: Line[] = [
  { caption: { en: 'Low and hard.', am: 'ዝቅ ብሎ፣ በኃይል!' } },
  { caption: { en: 'Tucked in the corner.', am: 'ጥጉ ላይ ገባች!' } },
];
const CLOSE: Line[] = [
  { caption: { en: 'Right side, wrong height!', am: 'ጎኑ ልክ ነበር፣ ከፍታው ግን አይደለም!' } },
  { caption: { en: 'Fingertips away!', am: 'በጣት ጫፍ ቀረ!' } },
];
const MIDDLE: Line = { caption: { en: 'Down the middle. The nerve!', am: 'በመሃል! ምን ዓይነት ድፍረት!' } };
const WON: Line = { caption: { en: 'Bragging rights: settled.', am: 'የመኩራራት መብት ተወሰነ!' }, narration: { en: 'That settles it. Bragging rights for life!', am: 'አለቀ! የመኩራራት መብት ተወሰነ!' } };
const DRAWN: Line = { caption: { en: 'Nobody wins. Nobody sleeps tonight.', am: 'ማንም አላሸነፈም። ዛሬ ማንም አይተኛም!' }, narration: { en: 'All level! Nobody sleeps tonight.', am: 'እኩል! ዛሬ ማንም አይተኛም!' } };

function lineFor(p: ShootoutKickPart, turn: (kind: string) => number): Line {
  const pick = (kind: string, lines: Line[]) => lines[turn(kind) % lines.length]!;
  if (isSaved(p.shot, p.dive)) return p.shot === 'middle' ? SAVED_MIDDLE : pick('saved', SAVED);
  if (isClose(p.shot, p.dive)) return pick('close', CLOSE);
  if (p.shot === 'middle') return MIDDLE;
  return p.shot.startsWith('high') ? pick('high', HIGH) : pick('low', LOW);
}

/** How long the end stays, and the shortest and longest a kick runs (ms). */
const END_MS = 3400;
const KICK_MS = { min: 1900, max: 2600 };

export interface ShootoutSceneText {
  part: ShootoutPart;
  durationMs: number;
  caption: string;
  narration: string;
  visualPrompt: string;
}

/**
 * The scenes of a shootout's video for one of the two, in at most `maxSeconds`: every kick
 * if there is room, otherwise the ones that mattered; then how it ended.
 */
export function shootoutScenes(state: ShootoutState, me: ShootoutSide, lang: Lang, maxSeconds: number): ShootoutSceneText[] {
  const room = maxSeconds * 1000 - END_MS;
  const parts = shootoutHighlights(shootoutKickParts(state.kicks, me), Math.min(MAX_SCENES - 1, Math.floor(room / KICK_MS.min)));
  const durationMs = Math.min(KICK_MS.max, Math.floor(room / parts.length / 100) * 100);
  const turns = new Map<string, number>();
  const turn = (kind: string) => {
    const n = turns.get(kind) ?? 0;
    turns.set(kind, n + 1);
    return n;
  };
  const kicks = parts.map((part): ShootoutSceneText => {
    const line = lineFor(part, turn);
    return { part, durationMs, caption: line.caption[lang], narration: line.narration?.[lang] ?? '', visualPrompt: `Penalty shootout from behind the kicker: ${isSaved(part.shot, part.dive) ? 'the keeper saves it' : 'the ball hits the net'}, crowd in both clubs’ colours` };
  });
  const end = state.winner ? WON : DRAWN;
  return [...kicks, { part: shootoutEndPart(state.kicks, me, state.winner), durationMs: END_MS, caption: end.caption[lang], narration: end.narration![lang], visualPrompt: state.winner ? 'The winner of the shootout celebrates under confetti, the loser on their knees' : 'Two fans shrug at each other in front of the goal: all level' }];
}
