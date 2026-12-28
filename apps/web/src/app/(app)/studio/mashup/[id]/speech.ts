import { computeTimeline, isSaid, type LinePlace, linePlaces, lineLengths, lineTakesMs, type LineSpeaker, saidChunks, type TimelineClip, type VoiceLineDto } from '@sceneai/shared';

/** A line of the timeline, where it is heard. */
export interface Spoken {
  clipId: string;
  text: string;
  by: LineSpeaker;
  place: LinePlace;
  fromMs: number;
  toMs: number;
  /** Null until somebody has spoken it. */
  voice: VoiceLineDto | null;
}

const idOf = (by: LineSpeaker, text: string) => `${by}|${text.trim()}`;

/** Every line of the timeline and when it plays, by the rules the render follows. Without its voice yet, by about how long it takes to say. */
export function spokenOver(clips: TimelineClip[], voices: VoiceLineDto[], enabled: boolean): Spoken[] {
  if (!enabled) return [];
  const known = new Map(voices.map((v) => [idOf(v.by, v.text), v]));
  const lengths = lineLengths(clips, (by, text) => known.get(idOf(by, text))?.durationMs);
  return linePlaces(computeTimeline(clips).entries, lengths).flatMap((place, i) => {
    if (!place) return [];
    const { id, say, by } = clips[i]!;
    return [{ clipId: id, text: say.trim(), by, place, fromMs: place.startMs, toMs: place.startMs + lineTakesMs(place, lengths[i]!), voice: known.get(idOf(by, say)) ?? null }];
  });
}

/** How many different lines still need their voice: what speaking them costs, one by one. */
export const unspoken = (clips: Pick<TimelineClip, 'say' | 'by'>[], voices: VoiceLineDto[]) => {
  const known = new Set(voices.map((v) => idOf(v.by, v.text)));
  return new Set(clips.filter((c) => isSaid(c.say) && !known.has(idOf(c.by, c.say))).map((c) => idOf(c.by, c.say))).size;
};

/** The lines as subtitles, a few words at a time. */
export const subtitles = (spoken: Spoken[]) => spoken.flatMap((s) => saidChunks(s.text, s.toMs - s.fromMs).map((c) => ({ text: c.text, by: s.by, fromMs: s.fromMs + c.fromMs, toMs: s.fromMs + c.toMs })));
