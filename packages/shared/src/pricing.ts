/**
 * Default commercial configuration. The database is the source of truth at
 * runtime (admins can edit plans and costs); these values seed it and are
 * used by the marketing page when the API is unreachable.
 */

import type { VideoFormat } from './constants';

export const PLAN_CODES = ['free', 'creator', 'creator_pro', 'community'] as const;
export type PlanCode = (typeof PLAN_CODES)[number];

/** What a visitor without an account gets, once: enough for one 15-second video, pictures and a change or two included. */
export const GUEST_CREDITS = 25;
/** How long a video made without an account waits for its maker to sign up. */
export const GUEST_KEEP_DAYS = 7;

export interface PlanLimits {
  dailyTextGenerations: number;
  monthlyCredits: number;
  maxVideoSeconds: number;
  maxSavedProjects: number | null;
  exportResolution: 720 | 1080;
  watermarkRemoval: boolean;
  premiumVoices: boolean;
  advancedEditing: boolean;
  creatorAnalytics: boolean;
  communityAdmins: number;
  /** Own footage for mashups: the longest video, the biggest file, and how much is kept in all. */
  sourceMinutes: number;
  sourceMb: number;
  storageMb: number;
  /** Searches on YouTube a day. The site shares 100 a day between everybody, unless YouTube gives it more. */
  dailyVideoSearches: number;
}

export interface PlanDefinition {
  code: PlanCode;
  name: string;
  tagline: string;
  priceEtbCents: number;
  priceUsdCents: number;
  limits: PlanLimits;
  highlights: string[];
}

export const DEFAULT_PLANS: PlanDefinition[] = [
  {
    code: 'free',
    name: 'Free',
    tagline: 'Banter on the house',
    priceEtbCents: 0,
    priceUsdCents: 0,
    limits: {
      dailyTextGenerations: 15,
      monthlyCredits: 40,
      maxVideoSeconds: 15,
      maxSavedProjects: 12,
      exportResolution: 720,
      watermarkRemoval: false,
      premiumVoices: false,
      advancedEditing: false,
      creatorAnalytics: false,
      communityAdmins: 0,
      sourceMinutes: 5,
      sourceMb: 300,
      storageMb: 1000,
      dailyVideoSearches: 5,
    },
    highlights: ['15 AI text generations a day', '40 credits every month', '15-second videos', 'Join battles & communities'],
  },
  {
    code: 'creator',
    name: 'Creator',
    tagline: 'For the group-chat legend',
    priceEtbCents: 29900,
    priceUsdCents: 499,
    limits: {
      dailyTextGenerations: 100,
      monthlyCredits: 400,
      maxVideoSeconds: 30,
      maxSavedProjects: 200,
      exportResolution: 1080,
      watermarkRemoval: true,
      premiumVoices: false,
      advancedEditing: false,
      creatorAnalytics: false,
      communityAdmins: 0,
      sourceMinutes: 10,
      sourceMb: 1000,
      storageMb: 5000,
      dailyVideoSearches: 15,
    },
    highlights: ['100 AI text generations a day', '400 credits every month', '30-second videos in 1080p', 'No watermark, 200 saved projects'],
  },
  {
    code: 'creator_pro',
    name: 'Creator Pro',
    tagline: 'Run the timeline',
    priceEtbCents: 79900,
    priceUsdCents: 1299,
    limits: {
      dailyTextGenerations: 300,
      monthlyCredits: 1500,
      maxVideoSeconds: 60,
      maxSavedProjects: null,
      exportResolution: 1080,
      watermarkRemoval: true,
      premiumVoices: true,
      advancedEditing: true,
      creatorAnalytics: true,
      communityAdmins: 0,
      sourceMinutes: 20,
      sourceMb: 1500,
      storageMb: 20000,
      dailyVideoSearches: 30,
    },
    highlights: ['1,500 credits every month', '60-second videos', 'Premium voices & advanced editing', 'Creator analytics'],
  },
  {
    code: 'community',
    name: 'Community',
    tagline: 'For fan clubs & supporter groups',
    priceEtbCents: 199900,
    priceUsdCents: 2999,
    limits: {
      dailyTextGenerations: 300,
      monthlyCredits: 3000,
      maxVideoSeconds: 60,
      maxSavedProjects: null,
      exportResolution: 1080,
      watermarkRemoval: true,
      premiumVoices: true,
      advancedEditing: true,
      creatorAnalytics: true,
      communityAdmins: 5,
      sourceMinutes: 20,
      sourceMb: 1500,
      storageMb: 40000,
      dailyVideoSearches: 30,
    },
    highlights: ['3,000 shared credits', 'Up to 5 community admins', 'Run your own derby challenges', 'Community analytics'],
  },
];

export const CREDIT_ACTIONS = [
  'image_generation',
  'video_storyboard',
  'scene_image',
  'scene_voiceover',
  'video_render_per_15s',
  'scene_clip_second',
  'video_analysis',
  'mashup_plan',
  'mashup_edit',
] as const;
export type CreditAction = (typeof CREDIT_ACTIONS)[number];

export const DEFAULT_CREDIT_COSTS: Record<CreditAction, number> = {
  image_generation: 3,
  video_storyboard: 2,
  scene_image: 3,
  scene_voiceover: 1,
  video_render_per_15s: 2,
  // An AI video clip costs the platform about $0.10 a second (Sora 2); a credit sells for $0.02-0.025.
  scene_clip_second: 8,
  // An AI watching one uploaded video: a capped number of small frames whatever its length, about $0.10. Free where no AI watches.
  video_analysis: 4,
  mashup_plan: 1,
  // An AI reading a request to the copilot and editing the timeline. Free where the app's own rules answer.
  mashup_edit: 1,
};

export const CREDIT_ACTION_LABELS: Record<CreditAction, string> = {
  image_generation: 'Image generation',
  video_storyboard: 'Video script & storyboard',
  scene_image: 'Scene illustration',
  scene_voiceover: 'Scene voiceover',
  video_render_per_15s: 'Video render (per 15 seconds)',
  scene_clip_second: 'AI video clip (per second)',
  video_analysis: 'AI watches a video (per video)',
  mashup_plan: 'Mashup plan',
  mashup_edit: 'Mashup copilot (per request)',
};

export interface CreditPack {
  code: string;
  name: string;
  credits: number;
  priceEtbCents: number;
  priceUsdCents: number;
}

export const DEFAULT_CREDIT_PACKS: CreditPack[] = [
  { code: 'pack_100', name: 'Halftime Top-up', credits: 100, priceEtbCents: 14900, priceUsdCents: 249 },
  { code: 'pack_500', name: 'Derby Day Bundle', credits: 500, priceEtbCents: 59900, priceUsdCents: 999 },
];

export function formatMoney(cents: number, currency: 'ETB' | 'USD'): string {
  const value = cents / 100;
  if (currency === 'ETB') return `${value.toLocaleString('en-US', { maximumFractionDigits: 2 })} ETB`;
  return value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

/**
 * How many scenes a script gets: few enough that a conversation (6–9 seconds) has time to
 * land. 15 seconds: an opening, the action, and the two fans talking about it. A character
 * episode is mostly conversations, which take longer than a narrated scene.
 */
export function sceneCountFor(durationSec: number, format?: VideoFormat): number {
  if (format === 'character_episode') return durationSec <= 15 ? 3 : durationSec <= 30 ? 4 : durationSec <= 45 ? 6 : 8;
  return durationSec <= 15 ? 3 : durationSec <= 30 ? 5 : durationSec <= 45 ? 7 : 10;
}

/**
 * What a video costs from start to finish. Scenes are animated from their words for free
 * unless the fan chooses AI pictures (`pictures`), which cost per scene.
 */
export function estimateVideoCredits(sceneCount: number, durationSec: number, costs = DEFAULT_CREDIT_COSTS, opts: { pictures?: boolean } = {}) {
  const storyboard = costs.video_storyboard;
  const images = opts.pictures ? sceneCount * costs.scene_image : 0;
  const voice = sceneCount * costs.scene_voiceover;
  const render = Math.ceil(durationSec / 15) * costs.video_render_per_15s;
  return { storyboard, images, voice, render, total: storyboard + images + voice + render };
}

/** The lengths an AI video clip can be made in, in seconds (the services' own steps). */
export const AI_CLIP_SECONDS = [4, 8, 12] as const;

/** The clip length that covers a scene: the shortest step at least as long, or the longest (the last frame then holds). */
export function clipSecondsFor(durationMs: number): number {
  const need = Math.ceil(durationMs / 1000 - 0.05);
  return AI_CLIP_SECONDS.find((s) => s >= need) ?? 12;
}
