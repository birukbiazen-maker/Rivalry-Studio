import { Injectable } from '@nestjs/common';
import { env } from '../../config/env';
import { logger } from '../../common/logger';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/**
 * Transactional email. `resend` uses the Resend REST API (not exercised
 * against the live service here); `log` writes the message to the server log
 * for local development and is refused in production by env validation.
 */
@Injectable()
export class Mailer {
  async send(msg: MailMessage): Promise<void> {
    if (env.MAIL_PROVIDER === 'log') {
      logger.info({ to: msg.to, subject: msg.subject, text: msg.text }, 'DEV MAIL (not sent)');
      return;
    }
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({ from: env.MAIL_FROM, to: [msg.to], subject: msg.subject, text: msg.text, html: msg.html }),
    });
    if (res.ok) return;
    // Resend says what is wrong (an unverified domain, a sending limit): keep it for the log.
    const { message } = (await res.json().catch(() => ({}))) as { message?: string };
    throw new Error(`mail provider ${res.status}${message ? `: ${message.slice(0, 300)}` : ''}`);
  }
}
