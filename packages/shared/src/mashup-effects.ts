import { type ClipEffect, type ClipMark, type ClipSound, FREEZE_MS, HIT_AT, MIN_CLIP_MS, type Moment, type MomentCategory } from './mashup';
import { isKnown, lengthOf } from './mashup-moments';

/** What to do to a clip, by what happens in it. */
export interface Suggestion {
  effect: ClipEffect;
  sound: ClipSound;
  mark: ClipMark;
  /** Worth showing again, slowly. */
  replay: boolean;
}

const BY_EVENT: Partial<Record<MomentCategory, Partial<Suggestion>>> = {
  goal: { effect: 'punch', sound: 'roar', replay: true },
  miss: { effect: 'slowmo', sound: 'groan', replay: true },
  penalty: { effect: 'zoom', sound: 'whistle' },
  save: { effect: 'slowmo', sound: 'cheer', replay: true },
  mistake: { effect: 'freeze', sound: 'boing', mark: 'circle', replay: true },
  foul: { effect: 'shake', sound: 'whistle', replay: true },
  tackle: { effect: 'shake', sound: 'drum' },
  skill: { effect: 'slowmo', sound: 'cheer', replay: true },
  celebration: { effect: 'zoom', sound: 'cheer' },
  player_reaction: { effect: 'punch', sound: 'pop' },
  coach_reaction: { effect: 'punch', sound: 'drum' },
  fan_reaction: { effect: 'punch', sound: 'pop' },
  referee: { effect: 'freeze', sound: 'whistle', mark: 'arrow' },
  funny_movement: { effect: 'slowmo', sound: 'boing', replay: true },
  unexpected: { effect: 'freeze', sound: 'honk', mark: 'arrow', replay: true },
  talking: {},
};

/**
 * The effects that suit a moment: by what happens in it when somebody said so, otherwise by
 * what was measured (a sudden roar jolts, much movement slows down, a face is pushed in on).
 * A mark needs a place to point at.
 */
export function suggestFor(m: Moment): Suggestion {
  const { burst, motion, pitch } = m.signals;
  const by: Partial<Suggestion> = isKnown(m)
    ? (BY_EVENT[m.category] ?? {})
    : burst > 0.6 ? { effect: 'shake', sound: 'drum', replay: true }
    : motion > 0.7 ? { effect: 'slowmo', replay: true }
    : pitch < 0.25 ? { effect: 'punch', sound: 'pop' }
    : { effect: 'zoom' };
  const s: Suggestion = { effect: 'none', sound: 'none', mark: 'none', replay: false, ...by };
  // A freeze holds after a second of moving picture: a very short moment has no room for both.
  if (s.effect === 'freeze' && lengthOf(m) < MIN_CLIP_MS + FREEZE_MS / 2) s.effect = 'punch';
  if (!m.focus) s.mark = 'none';
  return s;
}

/** What else a clip can do when the one before it already does what suits it: the same trick twice running isn't one. */
const INSTEAD: Record<ClipEffect, ClipEffect[]> = { none: [], zoom: ['punch'], punch: ['zoom', 'slowmo'], shake: ['punch', 'slowmo', 'zoom'], slowmo: ['punch', 'zoom'], freeze: ['slowmo', 'punch'] };
const NOISE: Partial<Record<ClipEffect, ClipSound>> = { shake: 'drum', punch: 'pop' };
/** The suggestion for a clip that comes after clips with these effects (the last one just before it). */
export function varied(want: Suggestion, before: ClipEffect[], known: boolean): Suggestion {
  if (want.effect === 'none' || want.effect !== before.at(-1)) return want;
  const times = (e: ClipEffect) => before.filter((b) => b === e).length;
  const effect = INSTEAD[want.effect].reduce((a, b) => (times(b) < times(a) ? b : a));
  // What happens still sounds like itself; without a name for it, the sound belongs to the effect.
  return { ...want, effect, sound: known ? want.sound : (NOISE[effect] ?? 'none') };
}

/** Where in a clip its moment's heart is: as the effect strikes, in the slow part, or just before the picture holds; right as it holds when something is marked in it. */
export const heartAt = (effect: ClipEffect, mark: ClipMark) =>
  effect === 'freeze' ? (mark === 'none' ? 0.88 : 1) : effect === 'slowmo' ? 0.82 : effect === 'punch' || effect === 'shake' ? HIT_AT : 0.6;
