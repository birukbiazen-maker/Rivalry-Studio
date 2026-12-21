import { Global, Module } from '@nestjs/common';
import { env } from '../../config/env';
import { DevIllustratorProvider } from './image/dev.provider';
import { OpenAIImageProvider } from './image/openai.provider';
import { AzureSpeechProvider } from './speech/azure.provider';
import { EspeakSpeechProvider } from './speech/espeak.provider';
import { AnthropicTextProvider } from './text/anthropic.provider';
import { DevTextProvider } from './text/dev.provider';
import { IMAGE_PROVIDER, SPEECH_PROVIDER, TEXT_PROVIDER, VIDEO_CLIP_PROVIDER, type VideoClipProvider } from './types';

/** No generative-video vendor is wired in v1: scenes are stills + motion graphics. */
export const unavailableVideoClips: VideoClipProvider = {
  info: { name: 'none', model: 'none', isDevelopment: false },
  available: false,
  generate: () => Promise.reject(new Error('No video clip provider is configured')),
};

export const textProviderFactory = () => (env.AI_TEXT_PROVIDER === 'anthropic' ? new AnthropicTextProvider() : new DevTextProvider());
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
