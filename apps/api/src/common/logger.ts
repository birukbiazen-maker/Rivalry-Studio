import pino from 'pino';
import { env, isProd } from '../config/env';

export const logger = pino({
  level: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
  base: { service: 'sceneai-api' },
  redact: {
    paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]', '*.password', '*.passwordHash', '*.token'],
    censor: '[redacted]',
  },
  // Pretty output only for a developer's terminal; files and pipes get one JSON object per line.
  transport: isProd || env.NODE_ENV === 'test' || !process.stdout.isTTY ? undefined : { target: 'pino-pretty', options: { singleLine: true, colorize: true } },
});
