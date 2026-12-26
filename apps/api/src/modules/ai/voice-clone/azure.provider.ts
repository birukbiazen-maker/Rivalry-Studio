import { type Delivery, escapeXml, type VideoLanguage } from '@sceneai/shared';
import { logger } from '../../../common/logger';
import { env } from '../../../config/env';
import { Semaphore, withTimeout } from '../resilience';
import { wavDurationMs } from '../speech/espeak.provider';
import { lineSsml } from '../speech/ssml';
import { ProviderError, type SpeechResult, type VoiceCloneProvider, type VoiceCloneRequest } from '../types';

const NAME = 'azure-personal-voice';
const API_VERSION = '2026-01-01';
/** One project holds every creator's voice. */
const PROJECT = 'sceneai-voices';
/** Afaan Oromo is not among the languages it speaks (`MY_VOICE_LANGUAGES`). */
const LOCALE: Partial<Record<VideoLanguage, string>> & { en: string; am: string } = { en: 'en-US', am: 'am-ET', ar: 'ar-EG', fr: 'fr-FR', es: 'es-ES' };
/** Shown to creators (translated in the web app). */
const NOT_SET_UP = 'Saved voices are not set up correctly yet. Please try again later.';
const CONSENT_REFUSED = 'The voice service could not match your consent sentence. Read it exactly as written, or record in English.';
const SAMPLE_REFUSED = 'The voice service could not use your recording. Record again somewhere quiet, in your natural voice.';
const BUSY = 'The voice service is busy. Please try again in a few minutes.';

interface Resource {
  status?: string;
  speakerProfileId?: string;
}

export interface AzureVoiceCloneOptions {
  key: string;
  region: string;
  model: string;
  /** USD per million characters, for cost accounting. */
  pricePerMChar: number;
  pollMs?: number;
  maxWaitMs?: number;
}

/**
 * Azure personal voice. Creating one takes a project, the speaker's recorded consent (which
 * the service checks: the words, and that it is the same person as the sample) and the
 * sample; the voice then speaks any supported language, Amharic included. Requests follow
 * Microsoft's own sample client (custom voice REST API 2026-01-01).
 * Needs a paid Speech resource that Microsoft has approved for personal voice.
 * Status: tested against a stub; not exercised against the live service here.
 */
export class AzureVoiceCloneProvider implements VoiceCloneProvider {
  readonly info: VoiceCloneProvider['info'];
  readonly available = true;
  private readonly gate = new Semaphore(4);

  constructor(private readonly opts: AzureVoiceCloneOptions) {
    this.info = { name: NAME, model: opts.model, isDevelopment: false };
  }

  private url(path: string) {
    return `https://${this.opts.region}.api.cognitive.microsoft.com/customvoice/${path}?api-version=${API_VERSION}`;
  }

  private async call(method: string, path: string, body?: FormData | object): Promise<Response> {
    const form = body instanceof FormData;
    const res = await fetch(this.url(path), {
      method,
      headers: { 'Ocp-Apim-Subscription-Key': this.opts.key, ...(body && !form ? { 'Content-Type': 'application/json' } : {}) },
      body: form ? body : body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(60_000),
    }).catch((e: Error) => {
      throw new ProviderError(`azure voice ${method}: ${e.message}`, NAME, true, BUSY);
    });
    return res;
  }

  private async failure(res: Response, step: string, refused: string): Promise<ProviderError> {
    const body = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
    const detail = `azure voice ${step} ${res.status}: ${body.error?.code ?? ''} ${body.error?.message?.slice(0, 300) ?? ''}`.trim();
    if (res.status === 429 || res.status >= 500) return new ProviderError(detail, NAME, true, BUSY);
    if (res.status === 401 || res.status === 403 || res.status === 404) {
      return new ProviderError(`${detail} — check AZURE_SPEECH_KEY and AZURE_SPEECH_REGION, that the resource is paid (S0) in a personal voice region, and that Microsoft approved it (aka.ms/customneural)`, NAME, false, NOT_SET_UP);
    }
    return new ProviderError(detail, NAME, false, refused);
  }

  /** Polls a consent or voice until the service has finished checking it. */
  private async settled(path: string, first: Resource, refused: string): Promise<Resource> {
    const deadline = Date.now() + (this.opts.maxWaitMs ?? 120_000);
    let current = first;
    for (;;) {
      if (current.status === 'Succeeded') return current;
      if (current.status === 'Failed') throw new ProviderError(`azure voice ${path.split('/')[0]} check failed`, NAME, false, refused);
      if (Date.now() > deadline) throw new ProviderError(`azure voice ${path.split('/')[0]} still ${current.status ?? 'unknown'}`, NAME, true, BUSY);
      await new Promise((r) => setTimeout(r, this.opts.pollMs ?? 1500));
      const res = await this.call('GET', path);
      if (!res.ok) throw await this.failure(res, 'status', refused);
      current = (await res.json()) as Resource;
    }
  }

  async create(req: VoiceCloneRequest): Promise<{ externalId: string }> {
    const wav = (b: Buffer) => new Blob([new Uint8Array(b)], { type: 'audio/wav' });
    try {
      const project = await this.call('PUT', `projects/${PROJECT}`, { kind: 'PersonalVoice', description: 'Creators’ saved voices' });
      if (!project.ok) throw await this.failure(project, 'project', NOT_SET_UP);

      const consent = new FormData();
      consent.set('projectId', PROJECT);
      consent.set('voiceTalentName', req.speakerName);
      consent.set('companyName', req.companyName);
      consent.set('locale', LOCALE[req.language]);
      consent.set('audioData', wav(req.consent), 'consent.wav');
      const agreed = await this.call('POST', `consents/${req.id}`, consent);
      if (!agreed.ok) throw await this.failure(agreed, 'consent', CONSENT_REFUSED);
      await this.settled(`consents/${req.id}`, (await agreed.json()) as Resource, CONSENT_REFUSED);

      const voice = new FormData();
      voice.set('projectId', PROJECT);
      voice.set('consentId', req.id);
      voice.set('audioData', wav(req.sample), 'sample.wav');
      const made = await this.call('POST', `personalvoices/${req.id}`, voice);
      if (!made.ok) throw await this.failure(made, 'voice', SAMPLE_REFUSED);
      const done = await this.settled(`personalvoices/${req.id}`, (await made.json()) as Resource, SAMPLE_REFUSED);
      if (!done.speakerProfileId) throw new ProviderError('azure voice: no speaker profile id', NAME, false, SAMPLE_REFUSED);
      return { externalId: done.speakerProfileId };
    } catch (err) {
      // Leave nothing half-made there: a retry starts clean, and a refused recording is not kept.
      await this.remove(req.id).catch((e: Error) => logger.warn({ err: e, voice: req.id }, 'could not clean up a half-made voice'));
      throw err;
    }
  }

  async remove(id: string): Promise<void> {
    for (const path of [`personalvoices/${id}`, `consents/${id}`]) {
      const res = await this.call('DELETE', path);
      if (!res.ok && res.status !== 404) throw await this.failure(res, 'delete', BUSY);
    }
  }

  synthesize(req: { externalId: string; text: string; language: VideoLanguage; delivery?: Delivery; signal?: AbortSignal }): Promise<SpeechResult> {
    const lang = LOCALE[req.language];
    if (!lang) return Promise.reject(new ProviderError(`${NAME} has no ${req.language}`, NAME, false, 'Your saved voice can’t speak this language. Pick another voice.'));
    const body = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="http://www.w3.org/2001/mstts" xml:lang="${lang}"><voice name="${this.opts.model}"><mstts:ttsembedding speakerProfileId="${escapeXml(req.externalId)}"/><mstts:express-as style="Prompt"><lang xml:lang="${lang}">${req.delivery ? lineSsml(req.text, req.delivery, false) : escapeXml(req.text)}</lang></mstts:express-as></voice></speak>`;
    return this.gate.run(() =>
      withTimeout(
        60_000,
        async (signal) => {
          const res = await fetch(`https://${this.opts.region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
            method: 'POST',
            signal,
            headers: { 'Ocp-Apim-Subscription-Key': this.opts.key, 'Content-Type': 'application/ssml+xml', 'X-Microsoft-OutputFormat': 'riff-24khz-16bit-mono-pcm', 'User-Agent': 'sceneai-api' },
            body,
          });
          if (res.status === 429 || res.status >= 500) throw new ProviderError(`azure voice speak ${res.status}`, NAME, true, BUSY);
          if (!res.ok) throw new ProviderError(`azure voice speak ${res.status}`, NAME, false, 'Voice generation failed for this text.');
          const audio = Buffer.from(await res.arrayBuffer());
          return { audio, mime: 'audio/wav' as const, durationMs: wavDurationMs(audio), info: this.info, usage: { inputTokens: 0, outputTokens: req.text.length, costMicrosUsd: Math.round(req.text.length * this.opts.pricePerMChar) } };
        },
        req.signal,
      ),
    );
  }
}

export function azureVoiceCloneFromEnv() {
  return new AzureVoiceCloneProvider({
    key: env.AZURE_SPEECH_KEY!,
    region: env.AZURE_SPEECH_REGION!,
    model: env.AI_VOICE_MODEL,
    // Only for our own spend tracking: set AI_VOICE_PRICE_PER_MCHAR to your price.
    pricePerMChar: env.AI_VOICE_PRICE_PER_MCHAR ?? 0,
  });
}
