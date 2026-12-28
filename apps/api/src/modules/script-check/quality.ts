import { type AiStoryboard, chantMs, chantText, scoresIn, type ScriptIssue, type ScriptText, speechMs, talkMs, TRANSITION_MS } from '@sceneai/shared';
import { type ScriptRequest, scriptWords } from '../studio/script-writer';

/** A narrated scene also needs a breath (scene-length.ts). */
const BREATH_MS = 600;
/** The pace is an estimate, and voices differ: only clearly too much counts. */
const LEEWAY = 1.1;
/** On-screen text the writer is asked to stay within (prompts.ts). */
const CAPTION = { en: 40, am: 28 };

/** About how long the words of a script take to say. */
export const sayingMs = (board: Pick<AiStoryboard, 'scenes'>) =>
  board.scenes.reduce((sum, s) => sum + (s.lines?.length ? talkMs(s.lines) : s.chant ? chantMs({ ...s.chant, times: 1 }) : speechMs(s.narration) + BREATH_MS), 0);

const plain = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * What can be measured in a script without judging its jokes: a video that would have to be
 * talked through too fast, parts the writer was asked for and left out, words it must not say.
 * None of these keep it from the fan; those that do are in script-writer.ts.
 */
export function scriptIssues(board: AiStoryboard, req: ScriptRequest, never: string[] = []): ScriptIssue[] {
  const issues: ScriptIssue[] = [];
  const add = (code: ScriptIssue['code'], detail: string) => issues.push({ code, detail });
  const { scenes } = board;
  const words = scriptWords(board);

  const say = sayingMs(board);
  if (say > (req.durationSec * 1000 + scenes.length * TRANSITION_MS) * LEEWAY) add('too_much_to_say', `about ${Math.round(say / 1000)} s of talking in a ${req.durationSec} s video`);
  const length = scenes.reduce((a, s) => a + s.durationSec, 0);
  if (Math.abs(length - req.durationSec) > 1) add('wrong_length', `scenes add up to ${Math.round(length)} s, not ${req.durationSec} s`);
  if (scenes.length !== req.sceneCount) add('wrong_scene_count', `${scenes.length} scenes, not ${req.sceneCount}`);

  const long = scenes.filter((s) => Array.from(s.caption).length > CAPTION[req.language]).length;
  if (long) add('caption_too_long', `${long} of ${scenes.length} on-screen texts are over ${CAPTION[req.language]} characters`);
  const captions = scenes.map((s) => plain(s.caption));
  if (new Set(captions).size < captions.length) add('caption_repeated', 'the same on-screen text twice');

  if (!scenes.some((s) => s.pitchMoment)) add('no_action', 'no scene shows football action');
  if (!scenes.some((s) => s.fanScene)) add('no_fan_scene', 'no scene shows fans');
  // In a chant video the crowd does the talking.
  if (req.format === 'fan_chant') {
    if (!scenes.some((s) => s.chant)) add('no_chant', 'a chant video without a chant');
  } else if (!scenes.some((s) => s.lines?.length)) add('no_conversation', 'nobody talks to anybody');

  const first = scenes[0] ? `${scenes[0].narration}\n${scenes[0].caption}` : '';
  if (req.played) {
    const [score] = scoresIn(`${req.played.homeScore}–${req.played.awayScore}`);
    if (!scoresIn(first).includes(score!)) add('result_missing', `scene 1 does not show the result (${score})`);
  }
  if (req.teased && !first.includes(req.teased.friend)) add('friend_missing', 'scene 1 does not name the friend');

  const all = plain(`${board.title}\n${board.logline}\n${words}`);
  const said = never.filter((w) => all.includes(plain(w)));
  if (said.length) add('forbidden_words', `says ${said.map((w) => `“${w}”`).join(', ')}`);
  return issues;
}

/** The script as people (and the judge) read it. */
export function scriptText(board: AiStoryboard): ScriptText {
  return {
    title: board.title,
    logline: board.logline,
    scenes: board.scenes.map((s) => ({
      sec: s.durationSec,
      narration: s.chant ? chantText(s.chant) : s.narration,
      caption: s.caption,
      shows: s.pitchMoment ?? s.fanScene ?? null,
      lines: s.lines?.length ? s.lines.map((l) => ({ speaker: l.speaker, text: l.text })) : null,
      chant: s.chant ? s.chant.lines.map((l) => ({ by: l.by, text: l.text })) : null,
    })),
  };
}
