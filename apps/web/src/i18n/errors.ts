import type { Locale } from './core';
import { serverText } from './data';

/**
 * Amharic for API error codes. The API's English message is used as-is in
 * English, and as the fallback for codes not listed here.
 */
export const ERRORS_AM: Record<string, string> = {
  network_error: 'ከመስመር ውጭ ነዎት ወይም አገልጋዮቻችን አይገኙም። ግንኙነትዎን አረጋግጠው እንደገና ይሞክሩ።',
  http_error: 'የሆነ ችግር ተፈጥሯል። እባክዎ እንደገና ይሞክሩ።',
  internal_error: 'በእኛ በኩል ችግር ተፈጥሯል። እባክዎ ትንሽ ቆይተው እንደገና ይሞክሩ።',
  unauthorized: 'ለመቀጠል እባክዎ ይግቡ።',
  forbidden: 'ይህን ለማድረግ ፈቃድ የለዎትም።',
  signup_required: 'ይህን ለማድረግ በነጻ ይመዝገቡ። ቪዲዮዎ ተቀምጦ ይጠብቅዎታል።',
  guest_limit: 'ያለ መለያ ቪዲዮ መሥራት አሁን አይቻልም። ቪዲዮዎን ለመሥራት በነጻ ይመዝገቡ።',
  not_found: 'የሚፈልጉት አልተገኘም።',
  validation_failed: 'አንዳንድ መረጃዎች ትክክል አይደሉም። እባክዎ ያስተካክሉና እንደገና ይሞክሩ።',
  rate_limited: 'በጣም ብዙ ሙከራዎች። እባክዎ ትንሽ ቆይተው እንደገና ይሞክሩ።',
  invalid_credentials: 'ኢሜይሉ እና የይለፍ ቃሉ አይዛመዱም።',
  email_unverified: 'ለመግባት ኢሜይልዎን ያረጋግጡ። ማስፈንጠሪያውን በኢሜይልዎ ይፈልጉ ወይም አዲስ ያስልኩ።',
  suspended: 'ይህ መለያ ታግዷል። ስህተት ነው ብለው ካሰቡ ድጋፍ ሰጪዎችን ያግኙ።',
  username_taken: 'ይህ የተጠቃሚ ስም ተይዟል። ሌላ ይሞክሩ።',
  invalid_token: 'ይህ ማስፈንጠሪያ ጊዜው አልፎበታል ወይም ቀድሞ ጥቅም ላይ ውሏል።',
  already_verified: 'ኢሜይልዎ አስቀድሞ ተረጋግጧል።',
  invalid_password: 'የአሁኑ የይለፍ ቃልዎ ትክክል አይደለም።',
  same_email: 'ይህ አስቀድሞ የእርስዎ ኢሜይል ነው።',
  second_step_needed: 'መጀመሪያ አስተዳደርን (Admin) ከፍተው በማረጋገጫ መተግበሪያዎ ላይ የሚታየውን ኮድ ያስገቡ።',
  second_step_setup: 'መጀመሪያ ሁለተኛውን የመግቢያ ደረጃ ያዘጋጁ።',
  second_step_on: 'ሁለተኛው የመግቢያ ደረጃዎ በሌላ ቦታ ተዘጋጅቷል። ገጹን እንደገና ይክፈቱ።',
  second_step_unreadable: 'የዚህ ጣቢያ ቁልፎች ስለተቀየሩ ኮዶችን ማረጋገጥ አይቻልም። አገልጋዩን የሚያስተዳድረው ሰው እንደገና ሊያስጀምረው ይችላል፦ ./sceneai second-step-reset',
  setup_expired: 'ትንሽ ረጅም ጊዜ ወስዷል። እንደገና ይጀምሩ።',
  wrong_code: 'ይህ ኮድ ትክክል አይደለም። መተግበሪያዎ አሁን የሚያሳየውን ይጠቀሙ፤ ካልሠራ ስልክዎ ሰዓቱን በራሱ እንዲያስተካክል ያድርጉ።',
  code_used: 'ይህ ኮድ ቀድሞ ጥቅም ላይ ውሏል። ቀጣዩን ይጠብቁ (እስከ 30 ሰከንድ)።',
  email_needed: 'መጀመሪያ በቅንብሮች ውስጥ ኢሜይልዎን ያክሉ፤ ደረሰኞች ወደዚያ ይላካሉ።',
  telegram_unavailable: 'በቴሌግራም መግባት በዚህ አገልጋይ ላይ አልተከፈተም።',
  telegram_expired: 'ረጅም ጊዜ ወስዷል። እባክዎ በቴሌግራም እንደገና ይቀጥሉ።',
  telegram_taken: 'ይህ ቴሌግራም አስቀድሞ የSceneAi መለያ አለው። ለመግባት በቴሌግራም እንደገና ይቀጥሉ።',
  telegram_already_connected: 'ቴሌግራም አስቀድሞ ከመለያዎ ጋር ተገናኝቷል።',
  telegram_not_connected: 'መጀመሪያ ቴሌግራምን ያገናኙ።',
  telegram_only_way_in: 'አሁንም መግባት እንዲችሉ መጀመሪያ ኢሜይልዎን ያክሉ።',
  telegram_refused: 'ቴሌግራም መልእክት እንድንልክልዎ ገና አልፈቀደም። ቦቱን ይክፈቱ፣ Start የሚለውን ይንኩ፣ ከዚያ እንደገና ያብሩ።',
  telegram_no_answer: 'ቴሌግራም አልመለሰም። እባክዎ ትንሽ ቆይተው እንደገና ይሞክሩ።',
  confirm_with_telegram: 'መጀመሪያ በቴሌግራም ያረጋግጡ።',
  email_unavailable: 'ይህ ኢሜይል በሌላ መለያ ጥቅም ላይ ስለዋለ ኢሜይልዎ አልተቀየረም።',
  already_changed: 'ለውጡ ከተረጋገጠ ረጅም ጊዜ ስላለፈው እዚህ መመለስ አይቻልም። ይህ እርስዎ ካልሆኑ ድጋፍ ሰጪዎችን ያግኙ።',
  insufficient_credits: 'በቂ ክሬዲት የለዎትም። ክሬዲት ይግዙ ወይም ዕቅድዎን ያሳድጉ።',
  plan_limit: 'ይህ ከዕቅድዎ ገደብ በላይ ነው። ለመቀጠል ዕቅድዎን ያሳድጉ።',
  project_limit: 'የተቀመጡ ሥራዎች ገደብ ላይ ደርሰዋል። አንዳንዶቹን ይሰርዙ ወይም ዕቅድዎን ያሳድጉ።',
  quota_exceeded: 'የዛሬውን ገደብ ጨርሰዋል። ነገ እንደገና ይሞክሩ ወይም ዕቅድዎን ያሳድጉ።',
  moderation_blocked: 'ይህ ጽሑፍ የማህበረሰብ ደንቦቻችንን ይጥሳል። እባክዎ ያስተካክሉት — ቀልድ ይሁን፣ ጥላቻ አይሁን።',
  window_closed: 'የዚህ ውድድር ጊዜ ተዘግቷል።',
  invite_closed: 'ይህ ግብዣ ከእንግዲህ ክፍት አይደለም። ጓደኛዎን አዲስ ማስፈንጠሪያ ይጠይቁ።',
  guess_closed: 'ጨዋታው ተጀምሯል፤ መገመት ተዘግቷል።',
  match_off: 'ይህ ጨዋታ ለጊዜው አይካሄድም።',
  league_closed: 'ይህ ግብዣ ከእንግዲህ ክፍት አይደለም። ጓደኛዎን አዲስ ማስፈንጠሪያ ይጠይቁ።',
  league_full: 'ይህ ሊግ ሞልቷል።',
  too_many_leagues: 'በአንድ ጊዜ በ20 ሊጎች ውስጥ ብቻ መሆን ይችላሉ። መጀመሪያ ከአንዱ ይውጡ።',
  no_tease: 'ይህን ቪዲዮ መሥራት የሚችሉት ባለቀ ሳምንት መጨረሻ ስለወጣና ስለተስማማ ሰው ነው።',
  tease_ended: 'ይህ ቪዲዮ ሊጉን ስለለቀቀ ወይም ስለራሱ ቪዲዮ እንዲሠራ ስለማይፈልግ ጓደኛ ስለሆነ፣ እዚህ መለጠፍ አይቻልም።',
  shootout_closed: 'ይህ ጨዋታ ተዘግቷል። የራስዎን ይጀምሩ።',
  too_many_shootouts: 'በመጠበቅ ላይ ያሉ 20 ጨዋታዎች አሉዎት። መጀመሪያ አንዱን ይጨርሱ ወይም ይሰርዙ።',
  not_your_turn: 'ተራው የእርስዎ አይደለም። ለመቀጠል ገጹን እንደገና ይክፈቱ።',
  no_rematch: 'እንደገና ለመጫወት ሌላው ሰው የለም። አዲስ ጀምረው ማስፈንጠሪያውን ያጋሩ።',
  shootout_not_over: 'መጀመሪያ እንዴት እንዳለቀ ይመልከቱ።',
  shootout_script: 'ይህ ቪዲዮ ጨዋታችሁን እንደነበረ ያሳያል። ቃላቱን በየትዕይንቱ ይቀይሩ።',
  not_a_follower: 'መላክ የሚችሉት ለሚከተልዎ ሰው ብቻ ነው።',
  fan_needed: 'መጀመሪያ ደጋፊዎን ይንደፉ፣ ከዚያ እሺ ይበሉ።',
  friend_in_video: 'የጓደኛዎ ደጋፊ አስቀድሞ በዚህ ቪዲዮ ውስጥ ተቀናቃኙን ይጫወታል። መጀመሪያ ያውጡት።',
  already_voted: 'አስቀድመው ድምፅ ሰጥተዋል።',
  already_entered: 'አስቀድመው ተሳትፈዋል።',
  payments_unavailable: 'ክፍያ በዚህ አገልጋይ ላይ ገና አልተከፈተም።',
  push_unavailable: 'የግፋ ማሳወቂያዎች በዚህ አገልጋይ ላይ አልተከፈቱም።',
  invalid_endpoint: 'ይህ አሳሽ የሚደገፍ የማሳወቂያ አገልግሎት አይጠቀምም።',
  email_taken: 'በዚህ ኢሜይል መለያ አለ። እባክዎ ይግቡ።',
  slug_taken: 'ይህ የማህበረሰብ አድራሻ ተይዟል። ሌላ ይሞክሩ።',
  already_reported: 'ይህን አስቀድመው ሪፖርት አድርገዋል። አወያዮቻችን ይመለከቱታል።',
  payment_provider_error: 'የክፍያ አቅራቢውን ማግኘት አልቻልንም። ምንም ገንዘብ አልተወሰደም — እባክዎ ትንሽ ቆይተው ይሞክሩ።',
  project_busy: 'ይህ ሥራ አሁንም እየተዘጋጀ ነው — ጥቂት ሰከንዶች ይጠብቁ።',
  render_in_progress: 'ለዚህ ሥራ ቪዲዮ አስቀድሞ እየተሰራ ነው።',
  in_progress: 'ይህ ፈጠራ አስቀድሞ እየሄደ ነው።',
  generation_failed: 'AI ሃሳቦችን መፍጠር አልቻለም። ይህ ሙከራ አልተቆጠረም — እባክዎ እንደገና ይሞክሩ።',
  service_unavailable: 'ይህ አገልግሎት ለጊዜው አይገኝም። እባክዎ ትንሽ ቆይተው ይሞክሩ።',
  session_expired: 'ክፍለ ጊዜዎ መታደስ አለበት። እባክዎ እንደገና ይሞክሩ።',
  voice_consent: 'ቅጂው የራስዎ ድምፅ መሆኑን ያረጋግጡ።',
  my_voice_unavailable: 'የተቀመጡ ድምፆች ገና አይገኙም።',
  my_voice_name: 'ስምዎንና የአባትዎን ስም በቅጂው ውስጥ እንደሚናገሩት ይጻፉ።',
  my_voice_consent_length: 'የመስማሚያ ዓረፍተ ነገሩን ሙሉውን ብቻ ያንብቡ።',
  my_voice_sample_length: 'ሙሉውን ጽሑፍ ያንብቡ፦ ከ10 እስከ 90 ሰከንድ የሚሆን ድምፅዎ ያስፈልገናል።',
  voice_language: 'የተቀመጠው ድምፅዎ ይህን ቋንቋ መናገር አይችልም። ሌላ ድምፅ ይምረጡ።',
  my_voice_not_ready: 'የተቀመጠው ድምፅዎ ዝግጁ አይደለም። በቅንብሮች → የእኔ ድምፅ ውስጥ ይቅዱት፣ ወይም ሌላ ተራኪ ይምረጡ።',
  clips_unavailable: 'AI ቪዲዮ ክሊፖች ገና አይገኙም።',
  voice_missing: 'መጀመሪያ ድምፅዎን ይቅዱ ወይም ቅጂ ይምረጡ።',
  voice_unreadable: 'ይህን ቅጂ መጠቀም አንችልም። MP3፣ M4A፣ WAV፣ OGG ወይም WebM ድምፅ ይጫኑ፣ ወይም እንደገና ይቅዱ።',
  voice_no_sound: 'በቅጂው ውስጥ ምንም ድምፅ አልሰማንም። ማይክሮፎንዎን አረጋግጠው እንደገና ይሞክሩ።',
  youtube_link: 'ይህ የዩቲዩብ ቪዲዮ ማስፈንጠሪያ አይደለም። ከቪዲዮው የማጋሪያ (Share) ቁልፍ ይቅዱት።',
  youtube_twice: 'ይህ ቪዲዮ አስቀድሞ በዚህ ቅንብር ውስጥ አለ።',
  youtube_unavailable: 'በዚህ ማስፈንጠሪያ ሁሉም ሊያየው የሚችል ቪዲዮ የለም። የግል ሊሆን ወይም ተሰርዞ ሊሆን ይችላል።',
  youtube_restricted: 'ይህን ቪዲዮ ከዩቲዩብ ውጭ መጠቀም አይቻልም፦ የግል፣ በዕድሜ የተገደበ ወይም ቀጥታ ስርጭት ነው። የእርስዎ ከሆነ ፋይሉን ይጫኑ።',
  youtube_unreachable: 'አሁን ዩቲዩብን ማግኘት አልቻልንም። ከአንድ ደቂቃ በኋላ ይሞክሩ፣ ወይም ፋይልዎን ይጫኑ።',
  too_many_sources: 'በአንድ ቅንብር ውስጥ የሚገቡት ቪዲዮዎች ሞልተዋል። መጀመሪያ አንዱን ያስወግዱ።',
  source_too_long: 'ቪዲዮው ዕቅድዎ ከሚፈቅደው ርዝመት በላይ ነው። አጠር ያለ ይቁረጡ፣ ወይም ዕቅድዎን ያሳድጉ።',
  source_too_big: 'ፋይሉ ዕቅድዎ ከሚፈቅደው መጠን በላይ ነው። ትንሽ ቅጂ ይሥሩ፣ ወይም ዕቅድዎን ያሳድጉ።',
  storage_full: 'ዕቅድዎ ለቪዲዮዎችዎ የሚሰጠው ቦታ ሞልቷል። የማያስፈልግዎትን ቅንብር ይሰርዙ፣ ወይም ዕቅድዎን ያሳድጉ።',
  video_type: 'MP4፣ MOV፣ WebM ወይም AVI ቪዲዮ ይጫኑ።',
  source_busy: 'ከቪዲዮዎችዎ አንዱ ገና ዝግጁ አይደለም። ይጠብቁት፣ ወይም ያስወግዱት።',
  upload_over: 'ይህ መጫን አብቅቷል። ፋይሉን እንደገና ያክሉ።',
  upload_incomplete: 'የፋይሉ ክፍል ገና ይቀራል። እንደገና ይሞክሩ።',
  part_too_big: 'ይህ ክፍል በጣም ትልቅ ነው።',
  no_moments: 'መጀመሪያ ቢያንስ አንድ ቪዲዮ ያክሉ።',
  mashup_planning: 'ቁራጮቹ እየተቀናበሩ ነው። ጥቂት ሰከንዶች ይጠብቁ።',
  cant_undo: 'ከዚያ ወዲህ ቅንብሩ ስለተቀየረ ይህን መመለስ አይቻልም።',
  voices_busy: 'አንዳንድ ንግግሮች አሁን እየተቀረጹ ነው። ጥቂት ሰከንዶች ይስጡት።',
  too_many_formats: 'የራስዎ ቅርጸቶች ሞልተዋል። መጀመሪያ አንዱን ይሰርዙ።',
  timeline_changed: 'ይህ ቅደም ተከተል በሌላ ቦታ ተቀይሯል። የመጨረሻውን እያሳየንዎት ነው።',
  mashup: 'ይህ የቪዲዮ ቅንብር ነው። በቅንብር አርታዒው ይክፈቱት።',
  voice_too_long: 'ከ20 ሰከንድ በታች ያድርጉት፤ አንድ ትዕይንት ከዚያ አይረዝምም።',
};

export const AMHARIC_ERROR_CODES = () => Object.keys(ERRORS_AM);

export function localizeError(code: string, serverMessage: string, locale: Locale) {
  // Codes that cover many things (bad_request) are told apart by their words.
  return locale === 'am' ? (ERRORS_AM[code] ?? serverText(serverMessage, 'am') ?? serverMessage) : serverMessage;
}

/** Amharic for the shared form-validation messages (the schemas are English). */
export const VALIDATION_AM: Record<string, string> = {
  'Enter a valid email': 'ትክክለኛ ኢሜይል ያስገቡ',
  'Mix letters and numbers': 'ፊደሎችንና ቁጥሮችን ያቀላቅሉ',
  'Please accept the community rules': 'እባክዎ የማህበረሰብ ደንቦቹን ይቀበሉ',
  'Type DELETE to confirm': 'ለማረጋገጥ DELETE ብለው ይጻፉ',
  'Write something or attach a creation': 'የሆነ ነገር ይጻፉ ወይም ሥራ ያያይዙ',
  'Amount cannot be zero': 'መጠኑ ዜሮ ሊሆን አይችልም',
  'Enter your password': 'የይለፍ ቃልዎን ያስገቡ',
  'Give your league a name': 'ለሊግዎ ስም ይስጡ',
  'Give the AI a little more to work with': 'ለAI ትንሽ ተጨማሪ ሃሳብ ይስጡት',
  'Letters, numbers and underscores only': 'ፊደሎች፣ ቁጥሮችና ሰረዝ (_) ብቻ',
  'Lowercase letters, numbers and dashes': 'ትንንሽ ፊደሎች፣ ቁጥሮችና ሰረዝ (-) ብቻ',
  'Pick at least one rival': 'ቢያንስ አንድ ተቀናቃኝ ይምረጡ',
  'Predictions need a fixture': 'ግምት ጨዋታ ያስፈልገዋል',
  'Say something': 'የሆነ ነገር ይበሉ',
  'Submissions must close after opening': 'ማስገቢያው ከተከፈተ በኋላ መዘጋት አለበት',
  'Tell us what to call you': 'ምን ብለን እንጥራዎ?',
  'Three rivals is plenty': 'ሦስት ተቀናቃኞች ይበቃሉ',
  'Voting must close after submissions close': 'ድምፅ መስጫው ከማስገቢያው በኋላ መዘጋት አለበት',
};
const PATTERNS_AM: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^At least (\d+) characters?$/i, (m) => `ቢያንስ ${m[1]} ፊደላት`],
  [/^At most (\d+) characters?$/i, (m) => `ቢበዛ ${m[1]} ፊደላት`],
  [/^Use at least (\d+) characters?$/i, (m) => `ቢያንስ ${m[1]} ፊደላት ይጠቀሙ`],
  [/^Too small: expected string to have >=(\d+) characters?$/i, (m) => `ቢያንስ ${m[1]} ፊደላት ያስፈልጋሉ`],
  [/^Too big: expected string to have <=(\d+) characters?$/i, (m) => `ከ${m[1]} ፊደላት መብለጥ የለበትም`],
  [/^Use (\d+)[–-](\d+) characters/i, (m) => `${m[1]}–${m[2]} ፊደላት ይጠቀሙ`],
];

export function localizeValidation(message: string | undefined, locale: Locale) {
  if (!message || locale !== 'am') return message;
  if (VALIDATION_AM[message]) return VALIDATION_AM[message];
  for (const [re, f] of PATTERNS_AM) {
    const m = message.match(re);
    if (m) return f(m);
  }
  return message;
}
