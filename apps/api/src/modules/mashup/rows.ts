import { isVideoLanguage, type CopilotAction, type CopilotMessageDto, type CopilotNote, type Moment, type MomentSignals, PLAIN_CLIP, spotSchema, type TimelineClip, timelineClipSchema, type VideoLanguage } from '@sceneai/shared';
import { z } from 'zod';
import type { PrismaService, Tx } from '../../common/prisma.service';
import type { ContentScene, CopilotMessage, Prisma, SourceMoment } from '../../generated/prisma/client';

/** Between the database's rows and the shapes the planner, the editor and the renderer share. */

const signalsSchema = z.object({ loudness: z.number(), motion: z.number(), pitch: z.number(), burst: z.number(), cuts: z.number() }).catch({ loudness: 0.5, motion: 0.5, pitch: 0.5, burst: 0, cuts: 0 });
/** Where a moment happens is kept beside its signals; moments found before that was looked for have none. */
const focusSchema = z.object({ focus: spotSchema.nullable() }).catch({ focus: null });

/** What was measured of a moment, as one column. */
export const signalsRow = (m: Pick<Moment, 'signals' | 'focus'>) => ({ ...m.signals, focus: m.focus && { ...m.focus } }) satisfies Prisma.InputJsonValue;

export function momentOf(m: SourceMoment): Moment {
  return {
    id: m.id,
    sourceId: m.sourceId,
    startMs: m.startMs,
    endMs: m.endMs,
    peakMs: m.peakMs,
    focus: focusSchema.parse(m.signals).focus,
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

// Clips saved before there were spots, marks and lines get their plain values.
const optionsSchema = timelineClipSchema.pick({ speed: true, effect: true, sound: true, volume: true, fit: true, role: true, spot: true, mark: true, replay: true, look: true, by: true });
type Options = z.infer<typeof optionsSchema>;
const optionsOf = (c: Options): Options => ({ speed: c.speed, effect: c.effect, sound: c.sound, volume: c.volume, fit: c.fit, role: c.role, spot: c.spot && { x: c.spot.x, y: c.spot.y }, mark: c.mark, replay: c.replay, look: c.look, by: c.by });

export function clipOf(s: ContentScene): TimelineClip {
  return {
    id: s.id,
    sourceId: s.sourceId!,
    momentId: s.momentId,
    fromMs: s.sourceFromMs!,
    durationMs: s.durationMs,
    caption: s.caption,
    say: s.narration,
    transition: s.transition as TimelineClip['transition'],
    ...optionsSchema.catch(optionsOf(PLAIN_CLIP)).parse(s.clipOptions),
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
    narration: c.say,
    transition: c.transition,
    motion: 'still',
    clipOptions: optionsOf(c) satisfies Prisma.InputJsonValue,
  };
}

export const projectSources = (db: PrismaService | Tx, projectId: string) => db.videoSource.findMany({ where: { projectId }, orderBy: { order: 'asc' } });

/** The language somebody asked for with the button, kept with their message. */
export const languageAsked = (m: Pick<CopilotMessage, 'notes'>): VideoLanguage | null => {
  const key = (m.notes as unknown as CopilotNote[]).find((n) => n.what === 'language')?.key;
  return isVideoLanguage(key) ? key : null;
};

/** A turn of the conversation with the copilot. What it did can be taken back until the timeline changes again. */
export const messageDto = (m: CopilotMessage, timelineVersion: number): CopilotMessageDto => ({
  id: m.id,
  from: m.fromCreator ? 'creator' : 'copilot',
  text: m.text,
  action: m.action as CopilotAction | null,
  clip: m.clip,
  language: m.fromCreator ? languageAsked(m) : null,
  notes: m.fromCreator ? [] : (m.notes as unknown as CopilotNote[]),
  canUndo: m.before !== null && m.timelineVersion === timelineVersion,
  createdAt: m.createdAt.toISOString(),
});
