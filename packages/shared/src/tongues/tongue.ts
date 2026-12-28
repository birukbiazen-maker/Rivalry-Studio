import type { CommentaryStyle, LabelledCategory } from '../mashup';
import type { FormatKey, FormatWords } from '../mashup-formats';
import type { StyleLines } from '../mashup-lines';

/**
 * Everything ready-made in one language. A joke is written fresh for each language, never
 * translated word for word, and sits at the same place in every list as its counterpart in
 * English: that is how a video changes its language without an AI (`sameIn`), and where a
 * caption's comedy level comes from.
 */
export interface Tongue {
  similar: [string, string][];
  opposite: [string, string][];
  chaos: string[];
  endings: string[];
  again: [string, string];
  about: Record<LabelledCategory, string[]>;
  reaction: string[];
  styles: Record<CommentaryStyle, StyleLines>;
  say: Record<LabelledCategory, string[]>;
  roasts: [string, string][];
  verdicts: string[];
  formats: Record<FormatKey, FormatWords>;
}
