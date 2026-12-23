import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { type Celebration, type LookBrand, type SimFrameOptions, mixSoundTrack, type SceneSimulation, simSceneOf, simSoundCues, type SoundCue, wavBytes } from '@rivalry/shared';
import { buildBackground, buildSticker } from './look';
import { renderSimClip } from './sim-clip';
import { layout, type RenderScene } from './renderer';

/**
 * Gives every scene its movement before the final encode. Simulations are animated
 * frame by frame into clips; in the matchday look every scene becomes a sticker that
 * pops in and floats over the club split (a simulation plays through the sticker's
 * hole). In the classic look a simulation fills the frame and pictures keep their
 * camera move. Used by the render job and the render benchmark alike.
 */
export async function prepareScenes(opts: {
  scenes: RenderScene[];
  sims: (SceneSimulation | null)[];
  matchday: boolean;
  /** The video's colours; simulations use them in both looks. */
  brand: LookBrand;
  width: number;
  height: number;
  dir: string;
  /** Keeps the same cartoon cast across a video's scenes. */
  seed: string;
  /** The fan's player in every animated scene: their shirt number and celebration. */
  player?: { heroNumber: number | null; celebration: Celebration };
  /** The fan's banner, embedded (data: URI) with its shape, hung in every animated scene. */
  banner?: SimFrameOptions['banner'];
  /** Build the sound-effects track (kicks, the net, the whistle, the crowd). */
  soundEffects?: boolean;
  /** Called before each simulation is animated; throw from it to stop (e.g. the render was cancelled). */
  beforeAnimate?: (sceneIndex: number) => Promise<void>;
}): Promise<{ soundTrack: string | null }> {
  const { scenes, width: W, height: H, dir, brand } = opts;
  const background = path.join(dir, 'background.png');
  if (opts.matchday) await buildBackground(brand, W, H, background);
  const animate = async (i: number) => {
    const sc = scenes[i]!;
    const sim = opts.sims[i]!;
    await opts.beforeAnimate?.(i);
    const clip = path.join(dir, `sim${i}.mp4`);
    const card = opts.matchday ? await buildSticker(null, path.join(dir, `sticker${i}.png`), W, H) : null;
    await renderSimClip({ scene: simSceneOf(sim), durationMs: sc.durationMs, W: card?.innerW ?? W, H: card?.innerH ?? H, brand, seed: opts.seed, outPath: clip, options: { ...opts.player, camera: sim.camera, banner: opts.banner ?? null } });
    if (card) Object.assign(sc, { kind: 'sticker', imagePath: path.join(dir, `sticker${i}.png`), background, stickerCentre: { x: card.cx, y: card.cy }, stickerClip: { path: clip, x: card.holeX, y: card.holeY, cardW: card.canvasW, cardH: card.canvasH } } satisfies Partial<RenderScene>);
    else Object.assign(sc, { kind: 'clip', imagePath: clip } satisfies Partial<RenderScene>);
  };
  // Animated scenes draw on worker threads, SIM_PARALLEL at a time.
  const queue = scenes.map((_, i) => i).filter((i) => opts.sims[i]);
  await Promise.all(
    Array.from({ length: Math.min(SIM_PARALLEL, queue.length) }, async () => {
      for (let i = queue.shift(); i !== undefined; i = queue.shift()) await animate(i);
    }),
  );
  if (opts.matchday) {
    for (const [i, sc] of scenes.entries()) {
      if (opts.sims[i]) continue;
      const sticker = path.join(dir, `sticker${i}.png`);
      const card = await buildSticker(sc.imagePath, sticker, W, H);
      Object.assign(sc, { kind: 'sticker', imagePath: sticker, background, stickerCentre: { x: card.cx, y: card.cy } } satisfies Partial<RenderScene>);
    }
  }
  return { soundTrack: opts.soundEffects ? await writeSoundTrack(scenes, opts.sims, opts.matchday, path.join(dir, 'sfx.wav')) : null };
}

/**
 * The video's sound effects on one track: each animated scene's sounds at its
 * place on the timeline, and a pop as each matchday sticker appears. Null when
 * nothing in the video makes a sound.
 */
export async function writeSoundTrack(scenes: RenderScene[], sims: (SceneSimulation | null)[], matchday: boolean, outPath: string) {
  const { entries, totalMs } = layout(scenes);
  const cues: SoundCue[] = [];
  scenes.forEach((sc, i) => {
    const start = entries[i]!.startMs / 1000;
    const sim = sims[i];
    if (sim) for (const c of simSoundCues(simSceneOf(sim), sc.durationMs / 1000)) cues.push({ ...c, t: start + c.t });
    if (matchday) cues.push({ t: start + 0.03, kind: 'pop', gain: 1 });
  });
  if (!cues.length) return null;
  await writeFile(outPath, wavBytes(mixSoundTrack(cues, totalMs / 1000)));
  return outPath;
}

/** How many of a video's animated scenes draw at once (each on its own core). */
const SIM_PARALLEL = 2;
