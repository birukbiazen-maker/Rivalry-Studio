import { Global, Module } from '@nestjs/common';
import { env } from '../../config/env';
import { DevIllustratorProvider } from './image/dev.provider';
import { OpenAIImageProvider } from './image/openai.provider';
import { AzureSpeechProvider } from './speech/azure.provider';
import { EspeakSpeechProvider } from './speech/espeak.provider';
import { AnthropicTextProvider } from './text/anthropic.provider';
import { DevTextProvider } from './text/dev.provider';
import { OpenAICompatibleTextProvider } from './text/openai-compatible.provider';
import { IMAGE_PROVIDER, SPEECH_PROVIDER, TEXT_PROVIDER, VIDEO_CLIP_PROVIDER, type VideoClipProvider } from './types';

/** No generative-video vendor is wired in v1: scenes are stills + motion graphics. */
export const unavailableVideoClips: VideoClipProvider = {
  info: { name: 'none', model: 'none', isDevelopment: false },
  available: false,
  generate: () => Promise.reject(new Error('No video clip provider is configured')),
};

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
export const imageProviderFactory = () => (env.AI_IMAGE_PROVIDER === 'openai' ? new OpenAIImageProvider() : new DevIllustratorProvider());
export const speechProviderFactory = () => (env.AI_SPEECH_PROVIDER === 'azure' ? new AzureSpeechProvider() : new EspeakSpeechProvider());

@Global()
@Module({
  providers: [
    { provide: TEXT_PROVIDER, useFactory: textProviderFactory },
    { provide: IMAGE_PROVIDER, useFactory: imageProviderFactory },
    { provide: SPEECH_PROVIDER, useFactory: speechProviderFactory },
    { provide: VIDEO_CLIP_PROVIDER, useValue: unavailableVideoClips },
  ],
  exports: [TEXT_PROVIDER, IMAGE_PROVIDER, SPEECH_PROVIDER, VIDEO_CLIP_PROVIDER],
})
export class AiModule {}
