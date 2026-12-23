import { afterEach, describe, expect, it, vi } from 'vitest';
import { envSchema } from '../src/config/env';
import type { ProviderError } from '../src/modules/ai/types';
import { AzureVoiceCloneProvider } from '../src/modules/ai/voice-clone/azure.provider';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const provider = () => new AzureVoiceCloneProvider({ key: 'key-123', region: 'westeurope', model: 'DragonLatestNeural', pricePerMChar: 20, pollMs: 1, maxWaitMs: 200 });
const voice = { id: 'vp1', speakerName: 'Abebe Kebede', companyName: 'SceneAi', language: 'am' as const, consent: Buffer.from('consent-wav'), sample: Buffer.from('sample-wav') };
const BASE = 'https://westeurope.api.cognitive.microsoft.com/customvoice';

/** A stub of the service: `over` answers a "METHOD path" itself; the rest succeeds after one status check. */
function stub(over: Record<string, () => Response> = {}) {
  const calls: { op: string; url: string; init: RequestInit }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const u = String(url);
    const op = `${init?.method} ${u.replace(`${BASE}/`, '').replace('?api-version=2026-01-01', '')}`;
    calls.push({ op, url: u, init: init! });
    if (over[op]) return over[op]!();
    if (init?.method === 'DELETE') return new Response(null, { status: 204 });
    if (op.startsWith('POST')) return json({ status: 'NotStarted' }, 201);
    if (op === 'GET personalvoices/vp1') return json({ status: 'Succeeded', speakerProfileId: '3059912f-a3dc-49e3-bdd0-02e449df1fe3' });
    return json({ status: 'Succeeded' });
  });
  return calls;
}
const fails = async (p: Promise<unknown>) => (await p.then(() => null, (e) => e)) as ProviderError;
afterEach(() => vi.restoreAllMocks());

describe('Azure personal voice (stubbed service)', () => {
  it('makes a voice the way Microsoft’s sample does: project, checked consent, then the voice', async () => {
    const calls = stub();
    expect(await provider().create(voice)).toEqual({ externalId: '3059912f-a3dc-49e3-bdd0-02e449df1fe3' });
    expect(calls.map((c) => c.op)).toEqual(['PUT projects/sceneai-voices', 'POST consents/vp1', 'GET consents/vp1', 'POST personalvoices/vp1', 'GET personalvoices/vp1']);
    expect(calls.every((c) => c.url.endsWith('?api-version=2026-01-01') && (c.init.headers as Record<string, string>)['Ocp-Apim-Subscription-Key'] === 'key-123')).toBe(true);
    expect(JSON.parse(String(calls[0]!.init.body))).toMatchObject({ kind: 'PersonalVoice' });
    const consent = calls[1]!.init.body as FormData;
    expect(Object.fromEntries(['projectId', 'voiceTalentName', 'companyName', 'locale'].map((k) => [k, consent.get(k)]))).toEqual({ projectId: 'sceneai-voices', voiceTalentName: 'Abebe Kebede', companyName: 'SceneAi', locale: 'am-ET' });
    expect(await (consent.get('audioData') as File).text()).toBe('consent-wav');
    const made = calls[3]!.init.body as FormData;
    expect([made.get('consentId'), await (made.get('audioData') as File).text()]).toEqual(['vp1', 'sample-wav']);
  });

  it('refuses a voice whose consent does not match, tells the creator why, and leaves nothing behind', async () => {
    const calls = stub({ 'GET consents/vp1': () => json({ status: 'Failed' }) });
    const err = await fails(provider().create(voice));
    expect(err.userMessage).toBe('The voice service could not match your consent sentence. Read it exactly as written, or record in English.');
    expect(err.retryable).toBe(false);
    expect(calls.some((c) => c.op.startsWith('POST personalvoices'))).toBe(false); // no voice without consent
    expect(calls.slice(-2).map((c) => c.op)).toEqual(['DELETE personalvoices/vp1', 'DELETE consents/vp1']);
  });

  it('retries a busy service, and points a refused key or missing approval at the setup', async () => {
    stub({ 'POST consents/vp1': () => json({ error: { code: 'TooManyRequests' } }, 429) });
    expect((await fails(provider().create(voice))).retryable).toBe(true);
    vi.restoreAllMocks();
    stub({ 'PUT projects/sceneai-voices': () => json({ error: { code: 'Forbidden', message: 'Not approved' } }, 403) });
    const err = await fails(provider().create(voice));
    expect(err.message).toContain('Microsoft approved it');
    expect(err.userMessage).toBe('Saved voices are not set up correctly yet. Please try again later.');
    vi.restoreAllMocks();
    stub({ 'GET personalvoices/vp1': () => json({ status: 'Running' }) });
    expect((await fails(provider().create(voice))).message).toContain('still Running');
  });

  it('deletes the voice and the consent, is content when they are already gone, and reports a failure', async () => {
    const calls = stub({ 'DELETE personalvoices/vp1': () => new Response(null, { status: 404 }) });
    await provider().remove('vp1');
    expect(calls.map((c) => c.op)).toEqual(['DELETE personalvoices/vp1', 'DELETE consents/vp1']);
    vi.restoreAllMocks();
    stub({ 'DELETE consents/vp1': () => json({}, 500) });
    expect((await fails(provider().remove('vp1'))).message).toContain('delete 500');
  });

  it('speaks Amharic in the saved voice, with the words escaped', async () => {
    const wav = Buffer.alloc(44 + 48_000);
    wav.write('RIFF', 0); wav.write('WAVE', 8); wav.write('fmt ', 12); wav.writeUInt32LE(16, 16); wav.writeUInt32LE(48_000, 28); wav.write('data', 36); wav.writeUInt32LE(48_000, 40);
    const calls: { url: string; body: string }[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => (calls.push({ url: String(url), body: String(init!.body) }), new Response(new Uint8Array(wav))));
    const res = await provider().synthesize({ externalId: 'spk-1', text: 'ጎል! <b>&', language: 'am' });
    expect(calls[0]!.url).toBe('https://westeurope.tts.speech.microsoft.com/cognitiveservices/v1');
    expect(calls[0]!.body).toContain('<voice name="DragonLatestNeural"><mstts:ttsembedding speakerProfileId="spk-1"/><mstts:express-as style="Prompt"><lang xml:lang="am-ET">ጎል! &lt;b&gt;&amp;</lang>');
    expect(res).toMatchObject({ durationMs: 1000, usage: { costMicrosUsd: 8 * 20 } });
  });

  it('needs the Azure key and region, and refuses the stand-in in production', () => {
    const base = { DATABASE_URL: 'postgresql://x', JWT_ACCESS_SECRET: 'a'.repeat(32), JWT_REFRESH_SECRET: 'b'.repeat(32), MEDIA_SIGNING_SECRET: 'c'.repeat(32) };
    const problems = (extra: Record<string, string>) => {
      const r = envSchema.safeParse({ ...base, ...extra });
      return r.success ? [] : r.error.issues.map((i) => String(i.path[0]));
    };
    expect(problems({ AI_VOICE_PROVIDER: 'azure' })).toEqual(['AZURE_SPEECH_KEY']);
    expect(problems({ AI_VOICE_PROVIDER: 'azure', AZURE_SPEECH_KEY: 'k', AZURE_SPEECH_REGION: 'westeurope' })).toEqual([]);
    expect(problems({ NODE_ENV: 'production', AI_VOICE_PROVIDER: 'dev' })).toContain('AI_VOICE_PROVIDER');
    expect(problems({ NODE_ENV: 'production' })).not.toContain('AI_VOICE_PROVIDER');
  });
});
