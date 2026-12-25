/**
 * Sound for animated scenes: cues derived from the simulation itself (a kick when
 * the ball leaves a foot, a thud when it meets a player, the net, the whistle, the
 * crowd), and the sounds, synthesised from noise and tones. Nothing is sampled, so
 * there is nothing to license; the editor preview and the renderer use the same
 * code, so what the fan hears in the preview is what the video plays.
 */
import type { ChantTrack } from './chant';
import { MOMENT_SCENES } from './moment-scripts';
import { simActorAt, type BallKey, type SimPose, type SimScene } from './sim';

export const SOUND_KINDS = ['kick', 'thud', 'trap', 'net', 'whistle', 'roar', 'groan', 'boing', 'murmur', 'pop', 'drum', 'honk', 'cheer', 'splash', 'clap'] as const;
export type SoundKind = (typeof SOUND_KINDS)[number];

export interface SoundCue {
  /** Seconds from the scene's start. */
  t: number;
  kind: SoundKind;
  /** 0–1, relative loudness. */
  gain: number;
  /** For sustained sounds (the crowd murmur): how long, in seconds. */
  dur?: number;
  /** The beat of a chant: it stays as loud as it is while the crowd shouts over it (other sounds make way for voices). */
  beat?: boolean;
}

export const SOUND_RATE = 44100;
/** Seconds between a dribbler's touches. */
const DRIBBLE_STEP = 0.42;

/* ------------------------------------------------------------------ cues */

/** Is the point on (or very near) a player at time t? A ball that meets a player makes a sound. */
function touchesPlayer(scene: SimScene, x: number, y: number, t: number) {
  return scene.actors.some((a) => {
    const st = simActorAt(a, t);
    const reach = 60 * st.s;
    return Math.abs(x - st.x) < reach && y <= st.y + 20 && y >= st.y - 260 * st.s - 40;
  });
}

function inGoal(scene: SimScene, x: number, y: number) {
  if (!scene.goal) return false;
  const [gx, gy] = scene.goal;
  return x >= gx - 10 && x <= gx + 160 && y >= gy - 40 && y <= gy + 230;
}

/** The ball's contacts: kicks, touches, traps, dribbling taps and the net. Points it only passes through in the air make no sound. */
function ballCues(scene: SimScene, keys: BallKey[], length: number): SoundCue[] {
  const cues: SoundCue[] = [];
  keys.forEach((k, i) => {
    // Dribbling: light touches while the ball stays at a player's feet.
    if (k.attach !== undefined) {
      const until = keys[i + 1]?.t ?? length;
      for (let t = k.t + 0.15; t < until - 0.1; t += DRIBBLE_STEP) cues.push({ t, kind: 'trap', gain: 0.3 });
    }
    const prev = keys[i - 1];
    const fromFeet = !prev || prev.attach !== undefined;
    const last = i === keys.length - 1;
    if (k.attach !== undefined) {
      if (i > 0 && keys[i - 1]!.attach === undefined) cues.push({ t: k.t, kind: 'trap', gain: 0.5 }); // a pass collected
    } else if (k.feet !== undefined) {
      cues.push(last || keys[i + 1]?.attach !== undefined ? { t: k.t, kind: 'trap', gain: 0.5 } : { t: k.t, kind: 'kick', gain: 1 });
    } else if (i === 0) {
      if (k.t > 0 && keys.length > 1) cues.push({ t: k.t, kind: 'kick', gain: 1 }); // a dead ball struck (a penalty)
    } else if (last) {
      if (inGoal(scene, k.x, k.y)) cues.push({ t: k.t, kind: 'net', gain: 1 });
      else if (touchesPlayer(scene, k.x, k.y, k.t)) cues.push({ t: k.t, kind: 'thud', gain: 0.8 });
    } else if (touchesPlayer(scene, k.x, k.y, k.t)) {
      cues.push({ t: k.t, kind: fromFeet ? 'kick' : 'thud', gain: fromFeet ? 1 : 0.9 });
    }
  });
  return cues;
}

/** What a chant sounds like besides its voices: the drum on every beat, the claps, and the cheer at the end. */
export function chantCues(track: ChantTrack, length: number): SoundCue[] {
  const cues: SoundCue[] = [];
  if (track.drum) {
    track.beats.forEach((t, i) => cues.push({ t, kind: 'drum', gain: i % 2 === 0 ? 0.9 : 0.65, beat: true }));
    track.claps.forEach((t) => cues.push({ t, kind: 'clap', gain: 1, beat: true }));
    // One more hit to finish on.
    cues.push({ t: track.end, kind: 'drum', gain: 1, beat: true });
  }
  cues.push({ t: track.end + 0.05, kind: 'roar', gain: 0.9 }, { t: track.end + 0.05, kind: 'cheer', gain: 0.8 });
  return cues.filter((c) => c.t >= 0 && c.t < length);
}

/**
 * Every sound an animated scene makes, in time order. `length` is the scene's
 * length in seconds (the crowd murmurs under all of it).
 */
export function simSoundCues(scene: SimScene, length: number): SoundCue[] {
  const cues: SoundCue[] = [{ t: 0, kind: 'murmur', gain: 1, dur: length }];
  // In a shootout the strike and where the ball ends up are known: the net, or the keeper's gloves.
  if (scene.shootout) {
    const { at, net } = scene.shootout;
    const strike = scene.ball?.[0]?.t ?? 0;
    if (strike > 0) cues.push({ t: strike, kind: 'kick', gain: 1 }, { t: at, kind: net ? 'net' : 'thud', gain: 1 });
  } else if (scene.ball) cues.push(...ballCues(scene, scene.ball, length));

  // The referee's whistle as the card goes up; VAR's verdict.
  for (const a of scene.actors) {
    a.keys.forEach((k, i) => {
      if (k.pose === 'cardUp' && i > 0 && a.keys[i - 1]!.pose !== 'cardUp') cues.push({ t: k.t, kind: 'whistle', gain: 1 });
    });
  }
  if (scene.varScreen) cues.push({ t: scene.varScreen.verdictAt, kind: 'whistle', gain: 1 });

  // The crowd: a roar when a side starts cheering, a groan when it starts despairing.
  const crowd = scene.crowd ?? [];
  crowd.forEach((c, i) => {
    const before = crowd[i - 1];
    // A scene that opens mid-celebration carries on more quietly than the moment itself.
    const level = i === 0 ? 0.6 : 1;
    if (c.home === 'cheer' && before?.home !== 'cheer') cues.push({ t: c.t, kind: 'roar', gain: level });
    else if (c.away === 'cheer' && before?.away !== 'cheer') cues.push({ t: c.t, kind: 'roar', gain: 0.75 * level });
    if (c.away === 'groan' && before?.away !== 'groan') cues.push({ t: c.t, kind: 'groan', gain: 0.7 * level });
    else if (c.home === 'groan' && before?.home !== 'groan') cues.push({ t: c.t, kind: 'groan', gain: 0.8 * level });
  });

  for (const e of scene.effects ?? []) {
    if (e.kind === 'question') cues.push({ t: e.t, kind: 'boing', gain: 1 });
    if (e.kind === 'spray') cues.push({ t: e.t, kind: 'splash', gain: 1 });
    if (e.kind === 'sound' && e.sound) cues.push({ t: e.t, kind: e.sound, gain: e.gain ?? 1 });
  }

  // Off the pitch: the TV's match heard through the set, the room's reactions, the drum.
  if (scene.tv) {
    const tv = scene.tv;
    for (const c of simSoundCues(MOMENT_SCENES[tv.moment][tv.beat], length - tv.at)) {
      if (TV_HEARD.has(c.kind)) cues.push({ ...c, t: c.t + tv.at, gain: c.gain * 0.35 });
    }
  }
  if (scene.chant) cues.push(...chantCues(scene.chant, length));
  let lastCheer = -1;
  // (In a chant, everyone's sounds are the chant's.)
  for (const a of scene.chant ? [] : scene.actors) {
    if (!a.outfit || a.outfit === 'kit') continue;
    a.keys.forEach((k, i) => {
      const before = a.keys[i - 1]?.pose;
      if (a.role === 'hero' && CHEERING.has(k.pose) && before && !CHEERING.has(before) && k.t - lastCheer > 0.3) {
        cues.push({ t: k.t, kind: 'cheer', gain: 0.8 });
        lastCheer = k.t;
      }
      if (a.role === 'villain' && DESPAIRING.has(k.pose) && before && !DESPAIRING.has(before)) cues.push({ t: k.t, kind: 'groan', gain: 0.45 });
    });
    // The drummer: a hit on each stroke, twice a second (the arms' cycle in sim.ts).
    a.keys.forEach((k, i) => {
      if (k.pose !== 'drum') return;
      const until = a.keys[i + 1]?.t ?? length;
      for (let t = Math.ceil(k.t * 2) / 2; t < until; t += 0.5) cues.push({ t, kind: 'drum', gain: t % 1 === 0 ? 1 : 0.75 });
    });
  }
  return cues.filter((c) => c.t >= 0 && c.t < length).sort((a, b) => a.t - b.t);
}

/** What of a match on a TV is heard in the room. */
const TV_HEARD = new Set<SoundKind>(['kick', 'thud', 'net', 'whistle', 'roar', 'groan']);
const CHEERING = new Set<SimPose>(['celebrate', 'sitCheer', 'dance', 'point', 'airplane', 'kneeSlide']);
const DESPAIRING = new Set<SimPose>(['facepalm', 'sitFacepalm', 'handsOnHead', 'knees']);

/* ------------------------------------------------------------- synthesis */

/** A seeded noise source, so every render of a video sounds the same. */
function noise(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let r = Math.imul(s ^ (s >>> 15), 1 | s);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return (((r ^ (r >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };
}

/** A band-pass filter (RBJ biquad), retunable per sample. */
function bandpass() {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x: number, f: number, q: number, rate: number) => {
    const w = (2 * Math.PI * f) / rate;
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha;
    const b0 = alpha / a0, b2 = -alpha / a0, a1 = (-2 * Math.cos(w)) / a0, a2 = (1 - alpha) / a0;
    const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

const DURATION: Record<Exclude<SoundKind, 'murmur'>, number> = { kick: 0.3, thud: 0.22, trap: 0.15, net: 0.7, whistle: 0.8, roar: 2.8, groan: 1.6, boing: 0.7, pop: 0.09, drum: 0.4, honk: 0.3, cheer: 1.4, splash: 0.35, clap: 0.3 };

/** A stand clapping together: many pairs of hands, each a short crack at its own pitch, a few hundredths of a second apart. */
function crowdClap(out: Float32Array, rate: number) {
  const pick = noise(0xc1a9);
  const hands = 26;
  for (let h = 0; h < hands; h++) {
    const rnd = noise(0x1000 + h * 977);
    const palm = bandpass();
    const crack = bandpass();
    // Most land on the beat; a few are late, as in any stand.
    const at = Math.round((0.004 + 0.034 * Math.abs(pick()) ** 1.6) * rate);
    const pitch = 1150 + 750 * pick();
    const level = 0.55 + 0.45 * Math.abs(pick());
    for (let i = at; i < out.length; i++) {
      const t = (i - at) / rate;
      const n = rnd();
      const env = Math.min(1, t / 0.0008) * (Math.exp(-t * 95) + 0.1 * Math.exp(-t * 17));
      out[i]! += level * (1.5 * palm(n, pitch, 1.1, rate) + 0.55 * crack(n, pitch * 2.6, 1.4, rate)) * env * 0.5;
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i]! * 1.1) * 0.9;
  return out;
}

/** Synthesises one sound as mono samples in -1..1. `dur` sets the murmur's length. */
export function synthSound(kind: SoundKind, rate = SOUND_RATE, dur = 3): Float32Array {
  const len = Math.round((kind === 'murmur' ? dur : DURATION[kind]) * rate);
  const out = new Float32Array(len);
  if (kind === 'clap') return crowdClap(out, rate);
  const rnd = noise(0x5eed + SOUND_KINDS.indexOf(kind) * 7919);
  const bp1 = bandpass();
  const bp2 = bandpass();
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / rate;
    const n = rnd();
    let v = 0;
    switch (kind) {
      case 'kick': {
        // A low thump whose pitch drops, and the click of the boot.
        phase += (2 * Math.PI * (55 + 95 * Math.exp(-t * 30))) / rate;
        v = 0.95 * Math.sin(phase) * Math.exp(-t * 20) + 0.5 * bp1(n, 3200, 0.8, rate) * Math.exp(-t * 260);
        break;
      }
      case 'thud':
      case 'trap': {
        phase += (2 * Math.PI * (95 + 120 * Math.exp(-t * 40))) / rate;
        v = 0.8 * Math.sin(phase) * Math.exp(-t * 30) + 0.45 * bp1(n, 1500, 1, rate) * Math.exp(-t * 90);
        break;
      }
      case 'net': {
        // The swish of the net, with a little rattle.
        const env = Math.min(1, t / 0.015) * Math.exp(-t * 6);
        v = 1.6 * bp1(n, 3200, 0.6, rate) * env * (0.75 + 0.25 * Math.sin(2 * Math.PI * 34 * t));
        break;
      }
      case 'whistle': {
        // A pea whistle: a high tone with its fast trill.
        phase += (2 * Math.PI * (2900 + 45 * Math.sin(2 * Math.PI * 6 * t))) / rate;
        const env = Math.min(1, t / 0.01) * Math.min(1, (DURATION.whistle - t) / 0.06);
        v = 0.45 * Math.sin(phase) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 28 * t)) * env;
        break;
      }
      case 'roar': {
        // Thousands of voices: two bands of noise that swell, with a slow ripple.
        const env = Math.min(1, t / 0.35) * Math.min(1, (DURATION.roar - t) / 1.2);
        const ripple = 0.8 + 0.2 * Math.sin(2 * Math.PI * 4.3 * t) * Math.sin(2 * Math.PI * 1.7 * t);
        v = (2.2 * bp1(n, 750, 0.6, rate) + 1.1 * bp2(n, 2100, 0.9, rate)) * env * ripple;
        break;
      }
      case 'groan': {
        // "Ohhh": a vowel whose formants fall.
        const u = t / DURATION.groan;
        const env = Math.min(1, t / 0.15) * Math.min(1, (DURATION.groan - t) / 0.5);
        v = (2.4 * bp1(n, 650 - 260 * u, 4, rate) + 1.2 * bp2(n, 1150 - 320 * u, 5, rate)) * env;
        break;
      }
      case 'boing': {
        phase += (2 * Math.PI * (300 + 180 * Math.sin(2 * Math.PI * 9 * t) * Math.exp(-t * 3))) / rate;
        v = 0.55 * Math.sin(phase) * Math.exp(-t * 3.5) * Math.min(1, t / 0.005);
        break;
      }
      case 'murmur': {
        // The stadium between moments: a low, restless hum of voices.
        const env = Math.min(1, t / 0.3) * Math.min(1, (dur - t) / 0.3);
        v = (1.1 * bp1(n, 420, 0.5, rate) + 0.4 * bp2(n, 1300, 0.8, rate)) * env * (0.85 + 0.15 * Math.sin(2 * Math.PI * 0.6 * t));
        break;
      }
      case 'drum': {
        // A big terrace drum: a deep skin that drops in pitch, and the stick's slap.
        phase += (2 * Math.PI * (48 + 42 * Math.exp(-t * 18))) / rate;
        v = 0.95 * Math.sin(phase) * Math.exp(-t * 9) + 0.4 * bp1(n, 900, 0.7, rate) * Math.exp(-t * 60);
        break;
      }
      case 'honk': {
        // A minibus horn: two buzzy tones a third apart, clipped.
        const env = Math.min(1, t / 0.02) * Math.min(1, (DURATION.honk - t) / 0.05);
        const tone = Math.sin(2 * Math.PI * 392 * t) + 0.8 * Math.sin(2 * Math.PI * 494 * t);
        v = 0.5 * Math.tanh(2.5 * tone) * env;
        break;
      }
      case 'cheer': {
        // A room of fans cheering: brighter and quicker than the stadium's roar.
        const env = Math.min(1, t / 0.08) * Math.exp(-Math.max(0, t - 0.3) * 2.2);
        v = (1.8 * bp1(n, 1150, 0.7, rate) + 1 * bp2(n, 2600, 1, rate)) * env * (0.75 + 0.25 * Math.sin(2 * Math.PI * 7 * t));
        break;
      }
      case 'splash': {
        // A mouthful of coffee, everywhere.
        v = (1.6 * bp1(n, 850, 0.6, rate) + 0.8 * bp2(n, 3500, 1.2, rate)) * Math.min(1, t / 0.01) * Math.exp(-t * 12);
        break;
      }
      case 'pop': {
        phase += (2 * Math.PI * (700 - 380 * (t / DURATION.pop))) / rate;
        v = 0.6 * Math.sin(phase) * Math.exp(-t * 45);
        break;
      }
    }
    out[i] = Math.max(-1, Math.min(1, v));
  }
  return out;
}

/** How loud each kind sits in the mix, before the cue's own gain. */
export const SOUND_LEVEL: Record<SoundKind, number> = { kick: 0.9, thud: 0.8, trap: 0.6, net: 0.7, whistle: 0.55, roar: 0.55, groan: 0.5, boing: 0.45, murmur: 0.18, pop: 0.35, drum: 0.85, honk: 0.75, cheer: 0.6, splash: 0.6, clap: 1 };

/**
 * Mixes cues placed on a timeline (seconds from the video's start) into one mono
 * track, softly limited so stacked sounds never clip.
 */
export function mixSoundTrack(cues: SoundCue[], length: number, rate = SOUND_RATE): Float32Array {
  const out = new Float32Array(Math.max(1, Math.round(length * rate)));
  const cache = new Map<SoundKind, Float32Array>();
  for (const c of cues) {
    const samples = c.kind === 'murmur' ? synthSound('murmur', rate, c.dur ?? 3) : (cache.get(c.kind) ?? cache.set(c.kind, synthSound(c.kind, rate)).get(c.kind)!);
    const start = Math.round(c.t * rate);
    const g = c.gain * SOUND_LEVEL[c.kind];
    for (let i = 0; i < samples.length && start + i < out.length; i++) if (start + i >= 0) out[start + i]! += samples[i]! * g;
  }
  for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i]!);
  return out;
}

/** 16-bit mono PCM WAV of a track. */
export function wavBytes(samples: Float32Array, rate = SOUND_RATE): Uint8Array {
  const data = samples.length * 2;
  const buf = new ArrayBuffer(44 + data);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, 36 + data, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, data, true);
  for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, samples[i]!)) * 32767), true);
  return new Uint8Array(buf);
}
