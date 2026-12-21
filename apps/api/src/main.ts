import 'reflect-metadata';
import { startTracing } from './common/tracing';
import { env } from './config/env';

async function main() {
  await startTracing('rivalry-api');
  const { createApp } = await import('./bootstrap');
  const { logger } = await import('./common/logger');
  const app = await createApp();
  await app.listen(env.API_PORT, '0.0.0.0');
  logger.info({ port: env.API_PORT }, 'Rivalry API listening');
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
