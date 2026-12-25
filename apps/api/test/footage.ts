import { execFileSync } from 'node:child_process';

/**
 * Real video files for the tests, drawn and recorded by FFmpeg: a "match" is a green pitch
 * with things running on it and a crowd that roars at known times, then cuts to a close-up
 * without grass. Any container the app takes, any shape.
 */
export interface FootageOptions {
  /** Seconds at which the crowd roars, each followed two seconds later by a close-up of 2.5 s. */
  roars: number[];
  seconds: number;
  size?: string;
  /** Colour of the close-ups, so tests can tell sources apart. */
  face?: string;
  rate?: number;
  sound?: boolean;
  /** Extra output options, by container. */
  codec?: string[];
}

const CODECS: Record<string, string[]> = {
  mp4: ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac'],
  mov: ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac'],
  webm: ['-pix_fmt', 'yuv420p', '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '1M', '-c:a', 'libopus'],
  avi: ['-c:v', 'mpeg4', '-q:v', '5', '-c:a', 'libmp3lame'],
};

export const ffmpeg = (args: string[]) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });

export function matchFootage(out: string, o: FootageOptions) {
  const size = o.size ?? '640x360';
  const [w, h] = size.split('x').map(Number) as [number, number];
  const close = o.roars.map((r) => `between(t,${r + 2},${r + 4.5})`).join('+') || '0';
  const loud = o.roars.map((r) => `0.75*between(t,${r},${r + 1.6})`).join('+') || '0';
  const rate = o.rate ?? 25;
  const box = Math.round(h / 8);
  const graph = [
    `color=c=0x2f8a3a:s=${size}:r=${rate}:d=${o.seconds}[grass]`,
    `color=c=white:s=${box}x${box}:r=${rate}:d=${o.seconds}[ball]`,
    `color=c=${o.face ?? '0xb07850'}:s=${size}:r=${rate}:d=${o.seconds},drawbox=x=iw/3:y=ih/4:w=iw/3:h=ih/2:color=0x402018:t=fill[face]`,
    `[grass][ball]overlay=x='(W-w)*(0.5+0.5*sin(t*2.1))':y='(H-h)*(0.5+0.4*sin(t*3.3))'[wide]`,
    `[wide][face]overlay=enable='${close}'[v]`,
    ...(o.sound === false ? [] : [`anoisesrc=color=pink:r=44100:d=${o.seconds}:seed=7:a=1,volume='0.04+${loud}':eval=frame[a]`]),
  ].join(';');
  const ext = out.split('.').pop()!;
  ffmpeg(['-filter_complex', graph, '-map', '[v]', ...(o.sound === false ? [] : ['-map', '[a]']), '-t', String(o.seconds), ...(o.codec ?? CODECS[ext]!), out]);
  return { width: w, height: h };
}

/** Somebody at a webcam: a face, silence, words (tones), a pause, more words. As browsers record it: WebM without a length. */
export function webcamFootage(out: string, o: { seconds: number; talks: [number, number][] }) {
  const loud = o.talks.map(([a, b]) => `0.5*between(t,${a},${b})`).join('+') || '0';
  const graph = `color=c=0x6a8fb0:s=480x640:r=24:d=${o.seconds},drawbox=x=140:y='180+12*sin(t*6)':w=200:h=260:color=0xb07850:t=fill[v];sine=f=220:r=48000:d=${o.seconds},volume='0.0005+${loud}':eval=frame[a]`;
  // Written to a pipe, so FFmpeg can't go back and fill in the length: just like MediaRecorder's files.
  execFileSync('sh', ['-c', 'exec ffmpeg -hide_banner -loglevel error -nostdin -y "$@" -f webm pipe:1 > "$OUT"', 'sh', '-filter_complex', graph, '-map', '[v]', '-map', '[a]', '-t', String(o.seconds), ...CODECS.webm!], { env: { ...process.env, OUT: out }, stdio: ['ignore', 'pipe', 'pipe'] });
}
