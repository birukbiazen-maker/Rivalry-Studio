import { type Moment, type MomentSignals, type TimelineClip, timelineClipSchema } from '@sceneai/shared';
import { z } from 'zod';
import type { PrismaService, Tx } from '../../common/prisma.service';
import type { ContentScene, Prisma, SourceMoment } from '../../generated/prisma/client';

/** Between the database's rows and the shapes the planner, the editor and the renderer share. */

const signalsSchema = z.object({ loudness: z.number(), motion: z.number(), pitch: z.number(), burst: z.number(), cuts: z.number() }).catch({ loudness: 0.5, motion: 0.5, pitch: 0.5, burst: 0, cuts: 0 });

export function momentOf(m: SourceMoment): Moment {
  return {
    id: m.id,
    sourceId: m.sourceId,
    startMs: m.startMs,
    endMs: m.endMs,
    peakMs: m.peakMs,
    category: m.category as Moment['category'],
    emotion: m.emotion as Moment['emotion'],
    description: m.description,
    tags: m.tags,
    participants: m.participants,
    transcript: m.transcript,
    comedy: m.comedy,
    confidence: m.confidence,
    signals: signalsSchema.parse(m.signals) as MomentSignals,
    evidence: m.evidence as Moment['evidence'],
    hidden: m.hidden,
  };
}

const optionsSchema = timelineClipSchema.pick({ speed: true, effect: true, sound: true, volume: true, fit: true, role: true });
const PLAIN: z.infer<typeof optionsSchema> = { speed: 1, effect: 'none', sound: 'none', volume: 1, fit: 'fill', role: null };

export function clipOf(s: ContentScene): TimelineClip {
  return {
    id: s.id,
    sourceId: s.sourceId!,
    momentId: s.momentId,
    fromMs: s.sourceFromMs!,
    durationMs: s.durationMs,
    caption: s.caption,
    transition: s.transition as TimelineClip['transition'],
    ...optionsSchema.catch(PLAIN).parse(s.clipOptions),
  };
}

/** A clip as a row, at its place on the timeline. */
export function clipRow(c: Omit<TimelineClip, 'id'>, order: number) {
  return {
    order,
    sourceId: c.sourceId,
    momentId: c.momentId,
    sourceFromMs: c.fromMs,
    durationMs: c.durationMs,
    caption: c.caption,
    transition: c.transition,
    motion: 'still',
    clipOptions: { speed: c.speed, effect: c.effect, sound: c.sound, volume: c.volume, fit: c.fit, role: c.role } satisfies Prisma.InputJsonValue,
  };
}

export const projectSources = (db: PrismaService | Tx, projectId: string) => db.videoSource.findMany({ where: { projectId }, orderBy: { order: 'asc' } });
