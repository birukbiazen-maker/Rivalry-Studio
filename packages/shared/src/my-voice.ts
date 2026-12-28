import type { Language } from './constants';
import type { VideoLanguage } from './languages';

/** The consent recording: long enough for the sentence, short enough to be only that. */
export const VOICE_CONSENT_MS = { min: 2_500, max: 30_000 } as const;
/** The voice sample (the cloning service takes 5-90 s of clean speech). */
export const VOICE_SAMPLE_MS = { min: 10_000, max: 90_000 } as const;

/**
 * The sentence a creator says to agree to their voice being copied. English is the voice
 * service's own wording and must not be changed: it checks the recording against it.
 * Amharic is our translation of it.
 */
export function voiceConsentText(language: Language, name: string, company: string): string {
  const n = name.trim();
  return language === 'am'
    ? `እኔ ${n} የድምፄ ቅጂዎች፣ የድምፄን ሰው ሠራሽ ቅጂ ለመፍጠርና ለመጠቀም በ${company} ጥቅም ላይ እንደሚውሉ አውቃለሁ።`
    : `I ${n} am aware that recordings of my voice will be used by ${company} to create and use a synthetic version of my voice.`;
}

/** What to read for the sample: about 25 seconds, with calm, excited and asking tones. */
export const VOICE_SAMPLE_TEXT: Record<Language, string> = {
  en: "Good evening, and welcome to the big match! The stands are full, the drums are loud, and nobody in this city is getting any sleep tonight. He takes the ball, he looks up... and what a strike! Goal! Can you believe it? Our neighbours have gone very quiet. Never mind, my friends. There is always next season, and the coffee is on us.",
  am: 'እንደምን አመሻችሁ፣ ወደ ታላቁ ጨዋታ እንኳን በደህና መጣችሁ! ስታዲየሙ ሞልቷል፣ ከበሮው ይሰማል፣ ዛሬ ማታ በዚህች ከተማ ማንም አይተኛም። ኳሱን ይዞ ቀና አለ... እንዴት ያለ ምት ነው! ጎል! ማመን ትችላላችሁ? ጎረቤቶቻችን በጣም ዝም ብለዋል። አይዟችሁ ወዳጆቼ። ሁልጊዜ የሚቀጥለው ዓመት አለ፣ ቡናውም በእኛ ነው።',
};

/** What the saved voice says when its owner tries it in Settings. */
export const VOICE_TEST_TEXT: Record<Language, string> = {
  en: 'This is my voice on SceneAi. And the referee says... play on!',
  am: 'ይህ በSceneAi ላይ ያለው ድምፄ ነው። ዳኛውም... ጨዋታው ይቀጥል አለ!',
};

/** Shown for the whole video when a voice-over is an AI copy of the creator's voice. */
export const AI_VOICE_LABEL: Record<VideoLanguage, string> = { en: 'AI VOICE', am: 'የAI ድምፅ', om: 'SAGALEE AI', ar: 'صوت بالذكاء الاصطناعي', fr: 'VOIX IA', es: 'VOZ IA' };
