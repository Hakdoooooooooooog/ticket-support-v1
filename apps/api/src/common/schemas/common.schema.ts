import { z } from 'zod';

/**
 * Shared transformation schema that safely converts Date instances, ISO strings,
 * or raw timestamps into a valid ISO-8601 string, defaulting to now() if missing or invalid.
 */
export const dateToIsoString = z.preprocess((val) => {
  if (val === null || val === undefined) return val;
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'string' && val.length > 0) {
    const parsed = new Date(val);
    return isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
  }
  return new Date().toISOString();
}, z.string());

/**
 * Blocklist of common disposable / throwaway email domains.
 */
export const DISPOSABLE_EMAIL_DOMAINS = new Set([
  'mailinator.com',
  'tempmail.com',
  'temp-mail.org',
  '10minutemail.com',
  'guerrillamail.com',
  'yopmail.com',
  'trashmail.com',
  'sharklasers.com',
  'throwawaymail.com',
  'getnada.com',
  'maildrop.cc',
]);

/**
 * Standard normalized email schema (trimmed, lowercase, RFC-compliant, non-disposable).
 */
export const emailSchema = z
  .preprocess(
    (val) => (typeof val === 'string' ? val.trim().toLowerCase() : val),
    z
      .email({ message: 'Must be a valid email address' })
      .meta({ example: 'user@example.com' })
      .refine(
        (email) => {
          if (email.endsWith('@ticketsupport.local')) return true;
          const domain = email.split('@')[1]?.toLowerCase() || '';
          return !DISPOSABLE_EMAIL_DOMAINS.has(domain);
        },
        { message: 'Disposable or temporary email addresses are not permitted' },
      ),
  )
  .meta({ example: 'user@example.com' });

/**
 * Helper to build trimmed string schemas with custom length constraints.
 */
export const trimmedString = (min = 1, max = 255, message?: string) =>
  z
    .string()
    .trim()
    .min(min, { message: message || `Must be at least ${min} characters` })
    .max(max, { message: `Cannot exceed ${max} characters` });

/**
 * Standard sanitized Cloudflare Turnstile token schema.
 */
export const turnstileTokenSchema = z
  .string()
  .trim()
  .max(2048, { message: 'Turnstile token exceeds maximum allowed length' })
  .regex(/^[A-Za-z0-9_.-]+$/, { message: 'Invalid Turnstile token characters' })
  .optional();
