import { badgeText, type MatchOutcome } from '@sceneai/shared';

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
  /** A friend made something for the reader, or answered them with it. */
  | { key: 'banter_sent' | 'banter_answer'; actor: string; kind: 'TEXT' | 'MEME' | 'IMAGE' | 'VIDEO'; title: string }
  | { key: 'credits_added'; amount: number; reason: string }
  | { key: 'moderation'; suspended: boolean }
  | { key: 'badge'; code: string; name: string; description: string }
  | { key: 'render_failed' }
  | { key: 'render_ready'; title: string }
  | { key: 'payment_received'; description: string }
  | { key: 'challenge_result'; challenge: string; rank: number | null; points: number }
  | ({ key: 'match_soon'; kickoffAt: Date } & MatchSides)
  /** For a fan of one of the two clubs: how it went for theirs, and whether the other one is a rival they named. */
  | ({ key: 'match_over'; homeScore: number; awayScore: number; outcome: MatchOutcome; rival: boolean } & MatchSides)
  /** For a member of a prediction league who hasn't guessed: how many matches, and the first of them. */
  | ({ key: 'guess_soon'; missing: number; kickoffAt: Date } & MatchSides)
  /** A week in a prediction league is over. `video`: one about whoever came last can be made (or, for them, may be on its way). */
  | { key: 'league_week'; league: string; place: 'first' | 'between' | 'last' | 'level'; rank: number; points: number; winner: Placed | null; loser: Placed | null; video: boolean; sample: boolean }
  | { key: 'league_joined'; actor: string; league: string }
  /** A friend challenges the reader to a shootout, sealed five more for sudden death, or took the last kick (null: a visitor who gave no name). */
  | { key: 'shootout_sent' | 'shootout_level' | 'shootout_over'; actor: string | null };

/** Whoever finished in one place: one name, and how many more share it. */
interface Placed {
  name: string;
  others: number;
  points: number;
}

interface MatchSides {
  home: { name: string; nameAm: string | null };
  away: { name: string; nameAm: string | null };
  /** Made-up matches (development only) say so. */
  sample: boolean;
}

export type Lang = 'en' | 'am';

/** The clubs as fans say them, and the kick-off as they read it. */
const club = (c: MatchSides['home'], lang: Lang) => (lang === 'am' && c.nameAm ? c.nameAm : c.name);
const clock = (d: Date) => d.toLocaleTimeString('en-GB', { timeZone: 'Africa/Addis_Ababa', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const sampleNote = (sample: boolean, lang: Lang) => (sample ? (lang === 'am' ? ' (የናሙና መረጃ)' : ' (sample data)') : '');

const weekday = (d: Date, lang: Lang) => d.toLocaleDateString(lang === 'am' ? 'am-ET' : 'en-GB', { timeZone: 'Africa/Addis_Ababa', weekday: 'long' });
const points = (n: number, lang: Lang) => (lang === 'am' ? `${n} ነጥብ` : `${n} ${n === 1 ? 'point' : 'points'}`);
const placed = (p: Placed, lang: Lang) => (p.others ? (lang === 'am' ? `${p.name} እና ሌሎች ${p.others}` : `${p.name} and ${p.others} more`) : p.name);

const AT_FULL_TIME: Record<MatchOutcome, Record<Lang, { any: string; rival: string }>> = {
  won: {
    en: { any: 'Your club won! Make your victory video while it’s still fresh.', rival: 'You beat your rival! Make them a video they won’t forget.' },
    am: { any: 'ክለብዎ አሸነፈ! ደስታው ሳይበርድ የድል ቪዲዮዎን ይስሩ።', rival: 'ተቀናቃኝዎን አሸነፉ! የማይረሱት ቪዲዮ ይስሩላቸው።' },
  },
  lost: {
    en: { any: 'Not your day. Get your excuse in first, with a funny video.', rival: 'Your rival is already laughing. Get your excuse in first, with a funny video.' },
    am: { any: 'ዛሬ ቀኑ የእናንተ አልነበረም። ሰበብዎን በአስቂኝ ቪዲዮ ቀድመው ያቅርቡ።', rival: 'ተቀናቃኝዎ መሳቅ ጀምሯል። ሰበብዎን በአስቂኝ ቪዲዮ ቀድመው ያቅርቡ።' },
  },
  drawn: {
    en: { any: 'All square. Make a video about who should have won.', rival: 'All square with your rival. Make a video about who should have won.' },
    am: { any: 'ጨዋታው በአቻ ውጤት ተጠናቋል። ማን ማሸነፍ እንደነበረበት በቪዲዮ ያሳዩ።', rival: 'ከተቀናቃኝዎ ጋር አቻ ወጥታችኋል። ማን ማሸነፍ እንደነበረበት በቪዲዮ ያሳዩ።' },
  },
};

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
    case 'banter_sent': {
      const what = {
        VIDEO: am ? `${m.actor} ለእርስዎ ቪዲዮ ሰርተዋል` : `${m.actor} made a video for you`,
        MEME: am ? `${m.actor} ለእርስዎ ሚም ሰርተዋል` : `${m.actor} made a meme for you`,
        IMAGE: am ? `${m.actor} ለእርስዎ ምስል ሰርተዋል` : `${m.actor} made a picture for you`,
        TEXT: am ? `${m.actor} ለእርስዎ ልጥፍ ጽፈዋል` : `${m.actor} wrote something for you`,
      }[m.kind];
      return { title: what, body: am ? `“${m.title}”። አሁን ተራው የእርስዎ ነው።` : `“${m.title}”. Your turn!` };
    }
    case 'banter_answer': {
      const what = {
        VIDEO: am ? `${m.actor} በቪዲዮ መልስ ሰጥተውዎታል` : `${m.actor} answered you with a video`,
        MEME: am ? `${m.actor} በሚም መልስ ሰጥተውዎታል` : `${m.actor} answered you with a meme`,
        IMAGE: am ? `${m.actor} በምስል መልስ ሰጥተውዎታል` : `${m.actor} answered you with a picture`,
        TEXT: am ? `${m.actor} መልስ ሰጥተውዎታል` : `${m.actor} answered you`,
      }[m.kind];
      return { title: what, body: am ? `“${m.title}”። አሁን ተራው የእርስዎ ነው።` : `“${m.title}”. Your turn!` };
    }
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
    case 'match_soon': {
      const [home, away, time] = [club(m.home, lang), club(m.away, lang), clock(m.kickoffAt)];
      return {
        title: am ? `${home} ከ${away}፦ በ${time} ይጀምራል` : `${home} v ${away}: kick-off at ${time}`,
        body: (am ? 'በአዲስ አበባ ሰዓት። ከፊሽካው በፊት ቀልድዎን ያዘጋጁ።' : 'Addis Ababa time. Get your banter ready before the whistle.') + sampleNote(m.sample, lang),
      };
    }
    case 'match_over': {
      const score = `${club(m.home, lang)} ${m.homeScore}–${m.awayScore} ${club(m.away, lang)}`;
      return { title: am ? `ጨዋታው አልቋል፦ ${score}` : `Full time: ${score}`, body: AT_FULL_TIME[m.outcome][lang][m.rival ? 'rival' : 'any'] + sampleNote(m.sample, lang) };
    }
    case 'guess_soon': {
      const match = am ? `${club(m.home, lang)} ከ${club(m.away, lang)}` : `${club(m.home, lang)} v ${club(m.away, lang)}`;
      const when = `${weekday(m.kickoffAt, lang)} ${clock(m.kickoffAt)}`;
      return {
        title: am ? (m.missing === 1 ? 'አንድ ያልገመቱት ጨዋታ አለ' : `${m.missing} ያልገመቷቸው ጨዋታዎች አሉ`) : m.missing === 1 ? '1 match left to guess' : `${m.missing} matches left to guess`,
        body: (am ? `${m.missing === 1 ? 'ጨዋታው' : 'የመጀመሪያው'}፦ ${match}፣ ${when} (በአዲስ አበባ ሰዓት)። ከፊሽካው በፊት ይገምቱ።` : `${m.missing === 1 ? 'It is' : 'The first is'} ${match}, ${when} Addis Ababa time. Guess before the whistle.`) + sampleNote(m.sample, lang),
      };
    }
    case 'league_week': {
      const mine = points(m.points, lang);
      const winner = m.winner && (am ? `${placed(m.winner, lang)} በ${points(m.winner.points, lang)} አሸንፈዋል` : `${placed(m.winner, lang)} won with ${points(m.winner.points, lang)}`);
      const loser = m.loser && (am ? `${placed(m.loser, lang)} በ${points(m.loser.points, lang)} መጨረሻ ወጥተዋል` : `${placed(m.loser, lang)} came last with ${points(m.loser.points, lang)}`);
      const text = {
        first: {
          title: am ? `የሳምንቱ አሸናፊ እርስዎ ነዎት፦ ${m.league}` : `You won the week in ${m.league}!`,
          body: am ? `${mine} አግኝተዋል። ${loser}።${m.video ? ' ቪዲዮ ይስሩላቸው!' : ''}` : `You got ${mine}. ${loser}.${m.video ? ' Make them a video!' : ''}`,
        },
        between: {
          title: am ? `በዚህ ሳምንት ${m.rank}ኛ ወጥተዋል፦ ${m.league}` : `You came #${m.rank} this week in ${m.league}`,
          body: am ? `${mine} አግኝተዋል። ${winner}። ${loser}።${m.video ? ' ቪዲዮ ይስሩላቸው!' : ''}` : `You got ${mine}. ${winner}. ${loser}.${m.video ? ' Make them a video!' : ''}`,
        },
        last: {
          title: am ? `በዚህ ሳምንት መጨረሻ ወጥተዋል፦ ${m.league}` : `You came last this week in ${m.league}`,
          body: am ? `${mine} አግኝተዋል። ${winner}። ${m.video ? 'ይዘጋጁ፣ ስለእርስዎ ቪዲዮ ሊመጣ ይችላል!' : 'በሚቀጥለው ሳምንት አዲስ ዕድል አለ።'}` : `You got ${mine}. ${winner}. ${m.video ? 'Get ready, a video about it may be on its way!' : 'Next week is a new chance.'}`,
        },
        level: { title: am ? `በዚህ ሳምንት ሁሉም እኩል ነው፦ ${m.league}` : `All level this week in ${m.league}`, body: am ? `ሁሉም ${mine} አግኝቷል።` : `Everyone got ${mine}.` },
      }[m.place];
      return { title: text.title, body: text.body + sampleNote(m.sample, lang) };
    }
    case 'shootout_sent':
      return { title: am ? `${m.actor} በፍጹም ቅጣት ምት ይፈትኑዎታል` : `${m.actor} challenges you to a penalty shootout`, body: am ? 'ለእያንዳንዳችሁ አምስት ምት። የት እንደሚመቱ መገመት ይችላሉ?' : 'Five kicks each. Can you guess where they shoot?' };
    case 'shootout_level': {
      const who = m.actor ?? (am ? 'ጓደኛዎ' : 'your friend');
      return { title: am ? `ከ${who} ጋር እኩል ናችሁ፦ ሌላ አምስት ምት` : `Level with ${who}: sudden death`, body: am ? 'አሁን ተራው የእርስዎ ነው። አንድ ስህተት ጨዋታውን ይጨርሳል።' : 'It’s your turn now. One miss can end it.' };
    }
    case 'shootout_over': {
      const who = m.actor ?? (am ? 'ጓደኛዎ' : 'Your friend');
      // How it ended isn't said: they are to watch it.
      return { title: am ? `${who} የፍጹም ቅጣት ምቱን ጨርሰዋል` : `${who} finished your penalty shootout`, body: am ? 'እንዴት እንዳለቀ ይመልከቱ።' : 'Watch how it ended.' };
    }
    case 'league_joined':
      return { title: am ? `${m.actor} የግምት ሊግዎን ተቀላቅለዋል` : `${m.actor} joined your prediction league`, body: m.league };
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

/** Fixed parts of messages in Telegram. */
export const TELEGRAM_TEXT = {
  open: { en: 'Open SceneAi', am: 'SceneAiን ክፈት' },
  hello: {
    en: (name: string) => ({
      title: `Hello ${name}!`,
      body: "Here you'll hear when a friend answers you, when your video is ready and when your club plays. You can turn this off in SceneAi, in Settings. No need to write back: this bot only sends news.",
    }),
    am: (name: string) => ({
      title: `ሰላም ${name}!`,
      body: 'ጓደኛዎ ሲመልስልዎ፣ ቪዲዮዎ ሲዘጋጅና ክለብዎ ሲጫወት እዚህ እናሳውቅዎታለን። በSceneAi ቅንብሮች ውስጥ ማጥፋት ይችላሉ። መመለስ አያስፈልግም፤ ይህ ቦት ማሳወቂያ ብቻ ይልካል።',
    }),
  },
} as const;
