import { z } from 'zod';
import { ASPECT_RATIO_KEYS, CAPTION_FONT_KEYS, CAPTION_POSITIONS, MAX_CAPTION_SIZE, MUSIC_TRACK_KEYS, TRANSITIONS } from './constants';
import { VIDEO_LANGUAGES, type VideoLanguage } from './languages';
import type { JobDto, MediaRef, ProjectDto, RenderJobDto } from './dto';
import type { CopilotDto } from './mashup-copilot';
import { type VideoSettings, videoSettingsPatchSchema } from './schemas';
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
/** The kinds there is something ready to say about. */
export type LabelledCategory = Exclude<MomentCategory, 'talking' | 'other'>;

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

/** A place in a source's own picture: 0,0 its top left corner, 1,1 its bottom right. */
export const spotSchema = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).strict();
export type Spot = z.infer<typeof spotSchema>;

/** A stretch of a source worth cutting out. */
export interface Moment {
  id: string;
  sourceId: string;
  startMs: number;
  endMs: number;
  /** The heart of it (the loudest, busiest point): a shorter cut stays around this. */
  peakMs: number;
  /** Where in the picture it happens, at its heart; null when nothing stands out. */
  focus: Spot | null;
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

/**
 * What the picture does: a slow push in, a sudden one on the big moment, slow motion as it
 * happens, a jolt, or holding the last picture.
 */
export const CLIP_EFFECTS = ['none', 'zoom', 'punch', 'slowmo', 'shake', 'freeze'] as const;
export type ClipEffect = (typeof CLIP_EFFECTS)[number];
/** Drawn on the picture around, or pointing at, the clip's spot. */
export const CLIP_MARKS = ['none', 'circle', 'arrow'] as const;
export type ClipMark = (typeof CLIP_MARKS)[number];
/** How a caption is written: like the video's others, as a meme across the top, or shouted. */
export const CAPTION_LOOKS = ['plain', 'meme', 'shout'] as const;
export type CaptionLook = (typeof CAPTION_LOOKS)[number];
/** Who says a clip's line: the commentator, or the one who answers. */
export const LINE_SPEAKERS = ['a', 'b'] as const;
export type LineSpeaker = (typeof LINE_SPEAKERS)[number];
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
/** The longest line somebody says over a clip. */
export const MAX_SAY = 160;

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
    /** Where to look: the frame, the zooms and the mark go there. Null: the middle. */
    spot: spotSchema.nullable().default(null),
    mark: z.enum(CLIP_MARKS).default('none'),
    /** An instant replay: the picture says so. */
    replay: z.boolean().default(false),
    look: z.enum(CAPTION_LOOKS).default('plain'),
    /** Said over the clip by a commentator, and by which one. */
    say: z.string().trim().max(MAX_SAY).default(''),
    by: z.enum(LINE_SPEAKERS).default('a'),
  })
  .strict();
export type TimelineClipInput = z.infer<typeof timelineClipSchema>;
export type TimelineClip = TimelineClipInput & { id: string };
/** A clip with nothing done to it. */
export const PLAIN_CLIP = { caption: '', transition: 'cut', speed: 1, effect: 'none', sound: 'none', volume: 1, fit: 'fill', role: null, spot: null, mark: 'none', replay: false, look: 'plain', say: '', by: 'a' } as const satisfies Partial<TimelineClipInput>;

type Timed = Pick<TimelineClipInput, 'durationMs' | 'speed' | 'effect'>;
/** How long a clip's picture moves before it freezes. */
export const movingMs = (c: Pick<Timed, 'durationMs' | 'effect'>) => (c.effect === 'freeze' ? Math.max(200, c.durationMs - FREEZE_MS) : c.durationMs);
/** Slow motion: after this share of the clip, at this share of its speed. */
export const SLOWMO = { after: 0.45, rate: 0.4 } as const;
/** How fast a clip goes through its source on the whole. */
export const paceOf = (c: Pick<Timed, 'speed' | 'effect'>) => c.speed * (c.effect === 'slowmo' ? SLOWMO.after + (1 - SLOWMO.after) * SLOWMO.rate : 1);
/** How fast it goes `atMs` into the clip. */
export const speedAt = (c: Timed, atMs: number) => c.speed * (c.effect === 'slowmo' && atMs >= movingMs(c) * SLOWMO.after ? SLOWMO.rate : 1);
/** How much of its source a clip uses up. */
export const sourceSpanMs = (c: Timed) => Math.round(movingMs(c) * paceOf(c));
/** Where in its source a clip is, `atMs` into the clip. */
export const sourceAtMs = (c: Timed & { fromMs: number }, atMs: number) => {
  const at = Math.max(0, atMs);
  const quick = c.effect === 'slowmo' ? Math.min(at, movingMs(c) * SLOWMO.after) : at;
  return c.fromMs + Math.min(sourceSpanMs(c), (quick + (at - quick) * SLOWMO.rate) * c.speed);
};
/** How long a clip can run on `spanMs` of its source. */
export const lengthOnMs = (c: Pick<Timed, 'speed' | 'effect'>, spanMs: number) => Math.floor(spanMs / paceOf(c)) + (c.effect === 'freeze' ? FREEZE_MS : 0);

/** Where a video is edited: a mashup of the creator's own footage has its own editor. */
export const editorPath = (p: { id: string; mashup: boolean }) => (p.mashup ? `/studio/mashup/${p.id}` : `/studio/video/${p.id}`);

/** The big moment of a clip with a sudden zoom or a jolt, as a share of its length. */
export const HIT_AT = 0.55;
export const hitAtMs = (c: Pick<Timed, 'durationMs' | 'effect'>) => Math.round(movingMs(c) * HIT_AT);
/** When a clip's sound effect plays: as it starts, or as its effect strikes. */
export const clipSoundAtMs = (c: Pick<Timed, 'durationMs' | 'effect'>) =>
  c.effect === 'freeze' ? movingMs(c) : c.effect === 'punch' || c.effect === 'shake' ? hitAtMs(c) : c.effect === 'slowmo' ? Math.round(movingMs(c) * SLOWMO.after) : 40;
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
  return { ...clip, fromMs, durationMs: Math.max(MIN_CLIP_MS, lengthOnMs(clip, sourceMs)) };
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

/** How the commentator talks. */
export const COMMENTARY_STYLES = ['deadpan', 'hype', 'sarcastic', 'elder'] as const;
export type CommentaryStyle = (typeof COMMENTARY_STYLES)[number];
/** Nobody talks over the clips, one commentator, or two who answer each other. */
export const VOICE_PLANS = ['none', 'one', 'two'] as const;
export type VoicePlan = (typeof VOICE_PLANS)[number];

/** The mashup's own choices; how it looks and sounds is in its video settings. */
const choiceFields = {
  mode: z.enum(MASHUP_MODES),
  comedy: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  targetSec: z.number().int().min(6).max(60),
  /** A ready-made comedy format (`FORMAT_KEYS`), or `own:<id>` for one the creator saved. Null: just the mode. */
  format: z.string().max(80).nullable(),
  voices: z.enum(VOICE_PLANS),
  style: z.enum(COMMENTARY_STYLES),
};
export const mashupChoicesSchema = z.object({ ...choiceFields, format: choiceFields.format.default(null), voices: choiceFields.voices.default('none'), style: choiceFields.style.default('sarcastic') });
export type MashupChoices = z.infer<typeof mashupChoicesSchema>;
export const DEFAULT_CHOICES: MashupChoices = { mode: 'similar', comedy: 2, targetSec: 15, format: null, voices: 'none', style: 'sarcastic' };

export const createMashupSchema = z.object({
  title: z.string().trim().max(80).optional(),
  language: z.enum(VIDEO_LANGUAGES),
  aspectRatio: z.enum(ASPECT_RATIO_KEYS as [string, ...string[]]),
});
export type CreateMashupInput = z.infer<typeof createMashupSchema>;

/** How big a language's captions are beside English ones: most say the same in longer words. */
const CAPTION_SHARE: Record<VideoLanguage, number> = { en: 1, am: 0.8, om: 0.86, ar: 1, fr: 0.88, es: 0.9 };
/**
 * How big a mashup's captions start out. They are the joke, so bigger than a narrated video's;
 * a wide frame has less height for them.
 */
export const mashupCaptionSize = (aspectRatio: string, language: VideoLanguage) => Math.round((aspectRatio === '16:9' ? 84 : 150) * CAPTION_SHARE[language]);

/** The video settings a mashup uses: no players or looks here. */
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
    voiceEnabled: z.boolean(),
    voiceId: videoSettingsPatchSchema.shape.voiceId,
    rivalVoiceId: videoSettingsPatchSchema.shape.rivalVoiceId,
    voiceVolume: z.number().min(0).max(1.5),
  })
  .partial()
  .strict();
export type MashupSettings = z.infer<typeof mashupSettingsPatchSchema>;
export const updateMashupSchema = z
  .object({ title: z.string().trim().min(1).max(80), choices: z.object(choiceFields).partial(), settings: mashupSettingsPatchSchema })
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
  youtube: { url: string; channel: string | null; durationMs: number | null; /** Its channel lets others reuse it, with credit. */ reusable: boolean } | null;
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
  /** The timeline's lines that have been spoken, in the voices chosen now. */
  voices: VoiceLineDto[];
  /** Lines being spoken, or the last try if it failed. */
  voiceJob: JobDto | null;
  /** The conversation with the copilot. */
  copilot: CopilotDto;
  latestRender: RenderJobDto | null;
  limits: { sources: number; sourceSeconds: number; sourceBytes: number; videoSeconds: number; storageBytes: number; storageUsed: number };
  costs: { analysis: number; plan: number; renderPer15s: number; voice: number };
  /** What helps on this server: an AI that watches, one that writes down what is said, one that writes; and whether this video's language has a voice like a person's. */
  ai: { watches: boolean; listens: boolean; writes: boolean; speaks: boolean };
}

/** A line of the timeline that has its voice: how it sounds. */
export interface VoiceLineDto {
  by: LineSpeaker;
  text: string;
  audio: MediaRef;
  durationMs: number;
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
  voices: VoiceLineDto[];
}

/** How long the clips run together, the way `computeTimeline` lays them out. */
export function clipsTotalMs(clips: Pick<TimelineClipInput, 'durationMs' | 'transition'>[]): number {
  return clips.reduce((at, c, i) => at + c.durationMs - (i > 0 && c.transition !== 'cut' ? TRANSITION_MS : 0), 0);
}

