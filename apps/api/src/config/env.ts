import { existsSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

/**
 * Environment is validated once at boot. Misconfiguration fails fast with a
 * readable message instead of surfacing as a runtime error deep in a request.
 */

for (const file of ['.env', '../../.env']) {
  const full = path.resolve(process.cwd(), file);
  if (existsSync(full) && !process.env.__SCENEAI_ENV_LOADED) {
    process.loadEnvFile(full);
  }
}
process.env.__SCENEAI_ENV_LOADED = '1';

const bool = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');
const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim() : undefined));

/** Optional non-negative number; blank means unset. */
const optionalPrice = optional.pipe(z.union([z.undefined(), z.string().regex(/^\d+(\.\d+)?$/, 'must be a number').transform(Number)]));

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    APP_URL: z.string().url().default('http://localhost:3000'),
    API_PORT: z.coerce.number().int().default(4000),
    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
    JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
    MEDIA_SIGNING_SECRET: z.string().min(32, 'MEDIA_SIGNING_SECRET must be at least 32 characters'),
    COOKIE_SECURE: bool,

    DATABASE_URL: z.string().min(1),
    /** Database connections each API or worker process may open. Keep processes × this under the server's limit (docs/SCALING.md). */
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(20),
    REDIS_URL: z.string().default('redis://localhost:6379'),

    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    STORAGE_LOCAL_DIR: z.string().default('./storage'),
    S3_BUCKET: optional,
    S3_REGION: z.string().default('auto'),
    S3_ENDPOINT: optional,
    /** Browser-reachable endpoint used only for presigned URLs (e.g. http://localhost:9000 in Compose). */
    S3_PUBLIC_ENDPOINT: optional,
    S3_ACCESS_KEY_ID: optional,
    S3_SECRET_ACCESS_KEY: optional,
    S3_FORCE_PATH_STYLE: bool,
    /** A second, private bucket (same storage account) for copies of the nightly database dumps. */
    BACKUP_S3_BUCKET: optional,
    /** Where the dumps are written, and for how many days the bucket keeps them. */
    BACKUP_DIR: z.string().default('/backups'),
    BACKUP_KEEP_DAYS: z.coerce.number().int().min(1).max(3650).default(30),

    /**
     * anthropic: Claude. openai: OpenAI Chat Completions. openai-compatible: any
     * server speaking that API (NVIDIA NIM / build.nvidia.com, vLLM, Together…).
     * dev: offline templates, development only.
     */
    AI_TEXT_PROVIDER: z.enum(['anthropic', 'openai', 'openai-compatible', 'dev']).default('dev'),
    ANTHROPIC_API_KEY: optional,
    /** Defaults to claude-opus-5-5 for anthropic; required for openai and openai-compatible. */
    AI_TEXT_MODEL: optional,
    /** Base URL ending in /v1 for openai-compatible (optional override for openai). */
    AI_TEXT_BASE_URL: optional.pipe(z.url().optional()),
    /** API key for openai-compatible endpoints (openai uses OPENAI_API_KEY). Optional for keyless self-hosted servers. */
    AI_TEXT_API_KEY: optional,
    /** How to ask for JSON: json_schema (enforced schema), json_object (any JSON) or prompt (instructions only). */
    AI_TEXT_JSON_MODE: z.enum(['json_schema', 'json_object', 'prompt']).default('json_schema'),
    /** USD per million tokens, for cost accounting with openai / openai-compatible models. */
    AI_TEXT_PRICE_INPUT_PER_MTOK: optionalPrice,
    AI_TEXT_PRICE_OUTPUT_PER_MTOK: optionalPrice,
    /** openai | openai-compatible (any service with OpenAI's Images API) | dev (built-in illustrator). */
    AI_IMAGE_PROVIDER: z.enum(['openai', 'openai-compatible', 'dev']).default('dev'),
    OPENAI_API_KEY: optional,
    OPENAI_IMAGE_MODEL: z.string().default('gpt-image-1'),
    /** openai-compatible: base URL ending in /v1 (optional override for openai). */
    AI_IMAGE_BASE_URL: optional,
    /** openai-compatible: the service's API key (optional for keyless self-hosted servers). */
    AI_IMAGE_API_KEY: optional,
    /** openai-compatible: the model id (for openai, overrides OPENAI_IMAGE_MODEL). */
    AI_IMAGE_MODEL: optional,
    /** USD per picture, for cost accounting. */
    AI_IMAGE_PRICE_PER_IMAGE: optionalPrice,
    /** Sent as response_format when set, e.g. b64_json. Leave blank for OpenAI's gpt-image models. */
    AI_IMAGE_RESPONSE_FORMAT: optional,
    /**
     * AI video clips for single scenes (credits per second). none: the button is hidden; dev: a labelled
     * stand-in clip made locally (development only); openai: OpenAI's video API (Sora), with OPENAI_API_KEY.
     */
    AI_VIDEO_PROVIDER: z.enum(['none', 'dev', 'openai']).default('none'),
    /** openai: the model, e.g. sora-2 or sora-2-pro. */
    AI_VIDEO_MODEL: z.string().default('sora-2'),
    /** openai: the service address ending in /v1 (default https://api.openai.com/v1). */
    AI_VIDEO_BASE_URL: optional,
    /** USD per second of clip, for cost accounting (sora-2 is about 0.10). */
    AI_VIDEO_PRICE_PER_SECOND: optionalPrice,
    /** openai: the portrait size to ask for (landscape swaps it): 720x1280, or 1024x1792 with sora-2-pro. */
    /** Send the scene's own generated picture as the clip's first frame (never a fan's upload). Turn off if the service declines cartoon faces. */
    AI_VIDEO_START_FROM_PICTURE: bool.default(true),
    AI_VIDEO_PORTRAIT_SIZE: z.string().regex(/^\d{3,4}x\d{3,4}$/, 'WIDTHxHEIGHT, e.g. 720x1280').default('720x1280'),
    /**
     * "My voice": a creator saves their own voice once and voice-overs speak in it. none: hidden;
     * dev: a labelled robot stand-in (development only); azure: Azure personal voice (AZURE_SPEECH_KEY
     * and _REGION of a paid resource that Microsoft has approved for it).
     */
    AI_VOICE_PROVIDER: z.enum(['none', 'dev', 'azure']).default('none'),
    /** azure: DragonLatestNeural (closest to the speaker) or PhoenixLatestNeural (more accurate pronunciation). */
    AI_VOICE_MODEL: z.string().regex(/^[A-Za-z0-9]+$/).default('DragonLatestNeural'),
    /** The company named in the consent sentence: must be the owner of the Azure resource. */
    AI_VOICE_COMPANY: z.string().trim().min(2).max(80).default('SceneAi'),
    /** USD per million characters spoken in saved voices, for cost accounting. */
    AI_VOICE_PRICE_PER_MCHAR: optionalPrice,
    AI_SPEECH_PROVIDER: z.enum(['azure', 'espeak']).default('espeak'),
    AZURE_SPEECH_KEY: optional,
    AZURE_SPEECH_REGION: optional,
    /**
     * Whether the text service also watches a mashup's videos (a few small frames per moment).
     * auto: yes for anthropic and openai, whose models see pictures; no for openai-compatible,
     * where it depends on the model: set on if yours does. off: moments are only measured.
     */
    AI_VISION: z.enum(['auto', 'on', 'off']).default('auto'),
    /**
     * Writes down what is said in a mashup's videos (OpenAI's transcription API). none: it isn't;
     * openai: OpenAI, with OPENAI_API_KEY; openai-compatible: any server with /audio/transcriptions.
     */
    AI_TRANSCRIBE_PROVIDER: z.enum(['none', 'openai', 'openai-compatible']).default('none'),
    /** A model that returns timed segments (verbose_json). */
    AI_TRANSCRIBE_MODEL: z.string().default('whisper-1'),
    AI_TRANSCRIBE_BASE_URL: optional.pipe(z.url().optional()),
    AI_TRANSCRIBE_API_KEY: optional,
    /** USD per minute of sound, for cost accounting (whisper-1 is 0.006). */
    AI_TRANSCRIBE_PRICE_PER_MINUTE: optionalPrice,

    /**
     * YouTube links in mashups: their title, channel and picture come from YouTube's open oEmbed
     * address without a key. With a YouTube Data API key also their length, and whether they are
     * private, age-restricted or live. Videos are never downloaded.
     */
    YOUTUBE_API_KEY: optional,
    /** Searches YouTube allows this key in a day (its own default is 100): shared by everybody here. */
    YOUTUBE_SEARCHES_PER_DAY: z.coerce.number().int().min(0).default(100),
    YOUTUBE_API_URL: optional.pipe(z.url().default('https://www.googleapis.com/youtube/v3')),
    YOUTUBE_OEMBED_URL: optional.pipe(z.url().default('https://www.youtube.com/oembed')),

    /** model: add a classifier using the configured text provider on top of the rules. (`anthropic` is a legacy alias.) */
    AI_MODERATION_PROVIDER: z.enum(['rules', 'model', 'anthropic']).default('rules'),

    FOOTBALL_PROVIDER: z.enum(['api-football', 'football-data', 'sample']).default('sample'),
    API_FOOTBALL_KEY: optional,
    FOOTBALL_DATA_KEY: optional,
    FOOTBALL_SEASON: z.string().default('2026'),

    CHAPA_SECRET_KEY: optional,
    CHAPA_WEBHOOK_SECRET: optional,
    STRIPE_SECRET_KEY: optional,
    STRIPE_WEBHOOK_SECRET: optional,

    MAIL_PROVIDER: z.enum(['resend', 'log']).default('log'),
    RESEND_API_KEY: optional,
    MAIL_FROM: z.string().default('SceneAi <no-reply@sceneai.local>'),
    METRICS_TOKEN: optional,
    /** Web Push (VAPID) key pair; push is off unless both are set. Generate with `pnpm -F @sceneai/api push:keys`. */
    WEB_PUSH_PUBLIC_KEY: optional,
    WEB_PUSH_PRIVATE_KEY: optional,
    /** Contact for push services: mailto:you@example.com or an https URL. */
    WEB_PUSH_SUBJECT: optional,
    /**
     * Sign in with Telegram, and news as Telegram messages. none: hidden; telegram: Telegram itself, with the
     * three values below; dev: a stand-in page and message list on this computer (development only).
     */
    TELEGRAM_PROVIDER: z.enum(['none', 'dev', 'telegram']).default('none'),
    /** From @BotFather, the bot's Login Widget page. */
    TELEGRAM_CLIENT_ID: optional,
    TELEGRAM_CLIENT_SECRET: optional,
    /** From @BotFather: the bot's API token, used to send messages. */
    TELEGRAM_BOT_TOKEN: optional,
    /** Telegram's addresses. The second changes only with a Bot API server of your own. */
    TELEGRAM_OAUTH_URL: optional.pipe(z.url().default('https://oauth.telegram.org')),
    TELEGRAM_API_URL: optional.pipe(z.url().default('https://api.telegram.org')),
    /** The worker serves its own metrics (job, render and AI counters) on this port. */
    WORKER_METRICS_PORT: z.coerce.number().int().min(0).max(65535).default(9464),

    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    OTEL_EXPORTER_OTLP_ENDPOINT: optional,
    SENTRY_DSN: optional,

    FFMPEG_PATH: z.string().default('ffmpeg'),
    FFPROBE_PATH: z.string().default('ffprobe'),
    FONTS_DIR: z.string().default('../../assets/fonts'),
    RENDER_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
    /** Script, picture and voice jobs each worker runs at once (mostly waiting on AI services). */
    MEDIA_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(4),
    /** Queues this worker takes: any of media, render, maintenance. Lets render and AI capacity scale apart. */
    WORKER_QUEUES: z
      .string()
      .default('media,render,maintenance')
      .transform((v) => [...new Set(v.split(',').map((q) => q.trim()).filter(Boolean))])
      .pipe(z.array(z.enum(['media', 'render', 'maintenance'])).min(1)),
    /**
     * Visitors who may make one video before signing up, per day (UTC): for everyone, and per
     * network address (mobile networks share addresses between many people). 0 for everyone
     * turns it off: people then sign up first.
     */
    GUEST_VIDEOS_PER_DAY: z.coerce.number().int().min(0).default(200),
    GUEST_VIDEOS_PER_IP_PER_DAY: z.coerce.number().int().min(1).default(30),
    /** Scales every rate-limit ceiling (tests raise it; never set above 1 in production). */
    RATE_LIMIT_MULTIPLIER: z.coerce.number().min(1).max(1000).default(1),
  })
  .superRefine((env, ctx) => {
    const req = (cond: boolean, key: string, msg: string) => {
      if (cond) ctx.addIssue({ code: 'custom', path: [key], message: msg });
    };
    req(env.AI_TEXT_PROVIDER === 'anthropic' && !env.ANTHROPIC_API_KEY, 'ANTHROPIC_API_KEY', 'required when AI_TEXT_PROVIDER=anthropic');
    req(env.AI_TEXT_PROVIDER === 'openai' && !env.OPENAI_API_KEY, 'OPENAI_API_KEY', 'required when AI_TEXT_PROVIDER=openai');
    req((env.AI_TEXT_PROVIDER === 'openai' || env.AI_TEXT_PROVIDER === 'openai-compatible') && !env.AI_TEXT_MODEL, 'AI_TEXT_MODEL', `required when AI_TEXT_PROVIDER=${env.AI_TEXT_PROVIDER} (the model id your endpoint serves)`);
    req(env.AI_TEXT_PROVIDER === 'openai-compatible' && !env.AI_TEXT_BASE_URL, 'AI_TEXT_BASE_URL', 'required when AI_TEXT_PROVIDER=openai-compatible, e.g. https://integrate.api.nvidia.com/v1');
    req(env.AI_MODERATION_PROVIDER !== 'rules' && env.AI_TEXT_PROVIDER === 'anthropic' && !env.ANTHROPIC_API_KEY, 'ANTHROPIC_API_KEY', 'required for model moderation with AI_TEXT_PROVIDER=anthropic');
    req(env.AI_IMAGE_PROVIDER === 'openai' && !env.OPENAI_API_KEY, 'OPENAI_API_KEY', 'required when AI_IMAGE_PROVIDER=openai');
    req(env.AI_IMAGE_PROVIDER === 'openai-compatible' && !env.AI_IMAGE_BASE_URL, 'AI_IMAGE_BASE_URL', 'required when AI_IMAGE_PROVIDER=openai-compatible: the service address ending in /v1');
    req(env.AI_IMAGE_PROVIDER === 'openai-compatible' && !env.AI_IMAGE_MODEL, 'AI_IMAGE_MODEL', 'required when AI_IMAGE_PROVIDER=openai-compatible: the model id the service serves');
    req(env.AI_VIDEO_PROVIDER === 'openai' && !env.OPENAI_API_KEY, 'OPENAI_API_KEY', 'required when AI_VIDEO_PROVIDER=openai');
    req(env.AI_TRANSCRIBE_PROVIDER === 'openai' && !env.OPENAI_API_KEY, 'OPENAI_API_KEY', 'required when AI_TRANSCRIBE_PROVIDER=openai');
    req(env.AI_TRANSCRIBE_PROVIDER === 'openai-compatible' && !env.AI_TRANSCRIBE_BASE_URL, 'AI_TRANSCRIBE_BASE_URL', 'required when AI_TRANSCRIBE_PROVIDER=openai-compatible: the service address ending in /v1');
    req(env.AI_VOICE_PROVIDER === 'azure' && !(env.AZURE_SPEECH_KEY && env.AZURE_SPEECH_REGION), 'AZURE_SPEECH_KEY', 'AZURE_SPEECH_KEY and AZURE_SPEECH_REGION required when AI_VOICE_PROVIDER=azure');
    req(env.AI_SPEECH_PROVIDER === 'azure' && !(env.AZURE_SPEECH_KEY && env.AZURE_SPEECH_REGION), 'AZURE_SPEECH_KEY', 'AZURE_SPEECH_KEY and AZURE_SPEECH_REGION required when AI_SPEECH_PROVIDER=azure');
    req(env.FOOTBALL_PROVIDER === 'api-football' && !env.API_FOOTBALL_KEY, 'API_FOOTBALL_KEY', 'required when FOOTBALL_PROVIDER=api-football');
    req(env.FOOTBALL_PROVIDER === 'football-data' && !env.FOOTBALL_DATA_KEY, 'FOOTBALL_DATA_KEY', 'required when FOOTBALL_PROVIDER=football-data');
    req(env.STORAGE_DRIVER === 's3' && !env.S3_BUCKET, 'S3_BUCKET', 'required when STORAGE_DRIVER=s3');
    req(!!env.BACKUP_S3_BUCKET && env.BACKUP_S3_BUCKET === env.S3_BUCKET, 'BACKUP_S3_BUCKET', 'must be a different bucket from S3_BUCKET: backups hold every account');
    req(!!env.WEB_PUSH_PUBLIC_KEY !== !!env.WEB_PUSH_PRIVATE_KEY, 'WEB_PUSH_PRIVATE_KEY', 'set both WEB_PUSH_PUBLIC_KEY and WEB_PUSH_PRIVATE_KEY, or neither');
    req(!!env.WEB_PUSH_PUBLIC_KEY && !/^(mailto:|https:\/\/)/.test(env.WEB_PUSH_SUBJECT ?? ''), 'WEB_PUSH_SUBJECT', 'required with Web Push keys: mailto:you@example.com or an https:// URL');
    for (const key of ['TELEGRAM_CLIENT_ID', 'TELEGRAM_CLIENT_SECRET', 'TELEGRAM_BOT_TOKEN'] as const) req(env.TELEGRAM_PROVIDER === 'telegram' && !env[key], key, 'required when TELEGRAM_PROVIDER=telegram (from @BotFather)');
    // The number before the colon is the bot's; signing in with one bot and writing from another would reach nobody.
    req(env.TELEGRAM_PROVIDER === 'telegram' && !!env.TELEGRAM_CLIENT_ID && !!env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_BOT_TOKEN.split(':')[0] !== env.TELEGRAM_CLIENT_ID, 'TELEGRAM_BOT_TOKEN', 'belongs to a different bot than TELEGRAM_CLIENT_ID');
    req(env.MAIL_PROVIDER === 'resend' && !env.RESEND_API_KEY, 'RESEND_API_KEY', 'required when MAIL_PROVIDER=resend');
    req(!!env.CHAPA_SECRET_KEY && !env.CHAPA_WEBHOOK_SECRET, 'CHAPA_WEBHOOK_SECRET', 'required when Chapa is enabled');
    req(!!env.STRIPE_SECRET_KEY && !env.STRIPE_WEBHOOK_SECRET, 'STRIPE_WEBHOOK_SECRET', 'required when Stripe is enabled');
    if (env.NODE_ENV === 'production') {
      // Development stand-ins must never serve real users.
      req(env.FOOTBALL_PROVIDER === 'sample', 'FOOTBALL_PROVIDER', 'sample football data is not allowed in production');
      req(env.AI_TEXT_PROVIDER === 'dev', 'AI_TEXT_PROVIDER', 'the dev text provider is not allowed in production');
      req(env.AI_VOICE_PROVIDER === 'dev', 'AI_VOICE_PROVIDER', 'the dev voice stand-in is not allowed in production (it is not the creator’s voice): use azure or none');
      req(env.AI_VIDEO_PROVIDER === 'dev', 'AI_VIDEO_PROVIDER', 'the dev video stand-in is not allowed in production (it would charge credits for a placeholder): use openai or none');
      req(env.TELEGRAM_PROVIDER === 'dev', 'TELEGRAM_PROVIDER', 'the dev Telegram stand-in lets anyone sign in as anyone: use telegram or none');
      req(!env.COOKIE_SECURE, 'COOKIE_SECURE', 'must be true in production');
      req(env.STORAGE_DRIVER === 'local', 'STORAGE_DRIVER', 'use s3-compatible storage in production');
      req(env.MAIL_PROVIDER === 'log', 'MAIL_PROVIDER', 'configure a real mail provider in production');
      req(!env.METRICS_TOKEN, 'METRICS_TOKEN', 'required in production to protect /api/metrics');
      // Whoever knows these can sign in as anyone. The ones in this repository are known to all.
      const secrets = ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'MEDIA_SIGNING_SECRET'] as const;
      for (const key of secrets) {
        req(/^(dev|ci|test)-|change-me/.test(env[key]), key, 'is an example from the source code, which everyone can read: use `openssl rand -hex 32`');
        req(secrets.some((k) => k !== key && env[k] === env[key]), key, 'must differ from the other secrets');
      }
      req(env.RATE_LIMIT_MULTIPLIER !== 1, 'RATE_LIMIT_MULTIPLIER', 'must be 1 in production');
    }
  });

export type Env = z.infer<typeof schema>;
/** Exported for tests of the validation rules. */
export const envSchema = schema;

function load(): Env {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  • ${i.path.join('.') || '(root)'}: ${i.message}`);
    // eslint-disable-next-line no-console
    console.error(`\nInvalid environment configuration:\n${lines.join('\n')}\n`);
    throw new Error('Invalid environment configuration');
  }
  return parsed.data;
}

export const env: Env = load();

export const paths = {
  fonts: path.resolve(process.cwd(), env.FONTS_DIR),
  storage: path.resolve(process.cwd(), env.STORAGE_LOCAL_DIR),
};

export const isProd = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
