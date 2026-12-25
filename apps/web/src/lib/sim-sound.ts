import { SOUND_LEVEL, SOUND_RATE, type SoundCue, type SoundKind, synthSound } from '@sceneai/shared';

let audio: AudioContext | null = null;
const cache = new Map<string, AudioBuffer>();
/** One synthesised sound as an audio buffer (the murmur for a given length). */
function soundBuffer(ctx: AudioContext, kind: SoundKind, dur = 3) {
  const key = kind === 'murmur' ? `murmur:${dur.toFixed(1)}` : kind;
  let buf = cache.get(key);
  if (!buf) {
    const samples = synthSound(kind, SOUND_RATE, dur);
    buf = ctx.createBuffer(1, samples.length, SOUND_RATE);
    buf.getChannelData(0).set(samples);
    cache.set(key, buf);
  }
  return buf;
}

/** Plays a scene's sounds from `from` seconds into it, each at its moment, as the render places them. Returns what stops them. */
export function playCues(cues: SoundCue[], { volume = 1, from = 0 }: { volume?: number; from?: number } = {}) {
  if (!cues.length || typeof window === 'undefined' || !('AudioContext' in window)) return () => undefined;
  audio ??= new AudioContext();
  const ctx = audio;
  void ctx.resume().catch(() => undefined);
  const out = ctx.createGain();
  out.gain.value = volume;
  out.connect(ctx.destination);
  const now = ctx.currentTime + 0.02;
  const sources: AudioBufferSourceNode[] = [];
  for (const c of cues) {
    const remaining = c.kind === 'murmur' ? (c.dur ?? 0) - from : 1;
    if ((c.kind !== 'murmur' && c.t < from - 0.05) || remaining <= 0) continue;
    const src = ctx.createBufferSource();
    src.buffer = c.kind === 'murmur' ? soundBuffer(ctx, 'murmur', c.dur) : soundBuffer(ctx, c.kind);
    const g = ctx.createGain();
    g.gain.value = c.gain * SOUND_LEVEL[c.kind];
    src.connect(g).connect(out);
    // A murmur already under way starts part-way through; everything else at its moment.
    if (c.kind === 'murmur') src.start(now, Math.max(0, from - c.t));
    else src.start(now + Math.max(0, c.t - from));
    sources.push(src);
  }
  return () => {
    for (const src of sources) {
      try {
        src.stop();
      } catch {
        // already finished
      }
    }
    out.disconnect();
  };
}
