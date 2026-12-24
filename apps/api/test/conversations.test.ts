import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { containsEthiopic, isTalkScene, type Language, LINE_GAP, linesText, MAX_LINE_CHARS, mouthAt, sceneCountFor, type SceneLine, TALK_SCENES, wavBytes } from '@sceneai/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../src/common/prisma.service';
import { SPEECH_PROVIDER, type SpeechProvider } from '../src/modules/ai/types';
import { runRules } from '../src/modules/moderation/rules';
import { joinLines, speechOf } from '../src/modules/render/dialogue';
import { MediaProcessor } from '../src/modules/render/media.processor';
import { talkOf } from '../src/modules/render/prepare';
import { RenderProcessor } from '../src/modules/render/render.processor';
import { type RenderScene, voicePlacement, layout } from '../src/modules/render/renderer';
import { conversationFor, CONVERSATIONS_EACH } from '../src/modules/video/conversations';
import { WorkerModule } from '../src/worker.module';
import { bootApp, clubId, fan, grant, shutdown } from './helpers';

let app: INestApplication;
let worker: INestApplicationContext;
let prisma: PrismaService;

beforeAll(async () => {
  ({ app, prisma } = await bootApp());
  worker = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await worker.close();
  await shutdown(app);
});

type Fan = Awaited<ReturnType<typeof fan>>;
type SceneDto = {
  id: string;
  durationMs: number;
  narration: string;
  caption: string;
  lines: SceneLine[] | null;
  speech: { rate: number; loudness: string; spans: { fromMs: number; toMs: number }[] } | null;
  voiceAssetId: string | null;
  imageAssetId: string | null;
  ownVoice: boolean;
  voice: { durationMs: number } | null;
  simulation: { moment: string } | null;
};

async function video(a: Fan['a'], language: Language = 'en') {
  const res = await a
    .post('/api/video/projects', { idea: 'Two fans argue all the way to the derby', format: 'derby_roast', durationSec: 15, language, humorStyle: 'savage_friendly', aspectRatio: '9:16', clubId: await clubId(prisma, 'saint-george'), rivalClubId: await clubId(prisma, 'ethiopian-coffee'), fixtureId: null })
    .set('Idempotency-Key', `talk-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  expect(res.status).toBe(201);
  await worker.get(MediaProcessor).process(res.body.job.id, 1, 3);
  return res.body.project.id as string;
}
const scenesOf = async (a: Fan['a'], id: string) => (await a.get(`/api/video/projects/${id}`).expect(200)).body.scenes as SceneDto[];
const makeVoices = async (a: Fan['a'], id: string) => {
  const job = await a.post(`/api/video/projects/${id}/assets`).set('Idempotency-Key', `assets-${id}-${Math.random().toString(36).slice(2)}`).expect(201);
  await worker.get(MediaProcessor).process(job.body.id, 1, 3);
  return scenesOf(a, id);
};

/** A tone with silent ends, as a voice service or a phone might return it. */
function tone(secs: number, level: number, lead = 0.3, tail = 0.4, rate = 22050) {
  const s = new Float32Array(Math.round((lead + secs + tail) * rate));
  for (let i = 0; i < secs * rate; i++) s[Math.round(lead * rate) + i] = level * Math.sin((2 * Math.PI * 300 * i) / rate);
  return Buffer.from(wavBytes(s, rate));
}

describe('conversations', () => {
  it('joins two voices into one voice-over: silent ends cut, equally loud, with when each line is said', async () => {
    const { wav, durationMs, speech } = await joinLines([tone(1, 0.05), tone(2, 0.6, 0, 1)]);
    expect(wav.subarray(0, 4).toString()).toBe('RIFF');
    // 1 s, a pause, 2 s; each line keeps a breath (40 ms) where it had one.
    expect(Math.abs(durationMs - (3000 + LINE_GAP * 1000))).toBeLessThan(200);
    const [a, b] = speech.spans;
    expect(a!.fromMs).toBe(0);
    expect(b!.fromMs - a!.toMs).toBe(LINE_GAP * 1000);
    expect(Math.abs(b!.toMs - durationMs)).toBeLessThanOrEqual(2);
    // The quiet one and the loud one read the same; the pause between them is silent.
    const at = (ms: number) => Number(speech.loudness[Math.floor((ms / 1000) * speech.rate)]);
    expect(at(500)).toBeGreaterThanOrEqual(7);
    expect(Math.abs(at(500) - at(b!.fromMs + 1000))).toBeLessThanOrEqual(1);
    expect(at((a!.toMs + b!.fromMs) / 2)).toBe(0);
    await expect(joinLines([tone(1, 0.3), tone(0.5, 0)])).rejects.toThrow(/silent/);
  });

  it('says the rival’s lines a little deeper when both have the same voice, so two people are heard', async () => {
    const { wav, speech } = await joinLines([tone(1, 0.3), tone(1, 0.3)], [false, true]);
    const pcm = new Int16Array(wav.buffer.slice(wav.byteOffset + 44, wav.byteOffset + wav.length));
    /** How often the sound crosses zero upwards in a second: its pitch in Hz. */
    const pitch = ({ fromMs, toMs }: { fromMs: number; toMs: number }) => {
      const mid = Math.round((((fromMs + toMs) / 2 - 200) / 1000) * 44100);
      let n = 0;
      for (let i = mid + 1; i < mid + 0.4 * 44100; i++) if (pcm[i - 1]! < 0 && pcm[i]! >= 0) n++;
      return n / 0.4;
    };
    expect(Math.abs(pitch(speech.spans[0]!) - 300)).toBeLessThan(8);
    expect(Math.abs(pitch(speech.spans[1]!) - 270)).toBeLessThan(8);
  });

  it('writes scripts that end with the two fans talking, in the video’s language', async () => {
    for (const language of ['en', 'am'] as const) {
      const f = await fan(app, prisma);
      const last = (await scenesOf(f.a, await video(f.a, language))).at(-1)!;
      expect(last.lines!.map((l) => l.speaker)).toContain('hero');
      expect(last.lines!.map((l) => l.speaker)).toContain('villain');
      expect(last.narration).toBe(linesText(last.lines!));
      expect(isTalkScene(last.simulation!.moment)).toBe(true);
      expect(last.lines!.every((l) => containsEthiopic(l.text))).toBe(language === 'am');
    }
  });

  it('writes every length and format with the scenes the wizard prices, talking where it should, and no scene squeezed', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 100);
    const pro = await prisma.plan.findUniqueOrThrow({ where: { code: 'creator_pro' } });
    await prisma.subscription.updateMany({ where: { userId: f.id }, data: { planId: pro.id } });
    for (const [durationSec, format, talks] of [[15, 'derby_roast', 1], [30, 'derby_roast', 1], [45, 'funny_story', 2], [30, 'character_episode', 3], [15, 'character_episode', 2], [30, 'character_episode', 3], [30, 'character_episode', 3]] as const) {
      const res = await f.a
        .post('/api/video/projects', { idea: 'Two fans argue all the way to the derby', format, durationSec, language: 'am', humorStyle: 'funny', aspectRatio: '1:1', clubId: await clubId(prisma, 'saint-george'), rivalClubId: await clubId(prisma, 'ethiopian-coffee'), fixtureId: null })
        .set('Idempotency-Key', `length-${durationSec}-${format}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      await worker.get(MediaProcessor).process(res.body.job.id, 1, 3);
      const scenes = await scenesOf(f.a, res.body.project.id);
      const what = `${durationSec} s ${format}: ${scenes.map((s) => s.durationMs).join(' ')}`;
      expect(scenes, what).toHaveLength(sceneCountFor(durationSec, format));
      expect(scenes.filter((s) => s.lines), what).toHaveLength(talks);
      expect(scenes.filter((s) => s.lines).every((s) => isTalkScene(s.simulation!.moment)), what).toBe(true);
      // Never the same exchange twice, and the action is still there.
      expect(new Set(scenes.map((s) => s.narration)).size, what).toBe(scenes.length);
      expect(scenes.some((s) => s.simulation && !s.lines), what).toBe(true);
      expect(Math.min(...scenes.map((s) => s.durationMs)), what).toBeGreaterThan(3500);
      const total = scenes.reduce((a, s) => a + s.durationMs, 0) - (scenes.length - 1) * 400;
      expect(Math.abs(total - durationSec * 1000), what).toBeLessThan(1500); // the plan's limit allows 2 s over
    }
  });

  it('gives each fan their own voice, and the scene room for the last laugh', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 50);
    const id = await video(f.a);
    const said = vi.spyOn(worker.get<SpeechProvider>(SPEECH_PROVIDER, { strict: false }), 'synthesize');
    const talk = (await makeVoices(f.a, id)).at(-1)!;
    const voiceOf = (text: string) => said.mock.calls.find(([r]) => r.text === text)?.[0].voiceId;
    for (const l of talk.lines!) expect(voiceOf(l.text)).toBe(l.speaker === 'hero' ? 'commentator_en' : 'storyteller_en');
    expect(talk.speech!.spans).toHaveLength(talk.lines!.length);
    expect(talk.durationMs).toBeGreaterThan(talk.voice!.durationMs + 1000);
    // One scene, one voice-over, one credit.
    const scenes = await scenesOf(f.a, id);
    expect(scenes.every((s) => s.voice)).toBe(true);
    // A narrated scene has nobody to move the mouth of.
    expect(scenes[0]!.lines).toBeNull();
    expect(scenes[0]!.speech).toBeNull();
  });

  it('is edited line by line: new words or another speaker clear the voice-over, and it turns back into a narrator', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 50);
    const id = await video(f.a);
    const talk = (await makeVoices(f.a, id)).at(-1)!;
    const patch = async (body: object, status = 200) => {
      const res = await f.a.patch(`/api/video/projects/${id}/scenes/${talk.id}`, body);
      expect(res.status, JSON.stringify(res.body)).toBe(status);
      return status === 200 ? (res.body.scenes as SceneDto[]).at(-1)! : res.body;
    };
    // The caption alone, or the same lines again, change nothing that is heard.
    expect((await patch({ caption: 'New caption' })).voiceAssetId).toBe(talk.voiceAssetId);
    expect((await patch({ lines: talk.lines })).voiceAssetId).toBe(talk.voiceAssetId);
    // The same words from the other fan are a different voice-over.
    const swapped = await patch({ lines: talk.lines!.map((l) => ({ ...l, speaker: l.speaker === 'hero' ? 'villain' : 'hero' })) });
    expect(swapped).toMatchObject({ voiceAssetId: null, speech: null, narration: talk.narration });
    const lines: SceneLine[] = [{ speaker: 'villain', text: 'We are resting our best players.' }, { speaker: 'hero', text: 'Since which year?' }];
    expect(await patch({ lines })).toMatchObject({ lines, narration: 'We are resting our best players. Since which year?' });
    // Every line is moderated and measured.
    expect((await patch({ lines: [{ speaker: 'villain', text: 'I will kill you after the match' }] }, 422)).code).toBe('moderation_blocked');
    await patch({ lines: [] }, 400);
    await patch({ lines: Array.from({ length: 5 }, () => lines[0]) }, 400);
    await patch({ lines: [{ speaker: 'referee', text: 'Hello' }] }, 400);
    await patch({ lines: [{ speaker: 'hero', text: 'a'.repeat(MAX_LINE_CHARS + 1) }] }, 400);
    // A narrator reads the same words; the still shows the scene itself again.
    const drawn = (await scenesOf(f.a, id)).at(-1)!;
    const told = await patch({ lines: null });
    expect(told).toMatchObject({ lines: null, narration: 'We are resting our best players. Since which year?' });
    expect(told.imageAssetId).not.toBe(drawn.imageAssetId);
    // And words written over a conversation replace it.
    await patch({ lines });
    expect(await patch({ narration: 'One voice now.' })).toMatchObject({ lines: null, narration: 'One voice now.' });
    // Copied with the scene.
    await patch({ lines });
    const copy = (await f.a.post(`/api/video/projects/${id}/scenes/${talk.id}/duplicate`).expect(201)).body.scenes.at(-1) as SceneDto;
    expect(copy.id).not.toBe(talk.id);
    expect(copy.lines).toEqual(lines);
  });

  it('changes the rival’s voice without touching the narrator’s scenes, within the plan', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 50);
    const id = await video(f.a);
    await makeVoices(f.a, id);
    const set = (settings: object) => f.a.patch(`/api/video/projects/${id}`, { settings });
    // The voice it already had: nothing to redo.
    expect((await set({ rivalVoiceId: 'storyteller_en' }).expect(200)).body.scenes.every((s: SceneDto) => s.voiceAssetId)).toBe(true);
    const after = (await set({ rivalVoiceId: 'commentator_en' }).expect(200)).body.scenes as SceneDto[];
    expect(after.map((s) => !!s.voiceAssetId)).toEqual(after.map((s) => !s.lines));
    expect((await set({ rivalVoiceId: 'hype_en' })).status).toBe(402);
    expect((await set({ rivalVoiceId: 'nobody' })).status).toBe(400);
  });

  it('keeps the fan’s own recording of a conversation, whose mouths follow its sound', async () => {
    const f = await fan(app, prisma);
    const id = await video(f.a);
    const talk = (await scenesOf(f.a, id)).at(-1)!;
    const res = await f.a.raw.post(`/api/video/projects/${id}/scenes/${talk.id}/voice`).set('X-Requested-With', 'sceneai').field('ownVoice', 'true').attach('file', tone(2.4, 0.3), 'take.wav');
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const mine = (res.body.scenes as SceneDto[]).at(-1)!;
    expect(mine.ownVoice).toBe(true);
    expect(mine.speech!.spans).toEqual([]);
    expect(mine.speech!.loudness.length).toBeGreaterThan(50);
    expect(mine.speech!.loudness).toMatch(/[5-9]/);
    const edited = (await f.a.patch(`/api/video/projects/${id}/scenes/${talk.id}`, { lines: [{ speaker: 'hero', text: 'Said by me.' }] }).expect(200)).body.scenes.at(-1) as SceneDto;
    expect(edited.voiceAssetId).toBe(mine.voiceAssetId);
  });

  it('adds a ready-made conversation, free, with other words each time, and only where two fans meet', async () => {
    const f = await fan(app, prisma);
    const id = await video(f.a, 'am');
    const credits = (await f.a.get('/api/me')).body.credits;
    const add = (moment: string) => f.a.post(`/api/video/projects/${id}/moments`, { moment, talk: true, afterSceneId: null });
    for (const place of TALK_SCENES) {
      const added = ((await add(place).expect(201)).body.scenes as SceneDto[]).at(-1)!;
      expect(added.simulation!.moment).toBe(place);
      expect(added.lines!.every((l) => containsEthiopic(l.text))).toBe(true);
      expect(added.imageAssetId).toBeTruthy();
      expect(added.durationMs).toBeGreaterThan(3500);
    }
    await add('minibus_ride').expect(201);
    const said = (await scenesOf(f.a, id)).filter((s) => s.simulation?.moment === 'minibus_ride').map((s) => s.narration);
    expect(new Set(said).size).toBe(said.length);
    await add('street_party').expect(400);
    await add('penalty_miss').expect(400);
    expect((await f.a.get('/api/me')).body.credits).toBe(credits);
    // Without `talk`, the same place is still the fan scene it was.
    expect(((await f.a.post(`/api/video/projects/${id}/moments`, { moment: 'buna_watch', afterSceneId: null }).expect(201)).body.scenes as SceneDto[]).at(-1)!.lines).toBeNull();
  });

  it('redraws a conversation as a place where the two are seen talking', async () => {
    const f = await fan(app, prisma);
    const id = await video(f.a);
    const first = (await scenesOf(f.a, id))[0]!;
    await f.a.patch(`/api/video/projects/${id}/scenes/${first.id}`, { visualPrompt: 'A penalty flies over the bar', lines: [{ speaker: 'hero', text: 'Did you see that penalty?' }, { speaker: 'villain', text: 'I am trying to forget it.' }] }).expect(200);
    const redrawn = (await f.a.post(`/api/video/projects/${id}/scenes/${first.id}/animate`, {}).expect(201)).body.scenes[0] as SceneDto;
    expect(isTalkScene(redrawn.simulation!.moment)).toBe(true);
    // Unless the fan picks the pitch themselves: then the two are only heard.
    const chosen = (await f.a.post(`/api/video/projects/${id}/scenes/${first.id}/animate`, { moment: 'penalty_miss', beat: 1 }).expect(201)).body.scenes[0] as SceneDto;
    expect(chosen).toMatchObject({ simulation: { moment: 'penalty_miss' }, lines: [{ speaker: 'hero' }, { speaker: 'villain' }] });
  });

  it('moves the mouths exactly when the render plays the voice, also when it is sped up to fit', async () => {
    const { durationMs, speech } = await joinLines([tone(1, 0.3), tone(1.5, 0.3)]);
    const lines: SceneLine[] = [{ speaker: 'hero', text: 'One two three' }, { speaker: 'villain', text: 'Four five six seven' }];
    const scene = (length: number): RenderScene => ({ imagePath: 'x.png', voicePath: 'v.wav', voiceDurationMs: durationMs, durationMs: length, motion: 'still', transition: 'fade', caption: '', talk: { lines, speech, bubbles: true, braids: [] } });
    for (const [i, length] of [[0, 5000], [1, 5000], [1, 3000]] as const) {
      const scenes = [scene(length), scene(length)];
      const { entries } = layout(scenes);
      const play = voicePlacement(entries, i, durationMs);
      const track = talkOf(scenes, i)!;
      expect(play.tempo > 1).toBe(length === 3000);
      // Where the voice says the second line, on the scene's own clock.
      const from = (play.startMs - entries[i]!.startMs + speech.spans[1]!.fromMs / play.tempo) / 1000;
      expect(track.lines[1]!.from).toBeCloseTo(from, 3);
      expect(mouthAt(track, from + 0.4)).toBeGreaterThan(0.4);
      expect(mouthAt(track, from - 0.1 / play.tempo)).toBeLessThan(0.2);
    }
    expect(talkOf([{ ...scene(5000), talk: null }], 0)).toBeNull();
  });

  it('renders a video whose fans talk', async () => {
    const f = await fan(app, prisma);
    await grant(prisma, f.id, 50);
    const id = await video(f.a);
    // Two short scenes: a conversation recorded by the service, and one with the bubbles off.
    const [a, b, c] = await scenesOf(f.a, id);
    await f.a.delete(`/api/video/projects/${id}/scenes/${a!.id}`).expect(200);
    await f.a.patch(`/api/video/projects/${id}/scenes/${b!.id}`, { durationMs: 1500 }).expect(200);
    const r = await f.a.post(`/api/video/projects/${id}/render`).set('Idempotency-Key', `render-talk-${id}`).expect(201);
    await worker.get(RenderProcessor).process(r.body.id, 1, 2);
    expect((await f.a.get(`/api/jobs/${r.body.id}`)).body).toMatchObject({ status: 'SUCCEEDED', output: { id: expect.any(String) } });
    expect((await scenesOf(f.a, id)).at(-1)).toMatchObject({ id: c!.id, speech: { spans: [{ fromMs: 0 }, {}] } });
  });
});

describe('ready-made conversations', () => {
  const clubs = { club: 'Saint George', rival: 'Ethiopian Coffee' };
  it('fit the limits, pass moderation, name clubs properly and give the fan a say, in both languages', () => {
    for (const place of TALK_SCENES)
      for (const language of ['en', 'am'] as const)
        for (const names of [clubs, { club: null, rival: null }])
          for (let i = 0; i < CONVERSATIONS_EACH; i++) {
            const c = conversationFor(place, language, names, i);
            const all = [c.caption, ...c.lines.map((l) => l.text)];
            expect(new Set(c.lines.map((l) => l.speaker)).size, c.caption).toBe(2);
            for (const text of all) {
              expect(text).not.toMatch(/[{}]|\bs's\b|undefined|null/);
              expect(text.length).toBeLessThanOrEqual(MAX_LINE_CHARS);
              expect(containsEthiopic(text)).toBe(language === 'am');
              expect(runRules(text)).toEqual([]);
            }
          }
    const each = new Set(TALK_SCENES.flatMap((p) => Array.from({ length: CONVERSATIONS_EACH }, (_, i) => linesText(conversationFor(p, 'en', clubs, i).lines))));
    expect(each.size).toBe(TALK_SCENES.length * CONVERSATIONS_EACH);
  });

  it('have a quick one (a claim and a comeback) for a 15-second video everywhere', () => {
    for (const place of TALK_SCENES)
      for (const language of ['en', 'am'] as const) for (let i = 0; i < 5; i++) expect(conversationFor(place, language, clubs, i, true).lines).toHaveLength(2);
  });
});

it('reads how loud a finished recording is over time', async () => {
  const s = await speechOf(tone(1, 0.4, 0.5, 0.5));
  expect(s.loudness.slice(0, 10)).toMatch(/^0+$/);
  expect(s.loudness.slice(15, 34)).toMatch(/^[7-9]+$/);
});
