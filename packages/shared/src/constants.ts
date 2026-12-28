/**
 * Product-wide constants shared by web, API and worker.
 * Values here are part of the API contract — change with care.
 */

export const LANGUAGES = ['en', 'am'] as const;
export type Language = (typeof LANGUAGES)[number];
export const LANGUAGE_LABELS: Record<Language, { label: string; native: string }> = {
  en: { label: 'English', native: 'English' },
  am: { label: 'Amharic', native: 'አማርኛ' },
};

export const HUMOR_STYLES = [
  'funny',
  'sarcastic',
  'savage_friendly',
  'dramatic',
  'absurd',
  'clever',
  'meme',
] as const;
export type HumorStyle = (typeof HUMOR_STYLES)[number];
export const HUMOR_STYLE_META: Record<HumorStyle, { label: string; blurb: string }> = {
  funny: { label: 'Funny', blurb: 'Light, warm, laugh-out-loud' },
  sarcastic: { label: 'Sarcastic', blurb: 'Dry wit with a raised eyebrow' },
  savage_friendly: { label: 'Savage but friendly', blurb: 'Sharp jabs, no real harm' },
  dramatic: { label: 'Dramatic', blurb: 'Soap-opera stakes for a corner kick' },
  absurd: { label: 'Absurd', blurb: 'Surreal, ridiculous, unexpected' },
  clever: { label: 'Clever', blurb: 'Wordplay and smart observations' },
  meme: { label: 'Meme-style', blurb: 'Internet-native, punchy, shareable' },
};

/** 1 = friendly jab, 2 = spicy, 3 = full derby (still within community rules). */
export const INTENSITIES = [1, 2, 3] as const;
export type Intensity = (typeof INTENSITIES)[number];
export const INTENSITY_META: Record<Intensity, { label: string; blurb: string }> = {
  1: { label: 'Friendly jab', blurb: 'Family-group-chat safe' },
  2: { label: 'Spicy', blurb: 'Your rival will feel it' },
  3: { label: 'Full derby', blurb: 'Maximum heat, zero hate' },
};

export const CONTENT_TYPES = [
  'meme',
  'caption',
  'rivalry_joke',
  'banter',
  'club_comparison',
  'matchday_poster',
  'reaction',
  'quote',
  'comedy_concept',
  'social_post',
] as const;
export type ContentType = (typeof CONTENT_TYPES)[number];
export const CONTENT_TYPE_META: Record<ContentType, { label: string; blurb: string; visual: boolean }> = {
  meme: { label: 'Meme', blurb: 'Top text, bottom text, eternal glory', visual: true },
  caption: { label: 'Funny caption', blurb: 'One line that lands', visual: false },
  rivalry_joke: { label: 'Rivalry joke', blurb: 'Setup, punchline, rival in tears', visual: false },
  banter: { label: 'Savage banter', blurb: 'Group-chat ammunition', visual: false },
  club_comparison: { label: 'Club comparison', blurb: 'Us vs them, scientifically biased', visual: true },
  matchday_poster: { label: 'Matchday poster', blurb: 'Hype the fixture', visual: true },
  reaction: { label: 'Reaction graphic', blurb: 'For the moment after the whistle', visual: true },
  quote: { label: 'Football quote', blurb: 'Fake-profound wisdom', visual: true },
  comedy_concept: { label: 'Comedy concept', blurb: 'A short sketch idea', visual: false },
  social_post: { label: 'Social post', blurb: 'Ready to paste anywhere', visual: false },
};

export const VIDEO_FORMATS = [
  'football_comedy',
  'derby_roast',
  'funny_story',
  'cartoon_skit',
  'matchday_promo',
  'reaction_video',
  'meme_animation',
  'character_episode',
  'fan_chant',
] as const;
export type VideoFormat = (typeof VIDEO_FORMATS)[number];
export const VIDEO_FORMAT_META: Record<VideoFormat, { label: string; blurb: string }> = {
  football_comedy: { label: 'Football comedy', blurb: 'Quick-fire bits about the beautiful game' },
  derby_roast: { label: 'Derby roast', blurb: 'Roast the rival, scene by scene' },
  funny_story: { label: 'Funny football story', blurb: 'A tiny tale with a twist ending' },
  cartoon_skit: { label: 'Cartoon skit', blurb: 'Illustrated characters, big reactions' },
  matchday_promo: { label: 'Matchday promo', blurb: 'Build the hype before kick-off' },
  reaction_video: { label: 'Reaction video', blurb: 'The emotional rollercoaster, replayed' },
  meme_animation: { label: 'Meme animation', blurb: 'Your meme, now with motion' },
  character_episode: { label: 'Character episode', blurb: 'Recurring fictional fans, new episode' },
  fan_chant: { label: 'Fan chant', blurb: 'The whole stand claps and shouts your words' },
};

export const VIDEO_DURATIONS = [15, 30, 45, 60] as const;
export type VideoDuration = (typeof VIDEO_DURATIONS)[number];

export const ASPECT_RATIOS = {
  '9:16': { width: 1080, height: 1920, label: 'Vertical · Reels, TikTok, Shorts' },
  '1:1': { width: 1080, height: 1080, label: 'Square · Feed posts' },
  '16:9': { width: 1920, height: 1080, label: 'Landscape · YouTube' },
} as const;
export type AspectRatio = keyof typeof ASPECT_RATIOS;
export const ASPECT_RATIO_KEYS = Object.keys(ASPECT_RATIOS) as AspectRatio[];

/** Simulated pitch moments, acted out by original cartoon players (never real people). */
export const PITCH_MOMENTS = ['penalty_miss', 'screamer', 'tackle', 'keeper_save', 'open_goal_miss', 'var_offside', 'corner_header', 'own_goal', 'nutmeg', 'red_card', 'late_winner'] as const;
export type PitchMoment = (typeof PITCH_MOMENTS)[number];
/** How much text the matchday look puts over the video: all of it, or only the captions (no ticker, labels or stamps). */
export const SCREEN_TEXTS = ['full', 'clean'] as const;
export type ScreenText = (typeof SCREEN_TEXTS)[number];

/** How a scene without a picture gets its visual: animated from its words (free), or an AI picture (credits). */
export const SCENE_VISUALS = ['animated', 'pictures'] as const;
export type SceneVisuals = (typeof SCENE_VISUALS)[number];

/** Animated scenes off the pitch: where fans watch, argue, travel and celebrate (one scene each). */
export const FAN_SCENES = ['buna_watch', 'sofa_scream', 'pundit_desk', 'terrace_drums', 'minibus_ride', 'street_party'] as const;
export type FanScene = (typeof FAN_SCENES)[number];
/** Every animated scene: a pitch moment (three beats) or a fan scene. */
export const ANIMATED_SCENES = [...PITCH_MOMENTS, ...FAN_SCENES] as const;
export type AnimatedScene = (typeof ANIMATED_SCENES)[number];
export const isFanScene = (m: string): m is FanScene => (FAN_SCENES as readonly string[]).includes(m);

/** Who speaks a line of a conversation: the fan's own supporter (`hero`), or the rival's (`villain`). */
export const SPEAKERS = ['hero', 'villain'] as const;
export type Speaker = (typeof SPEAKERS)[number];
/** The fan scenes with two people face to face: there a conversation is acted out, mouths and all. */
export const TALK_SCENES = ['buna_watch', 'sofa_scream', 'pundit_desk', 'minibus_ride'] as const satisfies readonly FanScene[];
export type TalkScene = (typeof TALK_SCENES)[number];
export const isTalkScene = (m: string): m is TalkScene => (TALK_SCENES as readonly string[]).includes(m);
/** A conversation's most lines, and a line's most characters (a scene is at most 20 seconds). */
export const MAX_LINES = 4;
export const MAX_LINE_CHARS = 100;

/**
 * Fan chants: a leader with a megaphone calls, the crowd answers, on a drum's beat. The fan
 * scenes with a crowd in them are where a chant is seen as well as heard.
 */
export const CHANT_SCENES = ['terrace_drums', 'street_party'] as const satisfies readonly FanScene[];
export type ChantScene = (typeof CHANT_SCENES)[number];
export const isChantScene = (m: string): m is ChantScene => (CHANT_SCENES as readonly string[]).includes(m);
/** Who shouts a line of a chant. */
export const CHANT_PARTS = ['leader', 'crowd'] as const;
export type ChantPart = (typeof CHANT_PARTS)[number];
/** How fast a chant goes. */
export const CHANT_PACES = ['steady', 'fast'] as const;
export type ChantPace = (typeof CHANT_PACES)[number];
/** A chant's most lines, a line's most characters, and how often it may be sung in one scene. */
export const MAX_CHANT_LINES = 4;
export const MAX_CHANT_CHARS = 40;
export const MAX_CHANT_TIMES = 3;

/** How the fan's player celebrates in pitch moments; `auto` keeps each moment's own. */
export const CELEBRATIONS = ['auto', 'arms_up', 'knee_slide', 'airplane', 'shush', 'dance'] as const;
export type Celebration = (typeof CELEBRATIONS)[number];
/** How an animated scene is framed: as the moment was made, close on the fan's player, or wide. */
export const SIM_CAMERAS = ['match', 'close', 'wide'] as const;
export type SimCamera = (typeof SIM_CAMERAS)[number];

/** Video looks: matchday (the default SceneAi look) or classic (full-frame pictures, plain captions). */
export const VIDEO_LOOKS = ['matchday', 'classic'] as const;
export type VideoLook = (typeof VIDEO_LOOKS)[number];

export const TRANSITIONS = ['cut', 'fade', 'slide', 'zoom', 'wipe'] as const;
export type Transition = (typeof TRANSITIONS)[number];

export const CAPTION_FONTS = {
  anton: { label: 'Anton', family: 'Anton', file: 'Anton-Regular.ttf' },
  archivo_black: { label: 'Archivo Black', family: 'Archivo Black', file: 'ArchivoBlack-Regular.ttf' },
  noto_ethiopic: { label: 'Noto Sans Ethiopic', family: 'Noto Sans Ethiopic', file: 'NotoSansEthiopic-Bold.ttf' },
  /** For Arabic. The Noto fonts can't be used for it: libass draws an empty box in every لا. */
  dejavu: { label: 'DejaVu Sans', family: 'DejaVu Sans', file: 'DejaVuSans-Bold.ttf' },
} as const;
export type CaptionFont = keyof typeof CAPTION_FONTS;
export const CAPTION_FONT_KEYS = Object.keys(CAPTION_FONTS) as CaptionFont[];
/** What captions in Latin letters can be written in. The other scripts have one font each. */
export const LATIN_FONTS = ['anton', 'archivo_black'] as const satisfies readonly CaptionFont[];
/** What a cartoon video or a meme can pick from: those are in English or Amharic. */
export const FONT_CHOICES = [...LATIN_FONTS, 'noto_ethiopic'] as const satisfies readonly CaptionFont[];

/** The renderer's own measure: a line's height in pixels, in a frame 1080 wide. */
export const MAX_CAPTION_SIZE = 180;

export const CAPTION_POSITIONS = ['top', 'middle', 'bottom'] as const;
export type CaptionPosition = (typeof CAPTION_POSITIONS)[number];

/**
 * Provider-agnostic voice catalogue. Each speech adapter maps these ids to
 * its own voices. `premium` voices require Creator Pro.
 */
export const VOICES = {
  commentator_en: { label: 'Stadium Commentator', language: 'en', gender: 'male', premium: false },
  storyteller_en: { label: 'Storyteller', language: 'en', gender: 'female', premium: false },
  hype_en: { label: 'Hype Host', language: 'en', gender: 'male', premium: true },
  commentator_am: { label: 'ኮሜንታተር · Commentator', language: 'am', gender: 'male', premium: false },
  storyteller_am: { label: 'ተራኪ · Storyteller', language: 'am', gender: 'female', premium: false },
  // Mashups only, like the languages they speak.
  commentator_om: { label: 'Gabaasaa · Commentator', language: 'om', gender: 'male', premium: false },
  storyteller_om: { label: 'Seenessituu · Storyteller', language: 'om', gender: 'female', premium: false },
  commentator_ar: { label: 'المعلّق · Commentator', language: 'ar', gender: 'male', premium: false },
  storyteller_ar: { label: 'الراوية · Storyteller', language: 'ar', gender: 'female', premium: false },
  commentator_fr: { label: 'Commentateur · Commentator', language: 'fr', gender: 'male', premium: false },
  storyteller_fr: { label: 'Conteuse · Storyteller', language: 'fr', gender: 'female', premium: false },
  commentator_es: { label: 'Comentarista · Commentator', language: 'es', gender: 'male', premium: false },
  storyteller_es: { label: 'Narradora · Storyteller', language: 'es', gender: 'female', premium: false },
} as const;
export type VoiceId = keyof typeof VOICES;
export const VOICE_IDS = Object.keys(VOICES) as VoiceId[];
/** The narrator that is the creator's own saved voice (Settings → My voice), not one of the built-in ones. */
export const MY_VOICE = 'my_voice';
/** The rival's voice when none is chosen: the language's other built-in voice, so two people are heard. */
export const AUTO_VOICE = 'auto';
/** A language's built-in voice, man's or woman's, that every plan has. */
export const freeVoice = (language: string, gender: 'male' | 'female'): VoiceId => {
  const free = VOICE_IDS.filter((v) => VOICES[v].language === language && !VOICES[v].premium);
  return free.find((v) => VOICES[v].gender === gender) ?? free[0] ?? 'commentator_en';
};
/** The voice the rival speaks with: the one chosen, or a built-in one that sounds unlike the fan's. */
export function rivalVoice(settings: { voiceId: string; rivalVoiceId: string }, language: string): VoiceId {
  if (settings.rivalVoiceId !== AUTO_VOICE && settings.rivalVoiceId in VOICES) return settings.rivalVoiceId as VoiceId;
  const mine = VOICES[settings.voiceId as VoiceId]?.gender ?? 'female';
  return freeVoice(language, mine === 'male' ? 'female' : 'male');
}

/** Original, procedurally synthesised music beds (no licensing exposure). */
export const MUSIC_TRACKS = {
  none: { label: 'No music', mood: 'Silence' },
  terrace_drums: { label: 'Terrace Drums', mood: 'Chanting energy' },
  matchday_pulse: { label: 'Matchday Pulse', mood: 'Driving, upbeat' },
  tension: { label: 'Penalty Tension', mood: 'Suspense' },
  comedy_bounce: { label: 'Comedy Bounce', mood: 'Playful, bouncy' },
} as const;
export type MusicTrack = keyof typeof MUSIC_TRACKS;
export const MUSIC_TRACK_KEYS = Object.keys(MUSIC_TRACKS) as MusicTrack[];

export const VISUAL_STYLES = {
  poster: { label: 'Bold poster' },
  comic: { label: 'Comic panel' },
  neon: { label: 'Floodlight neon' },
  retro: { label: 'Retro terrace' },
  minimal: { label: 'Clean minimal' },
} as const;
export type VisualStyle = keyof typeof VISUAL_STYLES;
export const VISUAL_STYLE_KEYS = Object.keys(VISUAL_STYLES) as VisualStyle[];

export const REACTION_KINDS = ['laugh', 'fire', 'goal', 'cold', 'respect'] as const;
export type ReactionKind = (typeof REACTION_KINDS)[number];
export const REACTION_META: Record<ReactionKind, { label: string }> = {
  laugh: { label: 'Hilarious' },
  fire: { label: 'Fire' },
  goal: { label: 'Golazo' },
  cold: { label: 'Cold-blooded' },
  respect: { label: 'Respect' },
};

export const CHALLENGE_TYPES = [
  'score_prediction',
  'funniest_meme',
  'funniest_video',
  'pre_match_banter',
  'post_match_reaction',
  'community_vote',
] as const;
export type ChallengeType = (typeof CHALLENGE_TYPES)[number];
export const CHALLENGE_TYPE_META: Record<ChallengeType, { label: string; submission: 'prediction' | 'post' }> = {
  score_prediction: { label: 'Score prediction', submission: 'prediction' },
  funniest_meme: { label: 'Funniest meme', submission: 'post' },
  funniest_video: { label: 'Funniest video', submission: 'post' },
  pre_match_banter: { label: 'Best pre-match banter', submission: 'post' },
  post_match_reaction: { label: 'Best post-match reaction', submission: 'post' },
  community_vote: { label: 'Community vote', submission: 'post' },
};

export const REPORT_REASONS = [
  'hate_speech',
  'threat',
  'harassment',
  'doxxing',
  'sexual_content',
  'impersonation',
  'false_allegation',
  'spam',
  'copyright',
  'other',
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  hate_speech: 'Hate speech',
  threat: 'Threats or violence',
  harassment: 'Targeted harassment',
  doxxing: 'Sharing private information',
  sexual_content: 'Sexual content',
  impersonation: 'Impersonation',
  false_allegation: 'Fabricated allegations',
  spam: 'Spam',
  copyright: 'Copyright / unlicensed footage',
  other: 'Something else',
};

export const COUNTRIES = [
  { code: 'ET', name: 'Ethiopia' },
  { code: 'ER', name: 'Eritrea' },
  { code: 'KE', name: 'Kenya' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'US', name: 'United States' },
  { code: 'CA', name: 'Canada' },
  { code: 'DE', name: 'Germany' },
  { code: 'SE', name: 'Sweden' },
  { code: 'IL', name: 'Israel' },
  { code: 'SA', name: 'Saudi Arabia' },
  { code: 'AE', name: 'United Arab Emirates' },
  { code: 'ZA', name: 'South Africa' },
  { code: 'OTHER', name: 'Somewhere else' },
] as const;

export const ROLES = ['USER', 'MODERATOR', 'ADMIN'] as const;
/** How long staff tools stay open in a browser after a second step. */
export const SECOND_STEP_HOURS = 12;
export const BACKUP_CODES = 10;
export type Role = (typeof ROLES)[number];

export const DISCLAIMER =
  'SceneAi is an independent fan entertainment platform. It is not affiliated with, endorsed by, or sponsored by the Premier League, the Ethiopian Football Federation, or any club. Club names are used for identification only; crests shown are original artwork. AI-generated jokes are fiction, not statements of fact.';
