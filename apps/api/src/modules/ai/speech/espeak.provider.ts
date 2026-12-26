import { spawn } from 'node:child_process';
import { ProviderError, type SpeechProvider, type SpeechRequest, type SpeechResult } from '../types';
import { lineSsml } from './ssml';

const VOICE_MAP: Record<string, { voice: string; pitch: number; speed: number }> = {
  commentator_en: { voice: 'en-gb+m3', pitch: 45, speed: 165 },
  storyteller_en: { voice: 'en-us+f3', pitch: 55, speed: 155 },
  hype_en: { voice: 'en-us+m7', pitch: 60, speed: 180 },
  commentator_am: { voice: 'am+m3', pitch: 45, speed: 150 },
  storyteller_am: { voice: 'am+f3', pitch: 60, speed: 145 },
};

/** Reads the duration of a PCM WAV from its header. */
export function wavDurationMs(buf: Buffer): number {
  const byteRate = buf.readUInt32LE(28);
  let offset = 12;
  while (offset < buf.length - 8) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    if (id === 'data') return Math.round(((Math.min(size, buf.length - offset - 8)) / byteRate) * 1000);
    offset += 8 + size;
  }
  return 0;
}

/**
 * DEVELOPMENT speech provider using the offline espeak-ng engine, which
 * supports both English and Amharic. Robotic but real audio; swap for Azure in
 * production for natural voices.
 */
export class EspeakSpeechProvider implements SpeechProvider {
  readonly info = { name: 'espeak-ng', model: 'espeak-ng-1.51', isDevelopment: true };

  synthesize(req: SpeechRequest): Promise<SpeechResult> {
    const v = VOICE_MAP[req.voiceId] ?? VOICE_MAP[req.language === 'am' ? 'commentator_am' : 'commentator_en']!;
    return new Promise((resolve, reject) => {
      const proc = spawn('espeak-ng', [...(req.delivery ? ['-m'] : []), '-v', v.voice, '-p', String(v.pitch), '-s', String(v.speed), '--stdout'], { signal: req.signal });
      const chunks: Buffer[] = [];
      let stderr = '';
      proc.stdout.on('data', (c: Buffer) => chunks.push(c));
      proc.stderr.on('data', (c: Buffer) => (stderr += c.toString()));
      proc.on('error', (err) => reject(new ProviderError(`espeak failed: ${err.message}`, 'espeak-ng', false, 'Voice generation is unavailable on this server.')));
      proc.on('close', (code) => {
        if (code !== 0) return reject(new ProviderError(`espeak exit ${code}: ${stderr}`, 'espeak-ng', false));
        const audio = Buffer.concat(chunks);
        resolve({ audio, mime: 'audio/wav', durationMs: wavDurationMs(audio), info: this.info, usage: { inputTokens: 0, outputTokens: 0, costMicrosUsd: 0 } });
      });
      proc.stdin.end(req.delivery ? lineSsml(req.text, req.delivery) : req.text);
    });
  }
}
