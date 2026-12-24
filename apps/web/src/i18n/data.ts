import type { ClubDto, FixtureDto } from '@sceneai/shared';
import type { Locale } from './core';

/** Club names as fans say them: the stored Amharic name in Amharic, else the English name. */
export function clubName(club: Pick<ClubDto, 'name' | 'nameAm'> | null | undefined, fallback: string, locale: Locale) {
  if (!club) return fallback;
  return locale === 'am' && club.nameAm ? club.nameAm : club.name;
}

export function fixtureSides(f: Pick<FixtureDto, 'homeClub' | 'awayClub' | 'homeName' | 'awayName'>, locale: Locale) {
  return { home: clubName(f.homeClub, f.homeName, locale), away: clubName(f.awayClub, f.awayName, locale) };
}

const LEAGUES_AM: Record<string, string> = {
  'Ethiopian Premier League': 'የኢትዮጵያ ፕሪሚየር ሊግ',
  'Premier League': 'ፕሪሚየር ሊግ',
  'Ethiopian PL': 'የኢትዮጵያ ፕሪሚየር ሊግ',
};
export const leagueName = (name: string, locale: Locale) => (locale === 'am' ? (LEAGUES_AM[name] ?? name) : name);

/** Fixed informational texts the API sends with football data. */
export const SERVER_TEXT_AM: Record<string, string> = {
  'Match data is temporarily unavailable from our provider.': 'የጨዋታ መረጃ ከአቅራቢያችን ለጊዜው አይገኝም።',
  'Match data has not been loaded yet.': 'የጨዋታ መረጃ ገና አልተጫነም።',
  'Some match data could not be refreshed; showing the last known information.': 'አንዳንድ የጨዋታ መረጃዎች ሊታደሱ አልቻሉም፤ የመጨረሻው የሚታወቀው መረጃ እየታየ ነው።',
  // Progress messages of generation and render jobs
  'All scenes have visuals and voice': 'ሁሉም ትዕይንቶች ምስልና ድምፅ አላቸው',
  'Back to the writers’ room…': 'ወደ ጸሐፊዎቹ ክፍል ተመልሷል…',
  Cancelled: 'ተሰርዟል',
  'Checking jokes against the community rules…': 'ቀልዶቹን ከማህበረሰብ ደንቦች ጋር በማመሳከር ላይ…',
  'Cutting scenes, captions and sound together…': 'ትዕይንቶችን፣ ጽሑፎችንና ድምፅን በማቀናጀት ላይ…',
  'Gathering scenes…': 'ትዕይንቶችን በማሰባሰብ ላይ…',
  'Hit a snag — retrying shortly…': 'እንቅፋት ገጥሟል — በቅርቡ እንደገና ይሞከራል…',
  'Illustration ready': 'ምስሉ ዝግጁ ነው',
  'In the queue for the edit suite…': 'ለአርትዖት ወረፋ ላይ…',
  'Loading visuals and audio…': 'ምስሎችንና ድምፅን በመጫን ላይ…',
  'Queued for the illustrators and voice booth…': 'ለሠዓሊዎችና ለድምፅ ክፍሉ ወረፋ ላይ…',
  'Render cancelled — credits refunded': 'ቪዲዮው ተሰርዟል — ክሬዲትዎ ተመልሷል',
  'Render hiccup — retrying…': 'ትንሽ ችግር ገጥሟል — እንደገና በመሞከር ላይ…',
  'Scene updated': 'ትዕይንቱ ታድሷል',
  'Sketching your illustration…': 'ምስልዎን በመሳል ላይ…',
  'Stopping…': 'በማቆም ላይ…',
  'Storyboard ready for review': 'ስቶሪቦርዱ ለግምገማ ዝግጁ ነው',
  'Uploading your video…': 'ቪዲዮዎን በመጫን ላይ…',
  'Waiting for an illustrator…': 'ሠዓሊ በመጠባበቅ ላይ…',
  'Warming up the writers’ room…': 'የጸሐፊዎቹን ክፍል በማዘጋጀት ላይ…',
  'Writing the script…': 'ስክሪፕቱን በመጻፍ ላይ…',
  'Your video is ready': 'ቪዲዮዎ ዝግጁ ነው',
  // Job errors
  Interrupted: 'ተቋርጧል',
  'This job was interrupted. Your credits have been refunded — please try again.': 'ይህ ሥራ ተቋርጧል። ክሬዲትዎ ተመልሷል — እባክዎ እንደገና ይሞክሩ።',
  'This render was interrupted. Your credits have been refunded — please try again.': 'ቪዲዮ መሥራቱ ተቋርጧል። ክሬዲትዎ ተመልሷል — እባክዎ እንደገና ይሞክሩ።',
  'The render failed. Your credits have been refunded — please try again.': 'ቪዲዮ መሥራቱ አልተሳካም። ክሬዲትዎ ተመልሷል — እባክዎ እንደገና ይሞክሩ።',
  'Generation failed. Your credits have been refunded — please try again.': 'መፍጠሩ አልተሳካም። ክሬዲትዎ ተመልሷል — እባክዎ እንደገና ይሞክሩ።',
  'The AI service is having a moment. Please try again.': 'የAI አገልግሎቱ ለጊዜው ተቸግሯል። እባክዎ እንደገና ይሞክሩ።',
  'A scene is missing its visual.': 'አንድ ትዕይንት ምስል ይጎድለዋል።',
  'Scenes were deleted while the render was queued. Please render again.': 'ቪዲዮው ወረፋ ላይ ሳለ ትዕይንቶች ተሰርዘዋል። እባክዎ እንደገና ይሥሩ።',
  'Image generation is not set up correctly yet. Please try again later.': 'የምስል መፍጠሪያው ገና በትክክል አልተዘጋጀም። እባክዎ ቆይተው ይሞክሩ።',
  'The image service rejected this request.': 'የምስል አገልግሎቱ ይህን ጥያቄ አልተቀበለም።',
  'The image service returned something we could not use.': 'የምስል አገልግሎቱ ልንጠቀምበት የማንችለውን ነገር መልሷል።',
  'That image idea was declined by the image model. Try a different description.': 'የምስል ሞዴሉ ይህን ሃሳብ አልተቀበለም። ሌላ መግለጫ ይሞክሩ።',
  'That scene was deleted.': 'ያ ትዕይንት ተሰርዟል።',
  'Learning your voice…': 'ድምፅዎን እየተማረ ነው…',
  'Your voice is ready': 'ድምፅዎ ዝግጁ ነው',
  'Your saved voice is not ready. Record it in Settings → My voice, or pick another narrator.': 'የተቀመጠው ድምፅዎ ዝግጁ አይደለም። በቅንብሮች → የእኔ ድምፅ ውስጥ ይቅዱት፣ ወይም ሌላ ተራኪ ይምረጡ።',
  'Saved voices are not set up correctly yet. Please try again later.': 'የተቀመጡ ድምፆች ገና በትክክል አልተዘጋጁም። እባክዎ ቆይተው ይሞክሩ።',
  'The voice service could not match your consent sentence. Read it exactly as written, or record in English.': 'የድምፅ አገልግሎቱ የመስማሚያ ዓረፍተ ነገርዎን ማዛመድ አልቻለም። እንደተጻፈው በትክክል ያንብቡት፣ ወይም በእንግሊዝኛ ይቅዱ።',
  'The voice service could not use your recording. Record again somewhere quiet, in your natural voice.': 'የድምፅ አገልግሎቱ ቅጂዎን መጠቀም አልቻለም። ጸጥ ባለ ቦታ በተፈጥሯዊ ድምፅዎ እንደገና ይቅዱ።',
  'The voice service is busy. Please try again in a few minutes.': 'የድምፅ አገልግሎቱ ሥራ በዝቶበታል። እባክዎ ከጥቂት ደቂቃዎች በኋላ ይሞክሩ።',
  'Making your voice was interrupted. Please record it again.': 'ድምፅዎን መሥራቱ ተቋርጧል። እባክዎ እንደገና ይቅዱ።',
  "We couldn't make this scene's voices. Please try again.": 'የዚህን ትዕይንት ድምፆች መሥራት አልቻልንም። እባክዎ እንደገና ይሞክሩ።',
  'We could not make your voice. Please record it again.': 'ድምፅዎን መሥራት አልቻልንም። እባክዎ እንደገና ይቅዱ።',
  'Your recording is missing. Please record it again.': 'ቅጂዎ ጠፍቷል። እባክዎ እንደገና ይቅዱ።',
  'Filming this scene with AI…': 'ይህን ትዕይንት በAI እየቀረጽን ነው…',
  'AI video clips are not set up correctly yet. Please try again later.': 'AI ቪዲዮ ክሊፖች ገና በትክክል አልተዘጋጁም። እባክዎ ቆይተው ይሞክሩ።',
  'The AI video service declined this scene. Try different words.': 'የAI ቪዲዮ አገልግሎቱ ይህን ትዕይንት አልተቀበለም። ሌላ ቃላት ይሞክሩ።',
  'The AI video service could not make this clip. Your credits have been refunded.': 'የAI ቪዲዮ አገልግሎቱ ይህን ክሊፕ መስራት አልቻለም። ክሬዲትዎ ተመልሷል።',
  'The AI video service rejected this request.': 'የAI ቪዲዮ አገልግሎቱ ይህን ጥያቄ አልተቀበለም።',
  'The AI declined this request. Try rephrasing it with a lighter touch.': 'AI ይህን ጥያቄ አልተቀበለም። በቀለለ መንገድ እንደገና ይጻፉት።',
  'The AI is busy right now. Please try again in a minute.': 'AI አሁን ሥራ በዝቶበታል። እባክዎ ከአንድ ደቂቃ በኋላ ይሞክሩ።',
  'The AI ran out of room. Please try again.': 'AI ቦታ አልበቃውም። እባክዎ እንደገና ይሞክሩ።',
  'The AI returned something we could not use. Please try again.': 'AI ልንጠቀምበት የማንችለውን ነገር መልሷል። እባክዎ እንደገና ይሞክሩ።',
  'The AI service is not configured correctly.': 'የAI አገልግሎቱ በትክክል አልተዋቀረም።',
  'The AI took too long to answer. Please try again.': 'AI ለመመለስ ብዙ ጊዜ ወሰደ። እባክዎ እንደገና ይሞክሩ።',
  'Voice generation failed for this text.': 'ለዚህ ጽሑፍ ድምፅ መፍጠር አልተሳካም።',
  'Voice generation is unavailable on this server.': 'በዚህ አገልጋይ ላይ ድምፅ መፍጠር አይገኝም።',
  // Data source label
  'Sample data (development only)': 'የናሙና መረጃ (ለሙከራ ብቻ)',
  // Credit history (fixed descriptions)
  'Scene illustration': 'የትዕይንት ምስል',
  'Scene voiceover': 'የትዕይንት ድምፅ',
  'Video script & storyboard': 'የቪዲዮ ስክሪፕትና ስቶሪቦርድ',
  'Video script rewrite': 'የቪዲዮ ስክሪፕት እንደገና መጻፍ',
  'AI illustration': 'የAI ምስል',
};
const PLAN_AM: Record<string, string> = { Free: 'ነጻ' };
const PACK_AM: Record<string, string> = { 'Halftime Top-up': 'የእረፍት ሰዓት ሙሌት', 'Derby Day Bundle': 'የደርቢ ቀን ጥቅል' };
const REFUND_REASON_AM: Record<string, string> = {
  'render failed': 'ቪዲዮው አልተሳካም',
  'render cancelled': 'ቪዲዮው ተሰርዟል',
  'render interrupted': 'ቪዲዮው ተቋርጧል',
  'job interrupted': 'ሥራው ተቋርጧል',
  'cancelled before completion': 'ከመጠናቀቁ በፊት ተሰርዟል',
  'image failed': 'ምስሉ አልተሳካም',
  'voice failed': 'ድምፁ አልተሳካም',
  'storyboard failed': 'ስቶሪቦርዱ አልተሳካም',
  'video assets failed': 'የቪዲዮ ግብዓቶቹ አልተሳኩም',
};
const plan = (n: string) => PLAN_AM[n] ?? n;
const SERVER_PATTERNS_AM: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^Preparing scene (\d+)…$/, (m) => `ትዕይንት ${m[1]}ን በማዘጋጀት ላይ…`],
  [/^Animating scene (\d+)…$/, (m) => `ትዕይንት ${m[1]}ን በማንቀሳቀስ ላይ…`],
  [/^(.+) monthly credits · (.+)$/, (m) => `የ${plan(m[1]!)} ወርሃዊ ክሬዲት · ${m[2]}`],
  [/^(.+) plan credits$/, (m) => `የ${plan(m[1]!)} ዕቅድ ክሬዲት`],
  [/^(.+) renewal credits$/, (m) => `የ${plan(m[1]!)} ዕድሳት ክሬዲት`],
  [/^(.+) \((\d+) credits\)$/, (m) => `${PACK_AM[m[1]!] ?? m[1]} (${m[2]} ክሬዲት)`],
  [/^Video assets \((\d+) visuals, (\d+) voiceovers\)$/, (m) => `የቪዲዮ ግብዓቶች (${m[1]} ምስሎች፣ ${m[2]} ድምፆች)`],
  [/^Video render \((\d+)s(, incl\. missing assets)?\)$/, (m) => `ቪዲዮ መሥራት (${m[1]} ሰከንድ${m[2] ? '፣ የጎደሉ ግብዓቶችን ጨምሮ' : ''})`],
  [/^Refund: (.+)$/, (m) => `ተመላሽ፦ ${REFUND_REASON_AM[m[1]!] ?? m[1]}`],
  [/^Refunded: (.+)$/, (m) => `ተመልሷል፦ ${serverText(m[1], 'am')}`],
];
/** For tests: whether an API text has an Amharic version. */
export const hasServerText = (text: string) => !!SERVER_TEXT_AM[text] || SERVER_PATTERNS_AM.some(([re]) => re.test(text));

export function serverText(text: string | null | undefined, locale: Locale) {
  if (!text || locale !== 'am') return text;
  if (SERVER_TEXT_AM[text]) return SERVER_TEXT_AM[text];
  for (const [re, f] of SERVER_PATTERNS_AM) {
    const m = text.match(re);
    if (m) return f(m);
  }
  return text;
}

/** The feed's "why you're seeing this" labels (fixed English from the API's ranking). */
export function feedReason(reason: string, t: import('./dict').AppMessages) {
  const r = t.post.reason;
  const fixed: Record<string, string> = {
    Trending: r.trending,
    'From fans of your club': r.fansOfClub,
    'About your club': r.aboutClub,
    'Rivalry banter': r.rivalry,
    'Your matchday': r.matchday,
    'Derby day': r.derbyDay,
  };
  if (fixed[reason]) return fixed[reason];
  if (reason.startsWith('You follow ')) return r.youFollow(reason.slice('You follow '.length));
  if (reason.startsWith('From ')) return r.from(reason.slice('From '.length));
  return reason;
}
