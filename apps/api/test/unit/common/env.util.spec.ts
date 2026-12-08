import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  loadEnvCascade,
  resolveEnvFilePaths,
  resolveCorsOrigins,
  validateBackendEnv,
} from '../../../src/common/utils/env.util.js';

describe('env.util', () => {
  let tempDir: string;
  let originalNodeEnv: string | undefined;
  let originalTestKey: string | undefined;
  let originalOsKey: string | undefined;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'env-cascade-'));
    originalNodeEnv = process.env.NODE_ENV;
    originalTestKey = process.env.TEST_CASCADE_KEY;
    originalOsKey = process.env.TEST_OS_KEY;
    delete process.env.TEST_CASCADE_KEY;
    delete process.env.TEST_OS_KEY;
  });

  afterEach(() => {
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
    if (originalTestKey === undefined) {
      delete process.env.TEST_CASCADE_KEY;
    } else {
      process.env.TEST_CASCADE_KEY = originalTestKey;
    }
    if (originalOsKey === undefined) {
      delete process.env.TEST_OS_KEY;
    } else {
      process.env.TEST_OS_KEY = originalOsKey;
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('orders env file paths according to NODE_ENV cascade', () => {
    process.env.NODE_ENV = 'production';
    const paths = resolveEnvFilePaths(tempDir);
    const fileNames = paths.map((p) => path.basename(p));

    const prodLocalIdx = fileNames.indexOf('.env.production.local');
    const prodIdx = fileNames.indexOf('.env.production');
    const localIdx = fileNames.indexOf('.env.local');
    const baseIdx = fileNames.indexOf('.env');

    expect(prodLocalIdx).toBeGreaterThanOrEqual(0);
    expect(prodLocalIdx).toBeLessThan(prodIdx);
    expect(prodIdx).toBeLessThan(localIdx);
    expect(localIdx).toBeLessThan(baseIdx);
  });

  it('loads higher-priority .env files first without overriding OS env vars', () => {
    process.env.NODE_ENV = 'test';
    process.env.TEST_OS_KEY = 'from-os';

    const originalCwd = process.cwd();
    try {
      process.chdir(tempDir);
      fs.writeFileSync(path.join(tempDir, '.env'), 'TEST_CASCADE_KEY=base\nTEST_OS_KEY=from-base\n');
      fs.writeFileSync(path.join(tempDir, '.env.local'), 'TEST_CASCADE_KEY=local\n');
      fs.writeFileSync(path.join(tempDir, '.env.test'), 'TEST_CASCADE_KEY=test-env\n');
      fs.writeFileSync(path.join(tempDir, '.env.test.local'), 'TEST_CASCADE_KEY=test-local\n');

      loadEnvCascade(tempDir);

      expect(process.env.TEST_CASCADE_KEY).toBe('test-local');
      expect(process.env.TEST_OS_KEY).toBe('from-os');
    } finally {
      process.chdir(originalCwd);
    }
  });

  it('resolves CORS origins from CORS_ORIGIN, falling back to FRONTEND_URL, then localhost', () => {
    const origCors = process.env.CORS_ORIGIN;
    const origFrontend = process.env.FRONTEND_URL;
    try {
      process.env.CORS_ORIGIN = 'https://a.example.com/, https://b.example.com';
      process.env.FRONTEND_URL = 'https://frontend.example.com';
      expect(resolveCorsOrigins()).toEqual(['https://a.example.com', 'https://b.example.com']);

      delete process.env.CORS_ORIGIN;
      expect(resolveCorsOrigins()).toEqual(['https://frontend.example.com']);

      delete process.env.FRONTEND_URL;
      expect(resolveCorsOrigins()).toEqual(['http://localhost:3000', 'http://127.0.0.1:3000']);
    } finally {
      if (origCors === undefined) delete process.env.CORS_ORIGIN;
      else process.env.CORS_ORIGIN = origCors;
      if (origFrontend === undefined) delete process.env.FRONTEND_URL;
      else process.env.FRONTEND_URL = origFrontend;
    }
  });

  describe('validateBackendEnv', () => {
    const validEnv = {
      NODE_ENV: 'production',
      PORT: '10000',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/ticketsupport',
      REDIS_URL: 'rediss://:pass@redis.internal:6379',
      JWT_SECRET: 'a'.repeat(32),
      SETTINGS_ENCRYPTION_KEY: 'b'.repeat(32),
      FRONTEND_URL: 'https://ticketsupport.netlify.app',
      S3_ENDPOINT: 'https://s3.us-east-1.amazonaws.com',
      S3_ACCESS_KEY: 'AKIAIOSFODNN7EXAMPLE',
      S3_SECRET_KEY: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      S3_BUCKET_NAME: 'ticketsupport-prod',
      S3_REGION: 'us-east-1',
      DEMO_MODE: 'true',
    };

    it('accepts a valid production environment configuration', () => {
      const parsed = validateBackendEnv(validEnv);
      expect(parsed.NODE_ENV).toBe('production');
      expect(parsed.PORT).toBe(10000);
      expect(parsed.DEMO_MODE).toBe('true');
      expect(parsed.COOKIE_SAME_SITE).toBe('lax');
    });

    it('rejects missing mandatory variables and logs a terminal error banner', () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        expect(() => validateBackendEnv({})).toThrow(
          /Backend environment validation failed/,
        );
        expect(errorSpy).toHaveBeenCalledTimes(1);
        const loggedText = errorSpy.mock.calls[0][0] as string;
        expect(loggedText).toContain('DATABASE_URL');
        expect(loggedText).toContain('REDIS_URL');
        expect(loggedText).toContain('JWT_SECRET');
      } finally {
        errorSpy.mockRestore();
      }
    });

    it('allows omitting all S3_* variables (uploads disabled) while rejecting partial S3 config', () => {
      const {
        S3_ENDPOINT: _1,
        S3_ACCESS_KEY: _2,
        S3_SECRET_KEY: _3,
        S3_BUCKET_NAME: _4,
        S3_REGION: _5,
        ...noS3Env
      } = validEnv;
      expect(() => validateBackendEnv(noS3Env)).not.toThrow();

      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        expect(() =>
          validateBackendEnv({ ...noS3Env, S3_BUCKET_NAME: 'only-bucket' }),
        ).toThrow(/Backend environment validation failed/);
        const loggedText = errorSpy.mock.calls[0][0] as string;
        expect(loggedText).toContain('S3_ENDPOINT');
        expect(loggedText).toContain('S3_ACCESS_KEY');
      } finally {
        errorSpy.mockRestore();
      }
    });

    it('rejects unsupported NODE_ENV values like "test" or "staging"', () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        expect(() =>
          validateBackendEnv({ ...validEnv, NODE_ENV: 'test' }),
        ).toThrow(/Backend environment validation failed/);
      } finally {
        errorSpy.mockRestore();
      }
    });

    it('accepts empty or valid SENTRY_API_* variables and rejects invalid DSN or sample rate', () => {
      expect(() =>
        validateBackendEnv({
          ...validEnv,
          SENTRY_API_DSN: '',
          SENTRY_API_TRACES_SAMPLE_RATE: '',
        }),
      ).not.toThrow();

      expect(() =>
        validateBackendEnv({
          ...validEnv,
          SENTRY_API_DSN: 'https://public@o123.ingest.sentry.io/456',
          SENTRY_API_ENVIRONMENT: 'production',
          SENTRY_API_TRACES_SAMPLE_RATE: '0.25',
        }),
      ).not.toThrow();

      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        expect(() =>
          validateBackendEnv({ ...validEnv, SENTRY_API_DSN: 'http://insecure.example.com/1' }),
        ).toThrow(/Backend environment validation failed/);

        expect(() =>
          validateBackendEnv({ ...validEnv, SENTRY_API_TRACES_SAMPLE_RATE: '1.5' }),
        ).toThrow(/Backend environment validation failed/);
      } finally {
        errorSpy.mockRestore();
      }
    });

    it('accepts empty or valid DIRECT_URL and rejects non-postgres URIs', () => {
      expect(() =>
        validateBackendEnv({ ...validEnv, DIRECT_URL: '' }),
      ).not.toThrow();

      expect(() =>
        validateBackendEnv({
          ...validEnv,
          DIRECT_URL: 'postgresql://postgres:pass@db.example.supabase.co:5432/postgres?sslmode=require',
        }),
      ).not.toThrow();

      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        expect(() =>
          validateBackendEnv({ ...validEnv, DIRECT_URL: 'https://not-postgres.example.com' }),
        ).toThrow(/Backend environment validation failed/);
        const loggedText = errorSpy.mock.calls[0][0] as string;
        expect(loggedText).toContain('DIRECT_URL');
      } finally {
        errorSpy.mockRestore();
      }
    });
  });
});
