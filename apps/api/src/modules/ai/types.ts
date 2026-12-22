import type { ZodType } from 'zod';

/** Development stand-ins are always flagged so the UI can say so. */
export interface ProviderInfo {
  name: string;
  model: string;
  isDevelopment: boolean;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  costMicrosUsd: number;
}

export type TextTask = 'ideas' | 'storyboard' | 'moderation';

export interface StructuredRequest<T> {
  task: TextTask;
  system: string;
  prompt: string;
  schema: ZodType<T>;
  /** Structured copy of the inputs — used by offline providers that do not read prompts. */
  input: unknown;
  maxTokens?: number;
  effort?: 'low' | 'medium' | 'high';
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface StructuredResult<T> {
  data: T;
  info: ProviderInfo;
  usage: Usage;
}

export interface TextProvider {
  readonly info: ProviderInfo;
  generate<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>>;
}

export interface ImageRequest {
  prompt: string;
  style: string;
  width: number;
  height: number;
  palette: { primary: string; secondary: string };
  labels: { home?: string; away?: string };
  seed: string;
  signal?: AbortSignal;
}

export interface ImageResult {
  png: Buffer;
  width: number;
  height: number;
  info: ProviderInfo;
  usage: Usage;
}

export interface ImageProvider {
  readonly info: ProviderInfo;
  generate(req: ImageRequest): Promise<ImageResult>;
}

export interface SpeechRequest {
  text: string;
  language: 'en' | 'am';
  voiceId: string;
  signal?: AbortSignal;
}

export interface SpeechResult {
  /** WAV or MP3 bytes. */
  audio: Buffer;
  mime: 'audio/wav' | 'audio/mpeg';
  durationMs: number;
  info: ProviderInfo;
  usage: Usage;
}

export interface SpeechProvider {
  readonly info: ProviderInfo;
  synthesize(req: SpeechRequest): Promise<SpeechResult>;
}

/** Generative video clips. No vendor is wired by default; scenes use stills + motion. */
export interface VideoClipProvider {
  readonly info: ProviderInfo;
  readonly available: boolean;
  generate(req: { prompt: string; durationMs: number; width: number; height: number }): Promise<{ mp4: Buffer; usage: Usage }>;
}

export const TEXT_PROVIDER = Symbol('TEXT_PROVIDER');
export const IMAGE_PROVIDER = Symbol('IMAGE_PROVIDER');
export const SPEECH_PROVIDER = Symbol('SPEECH_PROVIDER');
export const VIDEO_CLIP_PROVIDER = Symbol('VIDEO_CLIP_PROVIDER');

/** Errors a provider raises; `retryable` drives job retry policy. */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly provider: string,
    readonly retryable: boolean,
    readonly userMessage = 'The AI service is having a moment. Please try again.',
  ) {
    super(message);
  }
}
