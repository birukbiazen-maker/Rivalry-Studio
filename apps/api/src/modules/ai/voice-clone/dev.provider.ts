import { spawn } from 'node:child_process';
import type { Delivery, VideoLanguage } from '@sceneai/shared';
import { wavDurationMs } from '../speech/espeak.provider';
import { lineSsml } from '../speech/ssml';
import { ProviderError, type SpeechResult, type VoiceCloneProvider, type VoiceCloneRequest } from '../types';

/**
 * DEVELOPMENT ONLY stand-in for a voice cloning service: every saved voice speaks in the
 * same high robot voice (espeak-ng), nothing like its owner, and nothing leaves this
 * computer. It lets the whole flow be built and tried without a key. Refused in production.
 */
export class DevVoiceCloneProvider implements VoiceCloneProvider {
  readonly info = { name: 'dev-voice-stand-in', model: 'espeak-ng', isDevelopment: true };
  readonly available = true;

  async create(req: VoiceCloneRequest) {
    if (!wavDurationMs(req.consent) || !wavDurationMs(req.sample)) throw new ProviderError('empty recording', this.info.name, false);
    return { externalId: `dev-${req.id}` };
  }

  async remove() {}

  synthesize(req: { externalId: string; text: string; language: VideoLanguage; delivery?: Delivery; signal?: AbortSignal }): Promise<SpeechResult> {
    return new Promise((resolve, reject) => {
      const proc = spawn('espeak-ng', [...(req.delivery ? ['-m'] : []), '-v', `${{ en: 'en-us', am: 'am', om: 'om', ar: 'ar', fr: 'fr-fr', es: 'es' }[req.language]}+f5`, '-p', '90', '-s', '165', '--stdout'], { signal: req.signal });
      const chunks: Buffer[] = [];
      proc.stdout.on('data', (c: Buffer) => chunks.push(c));
      proc.stderr.resume();
      proc.on('error', (err) => reject(new ProviderError(`espeak failed: ${err.message}`, this.info.name, false, 'Voice generation is unavailable on this server.')));
      proc.on('close', (code) => {
        if (code !== 0) return reject(new ProviderError(`espeak exit ${code}`, this.info.name, false));
        const audio = Buffer.concat(chunks);
        resolve({ audio, mime: 'audio/wav', durationMs: wavDurationMs(audio), info: this.info, usage: { inputTokens: 0, outputTokens: 0, costMicrosUsd: 0 } });
      });
      proc.stdin.end(req.delivery ? lineSsml(req.text, req.delivery) : req.text);
    });
  }
}
