import type { Ending } from './mashup-actions';

/** Reading what people type in English and Amharic, by rules: for the copilot (`mashup-copilot.ts`) and for searches (`discovery.ts`). */

/** Letters that sound alike are written one for the other: ሀ ሐ ኀ, ሰ ሠ, አ ዐ, ጸ ፀ. */
const ROWS: [from: number, to: number][] = [[0x1210, 0x1200], [0x1280, 0x1200], [0x1220, 0x1230], [0x12d0, 0x12a0], [0x1340, 0x1338]];
export const fold = (text: string) =>
  [...text.normalize('NFC').toLowerCase()]
    .map((ch) => {
      const at = ch.codePointAt(0)!;
      const row = ROWS.find(([from]) => at >= from && at <= from + 6);
      const out = row ? at - row[0] + row[1] : at;
      // ሃ and ኣ are said like ሀ and አ.
      return String.fromCodePoint(out === 0x1203 ? 0x1200 : out === 0x12a3 ? 0x12a0 : out);
    })
    .join('');
/** `~` after an Amharic letter: with any vowel, for endings change it (አሳጥር, አሳጥረው, አሳጥሪ). */
export const bend = (source: string) =>
  source.replace(/([\u1200-\u1357])~/gu, (_, ch: string) => {
    const at = ch.codePointAt(0)!;
    const row = at - ((at - 0x1200) % 8);
    return `[${String.fromCodePoint(row)}-${String.fromCodePoint(row + 6)}]`;
  });
/** Folded like what it is held against, but for the regex's own signs: `\\S` is not `\\s`. */
export const re = (...sources: string[]) => new RegExp(sources.map((s) => bend(s.split(/(\\.)/).map((x, i) => (i % 2 ? x : fold(x))).join(''))).join('|'), 'u');

/** What a moment shows, by the words people use for it: the narrow ones first. */
export const WANTS: [Ending, RegExp][] = [
  ['fan_reaction', re('fans?(?:’s|\'s|’|\')? (?:reaction|face|crying|celebrat)', 'crowd', '[የበ]ደጋፊ', '[የበ]ተመልካ[ችቾ]')],
  ['coach_reaction', re('\\b(?:coach|manager|gaffer)', 'አሰልጣኝ~')],
  ['player_reaction', re('players?(?:’s|\'s|’|\')? (?:reaction|face)', 'የተጫዋች~')],
  ['reaction', re('\\breact', '\\bfaces?\\b', 'ምላሽ~', 'ፊት')],
  ['miss', re('\\bmiss(?:es|ed)?\\b', '\\bsitter\\b', 'የተሳተ', 'መሳት', 'ሳተ')],
  ['penalty', re('\\bpenalt', 'ፍጹም ቅጣት')],
  ['save', re('\\bsaves?\\b', '\\bgoal ?keeper\\b', '\\bkeeper\\b', 'በረኛ', 'ግብ ጠባቂ')],
  ['mistake', re('\\bmistakes?\\b', '\\berrors?\\b', '\\bblunders?\\b', '\\bfails?\\b', '\\bown goal\\b', 'ስህተት~')],
  ['goal', re('\\bgoals?\\b', 'ጎል~', 'ግብ')],
  ['foul', re('\\bfouls?\\b', '\\bdives?\\b', 'ጥፋት~')],
  ['tackle', re('\\btackles?\\b', 'ታክል~')],
  ['skill', re('\\bskills?\\b', '\\bdribbl', '\\bnutmeg', 'ችሎታ~')],
  ['celebration', re('\\bcelebrat', 'ጭፈራ', 'ደስታ')],
  ['referee', re('\\bref(?:eree)?s?\\b', '\\bvar\\b', 'ዳኛ')],
  ['funny_movement', re('\\bdanc(?:e|ing)\\b', '\\bfalls?\\b', '\\bslips?\\b', 'አስቂኝ እንቅስቃሴ')],
  ['unexpected', re('\\bunexpected\\b', '\\bsurpris', '\\btwist\\b', 'ያልተጠበቀ', 'ድንገት')],
];
