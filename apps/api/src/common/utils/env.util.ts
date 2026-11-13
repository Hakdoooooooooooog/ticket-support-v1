import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Resolves candidate .env file paths in Twelve-Factor / Next.js priority order:
 * [.env.${NODE_ENV}.local, .env.${NODE_ENV}, .env.local, .env]
 */
export function resolveEnvFilePaths(baseDir: string): string[] {
  const nodeEnv = process.env.NODE_ENV?.trim();
  const envFileNames = [
    ...(nodeEnv ? [`.env.${nodeEnv}.local`, `.env.${nodeEnv}`] : []),
    '.env.local',
    '.env',
  ];

  const candidateDirs = Array.from(
    new Set([
      process.cwd(),
      path.resolve(process.cwd(), '../..'),
      path.resolve(process.cwd(), '..'),
      path.resolve(baseDir, '../../..'),
      path.resolve(baseDir, '../..'),
      path.resolve(baseDir, '..'),
    ]),
  );

  const paths: string[] = [];
  for (const fileName of envFileNames) {
    for (const dir of candidateDirs) {
      paths.push(path.resolve(dir, fileName));
    }
  }
  return paths;
}

/**
 * Loads all existing .env files in priority order without overriding OS/CI env vars
 * or keys already set by higher-priority .env files.
 */
export function loadEnvCascade(baseDir: string): void {
  for (const envPath of resolveEnvFilePaths(baseDir)) {
    if (fs.existsSync(envPath)) {
      dotenv.config({ path: envPath });
    }
  }
}
