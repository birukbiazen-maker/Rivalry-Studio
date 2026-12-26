import { hitAtMs, JOLT, movingMs, PUSH, SLOWMO, SNAP_MS, type Spot, type TimelineClip } from '@sceneai/shared';

const FPS = 30;
type Moving = Pick<TimelineClip, 'durationMs' | 'speed' | 'effect' | 'spot'>;

/** `cameraAt` of the shared rules in FFmpeg's words: what of the frame is seen, in shares of it, by the picture's number `on`. Null: all of it, all the time. */
export function cameraExpr(c: Moving, spot: Spot): { size: string; left: string; top: string } | null {
  const moving = movingMs(c);
  // Pictures are counted from 1.
  const t = `((on-1)*${(1000 / FPS).toFixed(4)})`;
  const smooth = (k: string) => `(${k}*${k}*(3-2*${k}))`;
  const ramp = (from: number, ms: number) => `clip((${t}-${from.toFixed(1)})/${ms.toFixed(1)},0,1)`;
  if (c.effect === 'shake') {
    const size = 1 / (1 + PUSH.shake);
    const s = `((${t}-${hitAtMs(c)})/1000)`;
    const corner = (hz: number) => `(${((1 - size) / 2).toFixed(6)}+gt(${s},0)*${JOLT.by}*exp(-${JOLT.fades}*max(${s},0))*sin(2*PI*${hz}*${s}))`;
    return { size: size.toFixed(6), left: corner(JOLT.swings[0]), top: corner(JOLT.swings[1]) };
  }
  const from = SLOWMO.after * moving;
  const k =
    c.effect === 'zoom' ? ramp(0, moving)
    : c.effect === 'punch' ? smooth(ramp(hitAtMs(c), SNAP_MS))
    : c.effect === 'slowmo' ? ramp(from, moving - from)
    : c.effect === 'freeze' && c.spot ? smooth(ramp(moving, SNAP_MS))
    : null;
  if (!k || c.effect === 'none') return null;
  const size = `(1/(1+${PUSH[c.effect]}*${k}))`;
  const corner = (at: number) => `clip(0.5+(${(at - 0.5).toFixed(5)})*${k}-${size}/2,0,1-${size})`;
  return { size, left: corner(spot.x), top: corner(spot.y) };
}

/** The filter that looks through it. `perspective` moves by parts of a pixel; scaling and cropping picture by picture jumps. */
export function cameraFilter(c: Moving, spot: Spot): string | null {
  const e = cameraExpr(c, spot);
  if (!e) return null;
  const [l, t, r, b] = [`W*${e.left}`, `H*${e.top}`, `W*(${e.left}+${e.size})`, `H*(${e.top}+${e.size})`];
  const corners = [l, t, r, t, l, b, r, b].map((v, i) => `${'xy'[i % 2]}${i >> 1}='${v}'`);
  return `perspective=${corners.join(':')}:eval=frame:interpolation=linear`;
}
