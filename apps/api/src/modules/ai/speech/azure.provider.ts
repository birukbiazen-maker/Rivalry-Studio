import { env } from '../../../config/env';
import { escapeXml, freeVoice, type VideoLanguage } from '@sceneai/shared';
import { Semaphore, withTimeout } from '../resilience';
import { ProviderError, type SpeechProvider, type SpeechRequest, type SpeechResult } from '../types';
import { EspeakSpeechProvider, wavDurationMs } from './espeak.provider';
import { lineSsml } from './ssml';

/** Neural voices, native in each language. There is none for Afaan Oromo: the built-in engine speaks that. */
const VOICE_MAP: Record<string, { name: string; lang: string; style?: string }> = {
  commentator_en: { name: 'en-GB-RyanNeural', lang: 'en-GB' },
  storyteller_en: { name: 'en-US-JennyNeural', lang: 'en-US' },
  hype_en: { name: 'en-US-GuyNeural', lang: 'en-US', style: 'excited' },
  commentator_am: { name: 'am-ET-AmehaNeural', lang: 'am-ET' },
  storyteller_am: { name: 'am-ET-MekdesNeural', lang: 'am-ET' },
  commentator_ar: { name: 'ar-EG-ShakirNeural', lang: 'ar-EG' },
  storyteller_ar: { name: 'ar-EG-SalmaNeural', lang: 'ar-EG' },
  commentator_fr: { name: 'fr-FR-HenriNeural', lang: 'fr-FR' },
  storyteller_fr: { name: 'fr-FR-DeniseNeural', lang: 'fr-FR' },
  commentator_es: { name: 'es-ES-AlvaroNeural', lang: 'es-ES' },
  storyteller_es: { name: 'es-ES-ElviraNeural', lang: 'es-ES' },
};

/** USD micros per character (Azure neural TTS list price ≈ $16 / 1M chars). */
const MICROS_PER_CHAR = 16;

/**
 * Azure AI Speech REST adapter (SSML → 24 kHz PCM WAV).
 * Status: implemented; requires AZURE_SPEECH_KEY/REGION — not exercised in CI.
 */
export class AzureSpeechProvider implements SpeechProvider {
  readonly info = { name: 'azure-speech', model: 'neural', isDevelopment: false };
  private readonly gate = new Semaphore(6);
  private readonly offline = new EspeakSpeechProvider();

  natural = (language: VideoLanguage) => freeVoice(language, 'male') in VOICE_MAP;

  synthesize(req: SpeechRequest): Promise<SpeechResult> {
    const v = VOICE_MAP[req.voiceId] ?? VOICE_MAP[freeVoice(req.language, 'male')];
    if (!v) return this.offline.synthesize(req);
    const inner = req.delivery ? lineSsml(req.text, req.delivery) : escapeXml(req.text);
    const body = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="${v.lang}"><voice name="${v.name}">${v.style ? `<mstts:express-as style="${v.style}">${inner}</mstts:express-as>` : inner}</voice></speak>`;
    return this.gate.run(() =>
      withTimeout(45_000, async (signal) => {
        const res = await fetch(`https://${env.AZURE_SPEECH_REGION}.tts.speech.microsoft.com/cognitiveservices/v1`, {
          method: 'POST',
          signal,
          headers: {
            'Ocp-Apim-Subscription-Key': env.AZURE_SPEECH_KEY!,
            'Content-Type': 'application/ssml+xml',
            'X-Microsoft-OutputFormat': 'riff-24khz-16bit-mono-pcm',
            'User-Agent': 'sceneai-api',
          },
          body,
        });
        if (res.status === 429 || res.status >= 500) throw new ProviderError(`azure ${res.status}`, 'azure-speech', true);
        if (!res.ok) throw new ProviderError(`azure ${res.status}`, 'azure-speech', false, 'Voice generation failed for this text.');
        const audio = Buffer.from(await res.arrayBuffer());
        return { audio, mime: 'audio/wav' as const, durationMs: wavDurationMs(audio), info: this.info, usage: { inputTokens: 0, outputTokens: req.text.length, costMicrosUsd: req.text.length * MICROS_PER_CHAR } };
      }, req.signal),
    );
  }
}
