import type { PitchMoment } from './constants';
import type { SimScene } from './sim';

/**
 * The pitch moments as animations: three beats each (set-up, the moment, the
 * reaction). Your club ("hero") gets the glory, the rival ("villain") the
 * embarrassment. Times in seconds; each beat fits its scene's length
 * (MOMENT_BEAT_MS). Cast slots keep the same faces across a moment's beats.
 */
export const MOMENT_BEAT_MS: [number, number, number] = [3000, 2600, 3200];

const GOAL: [number, number] = [760, 430];

export const MOMENT_SCENES: Record<PitchMoment, [SimScene, SimScene, SimScene]> = {
  penalty_miss: [
    {
      goal: GOAL,
      spot: [540, 842],
      actors: [
        { role: 'villain', cast: 0, keys: [{ t: 0, x: 280, y: 862, pose: 'stand', face: 'neutral' }, { t: 1.1, x: 280, y: 862, pose: 'stand', face: 'smug' }, { t: 1.5, x: 300, y: 862, pose: 'run', face: 'smug' }, { t: 3, x: 450, y: 862, pose: 'run', face: 'smug' }] },
        { role: 'heroKeeper', cast: 1, keys: [{ t: 0, x: 820, y: 660, s: 1, pose: 'crouch', face: 'smug', flip: true }, { t: 0.7, x: 790, y: 660, s: 1, pose: 'crouch', face: 'smug', flip: true }, { t: 1.4, x: 845, y: 660, s: 1, pose: 'crouch', face: 'smug', flip: true }, { t: 2.1, x: 800, y: 660, s: 1, pose: 'crouch', face: 'smug', flip: true }, { t: 3, x: 830, y: 660, s: 1, pose: 'crouch', face: 'smug', flip: true }] },
      ],
      ball: [{ t: 0, x: 540, y: 830, ground: 842 }],
      camera: [{ t: 0, zoom: 1, cx: 500, cy: 500 }, { t: 3, zoom: 1.18, cx: 600, cy: 640 }],
      crowd: [{ t: 0, home: 'idle', away: 'idle' }],
    },
    {
      goal: GOAL,
      spot: [540, 842],
      actors: [
        { role: 'villain', cast: 0, keys: [{ t: 0, x: 450, y: 862, pose: 'run', face: 'smug' }, { t: 0.32, x: 495, y: 862, pose: 'windup', face: 'smug' }, { t: 0.5, x: 505, y: 862, pose: 'kick', face: 'shock' }, { t: 1.1, x: 508, y: 862, pose: 'kick', face: 'shock' }, { t: 1.5, x: 510, y: 862, pose: 'stand', face: 'shock' }] },
        { role: 'heroKeeper', cast: 1, keys: [{ t: 0, x: 830, y: 660, s: 1, pose: 'crouch', face: 'neutral', flip: true }, { t: 0.5, x: 830, y: 660, s: 1, pose: 'crouch', face: 'neutral', flip: true }, { t: 0.95, x: 760, y: 610, s: 1, pose: 'dive', face: 'shock', flip: true }, { t: 2.6, x: 760, y: 640, s: 1, pose: 'dive', face: 'happy', flip: true }] },
      ],
      ball: [{ t: 0.5, x: 540, y: 830, ground: 842 }, { t: 1.55, x: 930, y: 110, ground: 610, ctrl: [760, 470] }],
      effects: [{ kind: 'burst', t: 1.5, dur: 0.9, x: 930, y: 110, r: 54, colour: '#FFFFFF' }],
      camera: [{ t: 0, zoom: 1.18, cx: 600, cy: 640 }, { t: 0.5, zoom: 1.22, cx: 600, cy: 660 }, { t: 1.5, zoom: 1.05, cx: 680, cy: 420 }, { t: 2.6, zoom: 1.05, cx: 680, cy: 420 }],
      crowd: [{ t: 0, home: 'idle', away: 'idle' }, { t: 1.55, home: 'cheer', away: 'groan' }],
    },
    {
      goal: GOAL,
      actors: [
        { role: 'villain', cast: 0, keys: [{ t: 0, x: 450, y: 870, s: 1.5, pose: 'handsOnHead', face: 'despair' }, { t: 1.6, x: 450, y: 870, s: 1.5, pose: 'handsOnHead', face: 'despair' }, { t: 2.2, x: 450, y: 870, s: 1.5, pose: 'knees', face: 'despair' }] },
        { role: 'heroKeeper', cast: 1, keys: [{ t: 0, x: 820, y: 680, s: 1.05, pose: 'celebrate', face: 'smug', flip: true }] },
      ],
      camera: [{ t: 0, zoom: 1, cx: 500, cy: 500 }, { t: 3.2, zoom: 1.2, cx: 520, cy: 640 }],
      crowd: [{ t: 0, home: 'cheer', away: 'groan' }],
    },
  ],
  screamer: [
    {
      goal: [820, 460],
      actors: [
        { role: 'hero', cast: 0, keys: [{ t: 0, x: 120, y: 870, pose: 'run', face: 'smug' }, { t: 3, x: 520, y: 870, pose: 'run', face: 'smug' }] },
        { role: 'villain', cast: 3, keys: [{ t: 0, x: -40, y: 880, s: 1.25, pose: 'run', face: 'shock' }, { t: 3, x: 330, y: 880, s: 1.25, pose: 'run', face: 'shock' }] },
        { role: 'villainKeeper', cast: 2, keys: [{ t: 0, x: 880, y: 690, s: 0.8, pose: 'crouch', face: 'neutral', flip: true }] },
      ],
      ball: [{ t: 0, x: 0, y: 0, attach: 0 }],
      camera: [{ t: 0, zoom: 1.25, cx: 300, cy: 680 }, { t: 3, zoom: 1.15, cx: 560, cy: 660 }],
      crowd: [{ t: 0, home: 'idle', away: 'idle' }],
    },
    {
      goal: [820, 460],
      actors: [
        { role: 'hero', cast: 0, keys: [{ t: 0, x: 520, y: 870, pose: 'run', face: 'smug' }, { t: 0.28, x: 540, y: 870, pose: 'windup', face: 'smug' }, { t: 0.45, x: 548, y: 870, pose: 'kick', face: 'happy' }, { t: 1.05, x: 550, y: 870, pose: 'kick', face: 'happy' }, { t: 1.45, x: 545, y: 872, pose: 'stand', face: 'happy' }, { t: 1.9, x: 535, y: 876, pose: 'celebrate', face: 'happy' }, { t: 2.6, x: 525, y: 878, pose: 'celebrate', face: 'happy' }] },
        { role: 'villainKeeper', cast: 2, keys: [{ t: 0, x: 880, y: 690, s: 0.8, pose: 'crouch', face: 'neutral', flip: true }, { t: 0.75, x: 880, y: 690, s: 0.8, pose: 'crouch', face: 'shock', flip: true }, { t: 1.2, x: 860, y: 610, s: 0.85, pose: 'dive', face: 'shock', flip: true }] },
      ],
      ball: [{ t: 0.45, x: 595, y: 850, ground: 870 }, { t: 1.05, x: 905, y: 468, ground: 650, ctrl: [740, 360] }],
      effects: [
        { kind: 'burst', t: 1.05, dur: 1.2, x: 905, y: 468, r: 64 },
        { kind: 'shake', t: 1.05, dur: 0.45, r: 16 },
        { kind: 'flash', t: 1.05, dur: 0.25 },
      ],
      camera: [{ t: 0, zoom: 1.15, cx: 560, cy: 660 }, { t: 0.45, zoom: 1.1, cx: 600, cy: 640 }, { t: 1.1, zoom: 1.35, cx: 820, cy: 540 }, { t: 2.6, zoom: 1.35, cx: 820, cy: 540 }],
      crowd: [{ t: 0, home: 'idle', away: 'idle' }, { t: 1.05, home: 'cheer', away: 'groan' }],
    },
    {
      goal: [820, 460],
      actors: [
        { role: 'hero', cast: 0, keys: [{ t: 0, x: 520, y: 880, s: 1.5, pose: 'celebrate', face: 'happy' }, { t: 3.2, x: 380, y: 890, s: 1.6, pose: 'celebrate', face: 'happy' }] },
        { role: 'villainKeeper', cast: 2, keys: [{ t: 0, x: 870, y: 720, s: 0.9, pose: 'fall', face: 'shock', flip: true }] },
      ],
      ball: [{ t: 0, x: 905, y: 560, ground: 650 }],
      camera: [{ t: 0, zoom: 1.1, cx: 560, cy: 620 }, { t: 3.2, zoom: 1.25, cx: 440, cy: 660 }],
      crowd: [{ t: 0, home: 'cheer', away: 'groan' }],
    },
  ],
  tackle: [
    {
      actors: [
        { role: 'villain', cast: 3, keys: [{ t: 0, x: 330, y: 860, pose: 'run', face: 'smug' }, { t: 3, x: 650, y: 860, pose: 'run', face: 'smug' }] },
        { role: 'hero', cast: 0, keys: [{ t: 0, x: 40, y: 875, pose: 'run', face: 'neutral' }, { t: 3, x: 440, y: 875, pose: 'run', face: 'smug' }] },
      ],
      ball: [{ t: 0, x: 0, y: 0, attach: 0 }],
      camera: [{ t: 0, zoom: 1.2, cx: 320, cy: 680 }, { t: 3, zoom: 1.2, cx: 560, cy: 680 }],
      crowd: [{ t: 0, home: 'idle', away: 'idle' }],
    },
    {
      actors: [
        { role: 'villain', cast: 3, keys: [{ t: 0, x: 650, y: 860, pose: 'run', face: 'smug' }, { t: 0.42, x: 690, y: 860, pose: 'run', face: 'shock' }, { t: 0.85, x: 740, y: 770, pose: 'fall', face: 'shock' }, { t: 1.35, x: 780, y: 880, pose: 'fall', face: 'shock' }] },
        { role: 'hero', cast: 0, keys: [{ t: 0, x: 440, y: 875, pose: 'run', face: 'neutral' }, { t: 0.35, x: 560, y: 880, pose: 'slide', face: 'happy' }, { t: 0.9, x: 650, y: 885, pose: 'slide', face: 'happy' }, { t: 2.6, x: 660, y: 885, pose: 'slide', face: 'happy' }] },
      ],
      ball: [{ t: 0, x: 0, y: 0, attach: 0 }, { t: 0.42, x: 724, y: 848, ground: 860 }, { t: 1.0, x: 870, y: 760, ground: 860, ctrl: [800, 690] }, { t: 1.6, x: 960, y: 850, ground: 860, ctrl: [930, 760] }],
      effects: [
        { kind: 'burst', t: 0.42, dur: 0.8, x: 700, y: 820, r: 72 },
        { kind: 'shake', t: 0.42, dur: 0.35, r: 14 },
      ],
      camera: [{ t: 0, zoom: 1.2, cx: 560, cy: 680 }, { t: 0.42, zoom: 1.32, cx: 660, cy: 720 }, { t: 2.6, zoom: 1.15, cx: 680, cy: 700 }],
      crowd: [{ t: 0, home: 'idle', away: 'idle' }, { t: 0.5, home: 'cheer', away: 'groan' }],
    },
    {
      actors: [
        { role: 'hero', cast: 0, keys: [{ t: 0, x: 330, y: 880, s: 1.5, pose: 'celebrate', face: 'happy' }] },
        { role: 'villain', cast: 3, keys: [{ t: 0, x: 690, y: 880, s: 1.3, pose: 'fall', face: 'shock' }] },
      ],
      ball: [{ t: 0, x: 900, y: 860, ground: 870 }],
      effects: [{ kind: 'question', t: 0.5, dur: 2.7, x: 710, y: 560, r: 90 }],
      camera: [{ t: 0, zoom: 1.05, cx: 520, cy: 600 }, { t: 3.2, zoom: 1.2, cx: 500, cy: 660 }],
      crowd: [{ t: 0, home: 'cheer', away: 'groan' }],
    },
  ],
  keeper_save: [
    {
      goal: GOAL,
      actors: [
        { role: 'villain', cast: 3, keys: [{ t: 0, x: 200, y: 870, pose: 'run', face: 'smug' }, { t: 1.9, x: 360, y: 870, pose: 'run', face: 'smug' }, { t: 2.3, x: 385, y: 870, pose: 'windup', face: 'smug' }, { t: 2.5, x: 395, y: 870, pose: 'kick', face: 'smug' }, { t: 3, x: 398, y: 870, pose: 'kick', face: 'smug' }] },
        { role: 'heroKeeper', cast: 1, keys: [{ t: 0, x: 830, y: 660, s: 1, pose: 'crouch', face: 'neutral', flip: true }, { t: 1, x: 805, y: 660, s: 1, pose: 'crouch', face: 'neutral', flip: true }, { t: 2, x: 845, y: 660, s: 1, pose: 'crouch', face: 'neutral', flip: true }, { t: 3, x: 830, y: 660, s: 1, pose: 'crouch', face: 'shock', flip: true }] },
      ],
      ball: [{ t: 0, x: 0, y: 0, attach: 0 }, { t: 2.5, x: 440, y: 852, ground: 870 }, { t: 3, x: 640, y: 660, ground: 800, ctrl: [520, 700] }],
      camera: [{ t: 0, zoom: 1.15, cx: 380, cy: 660 }, { t: 2.5, zoom: 1.15, cx: 520, cy: 660 }, { t: 3, zoom: 1.2, cx: 660, cy: 600 }],
      crowd: [{ t: 0, home: 'idle', away: 'idle' }],
    },
    {
      goal: GOAL,
      actors: [
        { role: 'heroKeeper', cast: 1, keys: [{ t: 0, x: 830, y: 660, s: 1, pose: 'crouch', face: 'neutral', flip: true }, { t: 0.4, x: 800, y: 600, s: 1.05, pose: 'dive', face: 'happy', flip: true }, { t: 1.4, x: 800, y: 640, s: 1.05, pose: 'dive', face: 'happy', flip: true }] },
        { role: 'villain', cast: 3, keys: [{ t: 0, x: 398, y: 870, pose: 'kick', face: 'smug' }, { t: 0.5, x: 400, y: 870, pose: 'stand', face: 'shock' }] },
      ],
      ball: [{ t: 0, x: 640, y: 660, ground: 800 }, { t: 0.45, x: 822, y: 500, ground: 690, ctrl: [740, 560] }, { t: 1.2, x: 990, y: 360, ground: 690, ctrl: [930, 400] }],
      effects: [
        { kind: 'burst', t: 0.45, dur: 0.9, x: 818, y: 500, r: 66 },
        { kind: 'shake', t: 0.45, dur: 0.35, r: 12 },
      ],
      camera: [{ t: 0, zoom: 1.2, cx: 660, cy: 600 }, { t: 0.45, zoom: 1.4, cx: 790, cy: 560 }, { t: 2.6, zoom: 1.2, cx: 700, cy: 600 }],
      crowd: [{ t: 0, home: 'idle', away: 'idle' }, { t: 0.5, home: 'cheer', away: 'groan' }],
    },
    {
      goal: GOAL,
      actors: [
        { role: 'heroKeeper', cast: 1, keys: [{ t: 0, x: 820, y: 680, s: 1.1, pose: 'celebrate', face: 'happy', flip: true }] },
        { role: 'villain', cast: 3, keys: [{ t: 0, x: 400, y: 880, s: 1.5, pose: 'handsOnHead', face: 'despair' }, { t: 1.8, x: 400, y: 880, s: 1.5, pose: 'handsOnHead', face: 'despair' }, { t: 2.4, x: 400, y: 880, s: 1.5, pose: 'knees', face: 'despair' }] },
      ],
      ball: [{ t: 0, x: 870, y: 700, ground: 710 }],
      camera: [{ t: 0, zoom: 1, cx: 500, cy: 500 }, { t: 3.2, zoom: 1.15, cx: 560, cy: 620 }],
      crowd: [{ t: 0, home: 'cheer', away: 'groan' }],
    },
  ],
  open_goal_miss: [
    {
      goal: GOAL,
      actors: [
        { role: 'heroKeeper', cast: 1, keys: [{ t: 0, x: 120, y: 740, s: 0.85, pose: 'fall', face: 'shock' }] },
        { role: 'villain', cast: 3, keys: [{ t: 0, x: 340, y: 870, pose: 'run', face: 'happy' }, { t: 3, x: 600, y: 870, pose: 'run', face: 'happy' }] },
      ],
      ball: [{ t: 0, x: 0, y: 0, attach: 1 }],
      camera: [{ t: 0, zoom: 1.15, cx: 380, cy: 660 }, { t: 3, zoom: 1.15, cx: 620, cy: 640 }],
      crowd: [{ t: 0, home: 'groan', away: 'idle' }],
    },
    {
      goal: GOAL,
      actors: [
        { role: 'villain', cast: 3, keys: [{ t: 0, x: 600, y: 870, pose: 'run', face: 'happy' }, { t: 0.22, x: 615, y: 870, pose: 'windup', face: 'happy' }, { t: 0.4, x: 622, y: 870, pose: 'kick', face: 'happy' }, { t: 1.2, x: 625, y: 870, pose: 'kick', face: 'shock' }, { t: 1.6, x: 625, y: 870, pose: 'stand', face: 'shock' }] },
      ],
      ball: [{ t: 0, x: 0, y: 0, attach: 0 }, { t: 0.4, x: 668, y: 852, ground: 870 }, { t: 1.25, x: 1000, y: 770, ground: 780, ctrl: [840, 690] }],
      effects: [{ kind: 'question', t: 1.25, dur: 1.35, x: 880, y: 420, r: 100 }],
      camera: [{ t: 0, zoom: 1.15, cx: 620, cy: 640 }, { t: 1.2, zoom: 1.25, cx: 780, cy: 640 }, { t: 2.6, zoom: 1.25, cx: 760, cy: 620 }],
      crowd: [{ t: 0, home: 'groan', away: 'idle' }, { t: 1.25, home: 'cheer', away: 'groan' }],
    },
    {
      goal: GOAL,
      actors: [{ role: 'villain', cast: 3, keys: [{ t: 0, x: 480, y: 880, s: 1.55, pose: 'handsOnHead', face: 'despair' }, { t: 1.5, x: 480, y: 880, s: 1.55, pose: 'handsOnHead', face: 'despair' }, { t: 2.1, x: 480, y: 880, s: 1.55, pose: 'knees', face: 'despair' }] }],
      camera: [{ t: 0, zoom: 1, cx: 500, cy: 500 }, { t: 3.2, zoom: 1.22, cx: 500, cy: 640 }],
      crowd: [{ t: 0, home: 'cheer', away: 'groan' }],
    },
  ],
  var_offside: [
    {
      goal: GOAL,
      actors: [{ role: 'villain', cast: 3, keys: [{ t: 0, x: 560, y: 880, s: 1.5, pose: 'run', face: 'happy' }, { t: 0.8, x: 450, y: 885, s: 1.55, pose: 'celebrate', face: 'happy' }, { t: 3, x: 380, y: 890, s: 1.6, pose: 'celebrate', face: 'happy' }] }],
      ball: [{ t: 0, x: 885, y: 560, ground: 640 }],
      camera: [{ t: 0, zoom: 1.1, cx: 600, cy: 620 }, { t: 3, zoom: 1.2, cx: 460, cy: 650 }],
      crowd: [{ t: 0, home: 'groan', away: 'cheer' }],
    },
    {
      varScreen: { linesBy: 1.2, verdictAt: 1.7 },
      actors: [],
      camera: [{ t: 0, zoom: 1, cx: 500, cy: 500 }, { t: 2.6, zoom: 1.15, cx: 500, cy: 570 }],
      crowd: [{ t: 0, home: 'idle', away: 'idle' }, { t: 1.7, home: 'cheer', away: 'groan' }],
    },
    {
      actors: [
        { role: 'villain', cast: 3, keys: [{ t: 0, x: 330, y: 880, s: 1.5, pose: 'celebrate', face: 'happy' }, { t: 0.35, x: 330, y: 880, s: 1.5, pose: 'stand', face: 'shock' }, { t: 1.8, x: 330, y: 880, s: 1.5, pose: 'handsOnHead', face: 'despair' }] },
        { role: 'hero', cast: 0, keys: [{ t: 0, x: 700, y: 880, s: 1.45, pose: 'stand', face: 'smug', flip: true }, { t: 1.2, x: 690, y: 880, s: 1.45, pose: 'celebrate', face: 'smug', flip: true }] },
      ],
      camera: [{ t: 0, zoom: 1.05, cx: 500, cy: 620 }, { t: 3.2, zoom: 1.2, cx: 500, cy: 660 }],
      crowd: [{ t: 0, home: 'cheer', away: 'groan' }],
    },
  ],
};
