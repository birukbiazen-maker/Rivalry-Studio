import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { Response } from 'express';
import { badRequest } from '../../common/errors';
import { RedisService } from '../../common/redis.service';
import { env } from '../../config/env';
import { Public } from '../auth/auth.decorators';
import { escapeHtml } from '../mail/templates';
import { devTelegram } from './telegram.gateway';

const page = (title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{font:16px/1.5 system-ui,sans-serif;background:#eef2f5;color:#17212b;margin:0;display:grid;place-items:center;min-height:100vh}main{background:#fff;border-radius:16px;padding:28px;width:min(360px,calc(100vw - 32px));box-sizing:border-box}h1{font-size:20px;margin:0 0 4px}p{margin:0 0 16px;color:#4a5a68}label{display:block;margin:0 0 12px}input[type=text],input[type=number]{display:block;width:100%;box-sizing:border-box;font:inherit;padding:10px;border:1px solid #9aa8b4;border-radius:10px;margin-top:4px}button{font:inherit;font-weight:600;padding:12px 18px;border-radius:10px;border:0;background:#1c6ea4;color:#fff;width:100%;margin-top:8px}button.no{background:#e4eaef;color:#17212b}li{margin-bottom:12px;white-space:pre-wrap}</style></head><body><main>${body}</main></body></html>`;

/**
 * The development stand-in's side of Telegram: its "sign in" page and the messages it was
 * asked to send. Lets anyone be anyone, so it only exists with TELEGRAM_PROVIDER=dev, which
 * production refuses.
 */
@Public()
@Controller('dev-telegram')
export class DevTelegramController {
  constructor(private readonly redis: RedisService) {}

  /** The one place it may send someone back to, as at the real one. */
  private checked(redirectUri: string) {
    if (redirectUri !== `${env.APP_URL}/api/auth/telegram/callback`) throw badRequest('That address is not registered.');
    return redirectUri;
  }

  @Get('auth')
  consent(@Query() q: Record<string, string>, @Res() res: Response) {
    const redirectUri = this.checked(String(q.redirect_uri));
    const hidden = Object.entries({ redirect_uri: redirectUri, state: String(q.state ?? ''), code_challenge: String(q.code_challenge ?? '') })
      .map(([k, v]) => `<input type="hidden" name="${k}" value="${escapeHtml(v)}">`)
      .join('');
    res.type('html').send(
      page(
        'Telegram stand-in',
        `<h1>Telegram stand-in</h1><p>For development only. This is not Telegram.</p><form action="/api/dev-telegram/answer">${hidden}
<label>First name<input type="text" name="name" value="Sara" maxlength="64"></label>
<label>Telegram number<input type="number" name="id" value="700100200" min="1" max="9007199254740991"></label>
<label><input type="checkbox" name="messages" checked> Allow messages</label>
<button name="answer" value="yes">Accept</button><button class="no" name="answer" value="no">Decline</button></form>`,
      ),
    );
  }

  @Get('answer')
  async answer(@Query() q: Record<string, string>, @Res() res: Response) {
    const to = new URL(this.checked(String(q.redirect_uri)));
    to.searchParams.set('state', String(q.state ?? ''));
    if (q.answer === 'yes' && /^[1-9]\d{0,15}$/.test(String(q.id))) {
      const code = randomBytes(24).toString('base64url');
      const name = String(q.name ?? '').slice(0, 64) || null;
      await this.redis.client.set(devTelegram.code(code), JSON.stringify({ person: { id: String(q.id), firstName: name, name, username: null }, challenge: q.code_challenge, redirectUri: q.redirect_uri }), 'EX', 300);
      if (q.messages) await this.redis.client.del(devTelegram.refuses(String(q.id)));
      else await this.redis.client.set(devTelegram.refuses(String(q.id)), '1', 'EX', 86_400);
      to.searchParams.set('code', code);
    } else to.searchParams.set('error', 'access_denied');
    res.redirect(302, to.toString());
  }

  /** "Start" in the bot's chat: its messages are allowed again. */
  @Get('bot')
  bot(@Res() res: Response) {
    res.type('html').send(page('Telegram stand-in: bot', '<h1>SceneAi bot (stand-in)</h1><p>For development only. This is not Telegram.</p><form action="/api/dev-telegram/bot/start"><label>Telegram number<input type="number" name="id" value="700100200"></label><button>Start</button></form>'));
  }

  @Get('bot/start')
  async startBot(@Query('id') id: string, @Res() res: Response) {
    await this.redis.client.del(devTelegram.refuses(String(id)));
    res.type('html').send(page('Telegram stand-in: bot', '<h1>Started</h1><p>The bot may write to you.</p>'));
  }

  /** What this person got from the bot, newest last. */
  @Get('messages/:id')
  async messages(@Param('id') id: string) {
    return (await this.redis.client.lrange(devTelegram.messages(id), 0, -1)).map((m) => JSON.parse(m) as unknown);
  }
}
