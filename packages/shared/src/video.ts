import { ASPECT_RATIOS, type AspectRatio, AUTO_VOICE, CAPTION_FONTS, type CaptionFont, freeVoice, MY_VOICE, type VoiceId, VOICES } from './constants';
import { type Script, VIDEO_LANGUAGE_META, type VideoLanguage } from './languages';
import type { Scene, VideoSettings } from './schemas';

export const TRANSITION_MS = 400;
export const MIN_SCENES = 2;
export const MAX_SCENES = 12;

/** The caption font of each script. Latin ones can be changed. */
export const SCRIPT_FONT: Record<Script, CaptionFont> = { latin: 'anton', ethiopic: 'noto_ethiopic', arabic: 'dejavu' };
/** How large a script's captions are written beside Latin ones: a renderer's size counts from the top of a font's tallest mark to the bottom of its lowest, and each font leaves another share of that empty. */
export const SCRIPT_SIZE: Record<Script, number> = { latin: 1, ethiopic: 0.92, arabic: 0.74 };
/** The heavy font for a label on the picture, in a language's own letters. */
export const labelFont = (language: VideoLanguage) => CAPTION_FONTS[VIDEO_LANGUAGE_META[language].script === 'latin' ? 'archivo_black' : SCRIPT_FONT[VIDEO_LANGUAGE_META[language].script]].family;

/** What a creator's own saved voice can speak: the cloning service has no Afaan Oromo. */
export const MY_VOICE_LANGUAGES: readonly VideoLanguage[] = ['en', 'am', 'ar', 'fr', 'es'];

/** The voices and the caption font of a video that changes its language: the same kind of voice in the new one, and a font that has its letters. */
export function voicedIn(s: Pick<VideoSettings, 'voiceId' | 'rivalVoiceId' | 'captionFont'>, to: VideoLanguage): Pick<VideoSettings, 'voiceId' | 'rivalVoiceId' | 'captionFont'> {
  const same = (id: string) => {
    const now = VOICES[id as VoiceId];
    return now?.language === to ? id : freeVoice(to, now?.gender ?? 'male');
  };
  const { script } = VIDEO_LANGUAGE_META[to];
  const latin = s.captionFont === 'anton' || s.captionFont === 'archivo_black';
  return {
    voiceId: s.voiceId === MY_VOICE && MY_VOICE_LANGUAGES.includes(to) ? MY_VOICE : same(s.voiceId),
    rivalVoiceId: s.rivalVoiceId === AUTO_VOICE ? AUTO_VOICE : same(s.rivalVoiceId),
    captionFont: script === 'latin' && latin ? s.captionFont : SCRIPT_FONT[script],
  };
}

export function defaultVideoSettings(language: VideoLanguage, aspectRatio: AspectRatio = '9:16'): VideoSettings {
  return {
    aspectRatio,
    voiceId: freeVoice(language, 'male'),
    voiceEnabled: true,
    voiceVolume: 1,
    musicTrack: 'matchday_pulse',
    musicVolume: 0.22,
    captionsEnabled: true,
    captionFont: SCRIPT_FONT[VIDEO_LANGUAGE_META[language].script],
    captionPosition: 'bottom',
    captionSize: 100,
    captionColor: '#FFFFFF',
    captionHighlight: '#C6F432',
    backgroundColor: '#0E5C3A',
    visualStyle: 'poster',
    watermark: true,
    look: 'matchday',
    heroNumber: null,
    celebration: 'auto',
    soundEffects: true,
    soundVolume: 1,
    bannerAssetId: null,
    visuals: 'animated',
    screenText: 'full',
    rivalVoiceId: 'auto',
    speechBubbles: true,
    myFan: true,
  };
}

/** Timeline offsets for each scene; transitions overlap adjacent scenes. */
export function computeTimeline(scenes: Pick<Scene, 'id' | 'durationMs' | 'transition'>[]) {
  let cursor = 0;
  const entries = scenes.map((s, i) => {
    const overlap = i > 0 && s.transition !== 'cut' ? TRANSITION_MS : 0;
    const start = Math.max(0, cursor - overlap);
    const end = start + s.durationMs;
    cursor = end;
    return { id: s.id, startMs: start, endMs: end, overlapMs: overlap };
  });
  return { entries, totalMs: cursor };
}

export function totalDurationMs(scenes: Pick<Scene, 'id' | 'durationMs' | 'transition'>[]): number {
  return computeTimeline(scenes).totalMs;
}

export function dimensionsFor(aspect: AspectRatio, maxResolution: 720 | 1080) {
  const { width, height } = ASPECT_RATIOS[aspect];
  const scale = maxResolution / 1080;
  const even = (n: number) => Math.round((n * scale) / 2) * 2;
  return { width: even(width), height: even(height) };
}

/** Rescale scene durations so the whole cut hits the requested length. */
export function fitDurations(durationsMs: number[], targetMs: number, transitions: number): number[] {
  const overlap = transitions * TRANSITION_MS;
  const sum = durationsMs.reduce((a, b) => a + b, 0);
  if (sum === 0) return durationsMs;
  const factor = (targetMs + overlap) / sum;
  const scaled = durationsMs.map((d) => Math.min(20000, Math.max(1500, Math.round((d * factor) / 100) * 100)));
  const drift = targetMs + overlap - scaled.reduce((a, b) => a + b, 0);
  const last = scaled.length - 1;
  scaled[last] = Math.min(20000, Math.max(1500, scaled[last]! + drift));
  return scaled;
}

export function formatDuration(ms: number): string {
  const s = Math.round(ms / 100) / 10;
  if (s < 60) return `${s.toFixed(1).replace(/\.0$/, '')}s`;
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.round(s - m * 60)).padStart(2, '0')}`;
}
