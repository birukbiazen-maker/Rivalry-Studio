import { execSync } from 'node:child_process';
import path from 'node:path';

/**
 * Applies pending migrations to the dedicated test database (non-destructive).
 * Tests create uniquely-named data, so no reset between runs is required.
 */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL ?? 'postgresql://sceneai:sceneai@localhost:5432/sceneai_test';
  execSync('npx prisma migrate deploy', {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, DATABASE_URL: url, PRISMA_HIDE_UPDATE_MESSAGE: '1' },
    stdio: 'pipe',
  });
}
