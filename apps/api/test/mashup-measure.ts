import { execFileSync } from 'node:child_process';
import { computeTimeline } from '@sceneai/shared';

/** Looks at and listens to a rendered file, to check it against the timeline it was made from. */

export function streams(file: string) {
  const info = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]).toString()) as { streams: { codec_type: string; width?: number; height?: number; r_frame_rate?: string; color_space?: string }[]; format: { duration: string } };
  const v = info.streams.find((s) => s.codec_type === 'video')!;
  const [n, d] = v.r_frame_rate!.split('/').map(Number);
  return { width: v.width!, height: v.height!, fps: n! / d!, matrix: v.color_space, hasSound: info.streams.some((s) => s.codec_type === 'audio'), seconds: Number(info.format.duration) };
}

/** Where each clip starts in the finished video, in seconds. */
export function layoutStarts(clips: { durationMs: number; transition: string }[]) {
  const { entries, totalMs } = computeTimeline(clips as never);
  return { starts: entries.map((e) => e.startMs / 1000), total: totalMs / 1000 };
}

/** The colour of the middle top of the picture (clear of captions), named. */
export function colourAt(file: string, seconds: number): string {
  const px = execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-ss', seconds.toFixed(3), '-i', file, '-frames:v', '1', '-vf', 'crop=iw/12:ih/8:iw*0.42:ih*0.06,scale=1:1:flags=area,format=rgb24', '-f', 'rawvideo', 'pipe:1']);
  const [r, g, b] = [px[0]!, px[1]!, px[2]!];
  if (r > 150 && g < 80 && b < 80) return 'red';
  if (b > 130 && r < 90 && g < 90) return 'blue';
  if (r > 155 && r < 195 && g > 100 && g < 140 && b > 60 && b < 100) return 'skin';
  if (g > r * 1.5 && g > b * 1.3) return 'green';
  return `rgb(${r},${g},${b})`;
}

/** How loud a stretch is on average, in dB. */
export function loudnessAt(file: string, from: number, seconds: number): number {
  const pcm = execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-ss', from.toFixed(3), '-t', String(seconds), '-i', file, '-vn', '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1'], { maxBuffer: 50_000_000 });
  let sum = 0;
  for (let i = 0; i + 1 < pcm.length; i += 2) sum += (pcm.readInt16LE(i) / 32768) ** 2;
  return 10 * Math.log10(sum / (pcm.length / 2) + 1e-10);
}
