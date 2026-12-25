import { z } from 'zod';
import { ASPECT_RATIO_KEYS, CAPTION_FONT_KEYS, CAPTION_POSITIONS, type Language, MAX_CAPTION_SIZE, MUSIC_TRACK_KEYS, TRANSITIONS } from './constants';
import type { JobDto, MediaRef, ProjectDto, RenderJobDto } from './dto';
import type { VideoSettings } from './schemas';
import type { SoundCue, SoundKind } from './sound';
import { TRANSITION_MS } from './video';

/**
 * Smart clip mashups: a creator's own footage (uploads, recordings, and files added to a
 * YouTube link) cut into moments and put together as one funny video. This file is the
 * contract between the API, the worker and the web app; `mashup-plan.ts` picks and orders.
 */

/* ------------------------------------------------------------- sources */

export const SOURCE_TYPES = ['youtube', 'upload', 'recording'] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

/**
 * needs_file: a YouTube link, waiting for its owner's file (SceneAi never downloads from YouTube).
 * uploading: parts are coming in. preparing: in the queue or being cut into moments. ready. failed.
 */
export const SOURCE_STATUSES = ['needs_file', 'uploading', 'preparing', 'ready', 'failed'] as const;
export type SourceStatus = (typeof SOURCE_STATUSES)[number];

/** What a recording of oneself is for: it decides where the plan puts it. */
export const RECORDING_ROLES = ['reaction', 'commentary', 'roast', 'intro', 'outro'] as const;
export type RecordingRole = (typeof RECORDING_ROLES)[number];

export const MAX_SOURCES = 6;
export const MAX_SOURCE_TITLE = 120;
/** Uploads travel in parts this big, so a dropped connection costs one part, not the file. */
export const UPLOAD_PART_BYTES = 4 * 1024 * 1024;
/** Shorter than this there is nothing to cut. */
export const MIN_SOURCE_MS = 1000;
/** The longest single recording made in the app. */
export const MAX_RECORDING_SECONDS = 90;

/** What may be uploaded, by extension: the type the browser names is only a hint, the file itself decides. */
export const UPLOAD_EXTENSIONS = ['mp4', 'm4v', 'mov', 'webm', 'avi'] as const;
export const UPLOAD_ACCEPT = 'video/mp4,video/quicktime,video/webm,video/x-msvideo,video/avi,.mp4,.m4v,.mov,.webm,.avi';
export const uploadExtension = (name: string): string | null => {
  const ext = /\.([a-z0-9]{2,4})$/i.exec(name.trim())?.[1]?.toLowerCase() ?? '';
  return (UPLOAD_EXTENSIONS as readonly string[]).includes(ext) ? ext : null;
};

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const YT_LINK = /^(?:https?:\/\/)?(?:(?:www|m|music)\.)?(youtu\.be|youtube\.com|youtube-nocookie\.com)(?:\/([^?#]*))?(?:\?([^#]*))?(?:#.*)?$/i;
/** The video's id in any of YouTube's own links (watch, youtu.be, shorts, live, embed), or null. */
export function youtubeId(raw: string): string | null {
  const m = YT_LINK.exec(raw.trim());
  if (!m) return null;
  const parts = (m[2] ?? '').split('/').filter(Boolean);
  const query = new Map((m[3] ?? '').split('&').map((kv) => kv.split('=', 2) as [string, string]));
  const id = m[1]!.toLowerCase() === 'youtu.be' ? parts[0] : ['shorts', 'live', 'embed', 'v'].includes(parts[0] ?? '') ? parts[1] : parts[0] === 'watch' || !parts.length ? query.get('v') : null;
  return id && YT_ID.test(id) ? id : null;
}
export const youtubeUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;

/* ------------------------------------------------------------- moments */

export const MOMENT_CATEGORIES = [
  'goal', 'miss', 'penalty', 'save', 'mistake', 'foul', 'tackle', 'skill', 'celebration',
  'player_reaction', 'coach_reaction', 'fan_reaction', 'referee', 'funny_movement', 'unexpected', 'talking', 'other',
] as const;
export type MomentCategory = (typeof MOMENT_CATEGORIES)[number];

export const EMOTIONS = ['joy', 'despair', 'anger', 'shock', 'tension', 'pride', 'confusion', 'calm', 'unknown'] as const;
export type Emotion = (typeof EMOTIONS)[number];

/** Who says what a moment shows: only measured from picture and sound, an AI that watched it, or the creator. */
export const EVIDENCE = ['signals', 'ai', 'creator'] as const;
export type Evidence = (typeof EVIDENCE)[number];

/** What was measured, 0–1, relative to the rest of the same video where that makes sense. */
export interface MomentSignals {
  /** How loud it gets, against the rest of its video. */
  loudness: number;
  /** How much moves in the picture, against the rest of its video. */
  motion: number;
  /** How much of the picture is grass: near 1 a wide shot of the pitch, near 0 a face or a crowd. */
  pitch: number;
  /** How suddenly it gets loud. */
  burst: number;
  /** Camera changes per second. */
  cuts: number;
}

/** A stretch of a source worth cutting out. */
export interface Moment {
  id: string;
  sourceId: string;
  startMs: number;
  endMs: number;
  /** The heart of it (the loudest, busiest point): a shorter cut stays around this. */
  peakMs: number;
  category: MomentCategory;
  emotion: Emotion;
  description: string;
  tags: string[];
  /** Named only when the footage itself names them (commentary, a caption on the screen), never from a face. */
  participants: string[];
  transcript: string;
  /** 0–100. */
  comedy: number;
  /** 0–100: how sure the label is. */
  confidence: number;
  signals: MomentSignals;
  evidence: Evidence;
  /** The creator doesn't want it used. */
  hidden: boolean;
}

export const MOMENT_MIN_MS = 1000;
export const MOMENT_MAX_MS = 12_000;

/* ------------------------------------------------------------ timeline */

export const MASHUP_MODES = ['similar', 'opposite', 'chaotic'] as const;
export type MashupMode = (typeof MASHUP_MODES)[number];
/** 1 light, 2 funny, 3 no mercy: how sharp the captions are and how many tricks the edit plays. */
export const COMEDY_LEVELS = [1, 2, 3] as const;
export type ComedyLevel = (typeof COMEDY_LEVELS)[number];

export const STORY_ROLES = ['intro', 'hook', 'setup', 'build', 'twist', 'reaction', 'punchline', 'outro'] as const;
export type StoryRole = (typeof STORY_ROLES)[number];

export const CLIP_EFFECTS = ['none', 'zoom', 'freeze'] as const;
export type ClipEffect = (typeof CLIP_EFFECTS)[number];
export const CLIP_SPEEDS = [0.5, 0.75, 1, 1.5, 2] as const;
export const CLIP_FITS = ['fill', 'fit'] as const;
export type ClipFit = (typeof CLIP_FITS)[number];
/** Sound effects a clip can start or end with (made here, the same ones the animations use). */
export const CLIP_SOUNDS = ['none', 'whistle', 'roar', 'cheer', 'groan', 'boing', 'drum', 'pop', 'honk'] as const satisfies readonly ('none' | SoundKind)[];
export type ClipSound = (typeof CLIP_SOUNDS)[number];

export const MIN_CLIPS = 2;
export const MAX_CLIPS = 30;
export const MIN_CLIP_MS = 1000;
export const MAX_CLIP_MS = 20_000;
/** How long a frozen last frame holds; it is part of the clip's length. */
export const FREEZE_MS = 800;
export const MAX_CLIP_CAPTION = 90;

const id = z.string().min(1).max(64);
/** One clip on the timeline: which part of which source, for how long, and how. */
export const timelineClipSchema = z
  .object({
    /** Absent on a new clip. */
    id: id.optional(),
    sourceId: id,
    momentId: id.nullable(),
    /** Where in its source it starts. */
    fromMs: z.number().int().min(0),
    /** How long it runs in the video (with its speed and freeze). */
    durationMs: z.number().int().min(MIN_CLIP_MS).max(MAX_CLIP_MS),
    caption: z.string().trim().max(MAX_CLIP_CAPTION),
    transition: z.enum(TRANSITIONS),
    speed: z.union(CLIP_SPEEDS.map((s) => z.literal(s)) as unknown as [z.ZodLiteral<0.5>, z.ZodLiteral<0.75>, z.ZodLiteral<1>, z.ZodLiteral<1.5>, z.ZodLiteral<2>]),
    effect: z.enum(CLIP_EFFECTS),
    sound: z.enum(CLIP_SOUNDS),
    /** The clip's own sound: 0 silent, 1 as recorded. */
    volume: z.number().min(0).max(1.5),
    fit: z.enum(CLIP_FITS),
    role: z.enum(STORY_ROLES).nullable(),
  })
  .strict();
export type TimelineClipInput = z.infer<typeof timelineClipSchema>;
export type TimelineClip = TimelineClipInput & { id: string };

type Timed = Pick<TimelineClipInput, 'durationMs' | 'speed' | 'effect'>;
/** How long a clip's picture moves before it freezes. */
export const movingMs = (c: Pick<Timed, 'durationMs' | 'effect'>) => (c.effect === 'freeze' ? Math.max(200, c.durationMs - FREEZE_MS) : c.durationMs);
/** How much of its source a clip uses up. */
export const sourceSpanMs = (c: Timed) => Math.round(movingMs(c) * c.speed);
/** Where in its source a clip is, `atMs` into the clip. */
export const sourceAtMs = (c: Timed & { fromMs: number }, atMs: number) => c.fromMs + Math.min(sourceSpanMs(c), Math.max(0, atMs) * c.speed);

/** Where a video is edited: a mashup of the creator's own footage has its own editor. */
export const editorPath = (p: { id: string; mashup: boolean }) => (p.mashup ? `/studio/mashup/${p.id}` : `/studio/video/${p.id}`);

/** How far a zooming clip pushes in by its end. */
export const ZOOM_BY = 0.3;
/** When a clip's sound effect plays: as it starts, or as its picture freezes. */
export const clipSoundAtMs = (c: Pick<Timed, 'durationMs' | 'effect'>) => (c.effect === 'freeze' ? movingMs(c) : 40);
/** The clips' sound effects on the video's clock; `startsMs`: where each clip starts. */
export function clipCues(clips: Pick<TimelineClipInput, 'durationMs' | 'effect' | 'sound'>[], startsMs: number[]): SoundCue[] {
  return clips.flatMap((c, i) => (c.sound === 'none' ? [] : [{ t: (startsMs[i]! + clipSoundAtMs(c)) / 1000, kind: c.sound, gain: 0.8 }]));
}

/** Keeps a clip inside its source: moved back first, then shortened. */
export function clampClip<T extends Timed & { fromMs: number }>(clip: T, sourceMs: number): T {
  const span = sourceSpanMs(clip);
  if (clip.fromMs + span <= sourceMs) return clip;
  const fromMs = Math.max(0, sourceMs - span);
  if (fromMs + span <= sourceMs) return { ...clip, fromMs };
  const moving = Math.floor(sourceMs / clip.speed);
  return { ...clip, fromMs, durationMs: Math.max(MIN_CLIP_MS, moving + (clip.effect === 'freeze' ? FREEZE_MS : 0)) };
}

/** What is wrong with a timeline, or null. `lengths`: each source's length. */
export function timelineProblem(clips: TimelineClipInput[], lengths: Map<string, number>): 'too_many' | 'unknown_source' | 'outside_source' | null {
  if (clips.length > MAX_CLIPS) return 'too_many';
  for (const c of clips) {
    const length = lengths.get(c.sourceId);
    if (length === undefined) return 'unknown_source';
    // Three frames of grace: files end a moment before or after what they say.
    if (c.fromMs + sourceSpanMs(c) > length + 100) return 'outside_source';
  }
  return null;
}

/** The mashup's own choices; how it looks and sounds is in its video settings. */
export const mashupChoicesSchema = z.object({
  mode: z.enum(MASHUP_MODES),
  comedy: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  targetSec: z.number().int().min(6).max(60),
});
export type MashupChoices = z.infer<typeof mashupChoicesSchema>;
export const DEFAULT_CHOICES: MashupChoices = { mode: 'similar', comedy: 2, targetSec: 15 };

export const createMashupSchema = z.object({
  title: z.string().trim().max(80).optional(),
  language: z.enum(['en', 'am']),
  aspectRatio: z.enum(ASPECT_RATIO_KEYS as [string, ...string[]]),
});
export type CreateMashupInput = z.infer<typeof createMashupSchema>;

/**
 * How big a mashup's captions start out. They are the joke, so bigger than a narrated video's;
 * a wide frame has less height for them, and Amharic words are longer.
 */
export const mashupCaptionSize = (aspectRatio: string, language: Language) => Math.round((aspectRatio === '16:9' ? 84 : 150) * (language === 'am' ? 0.8 : 1));

/** The video settings a mashup uses: no narrator, players or looks here. */
export const mashupSettingsPatchSchema = z
  .object({
    aspectRatio: z.enum(ASPECT_RATIO_KEYS as [string, ...string[]]),
    musicTrack: z.enum(MUSIC_TRACK_KEYS as [string, ...string[]]),
    musicVolume: z.number().min(0).max(1),
    soundEffects: z.boolean(),
    soundVolume: z.number().min(0).max(1.5),
    captionsEnabled: z.boolean(),
    captionFont: z.enum(CAPTION_FONT_KEYS as [string, ...string[]]),
    captionPosition: z.enum(CAPTION_POSITIONS),
    captionSize: z.number().int().min(36).max(MAX_CAPTION_SIZE),
    watermark: z.boolean(),
  })
  .partial()
  .strict();
export type MashupSettings = z.infer<typeof mashupSettingsPatchSchema>;
export const updateMashupSchema = z
  .object({ title: z.string().trim().min(1).max(80), choices: mashupChoicesSchema.partial(), settings: mashupSettingsPatchSchema })
  .partial()
  .strict();
export type UpdateMashupInput = z.infer<typeof updateMashupSchema>;

export const addYoutubeSchema = z.object({ url: z.string().trim().min(5).max(500) });
export const startUploadSchema = z.object({
  type: z.enum(['upload', 'recording']),
  name: z.string().trim().min(1).max(200),
  bytes: z.number().int().min(1),
  role: z.enum(RECORDING_ROLES).nullable().default(null),
  /** "I made this, or have permission to use it." Nothing is taken without it. */
  rights: z.literal(true, { error: 'Confirm that you may use this video' }),
});
export type StartUploadInput = z.infer<typeof startUploadSchema>;
export const attachFileSchema = startUploadSchema.pick({ name: true, bytes: true, rights: true });
export type AttachFileInput = z.infer<typeof attachFileSchema>;
export const updateSourceSchema = z.object({ title: z.string().trim().min(1).max(MAX_SOURCE_TITLE), role: z.enum(RECORDING_ROLES) }).partial().strict();
export const updateMomentSchema = z
  .object({
    category: z.enum(MOMENT_CATEGORIES),
    emotion: z.enum(EMOTIONS),
    description: z.string().trim().max(200),
    hidden: z.boolean(),
  })
  .partial()
  .strict();
export type UpdateMomentInput = z.infer<typeof updateMomentSchema>;
export const saveTimelineSchema = z.object({
  /** The timeline this change was made to; an older one is refused, so two tabs can't undo each other. */
  version: z.number().int().min(0),
  clips: z.array(timelineClipSchema).max(MAX_CLIPS),
});
export type SaveTimelineInput = z.infer<typeof saveTimelineSchema>;

/* ---------------------------------------------------------------- DTOs */

export interface MomentDto extends Moment {
  thumbnail: string | null;
}

export interface MashupSourceDto {
  id: string;
  type: SourceType;
  /** What a recording is for. */
  role: RecordingRole | null;
  title: string;
  order: number;
  status: SourceStatus;
  /** Why it failed, in words for its owner. */
  error: string | null;
  /** It failed on our side and its file is still here: it can simply be tried again. */
  canRetry: boolean;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  hasSound: boolean;
  thumbnail: string | null;
  /** The prepared video, for previews. */
  video: MediaRef | null;
  /** A YouTube link's own details. */
  youtube: { url: string; channel: string | null; durationMs: number | null } | null;
  /** While its file is on its way: which parts have arrived (0-based). */
  upload: { name: string; bytes: number; partBytes: number; parts: number; received: number[] } | null;
  job: JobDto | null;
  /** Whether an AI watched it, and whether what is said in it was written down. */
  watched: boolean;
  transcribed: boolean;
  moments: MomentDto[];
}

export interface MashupDto extends ProjectDto {
  settings: VideoSettings;
  choices: MashupChoices;
  sources: MashupSourceDto[];
  clips: TimelineClip[];
  timelineVersion: number;
  /** The joke in one sentence, when an AI wrote the plan. */
  storyline: string | null;
  /** The plan being made, or the last one if it failed. */
  planJob: JobDto | null;
  latestRender: RenderJobDto | null;
  limits: { sources: number; sourceSeconds: number; sourceBytes: number; videoSeconds: number; storageBytes: number; storageUsed: number };
  costs: { analysis: number; plan: number; renderPer15s: number };
  /** What helps the analysis on this server. */
  ai: { watches: boolean; listens: boolean };
}

/** A new source, and the mashup it is in: its file can be sent. */
export interface SourceCreatedDto {
  sourceId: string;
  mashup: MashupDto;
}

/** What saving the timeline answers: its new version, and the clips as they are kept. */
export interface TimelineDto {
  version: number;
  clips: TimelineClip[];
}

/** How long the clips run together, the way `computeTimeline` lays them out. */
export function clipsTotalMs(clips: Pick<TimelineClipInput, 'durationMs' | 'transition'>[]): number {
  return clips.reduce((at, c, i) => at + c.durationMs - (i > 0 && c.transition !== 'cut' ? TRANSITION_MS : 0), 0);
}

