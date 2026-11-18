import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: [
      'src/**/*.spec.ts',
      'src/**/*.test.ts',
      'test/**/*.spec.ts',
      'test/**/*.test.ts',
    ],
    env: {
      NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001',
      NEXT_PUBLIC_ATTACHMENT_KEY:
        process.env.NEXT_PUBLIC_ATTACHMENT_KEY ||
        'test-attachment-key-at-least-32-characters-long-123',
      JWT_SECRET:
        process.env.JWT_SECRET ||
        'test-secret-at-least-32-characters-long-1234567890',
    },
  },
});
