import { z } from 'zod';
import { VIDEO_LANGUAGES } from './languages';
import {
  ASPECT_RATIO_KEYS,
  CAPTION_FONT_KEYS,
  CAPTION_POSITIONS,
  CHALLENGE_TYPES,
  CONTENT_TYPES,
  HUMOR_STYLES,
  LANGUAGES,
  MAX_CAPTION_SIZE,
  MUSIC_TRACK_KEYS,
  PITCH_MOMENTS,
  REACTION_KINDS,
  REPORT_REASONS,
  TRANSITIONS,
  VIDEO_DURATIONS,
  VIDEO_FORMATS,
  VIDEO_LOOKS,
  VISUAL_STYLE_KEYS,
  MY_VOICE,
  VOICE_IDS,
  CELEBRATIONS,
  SIM_CAMERAS,
  ANIMATED_SCENES,
  FAN_SCENES,
  SCENE_VISUALS,
  SCREEN_TEXTS,
  AUTO_VOICE,
  CHANT_PACES,
  CHANT_PARTS,
  MAX_CHANT_CHARS,
  MAX_CHANT_LINES,
  MAX_CHANT_TIMES,
  MAX_LINE_CHARS,
  MAX_LINES,
  SPEAKERS,
} from './constants';
import { shootoutPartSchema } from './shootout';
import { CHANT_MAX_MS, chantMs } from './chant';
import { safeNextPath } from './links';
import { isWeek, MAX_LEAGUE_NAME, MAX_PREDICTED_GOALS } from './predictions';

const id = z.string().min(1).max(64);
const tuple = <T extends readonly [string, ...string[]]>(v: T) => z.enum(v);

export const languageSchema = tuple(LANGUAGES);
export const humorStyleSchema = tuple(HUMOR_STYLES);
export const intensitySchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export const contentTypeSchema = tuple(CONTENT_TYPES);

/* ------------------------------------------------------------------ auth */

export const usernameSchema = z
  .string()
  .trim()
  .min(3, 'At least 3 characters')
  .max(24, 'At most 24 characters')
  .regex(/^[a-zA-Z0-9_]+$/, 'Letters, numbers and underscores only')
  .transform((v) => v.toLowerCase());

export const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(128, 'At most 128 characters')
  .refine((v) => /[A-Za-z]/.test(v) && /[0-9]/.test(v), 'Mix letters and numbers');

export const registerSchema = z.object({
  email: z.email('Enter a valid email').max(254).transform((v) => v.toLowerCase().trim()),
  username: usernameSchema,
  displayName: z.string().trim().min(1, 'Tell us what to call you').max(40),
  password: passwordSchema,
  acceptTerms: z.literal(true, { message: 'Please accept the community rules' }),
  /** Where they were heading (a shared post's reply): carried by the confirmation link, which may open in another browser. */
  next: z.string().optional().transform((v) => safeNextPath(v) ?? undefined),
});
export type RegisterInput = z.input<typeof registerSchema>;

/** A code from an authenticator app (six digits) or a backup code (ten letters and digits), typed any way. */
export const secondStepCode = z
  .string()
  .max(40)
  .transform((v) => v.toLowerCase().replace(/[^a-z0-9]/g, ''))
  .pipe(z.string().regex(/^(\d{6}|[a-z0-9]{10})$/, 'Enter the six digits your app shows'));
export const secondStepSchema = z.object({ code: secondStepCode });
export const secondStepSetupSchema = z.object({
  /** Not for someone who signs in with Telegram: they confirm there. */
  password: z.string().max(128).optional(),
  /** To move to a new phone: a code from the old one, or a backup code. */
  code: secondStepCode.optional(),
});

export const loginSchema = z.object({
  email: z.email('Enter a valid email').transform((v) => v.toLowerCase().trim()),
  password: z.string().min(1, 'Enter your password').max(128),
  /** They came from Telegram and said they already have an account: connect the two. */
  connectTelegram: z.boolean().optional(),
});
export type LoginInput = z.input<typeof loginSchema>;

/** Where someone was heading when they left for Telegram. */
export const telegramStartSchema = z.object({ next: z.string().optional().transform((v) => safeNextPath(v) ?? undefined) });

/** The last step for someone new: Telegram said who they are, and they choose how fans will see them. */
export const telegramSignUpSchema = z.object({
  displayName: z.string().trim().min(1, 'Tell us what to call you').max(40),
  username: usernameSchema,
  /** News from SceneAi in their Telegram. */
  messages: z.boolean(),
  acceptTerms: z.literal(true, { message: 'Please accept the community rules' }),
});
export type TelegramSignUpInput = z.input<typeof telegramSignUpSchema>;

/** What someone without a password confirms through Telegram instead. */
export const TELEGRAM_CONFIRMS = ['email', 'delete', 'second-step'] as const;
export type TelegramConfirm = (typeof TELEGRAM_CONFIRMS)[number];

/** Why a trip to Telegram ended without what the person wanted; the page they return to explains it. */
export const TELEGRAM_PROBLEMS = ['cancelled', 'expired', 'failed', 'busy', 'suspended', 'taken', 'other'] as const;
export type TelegramProblem = (typeof TELEGRAM_PROBLEMS)[number];

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordSchema,
});

export const emailChangeSchema = z.object({
  newEmail: z.email('Enter a valid email').max(254),
  /** Left out by someone without a password, who confirmed through Telegram instead. */
  password: z.string().min(1).max(200).optional(),
});

export const deleteAccountSchema = z.object({
  /** Left out by someone without a password, who confirmed through Telegram instead. */
  password: z.string().min(1).max(128).optional(),
  confirm: z.literal('DELETE', { message: 'Type DELETE to confirm' }),
});

/* ------------------------------------------------------------ profile */

export const CONTENT_PREFERENCES = ['memes', 'videos', 'banter', 'predictions', 'match_talk', 'stories'] as const;
export const contentPreferenceSchema = z.enum(CONTENT_PREFERENCES);

export const onboardingSchema = z.object({
  favoriteClubId: id,
  rivalClubIds: z.array(id).min(1, 'Pick at least one rival').max(3, 'Three rivals is plenty'),
  language: languageSchema,
  country: z.string().min(2).max(8),
  humorStyles: z.array(humorStyleSchema).min(1).max(3),
  contentPreferences: z.array(contentPreferenceSchema).min(1).max(6),
});
export type OnboardingInput = z.infer<typeof onboardingSchema>;

export const updateProfileSchema = z.object({
  displayName: z.string().trim().min(1).max(40).optional(),
  bio: z.string().trim().max(240).optional(),
  country: z.string().min(2).max(8).optional(),
  avatarAssetId: id.nullable().optional(),
});
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const notificationSettingsSchema = z.object({
  comments: z.boolean(),
  reactions: z.boolean(),
  follows: z.boolean(),
  challenges: z.boolean(),
  renders: z.boolean(),
  matchReminders: z.boolean(),
  /** A friend made something for them, or answered theirs. */
  replies: z.boolean(),
  /** Prediction leagues: guess before kick-off, the week's result, a new member. */
  predictions: z.boolean(),
  email: z.boolean(),
});
export type NotificationSettings = z.infer<typeof notificationSettingsSchema>;

export const updatePreferencesSchema = z.object({
  language: languageSchema.optional(),
  favoriteClubId: id.optional(),
  rivalClubIds: z.array(id).min(1).max(3).optional(),
  humorStyles: z.array(humorStyleSchema).min(1).max(3).optional(),
  defaultIntensity: intensitySchema.optional(),
  contentPreferences: z.array(contentPreferenceSchema).min(1).max(6).optional(),
  notifications: notificationSettingsSchema.partial().optional(),
  profileVisibility: z.enum(['public', 'followers']).optional(),
  showClubOnProfile: z.boolean().optional(),
});
export type UpdatePreferencesInput = z.infer<typeof updatePreferencesSchema>;

/* ------------------------------------------------------------- studio */

export const studioContextSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }),
  z.object({ kind: z.literal('fixture'), fixtureId: id }),
  z.object({ kind: z.literal('custom'), note: z.string().trim().min(3).max(280) }),
]);
export type StudioContext = z.infer<typeof studioContextSchema>;

export const generateIdeasSchema = z.object({
  clubId: id,
  rivalClubId: id,
  contentType: contentTypeSchema,
  language: languageSchema,
  humorStyle: humorStyleSchema,
  intensity: intensitySchema,
  context: studioContextSchema,
  count: z.number().int().min(2).max(6).default(4),
});
export type GenerateIdeasInput = z.input<typeof generateIdeasSchema>;

/** Shape the text model must return for each idea. Validated strictly. */
export const aiIdeaSchema = z.object({
  title: z.string().min(1).max(80),
  text: z.string().min(1).max(600),
  memeTop: z.string().max(90),
  memeBottom: z.string().max(90),
  visualConcept: z.string().max(240),
  factRefs: z.array(z.string().max(32)).max(6),
});
export const aiIdeasResponseSchema = z.object({ ideas: z.array(aiIdeaSchema).min(1).max(6) });
export type AiIdea = z.infer<typeof aiIdeaSchema>;

export const MEME_TEMPLATES = ['split_derby', 'headline', 'scoreboard', 'reaction', 'quote_card', 'versus'] as const;
export const memeTemplateSchema = z.enum(MEME_TEMPLATES);
export type MemeTemplate = z.infer<typeof memeTemplateSchema>;

export const MEME_FORMATS = { square: [1080, 1080], portrait: [1080, 1350], story: [1080, 1920] } as const;
export type MemeFormat = keyof typeof MEME_FORMATS;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const memeSpecSchema = z.object({
  template: memeTemplateSchema,
  format: z.enum(['square', 'portrait', 'story']),
  topText: z.string().max(140),
  bottomText: z.string().max(140),
  font: z.enum(CAPTION_FONT_KEYS as [string, ...string[]]),
  textColor: hex,
  strokeColor: hex,
  fontScale: z.number().min(0.5).max(1.8),
  topY: z.number().min(0).max(1),
  bottomY: z.number().min(0).max(1),
  align: z.enum(['left', 'center', 'right']),
  uppercase: z.boolean(),
  primaryColor: hex,
  secondaryColor: hex,
  homeLabel: z.string().max(24),
  awayLabel: z.string().max(24),
  backgroundAssetId: id.nullable(),
  visualStyle: z.enum(VISUAL_STYLE_KEYS as [string, ...string[]]),
  watermark: z.boolean(),
});
export type MemeSpec = z.infer<typeof memeSpecSchema>;

export const saveTextProjectSchema = z.object({
  title: z.string().trim().min(1).max(120),
  contentType: contentTypeSchema,
  language: languageSchema,
  body: z.string().max(2000),
  clubId: id.nullable(),
  rivalClubId: id.nullable(),
  fixtureId: id.nullable(),
  humorStyle: humorStyleSchema.nullable(),
  meme: memeSpecSchema.nullable(),
  sourceGenerationId: id.nullable(),
  /** The post it is made to answer. Left out when saving again: stays as it was. */
  replyToId: id.nullable().optional(),
});
export type SaveTextProjectInput = z.infer<typeof saveTextProjectSchema>;

export const generateImageSchema = z.object({
  prompt: z.string().trim().min(3).max(600),
  visualStyle: z.enum(VISUAL_STYLE_KEYS as [string, ...string[]]),
  format: z.enum(['square', 'portrait', 'story', 'landscape']),
  clubId: id.nullable(),
  rivalClubId: id.nullable(),
});
export type GenerateImageInput = z.infer<typeof generateImageSchema>;

/* -------------------------------------------------------------- video */

export const MOTIONS = ['zoom_in', 'zoom_out', 'pan_left', 'pan_right', 'still'] as const;

/** Which animation a scene plays: a beat (0 set-up, 1 the moment, 2 the reaction) of a pitch moment. */
export const sceneSimulationSchema = z.object({
  /** A pitch moment (with its beat) or a fan scene (beat 0). */
  moment: z.enum(ANIMATED_SCENES),
  beat: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  camera: z.enum(SIM_CAMERAS).default('match'),
  /** A penalty shootout between two friends: this kick (or how it ended) is acted out in place of the moment. */
  shootout: shootoutPartSchema.optional(),
});
export type SceneSimulation = z.infer<typeof sceneSimulationSchema>;

/** One line of a conversation: who says it, and what. */
export const sceneLineSchema = z.object({ speaker: z.enum(SPEAKERS), text: z.string().trim().min(1).max(MAX_LINE_CHARS) });
export type SceneLine = z.infer<typeof sceneLineSchema>;
/** A scene's conversation, in the order it is spoken. */
export const sceneLinesSchema = z.array(sceneLineSchema).min(1).max(MAX_LINES);
/** The words of a conversation as one text (what the scene says, whoever says it). */
export const linesText = (lines: Pick<SceneLine, 'text'>[]) => lines.map((l) => l.text.trim()).filter(Boolean).join(' ').slice(0, 400);

/** One line of a chant: the leader's call, or the whole crowd. */
export const chantLineSchema = z.object({
  by: z.enum(CHANT_PARTS),
  text: z.string().trim().min(1).max(MAX_CHANT_CHARS).refine((s) => /[\p{L}\p{N}]/u.test(s), 'Write a word to shout'),
});
export type ChantLine = z.infer<typeof chantLineSchema>;
/** A fan chant: its lines, how fast the drum goes, and how many times it is sung. It must fit in one scene. */
export const chantSchema = z
  .object({
    lines: z.array(chantLineSchema).min(1).max(MAX_CHANT_LINES),
    pace: z.enum(CHANT_PACES).default('steady'),
    times: z.number().int().min(1).max(MAX_CHANT_TIMES).default(1),
  })
  .refine((c) => chantMs(c) <= CHANT_MAX_MS, { message: 'This chant is too long for one scene. Shorten a line, or repeat it fewer times.', path: ['lines'] });
export type Chant = z.infer<typeof chantSchema>;
/** The words of a chant as one text (what the scene says). */
export const chantText = (c: { lines: Pick<ChantLine, 'text'>[] }) => c.lines.map((l) => l.text.trim()).filter(Boolean).join(' ').slice(0, 400);

/**
 * What a voice-over sounds like over time, worked out when it is made or recorded: how
 * loud it is (a digit 0–9, `rate` times a second), which moves the mouths, and when each
 * line of a conversation is spoken (ms; empty for a recording, where the pauses tell).
 */
export const voiceSpeechSchema = z.object({
  rate: z.number().int().min(1).max(100),
  loudness: z.string().regex(/^\d*$/).max(9000),
  spans: z.array(z.object({ fromMs: z.number().min(0), toMs: z.number().min(0) })).max(MAX_LINES),
});
export type VoiceSpeech = z.infer<typeof voiceSpeechSchema>;

export const sceneSchema = z.object({
  id: id,
  order: z.number().int().min(0),
  durationMs: z.number().int().min(1500).max(20000),
  narration: z.string().max(400),
  caption: z.string().max(160),
  visualPrompt: z.string().max(600),
  motion: z.enum(MOTIONS),
  transition: z.enum(TRANSITIONS),
  imageAssetId: id.nullable(),
  voiceAssetId: id.nullable(),
  /** An animated scene (a beat of a pitch moment); its picture is the poster frame. */
  simulation: sceneSimulationSchema.nullable().default(null),
  /** Its voice-over is the fan's own recording (kept when the script or the voice changes). */
  ownVoice: z.boolean().default(false),
  /** A conversation between the fan and a rival, spoken in two voices (null: one narrator reads `narration`). */
  lines: sceneLinesSchema.nullable().default(null),
  /** A fan chant, called by a leader and shouted by the crowd on a drum's beat (a scene has a conversation or a chant, never both). */
  chant: chantSchema.nullable().default(null),
});
export type Scene = z.infer<typeof sceneSchema>;

/** Every video setting, without defaults (see videoSettingsSchema and videoSettingsPatchSchema). */
const videoSettingsFields = {
  aspectRatio: z.enum(ASPECT_RATIO_KEYS as [string, ...string[]]),
  voiceId: z.enum([MY_VOICE, ...VOICE_IDS] as [string, ...string[]]),
  voiceEnabled: z.boolean(),
  voiceVolume: z.number().min(0).max(1.5),
  musicTrack: z.enum(MUSIC_TRACK_KEYS as [string, ...string[]]),
  musicVolume: z.number().min(0).max(1),
  captionsEnabled: z.boolean(),
  captionFont: z.enum(CAPTION_FONT_KEYS as [string, ...string[]]),
  captionPosition: z.enum(CAPTION_POSITIONS),
  captionSize: z.number().int().min(36).max(MAX_CAPTION_SIZE),
  captionColor: hex,
  captionHighlight: hex,
  backgroundColor: hex,
  visualStyle: z.enum(VISUAL_STYLE_KEYS as [string, ...string[]]),
  watermark: z.boolean(),
  look: z.enum(VIDEO_LOOKS),
  /** The fan's player in pitch moments: their shirt number (null: picked for the video). */
  heroNumber: z.number().int().min(1).max(99).nullable(),
  /** How the fan's player celebrates in pitch moments. */
  celebration: z.enum(CELEBRATIONS),
  /** Sound effects in animated scenes: kicks, the net, the whistle, the crowd. */
  soundEffects: z.boolean(),
  soundVolume: z.number().min(0).max(1.5),
  /** The fan's banner (an uploaded picture), hung in every animated scene; never on a person. */
  bannerAssetId: id.nullable(),
  /** How scenes without a picture get their visual: animated from their words (free) or AI pictures. */
  visuals: z.enum(SCENE_VISUALS),
  /** Matchday look: every overlay, or captions only (no ticker, labels, VAR stamp or "tag a rival"). */
  screenText: z.enum(SCREEN_TEXTS),
  /** The rival's voice in conversations: `auto` (the language's other voice) or a built-in one. */
  rivalVoiceId: z.enum([AUTO_VOICE, ...VOICE_IDS] as [string, ...string[]]),
  /** Speech bubbles beside whoever speaks, in place of the scene's caption. */
  speechBubbles: z.boolean(),
  /** The creator's own fan (My fan) plays the lead on their side, once they have designed one. */
  myFan: z.boolean(),
};

/** A video's full settings. Settings added later have defaults, so videos saved before them still load. */
export const videoSettingsSchema = z.object({
  ...videoSettingsFields,
  look: videoSettingsFields.look.default('matchday'),
  heroNumber: videoSettingsFields.heroNumber.default(null),
  celebration: videoSettingsFields.celebration.default('auto'),
  soundEffects: videoSettingsFields.soundEffects.default(true),
  soundVolume: videoSettingsFields.soundVolume.default(1),
  bannerAssetId: videoSettingsFields.bannerAssetId.default(null),
  visuals: videoSettingsFields.visuals.default('animated'),
  screenText: videoSettingsFields.screenText.default('full'),
  rivalVoiceId: videoSettingsFields.rivalVoiceId.default(AUTO_VOICE),
  speechBubbles: videoSettingsFields.speechBubbles.default(true),
  myFan: videoSettingsFields.myFan.default(true),
});
/**
 * An edit: only the settings sent, and no defaults. (A `.partial()` of the full schema
 * fills in the defaults of fields an edit didn't send, which reset the look and the number.)
 */
export const videoSettingsPatchSchema = z.object(videoSettingsFields).partial();
export type VideoSettings = z.infer<typeof videoSettingsSchema>;

/** Prediction leagues. */
export const leagueNameSchema = z.string().trim().min(2, 'Give your league a name').max(MAX_LEAGUE_NAME);
export const createPredictionLeagueSchema = z.object({ name: leagueNameSchema, competitionId: id });
export type CreatePredictionLeagueInput = z.infer<typeof createPredictionLeagueSchema>;
const goals = z.number().int().min(0).max(MAX_PREDICTED_GOALS);
export const guessSchema = z.object({ homeScore: goals, awayScore: goals });
export const weekSchema = z.string().refine(isWeek, 'Unknown week');
export const teaseSchema = z.object({ leagueId: id, week: weekSchema, friendId: id });
export type TeaseInput = z.infer<typeof teaseSchema>;

export const createVideoProjectSchema = z.object({
  idea: z.string().trim().min(8, 'Give the AI a little more to work with').max(600),
  format: z.enum(VIDEO_FORMATS),
  durationSec: z.union(VIDEO_DURATIONS.map((d) => z.literal(d)) as unknown as [z.ZodLiteral<15>, z.ZodLiteral<30>, z.ZodLiteral<45>, z.ZodLiteral<60>]),
  language: languageSchema,
  humorStyle: humorStyleSchema,
  aspectRatio: z.enum(ASPECT_RATIO_KEYS as [string, ...string[]]),
  clubId: id.nullable(),
  rivalClubId: id.nullable(),
  fixtureId: id.nullable(),
  /** The post it is made to answer. */
  replyToId: id.nullable().optional(),
  /** About a friend who came last in a prediction league: which one, in which week, and who. */
  tease: teaseSchema.nullable().optional(),
});
export type CreateVideoProjectInput = z.infer<typeof createVideoProjectSchema>;

/** Shape the text model must return for a script + storyboard. */
export const aiStoryboardSchema = z.object({
  title: z.string().min(1).max(80),
  logline: z.string().min(1).max(240),
  scenes: z
    .array(
      z.object({
        narration: z.string().min(1).max(400),
        caption: z.string().min(1).max(160),
        visualPrompt: z.string().min(1).max(600),
        durationSec: z.number().min(2).max(15),
        motion: z.enum(MOTIONS),
        transition: z.enum(TRANSITIONS),
        /** This scene is animated football action (a labelled cartoon simulation) instead of a picture. */
        pitchMoment: z.enum(PITCH_MOMENTS).nullable().optional(),
        /** This scene is an animated fan scene off the pitch (watching, arguing, travelling, celebrating). */
        fanScene: z.enum(FAN_SCENES).nullable().optional(),
        /** A conversation, spoken by two characters (the scene's narration is then the same words). */
        lines: z.array(z.object({ speaker: z.enum(SPEAKERS), text: z.string().min(1).max(MAX_LINE_CHARS) })).max(MAX_LINES).nullable().optional(),
        /** A fan chant: a leader calls, the crowd answers, on the drum's beat (the scene's narration is then the same words). */
        chant: z.object({ lines: z.array(z.object({ by: z.enum(CHANT_PARTS), text: z.string().min(1).max(MAX_CHANT_CHARS) })).min(1).max(MAX_CHANT_LINES), pace: z.enum(CHANT_PACES) }).nullable().optional(),
      }),
    )
    .min(2)
    .max(12),
  factRefs: z.array(z.string().max(32)).max(6),
});
export type AiStoryboard = z.infer<typeof aiStoryboardSchema>;

export const updateVideoProjectSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  settings: videoSettingsPatchSchema.optional(),
});

/** Adds an animated scene after a scene, or at the end: a pitch moment (three scenes) or a fan scene (one). */
export const addMomentSchema = z.object({
  moment: z.enum(ANIMATED_SCENES),
  afterSceneId: id.nullable(),
  /** The two fans talk (coffee house, sofa, studio, minibus): the scene comes with a conversation to edit. */
  talk: z.boolean().optional(),
  /** The crowd chants (the stand, the street): the scene comes with a chant to edit. */
  chant: z.boolean().optional(),
});

/**
 * Animates a scene in place: the animation named, or (with none) the one that shows what
 * the scene's words are about. A fan scene's beat is always 0; a pitch moment's defaults to 1.
 */
export const animateSceneSchema = z.object({
  moment: z.enum(ANIMATED_SCENES).optional(),
  beat: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
});
export type AnimateSceneInput = z.infer<typeof animateSceneSchema>;

export const updateSceneSchema = z.object({
  durationMs: z.number().int().min(1500).max(20000).optional(),
  narration: z.string().max(400).optional(),
  caption: z.string().max(160).optional(),
  visualPrompt: z.string().max(600).optional(),
  motion: z.enum(MOTIONS).optional(),
  transition: z.enum(TRANSITIONS).optional(),
  imageAssetId: id.nullable().optional(),
  /** How an animated scene is framed (ignored for picture scenes). */
  camera: z.enum(SIM_CAMERAS).optional(),
  /** A conversation in place of the narration; null: back to one narrator, reading the same words. */
  lines: sceneLinesSchema.nullable().optional(),
  /** A fan chant in place of the narration; null: back to one narrator, reading the same words. */
  chant: chantSchema.nullable().optional(),
});
export type UpdateSceneInput = z.infer<typeof updateSceneSchema>;

export const reorderScenesSchema = z.object({ sceneIds: z.array(id).min(1).max(12) });
export const addSceneSchema = z.object({ afterSceneId: id.nullable() });

/* ---------------------------------------------------------- community */

export const createPostSchema = z
  .object({
    body: z.string().trim().max(1000),
    projectId: id.nullable().optional(),
    communityId: id.nullable().optional(),
    fixtureId: id.nullable().optional(),
    /** What it is in: a video's own language, for one that is posted. */
    language: z.enum(VIDEO_LANGUAGES),
    /** A creation made to answer a post is posted as its answer, unless this is false. */
    asReply: z.boolean().optional(),
    /** A friend it is for: someone who follows the author. They are told, and it is their turn. */
    sendToId: id.nullable().optional(),
  })
  .refine((v) => v.body.length > 0 || !!v.projectId, { message: 'Write something or attach a creation' });
export type CreatePostInput = z.infer<typeof createPostSchema>;

export const createCommentSchema = z.object({
  body: z.string().trim().min(1, 'Say something').max(500),
  parentId: id.nullable().optional(),
});

export const reactSchema = z.object({ kind: z.enum(REACTION_KINDS) });

export const reportSchema = z.object({
  targetType: z.enum(['post', 'comment', 'user']),
  targetId: id,
  reason: z.enum(REPORT_REASONS),
  details: z.string().trim().max(500).optional(),
});
export type ReportInput = z.infer<typeof reportSchema>;

export const createCommunitySchema = z.object({
  name: z.string().trim().min(3).max(60),
  slug: z
    .string()
    .trim()
    .min(3)
    .max(40)
    .regex(/^[a-z0-9-]+$/, 'Lowercase letters, numbers and dashes'),
  description: z.string().trim().max(400),
  clubId: id.nullable(),
  visibility: z.enum(['public', 'private']),
});

/* --------------------------------------------------------- challenges */

export const createChallengeSchema = z
  .object({
    title: z.string().trim().min(4).max(100),
    description: z.string().trim().max(1000),
    rules: z.string().trim().max(2000),
    type: z.enum(CHALLENGE_TYPES),
    fixtureId: id.nullable(),
    communityId: id.nullable(),
    homeClubId: id.nullable(),
    awayClubId: id.nullable(),
    opensAt: z.coerce.date(),
    submissionClosesAt: z.coerce.date(),
    votingClosesAt: z.coerce.date().nullable(),
    prizePoints: z.number().int().min(0).max(5000),
  })
  .refine((v) => v.submissionClosesAt > v.opensAt, { message: 'Submissions must close after opening', path: ['submissionClosesAt'] })
  .refine((v) => v.type === 'score_prediction' || (v.votingClosesAt && v.votingClosesAt > v.submissionClosesAt), {
    message: 'Voting must close after submissions close',
    path: ['votingClosesAt'],
  })
  .refine((v) => v.type !== 'score_prediction' || !!v.fixtureId, { message: 'Predictions need a fixture', path: ['fixtureId'] });
export type CreateChallengeInput = z.input<typeof createChallengeSchema>;

export const submitEntrySchema = z.union([
  z.object({ kind: z.literal('post'), postId: id }),
  z.object({
    kind: z.literal('prediction'),
    homeScore: z.number().int().min(0).max(20),
    awayScore: z.number().int().min(0).max(20),
  }),
]);
export type SubmitEntryInput = z.infer<typeof submitEntrySchema>;

export const voteSchema = z.object({ entryId: id });

/* ------------------------------------------------------------ billing */

export const checkoutSchema = z.object({
  product: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('plan'), planCode: z.string().min(1).max(32), interval: z.enum(['month']) }),
    z.object({ kind: z.literal('credit_pack'), packCode: z.string().min(1).max(32) }),
  ]),
  provider: z.enum(['chapa', 'stripe']),
});
export type CheckoutInput = z.infer<typeof checkoutSchema>;

/* -------------------------------------------------------------- admin */

export const adminGrantCreditsSchema = z.object({
  userId: id,
  amount: z.number().int().min(-100000).max(100000).refine((v) => v !== 0, 'Amount cannot be zero'),
  reason: z.string().trim().min(3).max(200),
});

export const adminUpdatePlanSchema = z.object({
  name: z.string().trim().min(2).max(40).optional(),
  priceEtbCents: z.number().int().min(0).max(100_000_000).optional(),
  priceUsdCents: z.number().int().min(0).max(1_000_000).optional(),
  monthlyCredits: z.number().int().min(0).max(1_000_000).optional(),
  dailyTextGenerations: z.number().int().min(0).max(100_000).optional(),
  dailyVideoSearches: z.number().int().min(0).max(100_000).optional(),
  maxVideoSeconds: z.number().int().min(0).max(60).optional(),
  active: z.boolean().optional(),
});

export const adminUpdateCostSchema = z.object({ credits: z.number().int().min(0).max(10_000) });

export const adminResolveReportSchema = z.object({
  action: z.enum(['dismiss', 'remove_content', 'suspend_user']),
  note: z.string().trim().max(500).optional(),
});

export const adminUpdateUserSchema = z.object({
  role: z.enum(['USER', 'MODERATOR', 'ADMIN']).optional(),
  suspended: z.boolean().optional(),
});
