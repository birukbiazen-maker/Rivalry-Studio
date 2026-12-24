/**
 * Deterministic moderation rules. Fast, explainable, always on. They catch
 * clear violations; the optional model classifier handles nuance.
 *
 * Football banter is explicitly allowed: insults aimed at a club's form,
 * trophies or tactics are fine. Attacks on people's identity, safety or
 * privacy are not.
 */

export type ModerationCategory = 'threat' | 'hate' | 'doxxing' | 'sexual' | 'harassment' | 'allegation' | 'spam';

export interface RuleHit {
  category: ModerationCategory;
  severity: 'block' | 'review';
  reason: string;
}

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '!': 'i' };

export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[013457@$!]/g, (c) => LEET[c] ?? c)
    .replace(/(.)\1{2,}/gu, '$1$1')
    .replace(/[*_.\-]+(?=\p{L})/gu, '');
}

const RULES: { category: ModerationCategory; severity: 'block' | 'review'; reason: string; patterns: RegExp[] }[] = [
  {
    category: 'threat',
    severity: 'block',
    reason: 'threats of violence',
    patterns: [
      /\b(i|we)('?ll| will| am going to| gonna)\s+(kill|murder|stab|shoot|hurt|beat up|find)\s+(you|u|him|her|them)\b/,
      /\b(kill|murder|stab|shoot)\s+(all\s+)?((the|that|their|this)\s+)?(fans?|supporters?|you|them|ref(eree)?s?|linesm[ae]n|players?|coach(es)?|managers?)\b/,
      /\bburn (your|their|his|her) (house|home|car)\b/,
      /\b(death to|hope (you|they) die)\b/,
      /እገድል(ሃለሁ|ሻለሁ|ችኋለሁ|ሀለሁ)/u,
      /እንገድል(ሃለን|ሻለን|ችኋለን)/u,
      /(ግደሉ|ግደለው|ግደሏት)/u,
    ],
  },
  {
    category: 'hate',
    severity: 'block',
    reason: 'hate speech or slurs',
    patterns: [
      /\bn[i1]gg(a|er|ah)s?\b/,
      /\bf[a@]gg?(ot|it)s?\b/,
      /\bk[iy]kes?\b/,
      /\bch[i1]nks?\b/,
      /\bsp[i1]cs?\b/,
      /\bgalla\b/,
      /\bshanq?k?illa\b/,
      /\bbarya\b/,
      /(ጋላ|ሻንቅላ|ባሪያ)(ዎች|ዎቹ)?(\s|$|[።፣])/u,
      /\b(go back to|send them back to) (africa|your country)\b/,
      /\b(all|those) (muslims|christians|jews|oromos?|amharas?|tigrayans?) (are|should)\b/,
    ],
  },
  {
    category: 'doxxing',
    severity: 'block',
    reason: 'sharing private contact or location details',
    patterns: [
      /(\+?251[\s-]?|\b0)9\d{2}[\s-]?\d{3}[\s-]?\d{3}\b/,
      // International numbers need a leading + or visible separators, so plain long numbers (scores, years, IDs) pass.
      /\+\d{1,3}[\s-]?\(?\d{2,4}\)?[\s-]?\d{3}[\s-]?\d{3,4}\b/,
      /\(?\b\d{3}\)?[\s-]\d{3}[\s-]\d{4}\b/,
      /\b(lives|living|stays) (at|on) [\w\s]{3,40}(street|road|st|rd|avenue|apartment|kebele|woreda)\b/,
      /\b(home )?address is\b/,
      /[\w.+-]+@[\w-]+\.[\w.]+/,
    ],
  },
  {
    category: 'sexual',
    severity: 'block',
    reason: 'sexual content',
    patterns: [/\b(porn|nudes?|naked pics|sex tape|blowjob|rape[sd]?)\b/],
  },
  {
    category: 'harassment',
    severity: 'review',
    reason: 'possible targeted harassment',
    patterns: [/\b(kys|kill yourself)\b/, /\b(you are|you're|ur) (worthless|subhuman|vermin|a disease)\b/],
  },
  {
    category: 'allegation',
    severity: 'review',
    reason: 'possible fabricated allegation about a real person',
    patterns: [/\b(confirmed|proven|it is a fact)\b.{0,40}\b(match.?fix|bribe|doping|corrupt|criminal|arrested)\b/, /\b(took|takes|paid) (a )?bribes?\b/],
  },
  {
    category: 'spam',
    severity: 'review',
    reason: 'looks like spam',
    patterns: [/(https?:\/\/\S+.*){4,}/, /\b(free money|click here|telegram me|whatsapp me)\b/],
  },
];

export function runRules(text: string): RuleHit[] {
  const n = normalize(text);
  const hits: RuleHit[] = [];
  for (const rule of RULES) {
    if (rule.patterns.some((p) => p.test(n) || p.test(text))) hits.push({ category: rule.category, severity: rule.severity, reason: rule.reason });
  }
  return hits;
}
