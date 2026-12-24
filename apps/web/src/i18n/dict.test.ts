import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type Dict, type Entry, fromAcceptLanguage, pick } from './core';
import { dict } from './dict';
import { AMHARIC_ERROR_CODES, localizeError, localizeValidation } from './errors';
import { countdown, kickoff, money, timeAgo } from './format';
import { hasServerText } from './data';

const ETHIOPIC = /[\u1200-\u137F]/;
/** Amharic strings that are fine without Ethiopic script (brand names, symbols). */
const NO_ETHIOPIC_OK = new Set<string>(['common.appName', 'brand.wordmarkName', 'brand.wordmarkAccent']);

function leaves(d: Dict, path: string[] = []): [string, Entry][] {
  return Object.entries(d).flatMap(([k, v]) => (Array.isArray(v) ? [[[...path, k].join('.'), v as Entry] as [string, Entry]] : leaves(v as Dict, [...path, k])));
}
const all = leaves(dict);
/** Distinct sample arguments, so each placeholder can be found in the output. */
const sample = (fn: (...a: never[]) => string) => Array.from({ length: Math.max(fn.length, 1) }, (_, i) => 7001 + i * 111) as never[];

describe('interface dictionary', () => {
  it('has entries', () => expect(all.length).toBeGreaterThan(200));

  it('pairs every English string with an Amharic one of the same shape', () => {
    for (const [key, [en, am]] of all) {
      expect(typeof en, key).toBe(typeof am);
      if (typeof en === 'string') {
        expect(en.trim(), key).not.toBe('');
        expect((am as string).trim(), key).not.toBe('');
      } else {
        expect((am as (...a: never[]) => string).length, `${key}: same number of arguments`).toBe(en.length);
      }
    }
  });

  it('keeps every placeholder in the Amharic text', () => {
    for (const [key, [en, am]] of all) {
      if (typeof en !== 'function') continue;
      const args = sample(en);
      const amOut = (am as (...a: never[]) => string)(...args);
      for (const a of args) {
        // An English plural form may hide the number ("1 credit"); the value itself must still show.
        if (en(...args).includes(String(a)) || en(...args).includes(Number(a).toLocaleString())) {
          expect(amOut.includes(String(a)) || amOut.includes(Number(a).toLocaleString()), `${key}: ${amOut}`).toBe(true);
        }
      }
    }
  });

  it('writes Amharic in Ethiopic script and never leaves the English in place', () => {
    for (const [key, [en, am]] of all) {
      const enOut = typeof en === 'function' ? en(...sample(en)) : en;
      const amOut = typeof am === 'function' ? (am as (...a: never[]) => string)(...sample(am as never)) : am;
      if (NO_ETHIOPIC_OK.has(key)) continue;
      expect(ETHIOPIC.test(amOut), `${key} has no Ethiopic: "${amOut}"`).toBe(true);
      expect(amOut, `${key} is untranslated`).not.toBe(enOut);
    }
  });

  it('builds a message tree per language', () => {
    expect(pick(dict, 'en').nav.home).toBe('Home');
    expect(pick(dict, 'am').nav.home).toBe('መነሻ');
    expect(pick(dict, 'am').shell.notificationsUnread(3)).toContain('3');
  });
});

describe('language choice', () => {
  it('follows the browser', () => {
    expect(fromAcceptLanguage('am-ET,am;q=0.9,en;q=0.8')).toBe('am');
    expect(fromAcceptLanguage('en-US,en;q=0.9,am;q=0.5')).toBe('en');
    expect(fromAcceptLanguage('fr-FR')).toBe('en');
    expect(fromAcceptLanguage(null)).toBe('en');
  });
});

describe('errors and validation', () => {
  it('has Amharic for every specific error code the API sends', () => {
    const root = join(__dirname, '../../../api/src');
    const files = (function walk(dir: string): string[] {
      return readdirSync(dir).flatMap((f) => {
        const p = join(dir, f);
        return statSync(p).isDirectory() ? (f === 'generated' ? [] : walk(p)) : p.endsWith('.ts') && !p.endsWith('.test.ts') ? [p] : [];
      });
    })(root);
    const codes = new Set<string>();
    const re = /(?:AppError\(\s*\d+,\s*|(?:conflict|unprocessable|serviceUnavailable)\([^;]*?,\s*)'([a-z_]+)'\s*[,)]/g;
    for (const f of files) for (const m of readFileSync(f, 'utf8').matchAll(re)) codes.add(m[1]!);
    // Generic codes carry a specific English message that is shown as-is; webhooks are not user-facing.
    for (const generic of ['bad_request', 'conflict', 'unprocessable', 'gone', 'invalid_signature']) codes.delete(generic);
    expect(codes.size).toBeGreaterThan(15);
    const known = new Set(AMHARIC_ERROR_CODES());
    expect([...codes].filter((c) => !known.has(c))).toEqual([]);
  });

  it('has Amharic for every job progress and failure message the API shows', () => {
    const root = join(__dirname, '../../../api/src');
    const files = (function walk(dir: string): string[] {
      return readdirSync(dir).flatMap((f) => {
        const p = join(dir, f);
        return statSync(p).isDirectory() ? (f === 'generated' ? [] : walk(p)) : p.endsWith('.ts') && !p.endsWith('.test.ts') ? [p] : [];
      });
    })(root);
    const texts = new Set<string>();
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      // Job progress (`message: '…'`), job errors (`error: '…'`) and provider errors shown to people.
      for (const m of src.matchAll(/\b(?:message|error): '([^']{4,})'/g)) texts.add(m[1]!);
      // Every sentence in a provider error (a call can hold several, e.g. either/or), and named message constants.
      for (const call of src.matchAll(/new ProviderError\([^;]*;/g)) for (const m of call[0].matchAll(/'([A-Z][^']{8,}[.!?])'/g)) texts.add(m[1]!);
      for (const m of src.matchAll(/const [A-Z_]+_MESSAGE = '([^']{8,})'/g)) texts.add(m[1]!);
      for (const m of src.matchAll(/message: `(Preparing scene \$\{[^}]+\}…)`/g)) texts.add(m[1]!.replace(/\$\{[^}]+\}/, '3'));
    }
    // Messages that only reach logs, operators or other services, never the job panels.
    const internal = (s: string) => /^(Unsupported job\.|That already exists\.|That could not be found\.|Something went wrong on our side)/.test(s) || !/[a-z]/.test(s);
    const shown = [...texts].filter((s) => !internal(s));
    expect(shown.length).toBeGreaterThan(20);
    expect(shown.filter((s) => !hasServerText(s))).toEqual([]);
  });

  it('translates API errors only in Amharic', () => {
    expect(localizeError('invalid_credentials', 'Email and password do not match.', 'en')).toBe('Email and password do not match.');
    expect(localizeError('invalid_credentials', 'Email and password do not match.', 'am')).toMatch(ETHIOPIC);
    expect(localizeError('some_new_code', 'Server text', 'am')).toBe('Server text');
  });

  it('translates form validation, including counts', () => {
    expect(localizeValidation('Enter a valid email', 'am')).toBe('ትክክለኛ ኢሜይል ያስገቡ');
    expect(localizeValidation('At least 10 characters', 'am')).toBe('ቢያንስ 10 ፊደላት');
    expect(localizeValidation('At least 10 characters', 'en')).toBe('At least 10 characters');
  });
});

describe('formatting', () => {
  const iso = '2026-12-23T15:00:00Z'; // 18:00 in Addis Ababa
  it('shows kick-off on the 24-hour clock in Addis Ababa time', () => {
    expect(kickoff(iso, 'en')).toBe('18:00');
    expect(kickoff(iso, 'am')).toBe('18:00');
    expect(kickoff(iso, 'am', { withDay: true })).toMatch(ETHIOPIC);
  });
  it('counts down and back in both languages', () => {
    const now = Date.parse(iso) - (26 * 60 + 5) * 60000;
    expect(countdown(iso, 'en', now)).toBe('1d 2h');
    expect(countdown(iso, 'am', now)).toBe('1 ቀን 2 ሰዓት');
    expect(timeAgo(new Date(Date.now() - 5 * 60000), 'am')).toMatch(/5/);
  });
  it('prices in birr', () => {
    expect(money(15000, 'ETB', 'en')).toBe('150 ETB');
    expect(money(15000, 'ETB', 'am')).toBe('150 ብር');
  });
});
