import type { Locale } from './core';

const TZ = 'Africa/Addis_Ababa';
const tag = (l: Locale) => (l === 'am' ? 'am-ET' : 'en-GB');

export function kickoff(iso: string, locale: Locale, opts: { withDay?: boolean } = {}) {
  return new Date(iso).toLocaleString(tag(locale), { timeZone: TZ, ...(opts.withDay ? { weekday: 'short', day: 'numeric', month: 'short' } : {}), hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

export function dayLabel(iso: string, locale: Locale) {
  const d = new Date(iso);
  const today = new Date();
  const diff = Math.round((new Date(d.toDateString()).getTime() - new Date(today.toDateString()).getTime()) / 86400000);
  const words = locale === 'am' ? ['ዛሬ', 'ነገ', 'ትናንት'] : ['Today', 'Tomorrow', 'Yesterday'];
  if (diff === 0) return words[0]!;
  if (diff === 1) return words[1]!;
  if (diff === -1) return words[2]!;
  return d.toLocaleDateString(tag(locale), { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' });
}

export function longDate(iso: string | Date, locale: Locale) {
  return new Date(iso).toLocaleDateString(tag(locale), { timeZone: TZ, dateStyle: 'long' });
}

export function dateTime(iso: string | Date, locale: Locale) {
  return new Date(iso).toLocaleString(tag(locale), { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' });
}

export function monthYear(iso: string | Date, locale: Locale) {
  return new Date(iso).toLocaleDateString(tag(locale), { timeZone: TZ, month: 'short', year: 'numeric' });
}

export function shortDate(iso: string | Date, locale: Locale) {
  return new Date(iso).toLocaleDateString(tag(locale), { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' });
}

/** "22 Dec – 28 Dec" */
export function dayRange(from: string, to: string, locale: Locale) {
  const day = (iso: string) => new Date(iso).toLocaleDateString(tag(locale), { timeZone: TZ, day: 'numeric', month: 'short' });
  return `${day(from)} – ${day(to)}`;
}

/** "Saturday 26 December" */
export function fullDay(iso: string, locale: Locale) {
  return new Date(iso).toLocaleDateString(tag(locale), { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
}

/** "Sat 17:30" */
export function dayAndTime(iso: string, locale: Locale) {
  return new Date(iso).toLocaleString(tag(locale), { timeZone: TZ, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

export function countdown(iso: string, locale: Locale, now = Date.now()) {
  const ms = new Date(iso).getTime() - now;
  const am = locale === 'am';
  if (ms <= 0) return am ? 'አሁን' : 'now';
  const m = Math.floor(ms / 60000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  if (d > 0) return am ? `${d} ቀን ${h} ሰዓት` : `${d}d ${h}h`;
  if (h > 0) return am ? `${h} ሰዓት ${m % 60} ደቂቃ` : `${h}h ${m % 60}m`;
  return am ? `${m} ደቂቃ` : `${m}m`;
}

export function timeAgo(date: Date | string, locale: Locale, now = new Date()) {
  const s = Math.max(0, Math.round((now.getTime() - new Date(date).getTime()) / 1000));
  const am = locale === 'am';
  if (s < 45) return am ? 'አሁን' : 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return am ? `ከ${m} ደቂቃ በፊት` : `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return am ? `ከ${h} ሰዓት በፊት` : `${h}h`;
  const d = Math.round(h / 24);
  if (d < 7) return am ? `ከ${d} ቀን በፊት` : `${d}d`;
  return new Date(date).toLocaleDateString(tag(locale), { timeZone: TZ, day: 'numeric', month: 'short' });
}

export function money(cents: number, currency: 'ETB' | 'USD', locale: Locale) {
  const value = cents / 100;
  if (currency === 'ETB') return locale === 'am' ? `${value.toLocaleString('en-US', { maximumFractionDigits: 2 })} ብር` : `${value.toLocaleString('en-US', { maximumFractionDigits: 2 })} ETB`;
  return value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

export const count = (n: number) => n.toLocaleString('en-US');
