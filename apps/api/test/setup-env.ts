import os from 'node:os';
import path from 'node:path';

// Runs before any app module is imported: real services, isolated stores.
Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgresql://sceneai:sceneai@localhost:5432/sceneai_test',
  REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/5',
  JWT_ACCESS_SECRET: 'test-access-secret-0123456789abcdef0123456789',
  JWT_REFRESH_SECRET: 'test-refresh-secret-0123456789abcdef012345678',
  MEDIA_SIGNING_SECRET: 'test-media-secret-0123456789abcdef0123456789a',
  STORAGE_DRIVER: 'local',
  STORAGE_LOCAL_DIR: path.join(os.tmpdir(), 'sceneai-test-storage'),
  AI_TEXT_PROVIDER: 'dev',
  AI_IMAGE_PROVIDER: 'dev',
  AI_SPEECH_PROVIDER: 'espeak',
  AI_VIDEO_PROVIDER: 'dev',
  AI_VOICE_PROVIDER: 'dev',
  AI_MODERATION_PROVIDER: 'rules',
  FOOTBALL_PROVIDER: 'sample',
  CHAPA_SECRET_KEY: 'CHASECK_TEST-not-a-real-key',
  CHAPA_WEBHOOK_SECRET: 'test-chapa-webhook-secret',
  STRIPE_SECRET_KEY: '',
  STRIPE_WEBHOOK_SECRET: '',
  FONTS_DIR: path.resolve(__dirname, '../../../assets/fonts'),
  APP_URL: 'http://localhost:3000',
  RATE_LIMIT_MULTIPLIER: '200',
  __SCENEAI_ENV_LOADED: '1',
});
