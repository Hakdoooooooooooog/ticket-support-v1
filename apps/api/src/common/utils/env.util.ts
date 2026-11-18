import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

export const backendEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production']),
  PORT: z.coerce.number().int().min(1).max(65535),
  DATABASE_URL: z
    .string()
    .min(1)
    .refine(
      (v) => v.startsWith('postgres://') || v.startsWith('postgresql://'),
      { message: 'DATABASE_URL must be a postgres URI' },
    ),
  REDIS_URL: z
    .string()
    .min(1)
    .refine((v) => v.startsWith('redis://') || v.startsWith('rediss://'), {
      message: 'REDIS_URL must be a redis URI',
    }),
  JWT_SECRET: z.string().min(32),
  SETTINGS_ENCRYPTION_KEY: z.string().min(32),
  NEXT_PUBLIC_ATTACHMENT_KEY: z.string().min(32),
  FRONTEND_URL: z.string().url(),
  S3_ENDPOINT: z.string().min(1),
  S3_ACCESS_KEY: z.string().min(1),
  S3_SECRET_KEY: z.string().min(1),
  S3_BUCKET_NAME: z.string().min(1),
  S3_REGION: z.string().min(1),
  DEMO_MODE: z.enum(['true', 'false']).optional().default('false'),
  COOKIE_SAME_SITE: z.enum(['lax', 'none', 'strict']).optional().default('lax'),
  COOKIE_SECURE: z.coerce.boolean().optional().default(false),
});

export type BackendEnv = z.infer<typeof backendEnvSchema>;

export function validateBackendEnv(
  rawEnv: Record<string, unknown> = process.env,
): BackendEnv {
  const result = backendEnvSchema.safeParse(rawEnv);
  if (!result.success) {
    const issues = result.error.issues;
    const formattedErrors = issues.map((issue) => {
      const field = issue.path.join('.') || 'unknown';
      return `  - ${field}: ${issue.message}`;
    });

    console.error(`
================================================================================
                    BACKEND ENVIRONMENT VALIDATION FAILED                      
================================================================================
The following required environment variables are missing or invalid:

${formattedErrors.join('\n')}

Please review your .env file or deployment environment settings.
================================================================================
`);

    throw new Error(
      'Backend environment validation failed. Review the logs above.',
    );
  }
  return result.data;
}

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

/**
 * Resolves allowed CORS origins from CORS_ORIGIN (comma-separated),
 * falling back to FRONTEND_URL, and finally local development origins.
 */
export function resolveCorsOrigins(): string[] {
  const raw =
    process.env.CORS_ORIGIN?.trim() || process.env.FRONTEND_URL?.trim();
  if (raw) {
    const parsed = raw
      .split(',')
      .map((o) => o.trim().replace(/\/+$/, ''))
      .filter(Boolean);
    if (parsed.length > 0) {
      return parsed;
    }
  }
  return ['http://localhost:3000', 'http://127.0.0.1:3000'];
}
