import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { PrismaService } from '../common/prisma.service';
import { closeQueues } from '../modules/jobs/queues';
import { DEMO_PASSWORD, seedDemo } from './demo';
import { seedReference } from './reference';

async function main() {
  const withDemo = process.argv.includes('--demo');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const prisma = app.get(PrismaService);
  const ref = await seedReference(prisma);
  // eslint-disable-next-line no-console
  console.log('Reference data:', ref);
  if (withDemo) {
    const demo = await seedDemo(app);
    // eslint-disable-next-line no-console
    console.log(demo.skipped ? 'Demo content already present — skipped.' : `Demo content created. Sign in as admin@sceneai.local / ${DEMO_PASSWORD} (development only).`);
  }
  await closeQueues();
  await app.close();
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
