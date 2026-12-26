import { type CopilotNote, MUSIC_TRACK_KEYS } from '@sceneai/shared';
import type { AppMessages } from '@/i18n/dict';

/** What a note says, in the language of the page. */
export function noteText(all: AppMessages, { what, n = 0, key = '' }: CopilotNote): string {
  const t = all.copilot.note;
  const m = all.mashup;
  const named = <T extends object>(names: T, k: string) => names[k as keyof T] as T[keyof T] | undefined;
  switch (what) {
    case 'comedy': return t.comedy(m.comedy[n as 1 | 2 | 3] ?? '');
    case 'format': return t.format(named(m.formats, key)?.label ?? key);
    case 'mode': return t.mode(named(m.mode, key)?.label ?? key);
    case 'voices': return named(t.voices, key) ?? '';
    case 'captions': return named(t.captions, key) ?? '';
    case 'style': return t.style(named(m.styles, key)?.label ?? key);
    case 'music': {
      const name = (MUSIC_TRACK_KEYS as readonly string[]).includes(key) ? (named(all.videoEditor.music, key)?.label ?? key) : key;
      return key === 'none' ? name : t.music(name);
    }
    case 'language': return t.language(named(all.languages, key) ?? key);
    case 'shape': return t.shape(named(m.shapes, key)?.label ?? key);
    case 'ending': return key ? t.endingWith(key === 'recording' ? t.ownReaction : (named(m.category, key) ?? key)) : t.ending;
    case 'no_match': return t.no_match(key === 'reaction' ? t.aReaction : (named(m.category, key) ?? key));
    default: {
      const text = t[what];
      return typeof text === 'function' ? text(n) : text;
    }
  }
}
