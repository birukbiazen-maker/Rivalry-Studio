import path from 'node:path';
import { type ClipFit, clipCues, mixSoundTrack, movingMs, sourceSpanMs, type TimelineClip, wavBytes, ZOOM_BY } from '@sceneai/shared';
import { writeFile } from 'node:fs/promises';
import { runFfmpeg } from '../media/ffmpeg';
import { layout, type RenderScene } from '../render/renderer';

const FPS = 30;
const s3 = (ms: number) => (ms / 1000).toFixed(3);

/** Fills the frame (what overflows is cut off), or shows the whole picture over a blurred copy of itself. */
function frame(fit: ClipFit, W: number, H: number) {
  const cover = (w: number, h: number) => `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1`;
  if (fit === 'fill') return `[0:v]${cover(W, H)}[f]`;
  // Blurred small and blown up again: soft, and quick.
  const [w, h] = [Math.round(W / 16) * 2, Math.round(H / 16) * 2];
  return `[0:v]split=2[a][b];[a]${cover(w, h)},gblur=sigma=6,eq=brightness=-0.12,scale=${W}:${H}:flags=bilinear,setsar=1[bg];[b]scale=${W}:${H}:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2[f]`;
}

/**
 * A steady push into the middle, by `ZOOM_BY` at its end. `perspective` moves by parts of a
 * pixel; scaling and cropping frame by frame jumps, and crops from a corner (`crop` works out
 * the middle once, from the first frame).
 */
function pushIn(movingMsLong: number) {
  const off = `(1-1/(1+${ZOOM_BY}*min(on/${((movingMsLong / 1000) * FPS).toFixed(2)},1)))/2`;
  const [l, t, r, b] = [`W*${off}`, `H*${off}`, `W*(1-${off})`, `H*(1-${off})`];
  const corners = [l, t, r, t, l, b, r, b].map((v, i) => `${'xy'[i % 2]}${i >> 1}='${v}'`);
  return `perspective=${corners.join(':')}:eval=frame:interpolation=linear`;
}

type Cut = Pick<TimelineClip, 'fromMs' | 'durationMs' | 'speed' | 'effect' | 'volume' | 'fit'>;

/** One clip of the timeline as a ready-made video at the frame's size, and its own sound beside it (null when it is silent). */
export async function cutClip(o: { source: string; hasSound: boolean; clip: Cut; W: number; H: number; out: string; sound: string }): Promise<string | null> {
  const { clip: c, W, H } = o;
  const span = sourceSpanMs(c);
  const moving = s3(movingMs(c));
  const dur = s3(c.durationMs);
  const video = [
    `setpts=(PTS-STARTPTS)/${c.speed}`,
    `fps=${FPS}`,
    ...(c.effect === 'zoom' ? [pushIn(movingMs(c))] : []),
    // The last picture holds: for a freeze, and for a file that ends a frame early.
    'tpad=stop_mode=clone:stop_duration=2',
    `trim=duration=${dur}`,
    'setpts=PTS-STARTPTS',
    'format=yuv420p',
  ].join(',');
  const heard = o.hasSound && c.volume > 0;
  await runFfmpeg(
    [
      '-nostdin', '-ss', s3(c.fromMs), '-t', s3(span + 100), '-i', o.source,
      '-filter_complex', `${frame(c.fit, W, H)};[f]${video}[v]${heard ? `;[0:a]asetpts=PTS-STARTPTS,atrim=duration=${s3(span)}${c.speed === 1 ? '' : `,atempo=${c.speed}`},volume=${c.volume.toFixed(2)},apad,atrim=duration=${dur}[a]` : ''}`,
      '-map', '[v]', '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-r', String(FPS), o.out,
      ...(heard ? ['-map', '[a]', '-ar', '44100', '-ac', '2', '-c:a', 'pcm_s16le', o.sound] : []),
    ],
    300_000,
  );
  return heard ? o.sound : null;
}

/**
 * The clips' own sound on one track, each where its picture is. Neighbours cross over
 * where their pictures do, and a straight cut gets a blink of a fade so it doesn't click.
 */
export async function joinClipSound(scenes: Pick<RenderScene, 'durationMs' | 'transition'>[], sounds: (string | null)[], out: string): Promise<string | null> {
  const { entries, totalMs } = layout(scenes);
  const heard = sounds.flatMap((file, i) => (file ? [{ file, i }] : []));
  if (!heard.length) return null;
  const parts = heard.map(({ i }, k) => {
    const [fadeIn, fadeOut] = [entries[i]!.transitionMs || 30, entries[i + 1]?.transitionMs ?? 250];
    const length = scenes[i]!.durationMs;
    return `[${k}:a]afade=t=in:d=${s3(fadeIn)},afade=t=out:st=${s3(Math.max(0, length - fadeOut))}:d=${s3(fadeOut)},adelay=${entries[i]!.startMs}:all=1[s${k}]`;
  });
  await runFfmpeg(
    ['-nostdin', ...heard.flatMap(({ file }) => ['-i', file]), '-filter_complex', `${parts.join(';')};${heard.map((_, k) => `[s${k}]`).join('')}amix=inputs=${heard.length}:normalize=0:dropout_transition=0,apad,atrim=duration=${s3(totalMs)},alimiter=limit=0.95:level=disabled[a]`, '-map', '[a]', '-ar', '44100', '-ac', '2', '-c:a', 'pcm_s16le', out],
    300_000,
  );
  return out;
}

export interface MashupCut {
  scenes: RenderScene[];
  clipTrack: string | null;
  effectsTrack: string | null;
}

/**
 * Cuts every clip of a timeline out of its source and lays out its sounds: the scenes are
 * then ready for the same final encode every video goes through (captions, music,
 * transitions, watermark).
 */
export async function composeMashup(o: {
  clips: TimelineClip[];
  /** Each source's prepared file on this machine. */
  sources: Map<string, { file: string; hasSound: boolean }>;
  W: number;
  H: number;
  dir: string;
  soundEffects: boolean;
  beforeCut?: (index: number) => Promise<void>;
}): Promise<MashupCut> {
  const scenes: RenderScene[] = o.clips.map((c, i) => ({ kind: 'clip', imagePath: path.join(o.dir, `cut${i}.mp4`), voicePath: null, voiceDurationMs: null, durationMs: c.durationMs, motion: 'still', transition: i === 0 ? 'fade' : c.transition, caption: c.caption }));
  const sounds: (string | null)[] = o.clips.map(() => null);
  const queue = o.clips.map((_, i) => i);
  // Two at a time: each uses a core or two of its own.
  await Promise.all(
    Array.from({ length: 2 }, async () => {
      for (let i = queue.shift(); i !== undefined; i = queue.shift()) {
        await o.beforeCut?.(i);
        const clip = o.clips[i]!;
        const src = o.sources.get(clip.sourceId)!;
        sounds[i] = await cutClip({ source: src.file, hasSound: src.hasSound, clip, W: o.W, H: o.H, out: scenes[i]!.imagePath, sound: path.join(o.dir, `cut${i}.wav`) });
      }
    }),
  );
  const clipTrack = await joinClipSound(scenes, sounds, path.join(o.dir, 'clips.wav'));
  const { entries, totalMs } = layout(scenes);
  const cues = o.soundEffects ? clipCues(o.clips, entries.map((e) => e.startMs)) : [];
  let effectsTrack: string | null = null;
  if (cues.length) {
    effectsTrack = path.join(o.dir, 'effects.wav');
    await writeFile(effectsTrack, wavBytes(mixSoundTrack(cues, totalMs / 1000)));
  }
  return { scenes, clipTrack, effectsTrack };
}
