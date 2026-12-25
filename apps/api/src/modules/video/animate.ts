import { type AnimatedScene, type AspectRatio, type Chant, chantMs, chantSchema, dimensionsFor, isChantScene, isFanScene, isTalkScene, lookBrand, type SceneLine, sceneLinesSchema, sceneSimulationSchema, type SimChoice, talkMs, type VideoSettings } from '@sceneai/shared';
import type { PrismaService } from '../../common/prisma.service';
import type { ContentScene } from '../../generated/prisma/client';
import type { MediaService } from '../media/media.service';
import { animatedBeats, animationFromText, beatDurationMs, scenePosterPng } from './moments';
import { frameLook } from './frame-look';
import { lengthFor } from './scene-length';

type Project = { id: string; ownerId: string | null; language: string; durationSec: number | null; club: Parameters<typeof lookBrand>[0]; rivalClub: Parameters<typeof lookBrand>[1] };

/** A scene's conversation, if it has one. */
export const linesOf = (scene: { lines: unknown }): SceneLine[] | null => sceneLinesSchema.nullable().catch(null).parse(scene.lines ?? null);

/** A scene's fan chant, if it has one. */
export const chantOf = (scene: { chant: unknown }): Chant | null => chantSchema.nullable().catch(null).parse(scene.chant ?? null);

/**
 * Turns a scene into an animation, in place: the one named, or the one that shows what its
 * words are about (a shot plays the shot, keeper and crowd reacting; with nothing to go on,
 * the fans' reaction to the video's own pitch moment). Its words stay; its picture becomes
 * the animation's poster; it grows to the animation's length while the video stays within
 * its own. A conversation goes to a place where its two people face each other, and is acted
 * out there; a chant goes to the stand. Original cartoon people only, badged SIMULATION; drawn here, free. Used by the
 * editor's Redraw, the visuals job and the render job alike.
 */
export async function animateSceneInPlace(
  deps: { prisma: PrismaService; media: MediaService },
  project: Project,
  scene: ContentScene,
  settings: VideoSettings,
  choice: { moment?: AnimatedScene; beat?: 0 | 1 | 2 } = {},
) {
  const scenes = await deps.prisma.contentScene.findMany({ where: { projectId: project.id }, orderBy: { order: 'asc' } });
  const sims = scenes.map((s) => sceneSimulationSchema.nullable().catch(null).parse(s.simulation ?? null));
  const videoMoment = sims.find((s) => s && !isFanScene(s.moment))?.moment ?? null;
  const lines = linesOf(scene);
  const chant = chantOf(scene);
  const read = () => animationFromText([scene.visualPrompt, scene.caption, scene.narration].join('\n'), videoMoment && !isFanScene(videoMoment) ? videoMoment : null);
  const facing = (a: ReturnType<typeof read>) =>
    lines && !isTalkScene(a.moment) ? { moment: 'buna_watch' as const, beat: 0 as const } : chant && !isChantScene(a.moment) ? { moment: 'terrace_drums' as const, beat: 0 as const } : a;
  const now = sims[scenes.findIndex((s) => s.id === scene.id)] ?? null;
  // A shootout's kick stays that kick, drawn again, until another animation is chosen.
  const kept = !choice.moment && now?.shootout ? { moment: now.moment, beat: now.beat, shootout: now.shootout } : null;
  const picked: SimChoice = kept ?? (choice.moment ? { moment: choice.moment, beat: (isFanScene(choice.moment) ? 0 : (choice.beat ?? 1)) as 0 | 1 | 2 } : facing(read()));
  const lang = project.language === 'am' ? 'am' : 'en';
  const { width, height } = dimensionsFor(settings.aspectRatio as AspectRatio, 1080);
  const brand = lookBrand(project.club, project.rivalClub, lang);
  const look = await frameLook(deps, project, settings);
  const png = scenePosterPng(picked, { lines, chant }, width, height, brand, project.id, settings, look);
  const poster = await deps.media.put({ ownerId: project.ownerId, kind: 'IMAGE', source: 'GENERATED', body: png, mime: 'image/png', width, height, provider: 'moment-illustrator', prompt: animatedBeats(picked.moment)[picked.beat]!.visualPrompt });
  const camera = now?.camera ?? 'match';
  const durationMs = kept ? scene.durationMs : await lengthFor(deps.prisma, project, scene, Math.max(beatDurationMs(picked.moment, picked.beat), lines ? talkMs(lines) : chant ? chantMs(chant) : 0));
  await deps.prisma.contentScene.update({ where: { id: scene.id }, data: { imageAssetId: poster.id, simulation: { ...picked, camera }, durationMs, clipAssetId: null } });
  return { asset: poster, picked };
}
