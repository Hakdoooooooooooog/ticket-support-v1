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
    include: ['test/e2e/**/*.e2e-spec.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
    env: {
      NODE_ENV: process.env.NODE_ENV === 'production' ? 'production' : 'development',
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
