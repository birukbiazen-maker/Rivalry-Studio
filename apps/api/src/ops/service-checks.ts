import { freeVoice, VIDEO_LANGUAGE_META, type VideoLanguage } from '@sceneai/shared';
import { createECDH, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { env } from '../config/env';
import { imageProviderFactory, speechProviderFactory, textProviderFactory } from '../modules/ai/ai.module';
import { transcribeSettings } from '../modules/ai/transcribe/openai.provider';
import type { TextProvider } from '../modules/ai/types';
import { FootballDataProvider } from '../modules/football/providers/football-data.provider';
import { ApiFootballProvider } from '../modules/football/providers/api-football.provider';
import { Mailer } from '../modules/mail/mailer';
import { S3Storage } from '../modules/media/storage';
import { LEAGUES } from '../seed/reference';

/**
 * Asks every configured outside service one small real question, so a wrong key shows up
 * here and not in front of fans. Costs well under a cent; nothing is ever charged to a
 * payment account. Pictures and AI video clips are only made with `paid`.
 */
export type CheckStatus =
  /** It answered as SceneAi needs. */
  | 'ok'
  /** It would not work for fans. */
  | 'fail'
  /** It works, with something the owner should know. */
  | 'note'
  /** Not set up, and optional. */
  | 'off';

export interface CheckResult {
  name: CheckName;
  label: string;
  status: CheckStatus;
  detail: string;
}

export interface CheckOptions {
  /** Where the test email goes. Without it, email is not tested. */
  mailTo?: string;
  /** Also make one real picture (a few US cents), which finds account limits a lookup can't. */
  paid?: boolean;
}

type Outcome = Omit<CheckResult, 'name' | 'label'>;
type Check = (opts: CheckOptions) => Promise<Outcome>;

const ok = (detail: string): Outcome => ({ status: 'ok', detail });
const fail = (detail: string): Outcome => ({ status: 'fail', detail });
const note = (detail: string): Outcome => ({ status: 'note', detail });
const off = (detail: string): Outcome => ({ status: 'off', detail });

const TIMEOUT_MS = 20_000;

/** Services sometimes repeat the key in their error; it must not end up on a screen or in a log. */
export function hideSecrets(text: string, source: Record<string, unknown> = env): string {
  let out = text;
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === 'string' && value.length >= 6 && /KEY|SECRET|TOKEN|PASSWORD/.test(key) && !/PUBLIC/.test(key)) out = out.replaceAll(value, '(hidden)');
  }
  return out;
}

/** The service's own explanation, when it gives one in a shape we know. */
async function reason(res: Response): Promise<string> {
  const text = await res.text().catch(() => '');
  try {
    const body = JSON.parse(text) as { message?: unknown; description?: unknown; error?: { message?: string } | string };
    const said = typeof body.error === 'string' ? body.error : (body.error?.message ?? body.message ?? body.description);
    if (said) return typeof said === 'string' ? said.slice(0, 300) : JSON.stringify(said).slice(0, 300);
  } catch {
    // not JSON
  }
  return `status ${res.status}`;
}

const get = (url: string, headers: Record<string, string> = {}) => fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
const bearer = (key: string | undefined): Record<string, string> => (key ? { Authorization: `Bearer ${key}` } : {});

const greeting = z.object({ en: z.string().min(1).max(400), am: z.string().min(1).max(400) });

const text: Check = async () => {
  if (env.AI_TEXT_PROVIDER === 'dev') return fail('Using offline templates, which are not allowed online. Choose an AI text service.');
  const started = Date.now();
  const keyName = { anthropic: 'ANTHROPIC_API_KEY', openai: 'OPENAI_API_KEY', 'openai-compatible': 'AI_TEXT_API_KEY' }[env.AI_TEXT_PROVIDER];
  const res = await textProviderFactory().generate({
    task: 'ideas',
    system: 'You write for a friendly football fan app in Ethiopia.',
    prompt: 'Write one short sentence welcoming fans on derby day: "en" in English, and "am" in Amharic using the Ethiopic script.',
    schema: greeting,
    input: {},
    effort: 'low',
    maxTokens: 2000,
    timeoutMs: 60_000,
  }).catch((err: Error) => {
    if (!err.message.startsWith('auth failed')) throw err;
    throw new Error(`The key was refused${err.message.slice('auth failed'.length)}. Check ${keyName}.`);
  });
  const took = `${((Date.now() - started) / 1000).toFixed(1)} s`;
  if (!/[\u1200-\u137f]/.test(res.data.am)) return fail(`${res.info.model} answered, but not in Amharic. Choose a model that writes Amharic well.`);
  return ok(`${res.info.model} answered in English and Amharic (${took}).`);
};

/** What the storage service's error codes mean for the person setting it up. */
function storageAdvice(err: unknown, bucketVar: string): string {
  const e = err as { name?: string; message?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
  const code = e.Code ?? e.name ?? '';
  if (/NoSuchBucket|NotFound/.test(code)) return `There is no bucket with that name: check ${bucketVar}, and S3_ENDPOINT.`;
  if (/InvalidAccessKeyId|Unauthorized/.test(code)) return 'The access key was not recognised: check S3_ACCESS_KEY_ID, and that it belongs to this storage account.';
  if (/SignatureDoesNotMatch/.test(code)) return 'The secret does not belong to the access key: check S3_SECRET_ACCESS_KEY and S3_REGION.';
  if (/AccessDenied|Forbidden/.test(code) || e.$metadata?.httpStatusCode === 403) return `The key may not read, write and delete in this bucket: give it read and write access to ${bucketVar}.`;
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|EAI_AGAIN|EPROTO|TimeoutError/.test(`${code} ${e.message}`)) return 'The storage address could not be reached: check S3_ENDPOINT.';
  if (/deseriali[sz]ation|parse error/i.test(e.message ?? '')) return 'Something answered at the storage address, but not a storage service: check S3_ENDPOINT.';
  return `${code} ${e.message ?? ''}`.trim();
}

/** Browsers refuse http pictures on an https site; only a rehearsal on one computer gets away with it. */
const rehearsal = () => /^(localhost|127\.0\.0\.1|.*\.localhost)$/.test(new URL(env.APP_URL).hostname);

const storage: Check = async () => {
  if (env.STORAGE_DRIVER !== 's3') return fail('Files are kept on this computer, which is not allowed online. Set up a storage bucket.');
  const s3 = new S3Storage();
  const key = `checks/${randomBytes(12).toString('hex')}.txt`;
  const body = Buffer.from('SceneAi storage check');
  try {
    await s3.put(key, body, 'text/plain');
    try {
      const back = await s3.get(key);
      if (back.length !== body.length || !timingSafeEqual(back, body)) return fail('What was saved is not what came back.');
      // Fans' browsers load media straight from storage, in parts (videos need that to seek).
      const link = await s3.signedUrl(key, 'check', 300);
      const part = await get(link, { Range: 'bytes=0-6' });
      const got = await part.text();
      if (!part.ok) return fail(`Saving works, but the links fans' browsers use were refused (${part.status}): check S3_REGION and S3_PUBLIC_ENDPOINT.`);
      if (part.status !== 206 || got !== 'SceneAi') return fail('The storage service does not send parts of a file, so videos could not be played on iPhones.');
      const plain = new URL(link);
      plain.search = '';
      const open = await get(plain.href).catch(() => null);
      if (open?.ok) return fail('Anyone can read this bucket without permission. Turn off its public access: SceneAi gives out time-limited links itself.');
      if (plain.protocol !== 'https:') {
        const why = 'Media links are not https, and browsers refuse those on an https site.';
        return rehearsal() ? note(`Works for this rehearsal. ${why}`) : fail(why);
      }
      return ok('Saved, read back in parts, and deleted a test file. The bucket is private.');
    } finally {
      await s3.delete(key);
    }
  } catch (err) {
    return fail(storageAdvice(err, 'S3_BUCKET'));
  }
};

const backups: Check = async () => {
  if (!env.BACKUP_S3_BUCKET) return note('Nightly copies of the database stay on this server only. If the server is lost, so are they: add a second bucket (BACKUP_S3_BUCKET).');
  const s3 = new S3Storage(env.BACKUP_S3_BUCKET);
  const key = `checks/${randomBytes(12).toString('hex')}.txt`;
  try {
    await s3.put(key, Buffer.from('SceneAi backup check'), 'text/plain');
    try {
      const plain = new URL(await s3.signedUrl(key, 'check', 300));
      plain.search = '';
      const open = await get(plain.href).catch(() => null);
      if (open?.ok) return fail('Anyone can read the backup bucket, and backups hold every account. Turn off its public access now.');
    } finally {
      await s3.delete(key);
    }
    return ok('Saved and deleted a test file in the backup bucket. It is private.');
  } catch (err) {
    return fail(storageAdvice(err, 'BACKUP_S3_BUCKET'));
  }
};

const mail: Check = async ({ mailTo }) => {
  if (env.MAIL_PROVIDER === 'log') return fail('Emails are only written to the log, so nobody could confirm an account. Set up Resend.');
  if (!mailTo) return note('Not tested: no address to send to.');
  try {
    await new Mailer().send({
      to: mailTo,
      subject: 'SceneAi: email works',
      text: 'This is the test email from your SceneAi server. Fans will get their sign-up links from this address.',
      html: '<p>This is the test email from your SceneAi server. Fans will get their sign-up links from this address.</p>',
    });
  } catch (err) {
    if (!/^mail provider/.test((err as Error).message)) throw err;
    return fail(`Resend refused to send from ${env.MAIL_FROM}: ${(err as Error).message}. Check RESEND_API_KEY, and that the domain is verified at resend.com/domains.`);
  }
  return ok(`Sent a test email to ${mailTo}. If it isn't there in a few minutes, look in the spam folder.`);
};

const football: Check = async () => {
  if (env.FOOTBALL_PROVIDER === 'sample') return fail('Using made-up sample matches, which are not allowed online. Choose a football data service.');
  const provider = env.FOOTBALL_PROVIDER === 'api-football' ? new ApiFootballProvider() : new FootballDataProvider();
  const day = 24 * 3600_000;
  const [from, to] = [new Date(Date.now() - 7 * day), new Date(Date.now() + 14 * day)];
  const found: string[] = [];
  let empty = false;
  for (const l of LEAGUES) {
    const league = { slug: l.slug, externalIds: l.externalIds as Record<string, string | number>, season: l.season };
    if (!provider.supports(league)) {
      found.push(`${l.name}: not covered by ${provider.label}`);
      continue;
    }
    const { length } = await provider.fixtures(league, from, to);
    if (!length) empty = true;
    found.push(`${l.name}: ${length} matches`);
  }
  const detail = `${provider.label}, last week to two weeks ahead. ${found.join('; ')}.`;
  return empty ? note(`${detail} No matches can be right between seasons; otherwise check that your plan includes this season.`) : ok(detail);
};

/** Does the key work, and may it use the model? Free: nothing is made. */
async function model(baseUrl: string, key: string | undefined, id: string): Promise<{ state: 'yes' | 'no' | 'unknown'; why: string }> {
  const res = await get(`${baseUrl.replace(/\/+$/, '')}/models/${encodeURIComponent(id)}`, bearer(key));
  if (res.ok) return { state: 'yes', why: '' };
  const why = await reason(res);
  // Compatible services often have no such lookup: that says nothing about the key.
  return { state: res.status === 401 || res.status === 403 || (res.status === 404 && /model/i.test(why)) ? 'no' : 'unknown', why };
}

const images: Check = async ({ paid }) => {
  if (env.AI_IMAGE_PROVIDER === 'dev') return note('Using the built-in illustrator: simple drawings, no key needed. An image service makes richer ones.');
  if (!paid) {
    const compatible = env.AI_IMAGE_PROVIDER === 'openai-compatible';
    const id = env.AI_IMAGE_MODEL ?? env.OPENAI_IMAGE_MODEL;
    const m = await model(env.AI_IMAGE_BASE_URL ?? 'https://api.openai.com/v1', compatible ? env.AI_IMAGE_API_KEY : env.OPENAI_API_KEY, id);
    if (m.state === 'no') return fail(`${id} can't be used: ${m.why}`);
    return note(`${m.state === 'yes' ? `The key may use ${id}.` : `${id} could not be looked up.`} No picture was made; add --paid to make one (a few US cents).`);
  }
  const png = await imageProviderFactory().generate({ prompt: 'an empty football stadium at sunset', style: 'poster', width: 1024, height: 1024, palette: { primary: '#0b6e4f', secondary: '#ffd23f' }, labels: {}, seed: 'check' });
  return ok(`${png.info.model} made a picture.`);
};

const video: Check = async () => {
  if (env.AI_VIDEO_PROVIDER === 'none') return off('AI video clips are off. SceneAi\'s own animations need no key.');
  if (env.AI_VIDEO_PROVIDER === 'dev') return fail('Using a stand-in clip, which is not allowed online.');
  const m = await model(env.AI_VIDEO_BASE_URL ?? 'https://api.openai.com/v1', env.OPENAI_API_KEY, env.AI_VIDEO_MODEL);
  if (m.state === 'no') return fail(`${env.AI_VIDEO_MODEL} can't be used: ${m.why}`);
  return m.state === 'yes'
    ? ok(`The key may use ${env.AI_VIDEO_MODEL}. No clip was made (they cost real money): make one in the editor to be sure.`)
    : note(`${env.AI_VIDEO_MODEL} could not be looked up (${m.why}). Make one clip in the editor to be sure.`);
};

const SPOKEN: { text: string; language: VideoLanguage }[] = [
  { text: 'Welcome to derby day.', language: 'en' },
  { text: 'እንኳን ደህና መጡ።', language: 'am' },
  { text: 'أهلاً بكم في يوم المباراة.', language: 'ar' },
  { text: 'Bienvenue au match.', language: 'fr' },
  { text: 'Bienvenidos al partido.', language: 'es' },
];
const voices: Check = async () => {
  if (env.AI_SPEECH_PROVIDER === 'espeak') return note('Using the built-in robot voice. Azure Speech gives natural voices in Amharic, English, Arabic, French and Spanish.');
  const speech = speechProviderFactory();
  const names: string[] = [];
  for (const { text, language } of SPOKEN) {
    const name = VIDEO_LANGUAGE_META[language].label;
    const res = await speech.synthesize({ text, language, voiceId: freeVoice(language, 'male') }).catch((err: Error) => {
      throw new Error(`${name} voice: ${/azure 40[13]/.test(err.message) ? 'the key was refused. Check AZURE_SPEECH_KEY and that AZURE_SPEECH_REGION is its region (for example westeurope).' : err.message}`);
    });
    if (!(res.durationMs > 200)) return fail(`The ${name} voice came back silent.`);
    names.push(name);
  }
  return ok(`Azure Speech spoke a line in ${names.slice(0, -1).join(', ')} and ${names.at(-1)}. Afaan Oromo uses the built-in robot voice.`);
};

/** What helps find the moments in fans' own videos. Mashups work without any of it. */
const clips: Check = async () => {
  const eyes: TextProvider = textProviderFactory();
  const parts = [eyes.sees ? `${eyes.info.model} looks at the pictures.` : 'Moments are found by sound and movement; creators label them.'];
  let sure = true;
  if (env.AI_TRANSCRIBE_PROVIDER === 'none') parts.push('Speech is not written down.');
  else {
    const ears = transcribeSettings();
    const m = await model(ears.baseUrl, ears.apiKey, ears.model);
    const instead = ears.retires ? ` OpenAI switches ${ears.model} off on ${ears.retires}: set AI_TRANSCRIBE_MODEL to gpt-transcribe.` : '';
    if (m.state === 'no') return fail(`${ears.model} can't write down speech: ${m.why.replace(/\.$/, '')}.${instead}`);
    sure = m.state === 'yes' && !ears.retires;
    parts.push(`${m.state === 'yes' ? `The key may use ${ears.model} for speech.` : `${ears.model} could not be looked up: add a video with speech to be sure.`}${instead}`);
  }
  // YouTube's very first video, which has been there since 2005.
  const id = 'jNQXAC9IVRw';
  const url = new URL(env.YOUTUBE_API_KEY ? `${env.YOUTUBE_API_URL}/videos` : env.YOUTUBE_OEMBED_URL);
  if (env.YOUTUBE_API_KEY) for (const [k, v] of Object.entries({ part: 'id', id, key: env.YOUTUBE_API_KEY })) url.searchParams.set(k, v);
  else for (const [k, v] of Object.entries({ url: `https://www.youtube.com/watch?v=${id}`, format: 'json' })) url.searchParams.set(k, v);
  const yt = await get(url.href);
  if (!yt.ok) return fail(`YouTube refused ${env.YOUTUBE_API_KEY ? 'the key' : 'to look a link up'}: ${await reason(yt)}.${env.YOUTUBE_API_KEY ? ' Check YOUTUBE_API_KEY, and that YouTube Data API v3 is on for it.' : ''}`);
  parts.push(env.YOUTUBE_API_KEY ? 'The YouTube key works.' : 'YouTube links are looked up without a key: title and picture, not length.');
  return (eyes.sees && sure ? ok : note)(parts.join(' '));
};

const myVoice: Check = async () => {
  if (env.AI_VOICE_PROVIDER === 'none') return off('"My voice" is off.');
  if (env.AI_VOICE_PROVIDER === 'dev') return fail('Using a robot stand-in for creators\' own voices, which is not allowed online.');
  const res = await get(`https://${env.AZURE_SPEECH_REGION}.api.cognitive.microsoft.com/customvoice/projects?api-version=2026-01-01`, { 'Ocp-Apim-Subscription-Key': env.AZURE_SPEECH_KEY! });
  if (!res.ok) return fail(`Azure refused custom voices for this key: ${await reason(res)}. It must be a paid (S0) Speech resource that Microsoft approved: aka.ms/customneural.`);
  return note('Azure accepts the key. Microsoft\'s approval only shows when a voice is made: save your own in Settings to be sure.');
};

const telegram: Check = async () => {
  if (env.TELEGRAM_PROVIDER === 'none') return off('Joining with Telegram, and messages there, are off.');
  if (env.TELEGRAM_PROVIDER === 'dev') return fail('Using a stand-in for Telegram, which is not allowed online: it lets anyone sign in as anyone.');
  const address = (url: string) => url.replace(/\/+$/, '');
  const bot = await get(`${address(env.TELEGRAM_API_URL)}/bot${env.TELEGRAM_BOT_TOKEN}/getMe`);
  if (!bot.ok) return fail(`Telegram refused the bot's token: ${await reason(bot)}. Check TELEGRAM_BOT_TOKEN.`);
  const { result } = (await bot.json()) as { result?: { username?: string } };
  // A sign-in that can't succeed: the code is made up. A wrong Client Secret is refused before that is noticed.
  const back = `${env.APP_URL}/api/auth/telegram/callback`;
  const signIn = await fetch(`${address(env.TELEGRAM_OAUTH_URL)}/token`, {
    method: 'POST',
    headers: { Authorization: `Basic ${Buffer.from(`${env.TELEGRAM_CLIENT_ID}:${env.TELEGRAM_CLIENT_SECRET}`).toString('base64')}` },
    body: new URLSearchParams({ grant_type: 'authorization_code', code: 'check', redirect_uri: back, client_id: env.TELEGRAM_CLIENT_ID!, code_verifier: 'check'.repeat(10) }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const said = await reason(signIn);
  if (signIn.status === 401 || /invalid_client|unauthorized_client/.test(said)) return fail(`@${result?.username} answers, but Telegram refused the Client Secret: ${said}. Check TELEGRAM_CLIENT_ID and TELEGRAM_CLIENT_SECRET.`);
  // Telegram has no way to ask which addresses it lets people come back to.
  return note(`@${result?.username} answers. To be sure of signing in, use the button on your site once. If Telegram refuses it, add ${env.APP_URL} and ${back} at @BotFather (your bot, Login Widget, Allowed URLs).`);
};

const chapa: Check = async () => {
  if (!env.CHAPA_SECRET_KEY) return off('Payments in Birr are off.');
  const res = await get('https://api.chapa.co/v1/banks', bearer(env.CHAPA_SECRET_KEY));
  if (!res.ok) return fail(`Chapa refused the key: ${await reason(res)}. Check CHAPA_SECRET_KEY.`);
  if (/TEST/.test(env.CHAPA_SECRET_KEY)) return note('The key works, but it is a TEST key: no real money moves. Use the live key when you are ready to sell.');
  return ok(`The live key works. Set the webhook at Chapa to ${env.APP_URL}/api/billing/webhooks/chapa.`);
};

const stripe: Check = async () => {
  if (!env.STRIPE_SECRET_KEY) return off('Card payments in dollars are off.');
  const res = await get('https://api.stripe.com/v1/balance', bearer(env.STRIPE_SECRET_KEY));
  if (!res.ok) return fail(`Stripe refused the key: ${await reason(res)}. Check STRIPE_SECRET_KEY.`);
  const { livemode } = (await res.json()) as { livemode?: boolean };
  if (!livemode) return note('The key works, but it is a test key: no real money moves. Use the live key when you are ready to sell.');
  return ok(`The live key works. Set the webhook at Stripe to ${env.APP_URL}/api/billing/webhooks/stripe.`);
};

const push: Check = async () => {
  if (!env.WEB_PUSH_PUBLIC_KEY || !env.WEB_PUSH_PRIVATE_KEY) return off('Phone and browser notifications are off.');
  const pair = createECDH('prime256v1');
  try {
    pair.setPrivateKey(Buffer.from(env.WEB_PUSH_PRIVATE_KEY, 'base64url'));
  } catch {
    return fail('WEB_PUSH_PRIVATE_KEY is not a valid key.');
  }
  return pair.getPublicKey('base64url') === env.WEB_PUSH_PUBLIC_KEY.replace(/=+$/, '')
    ? ok('The notification keys are a matching pair.')
    : fail('The two notification keys do not belong together: create both again as a pair.');
};

const CHECKS = {
  text: ['AI text', text],
  storage: ['File storage', storage],
  mail: ['Email', mail],
  football: ['Football data', football],
  backups: ['Backup copies', backups],
  images: ['AI pictures', images],
  voices: ['Voice-over', voices],
  video: ['AI video clips', video],
  clips: ['Clip mashups', clips],
  myvoice: ['My voice', myVoice],
  telegram: ['Telegram', telegram],
  chapa: ['Chapa (Birr)', chapa],
  stripe: ['Stripe (dollars)', stripe],
  push: ['Notifications', push],
} as const satisfies Record<string, readonly [string, Check]>;

export type CheckName = keyof typeof CHECKS;
export const CHECK_NAMES = Object.keys(CHECKS) as CheckName[];

/** Runs the checks side by side; one that breaks never hides the others. Results keep the order above. */
export function checkServices(names: CheckName[] = CHECK_NAMES, opts: CheckOptions = {}): Promise<CheckResult[]> {
  return Promise.all(
    CHECK_NAMES.filter((n) => names.includes(n)).map(async (name) => {
      const [label, run] = CHECKS[name];
      const outcome = await run(opts).catch((err: Error) => fail(/fetch failed|timeout|aborted/i.test(err.message) ? `Could not be reached: ${(err.cause as Error | undefined)?.message ?? err.message}` : err.message));
      return { name, label, status: outcome.status, detail: hideSecrets(outcome.detail).replace(/\s+/g, ' ').trim() };
    }),
  );
}
