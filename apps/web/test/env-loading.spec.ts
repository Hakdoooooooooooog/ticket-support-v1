import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { loadEnvConfig } from '@next/env';

describe('Root .env Loading & Monorepo Start Command Invariants', () => {
  it('resolves monorepo root .env from apps/web', () => {
    const candidateRoots = [
      path.resolve(process.cwd(), '../..'),
      path.resolve(process.cwd(), '..'),
      process.cwd(),
    ];

    const monorepoRoot =
      candidateRoots.find(
        (dir) => fs.existsSync(path.join(dir, '.env')) || fs.existsSync(path.join(dir, '.env.example')),
      ) || process.cwd();

    // In isolated CI environments without local .env, seed from .env.example
    const targetEnvPath = path.join(monorepoRoot, '.env');
    const exampleEnvPath = path.join(monorepoRoot, '.env.example');
    if (!fs.existsSync(targetEnvPath) && fs.existsSync(exampleEnvPath)) {
      fs.copyFileSync(exampleEnvPath, targetEnvPath);
    }

    expect(fs.existsSync(targetEnvPath)).toBe(true);

    const loaded = loadEnvConfig(monorepoRoot);
    expect(loaded.combinedEnv).toBeDefined();
    expect(loaded.combinedEnv.PORT || loaded.combinedEnv.JWT_SECRET).toBeDefined();
    expect(loaded.combinedEnv.NEXT_PUBLIC_API_URL).toBeDefined();
  });

  it('verifies root package.json defines start and start:prod scripts', () => {
    const rootPkgPath = path.resolve(process.cwd(), '../../package.json');
    const content = JSON.parse(fs.readFileSync(rootPkgPath, 'utf8'));

    expect(content.scripts.start).toBe('turbo start --color');
    expect(content.scripts['start:prod']).toBe('turbo start:prod --color');
  });

  it('verifies turbo.json defines start and start:prod tasks with build dependency', () => {
    const turboConfigPath = path.resolve(process.cwd(), '../../turbo.json');
    const config = JSON.parse(fs.readFileSync(turboConfigPath, 'utf8'));

    expect(config.tasks.start).toBeDefined();
    expect(config.tasks.start.dependsOn).toContain('^build');
    expect(config.tasks['start:prod']).toBeDefined();
    expect(config.tasks['start:prod'].dependsOn).toContain('^build');
    expect(config.globalDependencies).toContain('.env');
  });

  it('verifies apps/api package.json defines production start script', () => {
    const apiPkgPath = path.resolve(process.cwd(), '../../apps/api/package.json');
    const content = JSON.parse(fs.readFileSync(apiPkgPath, 'utf8'));

    expect(content.scripts.start).toBe('node --import ./dist/instrument.js dist/main.js');
    expect(content.scripts['start:prod']).toBe('node --import ./dist/instrument.js dist/main.js');
  });

  it('verifies apps/web package.json defines standalone production start script', () => {
    const webPkgPath = path.resolve(process.cwd(), 'package.json');
    const content = JSON.parse(fs.readFileSync(webPkgPath, 'utf8'));

    expect(content.scripts.start).toBe('node scripts/start-standalone.mjs');
    expect(content.scripts['start:prod']).toBe('node scripts/start-standalone.mjs');

    const runnerScript = path.resolve(process.cwd(), 'scripts/start-standalone.mjs');
    expect(fs.existsSync(runnerScript)).toBe(true);
  });
});
