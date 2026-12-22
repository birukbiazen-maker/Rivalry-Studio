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
          subject: 'ለጨዌ AI ኢሜይልዎን ያረጋግጡ',
          lines: ['ደረሰኞችን፣ የይለፍ ቃል መቀየሪያዎችንና የመረጧቸውን ማሳወቂያዎች እንድንልክልዎ ይህ የእርስዎ ኢሜይል መሆኑን ያረጋግጡ።', 'ማስፈንጠሪያው ለ48 ሰዓት ያገለግላል።'],
          action: 'ኢሜይሌን አረጋግጥ',
        }
      : {
          subject: 'Confirm your email for Chewie AI',
          lines: ['Confirm this is your email address so we can send you receipts, password resets and the notifications you choose.', 'The link is valid for 48 hours.'],
          action: 'Confirm my email',
        },

  reset: (lang: Lang): Email =>
    lang === 'am'
      ? {
          subject: 'የጨዌ AI የይለፍ ቃልዎን ይቀይሩ',
          lines: ['አዲስ የይለፍ ቃል ለመምረጥ ከታች ያለውን ማስፈንጠሪያ ይጠቀሙ። ለ30 ደቂቃ ያገለግላል።', 'ይህን ካልጠየቁ ኢሜይሉን መተው ይችላሉ።'],
          action: 'የይለፍ ቃልዎን ይቀይሩ',
        }
      : {
          subject: 'Reset your Chewie AI password',
          lines: ['Use the link below to choose a new password. It is valid for 30 minutes.', "If you didn't ask for this, you can ignore this email."],
          action: 'Reset your password',
        },

  alreadyRegistered: (lang: Lang, username: string): Email =>
    lang === 'am'
      ? {
          subject: 'የጨዌ AI መለያ አስቀድሞ አለዎት',
          lines: [
            `አንድ ሰው — እርስዎ እንደሆኑ ተስፋ እናደርጋለን — በዚህ ኢሜይል አዲስ የጨዌ AI መለያ ለመክፈት ሞክሯል። አስቀድሞ መለያ አለዎት፦ @${username}።`,
            'ከታች ይግቡ። የይለፍ ቃልዎን ከረሱት በመግቢያ ገጹ ላይ “የይለፍ ቃልዎን ረሱት?” የሚለውን ይጠቀሙ።',
            'ይህ እርስዎ ካልሆኑ ኢሜይሉን መተው ይችላሉ፤ በመለያዎ ላይ ምንም አልተቀየረም።',
          ],
          action: 'ወደ ጨዌ AI ይግቡ',
        }
      : {
          subject: 'You already have a Chewie AI account',
          lines: [
            `Someone, hopefully you, tried to create a new Chewie AI account with this email. You already have one: @${username}.`,
            'Sign in below. If you have forgotten your password, use "Forgot your password?" on the sign-in page.',
            "If this wasn't you, you can ignore this email; nothing has changed on your account.",
          ],
          action: 'Sign in to Chewie AI',
        },

  changeRequested: (lang: Lang, maskedNewEmail: string): Email =>
    lang === 'am'
      ? {
          subject: 'የጨዌ AI ኢሜይልዎ ሊቀየር ነው',
          lines: [
            `የመለያዎን ኢሜይል ወደ ${maskedNewEmail} የመቀየር ጥያቄ ቀርቧል። ለውጡ የሚፈጸመው አዲሱ አድራሻ በ24 ሰዓት ውስጥ ሲያረጋግጥ ነው።`,
            'ይህ እርስዎ ካልሆኑ አሁኑኑ ይሰርዙት — ይህ ከሁሉም መሣሪያዎች ያስወጣል — ከዚያ የይለፍ ቃልዎን ይቀይሩ።',
          ],
          action: 'ይህን ለውጥ ሰርዝ',
        }
      : {
          subject: 'Your Chewie AI email is about to change',
          lines: [
            `A change of your account email to ${maskedNewEmail} was requested. It happens when the new address confirms it, within 24 hours.`,
            "If this wasn't you, cancel it now — that also signs out every device — then reset your password.",
          ],
          action: 'Cancel this change',
        },

  addressInUse: (lang: Lang): Email =>
    lang === 'am'
      ? {
          subject: 'ይህ ኢሜይል አስቀድሞ የጨዌ AI መለያ አለው',
          lines: ['አንድ ሰው የጨዌ AI መለያን ወደዚህ ኢሜይል ለማዛወር ጠይቋል፤ ነገር ግን አድራሻው የሌላ መለያ ስለሆነ ምንም አልተቀየረም።', 'ሁለት መለያዎች ካሉዎት ይህን አድራሻ በሚጠቀመው ይግቡ።'],
          action: 'ወደ ጨዌ AI ይግቡ',
        }
      : {
          subject: 'This email already has a Chewie AI account',
          lines: ['Someone asked to move a Chewie AI account to this email address, but it already belongs to another account, so nothing was changed.', 'If you have two accounts, sign in to the one that uses this address.'],
          action: 'Sign in to Chewie AI',
        },

  confirmNewAddress: (lang: Lang, username: string): Email =>
    lang === 'am'
      ? {
          subject: 'አዲሱን የጨዌ AI ኢሜይልዎን ያረጋግጡ',
          lines: [`ይህ ለጨዌ AI መለያዎ @${username} አዲሱ ኢሜይል መሆኑን ያረጋግጡ። ማስፈንጠሪያው ለ24 ሰዓት ያገለግላል።`, 'ይህን ካልጠየቁ ኢሜይሉን ይተዉት።'],
          action: 'አዲሱን ኢሜይል አረጋግጥ',
        }
      : {
          subject: 'Confirm your new Chewie AI email',
          lines: [`Confirm that this is the new email for your Chewie AI account @${username}. The link is valid for 24 hours.`, "If you didn't ask for this, ignore this email."],
          action: 'Confirm new email',
        },

  changed: (lang: Lang, maskedNewEmail: string): Email =>
    lang === 'am'
      ? {
          subject: 'የጨዌ AI ኢሜይልዎ ተቀይሯል',
          lines: [`የመለያዎ ኢሜይል አሁን ${maskedNewEmail} ነው፤ ከሁሉም መሣሪያዎችም ወጥተዋል።`, 'ይህ እርስዎ ካልሆኑ ለዚህ ኢሜይል ወዲያውኑ ይመልሱ ወይም ድጋፍ ሰጪዎችን ያግኙ።'],
        }
      : {
          subject: 'Your Chewie AI email was changed',
          lines: [`Your account email is now ${maskedNewEmail}, and every device was signed out.`, "If this wasn't you, reply to this email or contact support straight away."],
        },
};

/** The interface language of a request: the switch's cookie, else the browser's language. */
export function requestLanguage(cookie: unknown, acceptLanguage: string | undefined): Lang {
  if (cookie === 'am' || cookie === 'en') return cookie;
  const first = (acceptLanguage ?? '').split(',')[0]?.trim().toLowerCase() ?? '';
  return first.startsWith('am') ? 'am' : 'en';
}
