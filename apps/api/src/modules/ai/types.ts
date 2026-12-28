import type { Delivery, VideoLanguage } from '@sceneai/shared';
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

export type TextTask = 'ideas' | 'storyboard' | 'moderation' | 'judge' | 'watch' | 'mashup' | 'copilot' | 'posting';

export interface StructuredRequest<T> {
  task: TextTask;
  system: string;
  prompt: string;
  schema: ZodType<T>;
  /** Structured copy of the inputs — used by offline providers that do not read prompts. */
  input: unknown;
  /** Pictures to look at (small JPEGs), each after its label, before the prompt. Only for a provider that `sees`. */
  images?: { label: string; jpeg: Buffer }[];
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
  /** Its model can look at pictures, and the settings let it (AI_VISION). */
  readonly sees?: boolean;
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
  language: VideoLanguage;
  voiceId: string;
  /** Set for a commentator's line: `…` in its text is a pause, `*word*` is leaned on, and this is how it is said. */
  delivery?: Delivery;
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
  /** Whether it sounds like a person in this language, and not like a computer. */
  natural(language: VideoLanguage): boolean;
}

export interface VideoClipRequest {
  /** What happens in the scene, in the fan's words; the provider adds its guardrails. */
  prompt: string;
  /** The clip's length (one of AI_CLIP_SECONDS). */
  seconds: number;
  /** The video's frame: the provider picks its nearest size of the same orientation. */
  width: number;
  height: number;
  palette: { primary: string; secondary: string };
  /** A picture to start from (the scene's own generated picture, never a fan's upload); any size. */
  startImage?: Buffer;
  signal?: AbortSignal;
  /** 0-100 while the service works. */
  onProgress?: (percent: number) => void;
}

export interface VideoClipResult {
  mp4: Buffer;
  width: number;
  height: number;
  seconds: number;
  /** The service's id for the clip, for support. */
  vendorId: string | null;
  info: ProviderInfo;
  usage: Usage;
}

/** AI video clips for single scenes, priced per second. Off unless AI_VIDEO_PROVIDER is set. */
export interface VideoClipProvider {
  readonly info: ProviderInfo;
  readonly available: boolean;
  generate(req: VideoClipRequest): Promise<VideoClipResult>;
}

export interface VoiceCloneRequest {
  /** Our id for the voice; the service's objects are named after it, so they can be found and deleted. */
  id: string;
  speakerName: string;
  companyName: string;
  language: 'en' | 'am';
  /** WAV of the speaker saying the consent sentence, and of them reading the sample. */
  consent: Buffer;
  sample: Buffer;
}

/** Saves a creator's own voice with a cloning service and speaks in it. Off unless AI_VOICE_PROVIDER is set. */
export interface VoiceCloneProvider {
  readonly info: ProviderInfo;
  readonly available: boolean;
  /** Returns the service's id for the voice. */
  create(req: VoiceCloneRequest): Promise<{ externalId: string }>;
  /** Deletes everything the service holds for this voice. Succeeds when there is nothing left. */
  remove(id: string): Promise<void>;
  synthesize(req: { externalId: string; text: string; language: VideoLanguage; delivery?: Delivery; signal?: AbortSignal }): Promise<SpeechResult>;
}

/** Part of a video. */
export interface Stretch {
  startMs: number;
  endMs: number;
}
export interface TranscribeRequest {
  /** The parts whose words are wanted. */
  stretches: Stretch[];
  durationMs: number;
  /** MP3 of one part of the video, or of all of it. */
  sound(part?: Stretch): Promise<Buffer>;
}
/** Writes down what is said in parts of a video. Off unless AI_TRANSCRIBE_PROVIDER is set. */
export interface TranscribeProvider {
  readonly info: ProviderInfo;
  readonly available: boolean;
  /** The words said in each stretch, in the same order; empty where nothing is said. */
  transcribe(req: TranscribeRequest): Promise<{ words: string[]; info: ProviderInfo; usage: Usage }>;
}

export const TRANSCRIBE_PROVIDER = Symbol('TRANSCRIBE_PROVIDER');
export const VOICE_CLONE_PROVIDER = Symbol('VOICE_CLONE_PROVIDER');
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
