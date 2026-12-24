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
import { IMAGE_PROVIDER, SPEECH_PROVIDER, TEXT_PROVIDER, VIDEO_CLIP_PROVIDER, type VideoClipProvider, VOICE_CLONE_PROVIDER, type VoiceCloneProvider } from './types';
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

export const textProviderFactory = () => {
  switch (env.AI_TEXT_PROVIDER) {
    case 'anthropic':
      return new AnthropicTextProvider();
    case 'openai':
    case 'openai-compatible':
      return new OpenAICompatibleTextProvider({
        kind: env.AI_TEXT_PROVIDER,
        baseUrl: env.AI_TEXT_BASE_URL ?? 'https://api.openai.com/v1',
        apiKey: env.AI_TEXT_PROVIDER === 'openai' ? (env.AI_TEXT_API_KEY ?? env.OPENAI_API_KEY) : env.AI_TEXT_API_KEY,
        model: env.AI_TEXT_MODEL!,
        jsonMode: env.AI_TEXT_JSON_MODE,
        price: { input: env.AI_TEXT_PRICE_INPUT_PER_MTOK ?? 0, output: env.AI_TEXT_PRICE_OUTPUT_PER_MTOK ?? 0 },
      });
    default:
      return new DevTextProvider();
  }
};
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
  ],
  exports: [TEXT_PROVIDER, IMAGE_PROVIDER, SPEECH_PROVIDER, VIDEO_CLIP_PROVIDER, VOICE_CLONE_PROVIDER],
})
export class AiModule {}
