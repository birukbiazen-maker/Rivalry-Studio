import { env } from '../../config/env';
import type { MailMessage } from './mailer';

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** A plain, accessible transactional email: greeting, body lines, one action link, footer. */
export function transactional(opts: { to: string; subject: string; name: string | null; lines: string[]; action?: { label: string; url: string }; footer?: string; lang?: 'en' | 'am' }): MailMessage {
  // No name (a stranger's inbox): a plain greeting.
  const hi = opts.lang === 'am' ? (opts.name ? `ሰላም ${opts.name}፣` : 'ሰላም፣') : opts.name ? `Hi ${opts.name},` : 'Hi,';
  const footer = opts.footer ?? `Chewie AI · ${env.APP_URL}`;
  const text = [hi, '', ...opts.lines, ...(opts.action ? ['', `${opts.action.label}: ${opts.action.url}`] : []), '', footer].join('\n');
  const html = [
    `<p>${escapeHtml(hi)}</p>`,
    ...opts.lines.map((l) => `<p>${escapeHtml(l)}</p>`),
    opts.action ? `<p><a href="${escapeHtml(opts.action.url)}" style="display:inline-block;padding:10px 18px;border-radius:10px;background:#1c1d1a;color:#ffffff;text-decoration:none;font-weight:700">${escapeHtml(opts.action.label)}</a></p>` : '',
    `<p style="color:#6b6a63;font-size:13px">${escapeHtml(footer)}</p>`,
  ].join('');
  const lang = opts.lang === 'am' ? 'am' : 'en';
  return { to: opts.to, subject: opts.subject, text, html: `<div lang="${lang}">${html}</div>` };
}
