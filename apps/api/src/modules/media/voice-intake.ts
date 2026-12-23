import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AppError } from '../../common/errors';
import { env } from '../../config/env';
import { wavDurationMs } from '../ai/speech/espeak.provider';

/** The longest a recording can be: the longest a scene can be. */
export const MAX_VOICE_MS = 20_000;
/** Shorter than this after trimming the silence, there is nothing to hear. */
const MIN_VOICE_MS = 400;
/** How long a recording may be after trimming, and what to say when it isn't. */
export interface VoiceLimits {
  min: number;
  max: number;
  short: string;
  long: string;
}
/** A line for one scene. */
const SCENE_LINE: VoiceLimits = { min: MIN_VOICE_MS, max: MAX_VOICE_MS, short: "We couldn't hear anything in that recording. Check your microphone and try again.", long: 'Keep it under 20 seconds: that is the longest a scene can be.' };
/** The loudness of the app's generated voices, so a recording sits the same in the mix. */
const TARGET_LUFS = -20;

/**
 * The containers a recording may come in (as ffprobe names them), and the demuxer that
 * reads each. A browser records WebM (Chrome, Firefox) or MP4 (Safari); phones save
 * M4A or MP3. Nothing else is read: no playlists (HLS), concat lists or image formats,
 * which could make FFmpeg open other files.
 */
const DEMUXERS: Record<string, string> = {
  'matroska,webm': 'matroska',
  'mov,mp4,m4a,3gp,3g2,mj2': 'mov',
  mp3: 'mp3',
  ogg: 'ogg',
  wav: 'wav',
};

function run(bin: string, args: string[], timeoutMs: number): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (d: Buffer) => (stdout = (stdout + d.toString()).slice(-20000)));
    proc.stderr.on('data', (d: Buffer) => (stderr = (stderr + d.toString()).slice(-4000)));
    const timer = setTimeout(() => proc.kill('SIGKILL'), timeoutMs);
    proc.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

/**
 * Turns a fan's recording into a clean voice-over: decoded only from a known audio
 * container (local file only, no network), first audio stream only, mono 44.1 kHz,
 * silence trimmed from both ends (a little kept so words aren't clipped), levelled to
 * the generated voices' loudness. Returns a 16-bit WAV and its length.
 */
export async function cleanVoice(input: Buffer, limits: VoiceLimits = SCENE_LINE): Promise<{ wav: Buffer; durationMs: number }> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'voice-'));
  try {
    const src = path.join(dir, 'in');
    const out = path.join(dir, 'out.wav');
    await writeFile(src, input);
    const probe = await run(env.FFPROBE_PATH, ['-v', 'error', '-protocol_whitelist', 'file', '-show_entries', 'format=format_name:stream=codec_type', '-of', 'json', src], 15_000);
    let info: { format?: { format_name?: string }; streams?: { codec_type?: string }[] } = {};
    try {
      info = JSON.parse(probe.stdout);
    } catch {
      /* unreadable: refused below */
    }
    const demuxer = DEMUXERS[info.format?.format_name ?? ''];
    if (probe.code !== 0 || !demuxer) throw new AppError(400, 'voice_unreadable', 'That file is not a recording we can use. Upload MP3, M4A, WAV, OGG or WebM audio.');
    if (!info.streams?.some((s) => s.codec_type === 'audio')) throw new AppError(400, 'voice_no_sound', 'That file has no sound in it.');
    // Peak detection: FFmpeg 6's default RMS detector trims MP3s (encoder padding first) to nothing.
    const trim = (keep: number) => `silenceremove=start_periods=1:start_threshold=-45dB:start_silence=${keep}:detection=peak`;
    // Trimmed first, levelled second, in two runs. In one filter chain FFmpeg 6 never finishes when a
    // recording of 3 s or more has no silence at its ends (speech straight away, or a noisy room).
    const trimmed = path.join(dir, 'trimmed.wav');
    const cut = ((limits.max + 1000) / 1000).toFixed(1);
    const ffmpeg = (args: string[]) => run(env.FFMPEG_PATH, ['-nostdin', '-v', 'error', '-y', '-protocol_whitelist', 'file', ...args], 30_000);
    const cutOut = await ffmpeg(['-f', demuxer, '-i', src, '-vn', '-map', '0:a:0', '-ac', '1', '-af', `${trim(0.1)},areverse,${trim(0.2)},areverse`, '-t', cut, '-c:a', 'pcm_s16le', '-f', 'wav', trimmed]);
    if (cutOut.code !== 0) throw new AppError(400, 'voice_unreadable', 'We could not read that recording. Try recording it again.');
    if (wavDurationMs(await readFile(trimmed)) < MIN_VOICE_MS) throw new AppError(400, 'voice_no_sound', "We couldn't hear anything in that recording. Check your microphone and try again.");
    const res = await ffmpeg(['-f', 'wav', '-i', trimmed, '-af', `loudnorm=I=${TARGET_LUFS}:TP=-2:LRA=11`, '-ar', '44100', '-c:a', 'pcm_s16le', '-f', 'wav', out]);
    if (res.code !== 0) throw new AppError(400, 'voice_unreadable', 'We could not read that recording. Try recording it again.');
    const wav = await readFile(out);
    const durationMs = wav.length > 44 ? wavDurationMs(wav) : 0;
    if (durationMs < MIN_VOICE_MS) throw new AppError(400, 'voice_no_sound', "We couldn't hear anything in that recording. Check your microphone and try again.");
    if (durationMs < limits.min) throw new AppError(400, 'voice_too_short', limits.short);
    if (durationMs > limits.max) throw new AppError(400, 'voice_too_long', limits.long);
    return { wav, durationMs };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
