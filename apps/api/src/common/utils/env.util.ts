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
  DIRECT_URL: z
    .string()
    .optional()
    .refine(
      (v) => {
        const trimmed = v?.trim();
        if (!trimmed) return true;
        return trimmed.startsWith('postgres://') || trimmed.startsWith('postgresql://');
      },
      { message: 'DIRECT_URL must be a postgres URI when set' },
    ),
  REDIS_URL: z
    .string()
    .min(1)
    .refine((v) => v.startsWith('redis://') || v.startsWith('rediss://'), {
      message: 'REDIS_URL must be a redis URI',
    }),
  JWT_SECRET: z.string().min(32),
  SETTINGS_ENCRYPTION_KEY: z.string().min(32),
  ATTACHMENT_MASTER_KEY: z
    .string()
    .optional()
    .refine((v) => !v?.trim() || v.trim().length >= 32, {
      message: 'ATTACHMENT_MASTER_KEY must be at least 32 characters when set',
    }),
  ATTACHMENT_ENCRYPTION_KEY: z
    .string()
    .optional()
    .refine((v) => !v?.trim() || v.trim().length >= 32, {
      message: 'ATTACHMENT_ENCRYPTION_KEY must be at least 32 characters when set',
    }),
  FRONTEND_URL: z.url(),
  S3_ENDPOINT: z.string().optional(),
  S3_ACCESS_KEY: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_KEY: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_BUCKET_NAME: z.string().optional(),
  S3_REGION: z.string().optional(),
  DEMO_MODE: z.enum(['true', 'false']).optional().default('false'),
  COOKIE_SAME_SITE: z.enum(['lax', 'none', 'strict']).optional().default('lax'),
  COOKIE_SECURE: z.coerce.boolean().optional().default(false),
  SENTRY_API_DSN: z
    .string()
    .optional()
    .refine(
      (v) => {
        const trimmed = v?.trim();
        if (!trimmed) return true;
        try {
          const parsed = new URL(trimmed);
          return parsed.protocol === 'https:';
        } catch {
          return false;
        }
      },
      { message: 'SENTRY_API_DSN must be a valid https:// URL when set' },
    ),
  SENTRY_API_ENVIRONMENT: z.string().optional(),
  SENTRY_API_RELEASE: z.string().optional(),
  SENTRY_API_TRACES_SAMPLE_RATE: z
    .string()
    .optional()
    .refine(
      (v) => {
        const trimmed = v?.trim();
        if (!trimmed) return true;
        const rate = Number(trimmed);
        return Number.isFinite(rate) && rate >= 0 && rate <= 1;
      },
      { message: 'SENTRY_API_TRACES_SAMPLE_RATE must be a number between 0 and 1' },
    ),
}).superRefine((data, ctx) => {
  const endpoint = data.S3_ENDPOINT?.trim();
  const accessKey = (data.S3_ACCESS_KEY || data.S3_ACCESS_KEY_ID)?.trim();
  const secretKey = (data.S3_SECRET_KEY || data.S3_SECRET_ACCESS_KEY)?.trim();
  const bucket = data.S3_BUCKET_NAME?.trim();
  const region = data.S3_REGION?.trim();

  const entries: Array<[string, string | undefined]> = [
    ['S3_ENDPOINT', endpoint],
    ['S3_ACCESS_KEY', accessKey],
    ['S3_SECRET_KEY', secretKey],
    ['S3_BUCKET_NAME', bucket],
    ['S3_REGION', region],
  ];
  const anyProvided = entries.some(([, val]) => Boolean(val));
  if (anyProvided) {
    for (const [key, val] of entries) {
      if (!val) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: `${key} is required when S3 storage is partially configured (leave all S3_* variables empty to disable uploads)`,
        });
      }
    }
  }
});

export function isS3Configured(
  rawEnv: Record<string, string | undefined> = process.env,
): boolean {
  const endpoint = rawEnv.S3_ENDPOINT?.trim();
  const accessKey = (rawEnv.S3_ACCESS_KEY || rawEnv.S3_ACCESS_KEY_ID)?.trim();
  const secretKey = (rawEnv.S3_SECRET_KEY || rawEnv.S3_SECRET_ACCESS_KEY)?.trim();
  const bucket = rawEnv.S3_BUCKET_NAME?.trim();
  const region = rawEnv.S3_REGION?.trim();
  return Boolean(endpoint && accessKey && secretKey && bucket && region);
}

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
