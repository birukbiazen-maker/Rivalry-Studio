/**
 * Account emails (sign-up confirmation, password reset, email change) in both
 * interface languages. Each goes out in the recipient's profile language,
 * which sign-up sets from the language the person was using.
 */
export type Lang = 'en' | 'am';

interface Email {
  subject: string;
  lines: string[];
  action?: string;
}

export const AUTH_EMAILS = {
  verify: (lang: Lang): Email =>
    lang === 'am'
      ? {
          subject: 'ለSceneAi ኢሜይልዎን ያረጋግጡ',
          lines: ['ደረሰኞችን፣ የይለፍ ቃል መቀየሪያዎችንና የመረጧቸውን ማሳወቂያዎች እንድንልክልዎ ይህ የእርስዎ ኢሜይል መሆኑን ያረጋግጡ።', 'ማስፈንጠሪያው ለ48 ሰዓት ያገለግላል።'],
          action: 'ኢሜይሌን አረጋግጥ',
        }
      : {
          subject: 'Confirm your email for SceneAi',
          lines: ['Confirm this is your email address so we can send you receipts, password resets and the notifications you choose.', 'The link is valid for 48 hours.'],
          action: 'Confirm my email',
        },

  reset: (lang: Lang): Email =>
    lang === 'am'
      ? {
          subject: 'የSceneAi የይለፍ ቃልዎን ይቀይሩ',
          lines: ['አዲስ የይለፍ ቃል ለመምረጥ ከታች ያለውን ማስፈንጠሪያ ይጠቀሙ። ለ30 ደቂቃ ያገለግላል።', 'ይህን ካልጠየቁ ኢሜይሉን መተው ይችላሉ።'],
          action: 'የይለፍ ቃልዎን ይቀይሩ',
        }
      : {
          subject: 'Reset your SceneAi password',
          lines: ['Use the link below to choose a new password. It is valid for 30 minutes.', "If you didn't ask for this, you can ignore this email."],
          action: 'Reset your password',
        },

  telegramConnected: (lang: Lang, telegramName: string | null): Email =>
    lang === 'am'
      ? {
          subject: 'ቴሌግራም ከSceneAi መለያዎ ጋር ተገናኝቷል',
          lines: [
            `አሁን በቴሌግራም${telegramName ? ` (${telegramName})` : ''} ወደ መለያዎ መግባት ይቻላል። በቅንብሮች ውስጥ በማንኛውም ጊዜ ማቋረጥ ይችላሉ።`,
            'ይህን ያደረጉት እርስዎ ካልሆኑ የይለፍ ቃልዎን ወዲያውኑ ይቀይሩ፣ ከዚያ በቅንብሮች ውስጥ ቴሌግራምን ያቋርጡ።',
          ],
          action: 'ቅንብሮችን ክፈት',
        }
      : {
          subject: 'Telegram was connected to your SceneAi account',
          lines: [
            `You can now sign in to your account with Telegram${telegramName ? ` (${telegramName})` : ''}. You can disconnect it at any time in Settings.`,
            "If you didn't do this, change your password now, then disconnect Telegram in Settings.",
          ],
          action: 'Open Settings',
        },

  secondStepOn: (lang: Lang, moved: boolean): Email =>
    lang === 'am'
      ? {
          subject: moved ? 'ሁለተኛው የSceneAi መግቢያ ደረጃዎ ወደ አዲስ ስልክ ተዛውሯል' : 'ሁለተኛው የSceneAi መግቢያ ደረጃዎ በርቷል',
          lines: [
            moved ? 'ከአሁን በኋላ የቡድኑ መሣሪያዎች የሚከፈቱት በአዲሱ መተግበሪያ ኮድ ብቻ ነው። የድሮው ስልክና የድሮዎቹ የመጠባበቂያ ኮዶች አይሠሩም።' : 'ከአሁን በኋላ የቡድኑ መሣሪያዎች የሚከፈቱት ከስልክዎ መተግበሪያ በሚገኝ ኮድ ብቻ ነው።',
            'ይህን ያደረጉት እርስዎ ካልሆኑ የይለፍ ቃልዎን ሌላ ሰው ያውቀዋል። ወዲያውኑ ይቀይሩት፣ ከዚያ አገልጋዩን የሚያስተዳድረው ሰው ሁለተኛውን ደረጃዎን እንዲያስጀምር ይጠይቁ።',
          ],
          action: 'የይለፍ ቃልዎን ይቀይሩ',
        }
      : {
          subject: moved ? 'Your second SceneAi sign-in step moved to a new phone' : 'Your second SceneAi sign-in step is on',
          lines: [
            moved ? 'From now on, staff tools open only with a code from the new app. The old phone and the old backup codes no longer work.' : 'From now on, staff tools open only with a code from the app on your phone.',
            "If you didn't do this, someone knows your password. Reset it now, then ask whoever runs the server to reset your second step.",
          ],
          action: 'Reset my password',
        },

  backupCodeUsed: (lang: Lang, left: number): Email =>
    lang === 'am'
      ? {
          subject: 'የSceneAi መጠባበቂያ ኮድ ጥቅም ላይ ውሏል',
          lines: [`ከመጠባበቂያ ኮዶችዎ አንዱ አሁን ጥቅም ላይ ውሏል። የቀሩት፦ ${left}።`, 'ይህ እርስዎ ካልሆኑ የይለፍ ቃልዎን ወዲያውኑ ይቀይሩ፣ ከዚያ አገልጋዩን የሚያስተዳድረው ሰው ሁለተኛውን ደረጃዎን እንዲያስጀምር ይጠይቁ።'],
          action: 'የይለፍ ቃልዎን ይቀይሩ',
        }
      : {
          subject: 'A SceneAi backup code was used',
          lines: [`One of your backup codes was just used. Codes left: ${left}.`, "If this wasn't you, reset your password now, then ask whoever runs the server to reset your second step."],
          action: 'Reset my password',
        },

  secondStepGuessing: (lang: Lang): Email =>
    lang === 'am'
      ? {
          subject: 'አንድ ሰው የSceneAi ኮድዎን እየገመተ ነው',
          lines: ['ወደ መለያዎ የገባ ሰው ብዙ የተሳሳቱ ኮዶችን አስገብቷል። የቡድኑ መሣሪያዎች አልተከፈቱም፣ ለጊዜውም ተጨማሪ ኮድ አንቀበልም።', 'ይህ እርስዎ ካልሆኑ የይለፍ ቃልዎን ሌላ ሰው ያውቀዋል። አሁኑኑ ይቀይሩት፤ ይህ ከሁሉም መሣሪያዎች ያስወጣል።'],
          action: 'የይለፍ ቃልዎን ይቀይሩ',
        }
      : {
          subject: 'Someone is guessing your SceneAi codes',
          lines: ['Someone signed in to your account entered many wrong codes. Staff tools stayed closed, and we accept no more codes for a while.', "If this wasn't you, someone knows your password. Reset it now: that also signs out every device."],
          action: 'Reset my password',
        },

  secondStepReset: (lang: Lang): Email =>
    lang === 'am'
      ? {
          subject: 'ሁለተኛው የSceneAi መግቢያ ደረጃዎ እንደገና ተጀምሯል',
          lines: ['አገልጋዩን የሚያስተዳድረው ሰው ሁለተኛውን መግቢያ ደረጃዎን አስጀምሮታል፣ ከሁሉም መሣሪያዎችም ወጥተዋል። ይግቡና በስልክዎ እንደገና ያዘጋጁት።', 'ይህን ካልጠየቁ አገልጋዩን የሚያስተዳድረውን ሰው ያነጋግሩ።'],
          action: 'ወደ SceneAi ይግቡ',
        }
      : {
          subject: 'Your second SceneAi sign-in step was reset',
          lines: ['Whoever runs the server reset your second sign-in step, and signed you out on every device. Sign in and set it up again with your phone.', "If you didn't ask for this, talk to them."],
          action: 'Sign in to SceneAi',
        },

  alreadyRegistered: (lang: Lang, username: string): Email =>
    lang === 'am'
      ? {
          subject: 'የSceneAi መለያ አስቀድሞ አለዎት',
          lines: [
            `አንድ ሰው — እርስዎ እንደሆኑ ተስፋ እናደርጋለን — በዚህ ኢሜይል አዲስ የSceneAi መለያ ለመክፈት ሞክሯል። አስቀድሞ መለያ አለዎት፦ @${username}።`,
            'ከታች ይግቡ። የይለፍ ቃልዎን ከረሱት በመግቢያ ገጹ ላይ “የይለፍ ቃልዎን ረሱት?” የሚለውን ይጠቀሙ።',
            'ይህ እርስዎ ካልሆኑ ኢሜይሉን መተው ይችላሉ፤ በመለያዎ ላይ ምንም አልተቀየረም።',
          ],
          action: 'ወደ SceneAi ይግቡ',
        }
      : {
          subject: 'You already have a SceneAi account',
          lines: [
            `Someone, hopefully you, tried to create a new SceneAi account with this email. You already have one: @${username}.`,
            'Sign in below. If you have forgotten your password, use "Forgot your password?" on the sign-in page.',
            "If this wasn't you, you can ignore this email; nothing has changed on your account.",
          ],
          action: 'Sign in to SceneAi',
        },

  changeRequested: (lang: Lang, maskedNewEmail: string): Email =>
    lang === 'am'
      ? {
          subject: 'የSceneAi ኢሜይልዎ ሊቀየር ነው',
          lines: [
            `የመለያዎን ኢሜይል ወደ ${maskedNewEmail} የመቀየር ጥያቄ ቀርቧል። ለውጡ የሚፈጸመው አዲሱ አድራሻ በ24 ሰዓት ውስጥ ሲያረጋግጥ ነው።`,
            'ይህ እርስዎ ካልሆኑ አሁኑኑ ይሰርዙት — ይህ ከሁሉም መሣሪያዎች ያስወጣል — ከዚያ የይለፍ ቃልዎን ይቀይሩ።',
          ],
          action: 'ይህን ለውጥ ሰርዝ',
        }
      : {
          subject: 'Your SceneAi email is about to change',
          lines: [
            `A change of your account email to ${maskedNewEmail} was requested. It happens when the new address confirms it, within 24 hours.`,
            "If this wasn't you, cancel it now — that also signs out every device — then reset your password.",
          ],
          action: 'Cancel this change',
        },

  addressInUse: (lang: Lang): Email =>
    lang === 'am'
      ? {
          subject: 'ይህ ኢሜይል አስቀድሞ የSceneAi መለያ አለው',
          lines: ['አንድ ሰው የSceneAi መለያን ወደዚህ ኢሜይል ለማዛወር ጠይቋል፤ ነገር ግን አድራሻው የሌላ መለያ ስለሆነ ምንም አልተቀየረም።', 'ሁለት መለያዎች ካሉዎት ይህን አድራሻ በሚጠቀመው ይግቡ።'],
          action: 'ወደ SceneAi ይግቡ',
        }
      : {
          subject: 'This email already has a SceneAi account',
          lines: ['Someone asked to move a SceneAi account to this email address, but it already belongs to another account, so nothing was changed.', 'If you have two accounts, sign in to the one that uses this address.'],
          action: 'Sign in to SceneAi',
        },

  confirmNewAddress: (lang: Lang, username: string): Email =>
    lang === 'am'
      ? {
          subject: 'አዲሱን የSceneAi ኢሜይልዎን ያረጋግጡ',
          lines: [`ይህ ለSceneAi መለያዎ @${username} አዲሱ ኢሜይል መሆኑን ያረጋግጡ። ማስፈንጠሪያው ለ24 ሰዓት ያገለግላል።`, 'ይህን ካልጠየቁ ኢሜይሉን ይተዉት።'],
          action: 'አዲሱን ኢሜይል አረጋግጥ',
        }
      : {
          subject: 'Confirm your new SceneAi email',
          lines: [`Confirm that this is the new email for your SceneAi account @${username}. The link is valid for 24 hours.`, "If you didn't ask for this, ignore this email."],
          action: 'Confirm new email',
        },

  changed: (lang: Lang, maskedNewEmail: string, undoDays: number): Email =>
    lang === 'am'
      ? {
          subject: 'የSceneAi ኢሜይልዎ ተቀይሯል',
          lines: [`የመለያዎ ኢሜይል አሁን ${maskedNewEmail} ነው፤ ከሁሉም መሣሪያዎችም ወጥተዋል።`, `ይህ እርስዎ ካልሆኑ በ${undoDays} ቀናት ውስጥ ለውጡን ይመልሱት። መለያዎ ወደዚህ አድራሻ ይመለሳል፣ ሁሉም ከመለያው ይወጣል፣ አዲስ የይለፍ ቃል የሚመርጡበት ማስፈንጠሪያም እንልክልዎታለን።`],
          action: 'ለውጡን መልስ',
        }
      : {
          subject: 'Your SceneAi email was changed',
          lines: [`Your account email is now ${maskedNewEmail}, and every device was signed out.`, `If this wasn't you, undo it within ${undoDays} days. Your account comes back to this address, everyone is signed out, and we send you a link to choose a new password.`],
          action: 'Undo this change',
        },
};

/** The interface language of a request: the switch's cookie, else the browser's language. */
export function requestLanguage(cookie: unknown, acceptLanguage: string | undefined): Lang {
  if (cookie === 'am' || cookie === 'en') return cookie;
  const first = (acceptLanguage ?? '').split(',')[0]?.trim().toLowerCase() ?? '';
  return first.startsWith('am') ? 'am' : 'en';
}
