import { badgeText } from '@sceneai/shared';

/**
 * Notification texts in both interface languages. A notification is written in
 * the recipient's language when it is created; push and email reuse that text.
 * Values in params that people typed (names, titles, comments) are not translated.
 */
export type NotificationMessage =
  | { key: 'reaction'; actor: string }
  | { key: 'comment'; actor: string; comment: string }
  | { key: 'follow'; actor: string }
  /** A friend's fan joined, or left, the reader's video; or a video with the reader's fan was posted. */
  | { key: 'fan_joined' | 'fan_left' | 'fan_posted'; actor: string; title: string }
  | { key: 'credits_added'; amount: number; reason: string }
  | { key: 'moderation'; suspended: boolean }
  | { key: 'badge'; code: string; name: string; description: string }
  | { key: 'render_failed' }
  | { key: 'render_ready'; title: string }
  | { key: 'payment_received'; description: string }
  | { key: 'challenge_result'; challenge: string; rank: number | null; points: number };

export type Lang = 'en' | 'am';

export function renderNotification(m: NotificationMessage, lang: Lang): { title: string; body: string } {
  const am = lang === 'am';
  switch (m.key) {
    case 'reaction':
      return { title: am ? `${m.actor} ለልጥፍዎ ምላሽ ሰጥተዋል` : `${m.actor} reacted to your post`, body: '' };
    case 'comment':
      return { title: am ? `${m.actor} በልጥፍዎ ላይ አስተያየት ሰጥተዋል` : `${m.actor} commented on your post`, body: m.comment };
    case 'follow':
      return { title: am ? `${m.actor} መከተል ጀምረዋል` : `${m.actor} started following you`, body: '' };
    case 'fan_joined':
      return { title: am ? `የ${m.actor} ደጋፊ አሁን በቪዲዮዎ ውስጥ ተቀናቃኙ ነው` : `${m.actor}’s fan is now the rival in your video`, body: m.title };
    case 'fan_left':
      return { title: am ? `${m.actor} ደጋፊያቸውን ከቪዲዮዎ አውጥተዋል` : `${m.actor} took their fan out of your video`, body: m.title };
    case 'fan_posted':
      return { title: am ? `${m.actor} ደጋፊዎ ያለበትን ቪዲዮ ለጥፈዋል` : `${m.actor} posted a video with your fan in it`, body: m.title };
    case 'credits_added':
      return { title: am ? `${m.amount} ክሬዲት ወደ መለያዎ ተጨምሯል` : `${m.amount} credits added to your account`, body: m.reason };
    case 'moderation':
      return {
        title: m.suspended ? (am ? 'መለያዎ ታግዷል' : 'Your account has been suspended') : am ? 'የማህበረሰብ ደንቦችን በመጣሱ ይዘቱ ተወግዷል' : 'Content removed for breaking community rules',
        body: am
          ? 'SceneAi ለቀልድ ነው እንጂ ለጥላቻ፣ ለዛቻ ወይም ለትንኮሳ አይደለም። ተሳስተናል ብለው ካሰቡ ለድጋፍ ሰጪዎች ይጻፉ።'
          : 'SceneAi is for banter, not hate, threats or harassment. Reply to support if you think we got this wrong.',
      };
    case 'badge': {
      const b = badgeText(m, lang);
      return { title: am ? `አዲስ ባጅ፦ ${b.name}` : `Badge unlocked: ${b.name}`, body: b.description };
    }
    case 'render_failed':
      return {
        title: am ? 'ቪዲዮዎን መስራት አልተቻለም' : 'Your video could not be rendered',
        body: am ? 'ክሬዲትዎ ተመልሷል። እንደገና ለመሞከር አርታዒውን ይክፈቱ።' : 'Credits were refunded. Open the editor to try again.',
      };
    case 'render_ready':
      return { title: am ? 'ቪዲዮዎ ዝግጁ ነው' : 'Your video is ready', body: m.title };
    case 'payment_received':
      return { title: am ? 'ክፍያዎ ደርሷል' : 'Payment received', body: m.description };
    case 'challenge_result':
      return {
        title:
          m.rank != null
            ? am
              ? `ውጤቱ ወጥቷል፦ ${m.rank}ኛ ወጥተዋል (+${m.points} ነጥብ)`
              : `Results are in: you placed #${m.rank} (+${m.points} pts)`
            : am
              ? 'የፍልሚያው ውጤት ወጥቷል'
              : 'Battle results are in',
        body: m.challenge,
      };
  }
}

/** Fixed parts of notification emails. */
export const EMAIL_TEXT = {
  open: { en: 'Open SceneAi', am: 'ወደ SceneAi ሂድ' },
  footer: {
    en: (url: string) => `You can choose which emails you get in Settings → Notifications: ${url}`,
    am: (url: string) => `የትኞቹን ኢሜይሎች እንደሚያገኙ በቅንብሮች → ማሳወቂያዎች ውስጥ መምረጥ ይችላሉ፦ ${url}`,
  },
} as const;
