import path from 'node:path';
import dotenv from 'dotenv';
import { defineConfig } from 'vitest/config';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
delete process.env.DEMO_MODE;
delete process.env.DEMO_MAX_CUSTOM_TICKETS;

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/unit/**/*.spec.ts'],
    env: {
      NODE_ENV: 'development',
      PORT: process.env.PORT || '3001',
      DATABASE_URL: process.env.DATABASE_URL || 'postgresql://postgres:postgres@localhost:5432/ticketsupport?schema=public',
      REDIS_URL: process.env.REDIS_URL || 'redis://localhost:6379',
      JWT_SECRET: process.env.JWT_SECRET || 'test-secret-at-least-32-characters-long-1234567890',
      SETTINGS_ENCRYPTION_KEY: process.env.SETTINGS_ENCRYPTION_KEY || 'test-encryption-key-at-least-32-characters-long-123',
      NEXT_PUBLIC_ATTACHMENT_KEY: process.env.NEXT_PUBLIC_ATTACHMENT_KEY || 'test-attachment-key-at-least-32-characters-long-123',
      FRONTEND_URL: process.env.FRONTEND_URL || 'http://localhost:3000',
      S3_ENDPOINT: process.env.S3_ENDPOINT || 'http://localhost:9000',
      S3_ACCESS_KEY: process.env.S3_ACCESS_KEY || 'test-access-key',
      S3_SECRET_KEY: process.env.S3_SECRET_KEY || 'test-secret-key',
      S3_BUCKET_NAME: process.env.S3_BUCKET_NAME || 'test-bucket',
      S3_REGION: process.env.S3_REGION || 'us-east-1',
      DEMO_MODE: '',
      DEMO_MAX_CUSTOM_TICKETS: '',
    },
  },
});
