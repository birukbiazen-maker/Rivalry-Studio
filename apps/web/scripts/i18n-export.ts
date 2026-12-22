/**
 * Writes every interface string, English and Amharic side by side, as a CSV
 * for native-speaker review:  pnpm -F @rivalry/web i18n:export [out.csv]
 * Columns: key, english, amharic, placeholders, reviewer_ok, suggested_amharic, notes.
 * Strings with placeholders are shown with sample values ({1}, {2}, …).
 */
import { writeFileSync } from 'node:fs';
import type { Dict, Entry } from '../src/i18n/core';
import { BADGE_AM } from '@rivalry/shared';
import { SERVER_TEXT_AM } from '../src/i18n/data';
import { dict } from '../src/i18n/dict';
import { ERRORS_AM, VALIDATION_AM } from '../src/i18n/errors';

const out = process.argv[2] ?? 'amharic-review.csv';
const csv = (v: string) => `"${v.replace(/"/g, '""')}"`;
type Fn = (...a: unknown[]) => string;

function leaves(d: Dict, path: string[] = []): [string, Entry][] {
  return Object.entries(d).flatMap(([k, v]) => (Array.isArray(v) ? [[[...path, k].join('.'), v as Entry] as [string, Entry]] : leaves(v as Dict, [...path, k])));
}

const rows = [['key', 'english', 'amharic', 'placeholders', 'reviewer_ok', 'suggested_amharic', 'notes']];
for (const [key, [en, am]] of leaves(dict)) {
  if (typeof en === 'function') {
    const args = Array.from({ length: Math.max(en.length, 1) }, (_, i) => `{${i + 1}}`);
    rows.push([key, (en as Fn)(...args), (am as Fn)(...args), String(en.length), '', '', '']);
  } else {
    for (const [i, [e, a]] of zipSplit(en, am as string).entries()) rows.push([i ? `${key}[${i}]` : key, e, a, '0', '', '', '']);
  }
}
// Amharic kept outside the dictionary: API error codes (English comes from the API), form
// validation, job progress and failure messages, badges.
for (const [code, am] of Object.entries(ERRORS_AM)) rows.push([`api_error.${code}`, '(API message)', am, '0', '', '', '']);
for (const [en, am] of Object.entries(VALIDATION_AM)) rows.push([`validation`, en, am, '0', '', '', '']);
for (const [en, am] of Object.entries(SERVER_TEXT_AM)) rows.push([`server_text`, en, am, '0', '', '', '']);
for (const [code, b] of Object.entries(BADGE_AM)) rows.push([`badge.${code}`, code, `${b.name} — ${b.description}`, '0', '', '', '']);

/** Some entries hold lists joined with "|" (plan highlights); review them one item per row. */
function zipSplit(en: string, am: string): [string, string][] {
  const e = en.split('|');
  const a = am.split('|');
  return e.length > 1 && e.length === a.length ? e.map((x, i) => [x, a[i]!]) : [[en, am]];
}

writeFileSync(out, '\uFEFF' + rows.map((r) => r.map(csv).join(',')).join('\r\n') + '\r\n');
console.log(`${rows.length - 1} strings → ${out}`);
