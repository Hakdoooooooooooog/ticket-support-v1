import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/e2e/**/*.e2e-spec.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
    env: {
      NODE_ENV: 'development',
      PORT: '3001',
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/ticketsupport?schema=public',
      REDIS_URL: 'redis://localhost:6379',
      JWT_SECRET: 'test-secret-at-least-32-characters-long-1234567890',
      SETTINGS_ENCRYPTION_KEY: 'test-encryption-key-at-least-32-characters-long-123',
      NEXT_PUBLIC_ATTACHMENT_KEY: 'test-attachment-key-at-least-32-characters-long-123',
      FRONTEND_URL: 'http://localhost:3000',
      S3_ENDPOINT: 'http://localhost:9000',
      S3_ACCESS_KEY: 'test-access-key',
      S3_SECRET_KEY: 'test-secret-key',
      S3_BUCKET_NAME: 'test-bucket',
      S3_REGION: 'us-east-1',
      DEMO_MODE: '',
      DEMO_MAX_CUSTOM_TICKETS: '',
    },
  },
});
