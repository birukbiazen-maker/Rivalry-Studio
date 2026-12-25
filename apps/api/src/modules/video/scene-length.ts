import { type Scene, TALK_TAIL_MS, totalDurationMs } from '@sceneai/shared';
import type { PrismaService } from '../../common/prisma.service';

/**
 * How long a scene should be to fit a voice-over of `voiceMs`: long enough for the line
 * and a breath (at most 20 s), but only while the video stays within its requested
 * length; the renderer speeds up (to 1.5×) whatever still overruns.
 */
export function lengthForVoice(prisma: PrismaService, project: { id: string; durationSec: number | null }, scene: { id: string; durationMs: number }, voiceMs: number) {
  return lengthFor(prisma, project, scene, voiceMs + 600);
}

/** The same for a conversation, with room after the last word for the reaction. */
export function lengthForTalk(prisma: PrismaService, project: { id: string; durationSec: number | null }, scene: { id: string; durationMs: number }, voiceMs: number) {
  return lengthFor(prisma, project, scene, voiceMs + TALK_TAIL_MS);
}

/**
 * How long a scene should be to show `neededMs` (a voice-over and a breath, an animation):
 * at least what it is, at most 20 s, growing only while the video stays within its length.
 */
export async function lengthFor(prisma: PrismaService, project: { id: string; durationSec: number | null }, scene: { id: string; durationMs: number }, neededMs: number) {
  const needed = Math.min(20000, neededMs);
  if (needed <= scene.durationMs) return scene.durationMs;
  const all = await prisma.contentScene.findMany({ where: { projectId: project.id }, orderBy: { order: 'asc' }, select: { id: true, durationMs: true, transition: true } });
  // What the video really runs: only fades and slides overlap, cuts don't.
  const spare = (project.durationSec ?? 60) * 1000 - totalDurationMs(all as Pick<Scene, 'id' | 'durationMs' | 'transition'>[]);
  return Math.max(scene.durationMs, Math.min(needed, scene.durationMs + spare));
}
