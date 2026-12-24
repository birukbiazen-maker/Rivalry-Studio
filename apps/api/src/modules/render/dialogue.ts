import { spawn } from 'node:child_process';
import { LINE_GAP, loudnessOf, SPEECH_RATE, type VoiceSpeech, wavBytes } from '@sceneai/shared';
import { env } from '../../config/env';
import { ProviderError } from '../ai/types';

/** The sample rate conversations are joined at (and the recordings' own). */
export const RATE = 44100;
/** Below this a sample is silence, for trimming a line's ends (about −46 dB). */
const SILENT = 0.005;
/** A little kept before and after each line, so no word is clipped. */
const KEEP = Math.round(RATE * 0.04);
/** Each line is brought to this level (RMS of its speech), so two voices sound equally loud. */
const LEVEL = 0.1;

/** Any voice-over file (WAV, MP3) as mono samples, −1 to 1. */
export function voiceSamples(audio: Buffer): Promise<Float32Array> {
  return new Promise((resolve, reject) => {
    const proc = spawn(env.FFMPEG_PATH, ['-v', 'error', '-protocol_whitelist', 'pipe', '-i', 'pipe:0', '-vn', '-ac', '1', '-ar', String(RATE), '-f', 's16le', 'pipe:1'], { stdio: ['pipe', 'pipe', 'pipe'] });
    const chunks: Buffer[] = [];
    let stderr = '';
    const timer = setTimeout(() => proc.kill('SIGKILL'), 30_000);
    proc.stdout.on('data', (c: Buffer) => chunks.push(c));
    proc.stderr.on('data', (c: Buffer) => (stderr = (stderr + c.toString()).slice(-1000)));
    proc.stdin.on('error', () => undefined); // it stopped reading: its exit code says why
    proc.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new ProviderError(`voice decode exit ${code}: ${stderr}`, 'ffmpeg', true));
      const pcm = Buffer.concat(chunks);
      const out = new Float32Array(Math.floor(pcm.length / 2));
      for (let i = 0; i < out.length; i++) out[i] = pcm.readInt16LE(i * 2) / 32768;
      resolve(out);
    });
    proc.stdin.end(audio);
  });
}

/** One line, its silent ends cut and its level set (empty when it is all silence). */
export function tidy(samples: Float32Array): Float32Array {
  let from = 0;
  let to = samples.length;
  while (from < to && Math.abs(samples[from]!) < SILENT) from++;
  while (to > from && Math.abs(samples[to - 1]!) < SILENT) to--;
  if (from >= to) return new Float32Array(0); // nothing was said
  const cut = samples.slice(Math.max(0, from - KEEP), Math.min(samples.length, to + KEEP));
  let sum = 0;
  let n = 0;
  let peak = 0;
  for (const v of cut) {
    const a = Math.abs(v);
    if (a >= SILENT) {
      sum += v * v;
      n++;
    }
    if (a > peak) peak = a;
  }
  const gain = Math.min(LEVEL / Math.sqrt(sum / n), 0.95 / peak);
  return cut.map((v) => v * gain);
}

/** The rival's pitch when both speak in the same voice: a little deeper (and slower), so two people are heard. */
const OTHER_PITCH = 0.9;
function deeper(samples: Float32Array): Float32Array {
  const out = new Float32Array(Math.floor(samples.length / OTHER_PITCH));
  for (let i = 0; i < out.length; i++) {
    const at = i * OTHER_PITCH;
    const k = Math.floor(at);
    const a = samples[k] ?? 0;
    out[i] = a + ((samples[k + 1] ?? a) - a) * (at - k);
  }
  return out;
}

/**
 * Joins the lines of a conversation, each already spoken in its own voice, into one
 * voice-over: a short pause between them, equally loud, with how loud it is over time and
 * when each line is said, so the characters' mouths follow it. `other` marks the lines of
 * someone who has the same voice as the first speaker: they are said a little deeper.
 */
export async function joinLines(lines: Buffer[], other: boolean[] = []): Promise<{ wav: Buffer; durationMs: number; speech: VoiceSpeech }> {
  const voices = await Promise.all(lines.map(async (l, i) => tidy(other[i] ? deeper(await voiceSamples(l)) : await voiceSamples(l))));
  if (voices.some((v) => !v.length)) throw new ProviderError('a line came back silent', 'worker', true, "We couldn't make this scene's voices. Please try again.");
  const gap = Math.round(LINE_GAP * RATE);
  const out = new Float32Array(voices.reduce((a, v) => a + v.length, 0) + gap * (voices.length - 1));
  const spans: VoiceSpeech['spans'] = [];
  let at = 0;
  for (const v of voices) {
    out.set(v, at);
    spans.push({ fromMs: Math.round((at / RATE) * 1000), toMs: Math.round(((at + v.length) / RATE) * 1000) });
    at += v.length + gap;
  }
  return { wav: Buffer.from(wavBytes(out, RATE)), durationMs: Math.round((out.length / RATE) * 1000), speech: { rate: SPEECH_RATE, loudness: loudnessOf(out, RATE), spans } };
}

/** How a finished voice-over sounds over time (a fan's own recording): its pauses tell where each line starts. */
export async function speechOf(audio: Buffer): Promise<VoiceSpeech> {
  return { rate: SPEECH_RATE, loudness: loudnessOf(await voiceSamples(audio), RATE), spans: [] };
}
