import path from 'node:path';
import dotenv from 'dotenv';
import { defineConfig } from 'vitest/config';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
delete process.env.DEMO_MODE;
delete process.env.DEMO_SANDBOX_ENFORCE;
delete process.env.DEMO_MAX_CUSTOM_TICKETS;

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/unit/**/*.spec.ts'],
    env: {
      DEMO_MODE: '',
      DEMO_SANDBOX_ENFORCE: '',
      DEMO_MAX_CUSTOM_TICKETS: '',
    },
  },
});
