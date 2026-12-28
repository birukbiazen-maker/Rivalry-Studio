import path from 'node:path';
import { clipCues, framing, isSaid, labelFont, type LinePlace, linePlaces, lineTakesMs, markFromMs, markSvg, mixSoundTrack, movingMs, replaySvg, SLOWMO, sourceAtMs, sourceSpanMs, type TimelineClip, UNDER_VOICE, type VideoLanguage, wavBytes } from '@sceneai/shared';
import { writeFile } from 'node:fs/promises';
import { runFfmpeg } from '../media/ffmpeg';
import { svgToPng } from '../media/raster';
import { layout, type RenderScene } from '../render/renderer';
import { cameraFilter } from './camera';

const FPS = 30;
const RATE = 44_100;
const s3 = (ms: number) => (ms / 1000).toFixed(3);

/** A source's prepared file on this machine. */
export interface ClipSource {
  file: string;
  width: number;
  height: number;
  hasSound: boolean;
}
type Cut = Pick<TimelineClip, 'fromMs' | 'durationMs' | 'speed' | 'effect' | 'volume' | 'fit' | 'spot' | 'mark' | 'replay'>;

/** The picture in its frame: filling it, with the clip's spot as near the middle as it goes, or whole over a blurred copy of itself. */
function frame(src: ClipSource, c: Cut, W: number, H: number) {
  const f = framing({ w: src.width, h: src.height }, { w: W, h: H }, c.fit, c.spot);
  if (c.fit === 'fill') {
    const [w, h] = [Math.max(W, 2 * Math.round(f.w / 2)), Math.max(H, 2 * Math.round(f.h / 2))];
    return { filter: `[0:v]scale=${w}:${h},crop=${W}:${H}:${Math.min(w - W, Math.round(f.left))}:${Math.min(h - H, Math.round(f.top))},setsar=1[f]`, spot: f.spot };
  }
  // Blurred small and blown up again: soft, and quick.
  const [w, h] = [Math.round(W / 16) * 2, Math.round(H / 16) * 2];
  return {
    filter: `[0:v]split=2[a][b];[a]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1,gblur=sigma=6,eq=brightness=-0.12,scale=${W}:${H}:flags=bilinear,setsar=1[bg];[b]scale=${W}:${H}:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2[f]`,
    spot: f.spot,
  };
}

/** The clip's own time, in the picture and in the sound: its speed, and slow motion from where it sets in. */
function timing(c: Cut, spanMs: number) {
  if (c.effect !== 'slowmo') return { picture: `setpts=(PTS-STARTPTS)/${c.speed},fps=${FPS}`, sound: `[0:a]asetpts=PTS-STARTPTS,atrim=duration=${s3(spanMs)}${c.speed === 1 ? '' : `,atempo=${c.speed}`}[t]` };
  // Until here in the clip, and in the source.
  const till = (movingMs(c) * SLOWMO.after) / 1000;
  const used = till * c.speed;
  const at = '((PTS-STARTPTS)*TB)';
  return {
    // Slowed pictures are mixed from their neighbours, or they would stutter.
    picture: `setpts='if(lt(${at},${used.toFixed(4)}),${at}/${c.speed},${till.toFixed(4)}+(${at}-${used.toFixed(4)})/${(c.speed * SLOWMO.rate).toFixed(3)})/TB',framerate=fps=${FPS}`,
    // The sound sinks with it, like a tape: that is the joke of it.
    sound:
      `[0:a]asetpts=PTS-STARTPTS,aresample=${RATE},asplit=2[q][s];[q]atrim=end=${used.toFixed(4)}${c.speed === 1 ? '' : `,atempo=${c.speed}`}[q1];` +
      `[s]atrim=start=${used.toFixed(4)}:end=${s3(spanMs)},asetpts=PTS-STARTPTS,asetrate=${Math.round(RATE * SLOWMO.rate)},aresample=${RATE}${c.speed === 1 ? '' : `,atempo=${c.speed}`}[s1];[q1][s1]concat=n=2:v=0:a=1[t]`,
  };
}

/** One clip of the timeline as a ready-made video at the frame's size, and its own sound beside it (null when it is silent). */
export async function cutClip(o: { source: ClipSource; clip: Cut; /** A little more than the clip, for the cut after it. */ tailMs?: number; language: VideoLanguage; W: number; H: number; out: string; sound: string }): Promise<string | null> {
  const { clip: c, W, H, source: src } = o;
  const span = sourceSpanMs(c);
  const dur = s3(c.durationMs + (o.tailMs ?? 0));
  const heard = src.hasSound && c.volume > 0;
  const { filter, spot } = frame(src, c, W, H);
  const time = timing(c, span);
  const pictures: string[] = [];
  const drawing = async (svg: string, name: string) => {
    const file = `${o.out}.${name}.png`;
    await writeFile(file, svgToPng(svg));
    return pictures.push(file);
  };
  // Only the drawing is converted, to the video's own colours: left to itself, FFmpeg takes the video to RGB and back, and it comes out in others.
  const over = (n: number, more = '') => `[${n}:v]scale=out_color_matrix=bt709:out_range=tv,format=yuva420p[d${n}];[${last}][d${n}]overlay=0:0:format=yuv420${more}`;
  // The last picture holds: for a freeze, and for a file that ends a frame early.
  const steps = [filter, `[f]${time.picture},tpad=stop_mode=clone:stop_duration=2,trim=duration=${dur},setpts=PTS-STARTPTS[p0]`];
  let last = 'p0';
  // The mark sits on the picture and moves with it; the replay sign is on the glass.
  if (c.mark !== 'none') {
    const n = await drawing(markSvg(c.mark, { w: W, h: H }, spot), 'mark');
    steps.push(`${over(n, `:enable='gte(t,${s3(markFromMs(c))})'`)}[p1]`);
    last = 'p1';
  }
  const camera = cameraFilter(c, spot);
  if (camera) {
    steps.push(`[${last}]${camera}[p2]`);
    last = 'p2';
  }
  if (c.replay) {
    const n = await drawing(replaySvg({ w: W, h: H }, o.language, labelFont(o.language)), 'replay');
    steps.push(`${over(n)}[p3]`);
    last = 'p3';
  }
  steps.push(`[${last}]format=yuv420p[v]`);
  if (heard) steps.push(time.sound, `[t]volume=${c.volume.toFixed(2)},apad,atrim=duration=${dur}[a]`);
  await runFfmpeg(
    [
      '-nostdin', '-ss', s3(c.fromMs), '-t', s3(span + 100), '-i', src.file, ...pictures.flatMap((p) => ['-i', p]),
      '-filter_complex', steps.join(';'),
      '-map', '[v]', '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-r', String(FPS), o.out,
      ...(heard ? ['-map', '[a]', '-ar', String(RATE), '-ac', '2', '-c:a', 'pcm_s16le', o.sound] : []),
    ],
    300_000,
  );
  return heard ? o.sound : null;
}

// A straight cut is a crossfade of one frame: that frame comes on top, or every cut would shorten the video.
const tailsOf = (clips: Pick<TimelineClip, 'transition'>[]) => clips.map((_, i) => (clips[i + 1]?.transition === 'cut' ? Math.round(1000 / FPS) : 0));
/** When each clip starts and ends in the finished video. */
export function clipTimes(clips: Pick<TimelineClip, 'durationMs' | 'transition'>[]) {
  const tail = tailsOf(clips);
  return layout(clips.map((c, i) => ({ durationMs: c.durationMs + tail[i]!, transition: i === 0 ? 'fade' : c.transition }))).entries;
}

/** One picture of a clip as the video frames it, without its caption, its effects or anything drawn on it. */
export async function stillOf(o: { source: ClipSource; clip: Cut; /** In the clip. */ atMs: number; W: number; H: number; out: string }): Promise<void> {
  const { filter } = frame(o.source, o.clip, o.W, o.H);
  const at = Math.min(o.clip.fromMs + sourceSpanMs(o.clip) - 80, sourceAtMs(o.clip, o.atMs));
  await runFfmpeg(['-nostdin', '-ss', s3(Math.max(0, at)), '-i', o.source.file, '-filter_complex', filter, '-map', '[f]', '-frames:v', '1', o.out], 30_000);
}

const mix = (count: number, name: string) => `${Array.from({ length: count }, (_, k) => `[${name}${k}]`).join('')}amix=inputs=${count}:normalize=0:dropout_transition=0`;
const toWav = (totalMs: number, out: string) => ['-map', '[a]', '-t', s3(totalMs), '-ar', String(RATE), '-ac', '2', '-c:a', 'pcm_s16le', out];

/** `ownLevelAt` in FFmpeg's words. */
function ownLevel(spoken: { fromMs: number; toMs: number }[]): string {
  const under = spoken.map((s) => `clip(min((t-${s3(s.fromMs)})/0.2+1,(${s3(s.toMs)}-t)/0.2+1),0,1)`).reduce((a, b) => `max(${a},${b})`);
  return `volume='1-${(1 - UNDER_VOICE).toFixed(2)}*${under}':eval=frame`;
}

/**
 * The clips' own sound on one track, each where its picture is, quieter while somebody
 * speaks over it. Neighbours cross over where their pictures do, and a straight cut gets a
 * blink of a fade so it doesn't click.
 */
export async function joinClipSound(scenes: Pick<RenderScene, 'durationMs' | 'transition'>[], sounds: (string | null)[], out: string, spoken: { fromMs: number; toMs: number }[] = []): Promise<string | null> {
  const { entries, totalMs } = layout(scenes);
  const heard = sounds.flatMap((file, i) => (file ? [{ file, i }] : []));
  if (!heard.length) return null;
  const parts = heard.map(({ i }, k) => {
    const [fadeIn, fadeOut] = [entries[i]!.transitionMs || 30, entries[i + 1]?.transitionMs ?? 250];
    const length = scenes[i]!.durationMs;
    return `[${k}:a]afade=t=in:d=${s3(fadeIn)},afade=t=out:st=${s3(Math.max(0, length - fadeOut))}:d=${s3(fadeOut)},adelay=${entries[i]!.startMs}:all=1[s${k}]`;
  });
  await runFfmpeg(['-nostdin', ...heard.flatMap(({ file }) => ['-i', file]), '-filter_complex', `${parts.join(';')};${mix(heard.length, 's')},apad,atrim=duration=${s3(totalMs)}${spoken.length ? `,${ownLevel(spoken)}` : ''},alimiter=limit=0.95:level=disabled[a]`, ...toWav(totalMs, out)], 300_000);
  return out;
}

/** A line somebody says over a clip, as it was recorded. */
export interface SaidLine {
  file: string;
  durationMs: number;
}

/** The lines on one track, each where its clip is: a little faster when it has to be, and faded out when even that is too long. */
async function joinLines(lines: (SaidLine | null)[], places: (LinePlace | null)[], totalMs: number, out: string): Promise<string | null> {
  const said = lines.flatMap((l, i) => (l && places[i] ? [{ ...l, at: places[i] }] : []));
  if (!said.length) return null;
  const parts = said.map(({ at }, k) => `[${k}:a]aresample=${RATE},aformat=channel_layouts=stereo${at.tempo > 1.001 ? `,atempo=${at.tempo.toFixed(3)}` : ''},atrim=duration=${s3(at.maxMs)}${at.over ? `,afade=t=out:st=${s3(at.maxMs - 150)}:d=0.15` : ''},adelay=${at.startMs}:all=1[l${k}]`);
  await runFfmpeg(['-nostdin', ...said.flatMap(({ file }) => ['-i', file]), '-filter_complex', `${parts.join(';')};${mix(said.length, 'l')},apad,atrim=duration=${s3(totalMs)}[a]`, ...toWav(totalMs, out)], 300_000);
  return out;
}

export interface MashupCut {
  scenes: RenderScene[];
  clipTrack: string | null;
  sayTrack: string | null;
  effectsTrack: string | null;
  /** What is said, and when: for its subtitles. */
  said: { text: string; by: TimelineClip['by']; startMs: number; endMs: number }[];
}

/**
 * Cuts every clip of a timeline out of its source and lays out its sounds and what is said:
 * the scenes are then ready for the same final encode every video goes through (captions,
 * music, transitions, watermark).
 */
export async function composeMashup(o: {
  clips: TimelineClip[];
  sources: Map<string, ClipSource>;
  /** Per clip: its line's voice, or null when nobody speaks. */
  lines: (SaidLine | null)[];
  language: VideoLanguage;
  W: number;
  H: number;
  dir: string;
  soundEffects: boolean;
  beforeCut?: (index: number) => Promise<void>;
}): Promise<MashupCut> {
  const tail = tailsOf(o.clips);
  const scenes: RenderScene[] = o.clips.map((c, i) => ({ kind: 'clip', imagePath: path.join(o.dir, `cut${i}.mp4`), voicePath: null, voiceDurationMs: null, durationMs: c.durationMs + tail[i]!, motion: 'still', transition: i === 0 ? 'fade' : c.transition, caption: c.caption, look: c.look }));
  const sounds: (string | null)[] = o.clips.map(() => null);
  const queue = o.clips.map((_, i) => i);
  // Two at a time: each uses a core or two of its own.
  await Promise.all(
    Array.from({ length: 2 }, async () => {
      for (let i = queue.shift(); i !== undefined; i = queue.shift()) {
        await o.beforeCut?.(i);
        const clip = o.clips[i]!;
        sounds[i] = await cutClip({ source: o.sources.get(clip.sourceId)!, clip, tailMs: tail[i], language: o.language, W: o.W, H: o.H, out: scenes[i]!.imagePath, sound: path.join(o.dir, `cut${i}.wav`) });
      }
    }),
  );
  const { entries, totalMs } = layout(scenes);
  const lines = o.lines.map((l, i) => (l && isSaid(o.clips[i]!.say) ? l : null));
  const places = linePlaces(entries, lines.map((l) => l?.durationMs ?? null));
  const said = places.flatMap((p, i) => (p ? [{ text: o.clips[i]!.say, by: o.clips[i]!.by, startMs: p.startMs, endMs: p.startMs + Math.round(lineTakesMs(p, lines[i]!.durationMs)) }] : []));
  const clipTrack = await joinClipSound(scenes, sounds, path.join(o.dir, 'clips.wav'), said.map((s) => ({ fromMs: s.startMs, toMs: s.endMs })));
  const sayTrack = await joinLines(lines, places, totalMs, path.join(o.dir, 'said.wav'));
  const cues = o.soundEffects ? clipCues(o.clips, entries.map((e) => e.startMs)) : [];
  let effectsTrack: string | null = null;
  if (cues.length) {
    effectsTrack = path.join(o.dir, 'effects.wav');
    await writeFile(effectsTrack, wavBytes(mixSoundTrack(cues, totalMs / 1000)));
  }
  return { scenes, clipTrack, sayTrack, effectsTrack, said };
}
