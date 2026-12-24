import { ASPECT_RATIOS, type AspectRatio, type Language, type VoiceId } from './constants';
import type { Scene, VideoSettings } from './schemas';

export const TRANSITION_MS = 400;
export const MIN_SCENES = 2;
export const MAX_SCENES = 12;

export function defaultVideoSettings(language: Language, aspectRatio: AspectRatio = '9:16'): VideoSettings {
  return {
    aspectRatio,
    voiceId: (language === 'am' ? 'commentator_am' : 'commentator_en') satisfies VoiceId,
    voiceEnabled: true,
    voiceVolume: 1,
    musicTrack: 'matchday_pulse',
    musicVolume: 0.22,
    captionsEnabled: true,
    captionFont: language === 'am' ? 'noto_ethiopic' : 'anton',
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
