import type { VideoLanguage } from '@sceneai/shared';

/**
 * For an element whose words are in a language of their own, not the page's: a screen reader
 * says them in it, Amharic gets its font, and Arabic runs from right to left. `dir` goes by the
 * words themselves, so a line in another language than its video still reads the right way.
 */
export const inLanguage = (lang: VideoLanguage | undefined) => ({ lang, dir: 'auto' as const });
