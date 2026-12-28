import type { VideoLanguage } from '@sceneai/shared';

/** The languages a video can be in, as an AI is told about them. */
const HOW: Record<VideoLanguage, string> = {
  en: 'English',
  am: 'Amharic (Ethiopic script)',
  om: 'Afaan Oromo (Latin letters, the Qubee spelling), as people in Ethiopia speak it every day',
  ar: 'Arabic (Arabic script, with ، and ؟): plain standard Arabic that fans everywhere read easily, no dialect',
  fr: 'French, with its accents, as fans talk in the stands',
  es: 'Spanish that is understood everywhere, with its accents, ¿ and ¡',
};
export const languageHow = (l: VideoLanguage) => HOW[l];
/** Jokes don't survive being translated. */
export const WRITE_FRESH = 'Write as somebody would who grew up with that language, with its own football words, sayings and rhythm; never translate a joke word for word: find the one that works there.';
