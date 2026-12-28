import { Global, Module } from '@nestjs/common';
import { env } from '../../config/env';
import { DevIllustratorProvider } from './image/dev.provider';
import { openAIImageFromEnv } from './image/openai.provider';
import { AzureSpeechProvider } from './speech/azure.provider';
import { EspeakSpeechProvider } from './speech/espeak.provider';
import { DevVideoProvider } from './video/dev.provider';
import { openAIVideoFromEnv } from './video/openai.provider';
import { AnthropicTextProvider } from './text/anthropic.provider';
import { DevTextProvider } from './text/dev.provider';
import { OpenAICompatibleTextProvider } from './text/openai-compatible.provider';
import { transcribeFromEnv } from './transcribe/openai.provider';
import { IMAGE_PROVIDER, SPEECH_PROVIDER, TEXT_PROVIDER, TRANSCRIBE_PROVIDER, type TranscribeProvider, VIDEO_CLIP_PROVIDER, type VideoClipProvider, VOICE_CLONE_PROVIDER, type VoiceCloneProvider } from './types';
import { azureVoiceCloneFromEnv } from './voice-clone/azure.provider';
import { DevVoiceCloneProvider } from './voice-clone/dev.provider';

/** AI_VIDEO_PROVIDER=none: no AI video clips (the editor hides the button, the API refuses). */
export const unavailableVideoClips: VideoClipProvider = {
  info: { name: 'none', model: 'none', isDevelopment: false },
  available: false,
  generate: () => Promise.reject(new Error('No video clip provider is configured')),
};
export const videoClipProviderFactory = (): VideoClipProvider =>
  env.AI_VIDEO_PROVIDER === 'openai' ? openAIVideoFromEnv() : env.AI_VIDEO_PROVIDER === 'dev' ? new DevVideoProvider() : unavailableVideoClips;

/** AI_VOICE_PROVIDER=none: no saved voices (Settings hides "My voice", the API refuses). */
export const unavailableVoiceClone: VoiceCloneProvider = {
  info: { name: 'none', model: 'none', isDevelopment: false },
  available: false,
  create: () => Promise.reject(new Error('No voice cloning provider is configured')),
  remove: () => Promise.reject(new Error('No voice cloning provider is configured')),
  synthesize: () => Promise.reject(new Error('No voice cloning provider is configured')),
};
export const voiceCloneProviderFactory = (): VoiceCloneProvider =>
  env.AI_VOICE_PROVIDER === 'azure' ? azureVoiceCloneFromEnv() : env.AI_VOICE_PROVIDER === 'dev' ? new DevVoiceCloneProvider() : unavailableVoiceClone;

/** AI_TRANSCRIBE_PROVIDER=none: what is said in a mashup's videos isn't written down. */
export const unavailableTranscriber: TranscribeProvider = {
  info: { name: 'none', model: 'none', isDevelopment: false },
  available: false,
  transcribe: () => Promise.reject(new Error('No transcription provider is configured')),
};
export const transcribeProviderFactory = (): TranscribeProvider => (env.AI_TRANSCRIBE_PROVIDER === 'none' ? unavailableTranscriber : transcribeFromEnv());

/** Another service or model than the settings name, for comparing them (the script check). */
export interface TextChoice {
  provider?: typeof env.AI_TEXT_PROVIDER;
  model?: string;
  /** USD per million tokens, when it is not known here. */
  price?: { input: number; output: number };
}

export function textProviderFor(choice: TextChoice = {}) {
  const provider = choice.provider ?? env.AI_TEXT_PROVIDER;
  // The settings' model and prices belong to the settings' service.
  const mine = provider === env.AI_TEXT_PROVIDER;
  const model = choice.model ?? (mine ? env.AI_TEXT_MODEL : undefined);
  // Anthropic's and OpenAI's models see pictures; whether another server's does, its owner says (AI_VISION=on).
  const sees = env.AI_VISION === 'on' || (env.AI_VISION === 'auto' && provider !== 'openai-compatible');
  const missing = (key: string) => new Error(`${key} is not set, which ${provider} needs.`);
  switch (provider) {
    case 'anthropic':
      if (!env.ANTHROPIC_API_KEY) throw missing('ANTHROPIC_API_KEY');
      return new AnthropicTextProvider({ model, price: choice.price, sees });
    case 'openai':
    case 'openai-compatible': {
      if (!model) throw new Error(`Which model? ${provider} needs its name.`);
      if (provider === 'openai' && !env.AI_TEXT_API_KEY && !env.OPENAI_API_KEY) throw missing('OPENAI_API_KEY');
      if (provider === 'openai-compatible' && !env.AI_TEXT_BASE_URL) throw missing('AI_TEXT_BASE_URL');
      const known = mine && model === env.AI_TEXT_MODEL ? { input: env.AI_TEXT_PRICE_INPUT_PER_MTOK ?? 0, output: env.AI_TEXT_PRICE_OUTPUT_PER_MTOK ?? 0 } : { input: 0, output: 0 };
      return new OpenAICompatibleTextProvider({
        kind: provider,
        // An address in the settings is the settings' service's.
        baseUrl: (provider === 'openai-compatible' || mine ? env.AI_TEXT_BASE_URL : undefined) ?? 'https://api.openai.com/v1',
        apiKey: provider === 'openai' ? ((mine ? env.AI_TEXT_API_KEY : undefined) ?? env.OPENAI_API_KEY) : env.AI_TEXT_API_KEY,
        model,
        jsonMode: env.AI_TEXT_JSON_MODE,
        price: choice.price ?? known,
        sees,
      });
    }
    default:
      return new DevTextProvider();
  }
}

/** The text service the settings name. */
export const textProviderFactory = () => textProviderFor();
export const imageProviderFactory = () => (env.AI_IMAGE_PROVIDER === 'dev' ? new DevIllustratorProvider() : openAIImageFromEnv());
export const speechProviderFactory = () => (env.AI_SPEECH_PROVIDER === 'azure' ? new AzureSpeechProvider() : new EspeakSpeechProvider());

@Global()
@Module({
  providers: [
    { provide: TEXT_PROVIDER, useFactory: textProviderFactory },
    { provide: IMAGE_PROVIDER, useFactory: imageProviderFactory },
    { provide: SPEECH_PROVIDER, useFactory: speechProviderFactory },
    { provide: VIDEO_CLIP_PROVIDER, useFactory: videoClipProviderFactory },
    { provide: VOICE_CLONE_PROVIDER, useFactory: voiceCloneProviderFactory },
    { provide: TRANSCRIBE_PROVIDER, useFactory: transcribeProviderFactory },
  ],
  exports: [TEXT_PROVIDER, IMAGE_PROVIDER, SPEECH_PROVIDER, VIDEO_CLIP_PROVIDER, VOICE_CLONE_PROVIDER, TRANSCRIBE_PROVIDER],
})
export class AiModule {}
