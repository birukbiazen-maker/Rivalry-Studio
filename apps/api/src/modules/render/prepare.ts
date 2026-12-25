import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chantCues, chantLength, chantPlan, chantTrack, type ChantTrack, isChantScene, type LookBrand, type SimFrameOptions, mixSoundTrack, type SceneSimulation, simPlaylist, simSoundCues, type SoundCue, talkTrack, type TalkTrack, wavBytes } from '@sceneai/shared';
import { buildBackground, buildSticker } from './look';
import { fitClip } from './ai-clip';
import { renderSimClip } from './sim-clip';
import { layout, type RenderScene, voicePlacement } from './renderer';

/** Scene `i`'s conversation on the scene's clock, exactly where and how fast its voice-over plays (null: no conversation). */
export function talkOf(scenes: Pick<RenderScene, 'durationMs' | 'transition' | 'talk' | 'voicePath' | 'voiceDurationMs'>[], i: number): TalkTrack | null {
  const sc = scenes[i]!;
  if (!sc.talk) return null;
  const { inSceneMs, tempo } = voicePlacement(layout(scenes).entries, i, sc.voiceDurationMs);
  const voiced = sc.voicePath && sc.voiceDurationMs;
  return talkTrack({ lines: sc.talk.lines, durationMs: sc.durationMs, voiceMs: voiced ? sc.voiceDurationMs : null, speech: sc.talk.speech, voiceFromMs: inSceneMs, speed: tempo, bubbles: sc.talk.bubbles, braids: sc.talk.braids });
}

type Heard = Pick<RenderScene, 'durationMs' | 'transition' | 'talk' | 'chant' | 'voicePath' | 'voiceDurationMs'>;

/** Scene `i`'s chant on the scene's clock, exactly where and how fast its voices play (null: no chant). */
export function chantTrackOf(scenes: Heard[], i: number): ChantTrack | null {
  const sc = scenes[i]!;
  if (!sc.chant) return null;
  const { chant, own, speech, words } = sc.chant;
  const recorded = own && sc.voicePath && sc.voiceDurationMs ? sc.voiceDurationMs : null;
  const { inSceneMs, tempo } = voicePlacement(layout(scenes).entries, i, recorded ?? Math.round(chantLength(chantPlan(chant)) * 1000));
  return chantTrack({ chant, fromMs: inSceneMs, speed: tempo, words, recording: recorded ? { durationMs: recorded, speech } : null });
}

/**
 * Gives every scene its movement before the final encode. Simulations are animated
 * frame by frame into clips that fill the whole frame in both looks (the engine draws
 * each world out to the frame's shape). In the matchday look a picture scene becomes a
 * sticker that pops in and floats over the club split; in the classic look pictures keep
 * their camera move. Used by the render job and the render benchmark alike.
 */
export async function prepareScenes(opts: {
  scenes: RenderScene[];
  sims: (SceneSimulation | null)[];
  /** Each scene's AI video clip (a local MP4), if it has one: it plays full-frame, badged AI VIDEO. */
  clips?: (string | null)[];
  matchday: boolean;
  /** The video's colours; simulations use them in both looks. */
  brand: LookBrand;
  width: number;
  height: number;
  dir: string;
  /** Keeps the same cartoon cast across a video's scenes. */
  seed: string;
  /** The creator's choices in every animated scene: their fan and a friend's, their player's number and celebration, their banner (see frameLook). */
  look?: Pick<SimFrameOptions, 'heroNumber' | 'celebration' | 'banner' | 'fan' | 'friend' | 'names'>;
  /** Build the sound-effects track (kicks, the net, the whistle, the crowd). */
  soundEffects?: boolean;
  /** Matchday look with every overlay ('full') or captions only ('clean'): the badge sits above the ticker only when there is one. */
  screenText?: 'full' | 'clean';
  /** Called before each simulation is animated; throw from it to stop (e.g. the render was cancelled). */
  beforeAnimate?: (sceneIndex: number) => Promise<void>;
}): Promise<{ soundTrack: string | null; beatTrack: string | null }> {
  const { scenes, width: W, height: H, dir, brand } = opts;
  const background = path.join(dir, 'background.png');
  const clips = opts.clips ?? [];
  if (opts.matchday && scenes.some((_, i) => !opts.sims[i] && !clips[i])) await buildBackground(brand, W, H, background);
  // In the matchday look the badge sits above the ticker band (64 units at the bottom).
  const badgeBottom = opts.matchday && opts.screenText !== 'clean' ? Math.round(80 * (Math.min(W, H) / 1080)) : 0;
  const animate = async (i: number) => {
    const sc = scenes[i]!;
    const sim = opts.sims[i]!;
    await opts.beforeAnimate?.(i);
    const clip = path.join(dir, `sim${i}.mp4`);
    // An animation fills the whole frame, in both looks: its world is drawn out to the frame's shape.
    // The scene plays its beat, then the moment's next beats, to its last second.
    await renderSimClip({ parts: simPlaylist(sim, sc.durationMs, opts.sims[i + 1] ?? null, talkOf(scenes, i), chantTrackOf(scenes, i)), durationMs: sc.durationMs, W, H, brand, seed: opts.seed, outPath: clip, options: { ...opts.look, camera: sim.camera, badgeBottom } });
    Object.assign(sc, { kind: 'clip', imagePath: clip } satisfies Partial<RenderScene>);
  };
  // Animated scenes draw on worker threads, SIM_PARALLEL at a time.
  const queue = scenes.map((_, i) => i).filter((i) => opts.sims[i]);
  await Promise.all(
    Array.from({ length: Math.min(SIM_PARALLEL, queue.length) }, async () => {
      for (let i = queue.shift(); i !== undefined; i = queue.shift()) await animate(i);
    }),
  );
  // AI clips fill the frame too, cut to the scene's length, carrying their own badge.
  for (const [i, input] of clips.entries()) {
    if (!input || opts.sims[i]) continue;
    await opts.beforeAnimate?.(i);
    const out = path.join(dir, `aiclip${i}.mp4`);
    await fitClip({ input, out, W, H, durationMs: scenes[i]!.durationMs, fps: 30, language: brand.language === 'am' ? 'am' : 'en', badgeBottom });
    Object.assign(scenes[i]!, { kind: 'clip', imagePath: out } satisfies Partial<RenderScene>);
  }
  if (opts.matchday) {
    for (const [i, sc] of scenes.entries()) {
      if (opts.sims[i] || sc.kind === 'clip') continue;
      const sticker = path.join(dir, `sticker${i}.png`);
      const card = await buildSticker(sc.imagePath, sticker, W, H);
      Object.assign(sc, { kind: 'sticker', imagePath: sticker, background, stickerCentre: { x: card.cx, y: card.cy } } satisfies Partial<RenderScene>);
    }
  }
  return opts.soundEffects ? writeSoundTrack(scenes, opts.sims, opts.matchday, dir) : { soundTrack: null, beatTrack: null };
}

/**
 * The video's sound effects on one track: each animated scene's sounds at its
 * place on the timeline, and a pop as each matchday sticker appears; the drum and claps
 * of chants on another, since they aren't turned down under the voices. Null when there
 * is nothing to hear.
 */
export async function writeSoundTrack(scenes: RenderScene[], sims: (SceneSimulation | null)[], matchday: boolean, dir: string) {
  const { cues, totalMs } = videoSoundCues(scenes, sims, matchday);
  const write = async (name: string, part: SoundCue[]) => {
    if (!part.length) return null;
    const outPath = path.join(dir, name);
    await writeFile(outPath, wavBytes(mixSoundTrack(part, totalMs / 1000)));
    return outPath;
  };
  return { soundTrack: await write('sfx.wav', cues.filter((c) => !c.beat)), beatTrack: await write('beat.wav', cues.filter((c) => c.beat)) };
}

/** Every sound of a video, on its timeline: the animations' own, and a pop as each matchday picture sticker appears (not for AI clips, which fill the frame). */
export function videoSoundCues(scenes: (Heard & Pick<RenderScene, 'kind'>)[], sims: (SceneSimulation | null)[], matchday: boolean) {
  const { entries, totalMs } = layout(scenes);
  const cues: SoundCue[] = [];
  scenes.forEach((sc, i) => {
    const start = entries[i]!.startMs / 1000;
    const sim = sims[i];
    const chant = chantTrackOf(scenes, i);
    if (sim)
      for (const part of simPlaylist(sim, sc.durationMs, sims[i + 1] ?? null, talkOf(scenes, i), chant))
        for (const c of simSoundCues(part.scene, part.end - part.start)) cues.push({ ...c, t: start + part.start + c.t });
    // A chant over a picture or on the pitch is heard, not seen: its drum and claps all the same.
    if (chant && !(sim && isChantScene(sim.moment))) for (const c of chantCues(chant, sc.durationMs / 1000)) cues.push({ ...c, t: start + c.t });
    if (matchday && !sim && sc.kind !== 'clip') cues.push({ t: start + 0.03, kind: 'pop', gain: 1 }); // a picture's sticker pops in; animations and AI clips fill the frame
  });
  return { cues, totalMs };
}

/** How many of a video's animated scenes draw at once (each on its own core). */
const SIM_PARALLEL = 2;
