import { type CommentaryStyle, DELIVERY, type Delivery, isSaid, type LineSpeaker, MY_VOICE, rivalVoice, styleOf, type TimelineClip, type VideoLanguage, type VideoSettings } from '@sceneai/shared';
import type { PrismaService } from '../../common/prisma.service';
import type { MediaAsset } from '../../generated/prisma/client';

/**
 * What is said over a mashup's clips. A line is spoken once and kept: `key` is everything
 * its sound depends on (the voice, how it is said, the words), so moving clips around,
 * taking a line out and putting it back, or going back to an earlier voice costs nothing.
 */
export interface SpokenLine {
  by: LineSpeaker;
  text: string;
  voiceId: string;
  delivery: Delivery;
  key: string;
}

export const lineId = (by: LineSpeaker, text: string) => `${by}|${text}`;

/** The lines of a timeline, each once, in the voices chosen now. */
export async function spokenLines(db: PrismaService, project: { ownerId: string; language: VideoLanguage }, settings: VideoSettings, style: CommentaryStyle, clips: Pick<TimelineClip, 'say' | 'by'>[]): Promise<SpokenLine[]> {
  const voices: Record<LineSpeaker, string> = { a: settings.voiceId, b: rivalVoice(settings, project.language) };
  // A voice saved anew is another voice, and a deleted one is never used again.
  const mine = Object.values(voices).includes(MY_VOICE) ? ((await db.voiceProfile.findUnique({ where: { activeUserId: project.ownerId }, select: { id: true } }))?.id ?? 'none') : '';
  const lines = new Map<string, SpokenLine>();
  for (const { say: text, by } of clips) {
    if (!isSaid(text) || lines.has(lineId(by, text))) continue;
    const voiceId = voices[by];
    const how = styleOf(by, style);
    lines.set(lineId(by, text), { by, text, voiceId, delivery: DELIVERY[how], key: [voiceId, voiceId === MY_VOICE ? mine : '', how, project.language, text].join('|') });
  }
  return [...lines.values()];
}

/** The recordings there already are, by the lines' keys. */
export async function recordedLines(db: PrismaService, ownerId: string, lines: SpokenLine[]): Promise<Map<string, MediaAsset>> {
  if (!lines.length) return new Map();
  const rows = await db.mediaAsset.findMany({ where: { ownerId, kind: 'AUDIO', source: 'GENERATED', deletedAt: null, prompt: { in: lines.map((l) => l.key) } } });
  return new Map(rows.map((r) => [r.prompt!, r]));
}
