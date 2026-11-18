import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadEnvCascade, resolveEnvFilePaths, resolveCorsOrigins } from '../../../src/common/utils/env.util.js';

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
});
