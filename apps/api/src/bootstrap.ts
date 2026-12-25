import { type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { randomUUID } from 'node:crypto';
import { env, isProd } from './config/env';
import { AppModule } from './app.module';
import { logger } from './common/logger';
import { metrics } from './common/observability';

/** What Telegram sends back with someone signing in is theirs, not for the logs. */
const loggedUrl = (url: string) => (url.startsWith('/api/auth/telegram/callback') ? '/api/auth/telegram/callback' : url);

/** Builds the HTTP app (shared by main.ts and integration tests). */
export async function createApp(): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true, logger: false, bufferLogs: false });
  app.setGlobalPrefix('api');
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.useBodyParser('json', { limit: '1mb' });
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], imgSrc: ["'self'", 'data:'], mediaSrc: ["'self'"] } },
      crossOriginResourcePolicy: { policy: 'same-site' },
      hsts: isProd,
    }),
  );
  app.use(cookieParser());
  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const id = (req.headers['x-request-id'] as string | undefined)?.slice(0, 64) ?? randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      autoLogging: { ignore: (req) => req.url === '/api/health' || req.url === '/api/metrics' },
      customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
      serializers: { req: (req) => ({ id: req.id, method: req.method, url: loggedUrl(req.url) }), res: (res) => ({ statusCode: res.statusCode }) },
    }),
  );
  app.use((req: { method: string; route?: { path?: string } }, res: { on: (e: string, cb: () => void) => void; statusCode: number }, next: () => void) => {
    const started = process.hrtime.bigint();
    res.on('finish', () => {
      const labels = { method: req.method, status: String(Math.floor(res.statusCode / 100)) + 'xx' };
      metrics.inc('http_requests_total', labels);
      // Latency without per-route labels (keeps cardinality fixed); routes are in the request logs.
      metrics.observe('http_request_duration_seconds', Number(process.hrtime.bigint() - started) / 1e9, labels);
    });
    next();
  });
  // Same-origin in production (served behind the web app's /api rewrite); CORS only for local tooling.
  app.enableCors({ origin: [env.APP_URL], credentials: true });
  app.enableShutdownHooks();
  return app;
}
