const RAW_CRYPTO_FIELDS = new Set([
  'password',
  'passwordHash',
  'ciphertext',
  'iv',
  'accessToken',
  'attachmentCompressed',
  'html',
  'rawHtml',
  'emailHtml',
  'smtpFrom',
  'smtpPass',
  'sendgridApiKey',
  'turnstileSecretKey',
  'discordWebhookUrl',
  'webhookUrl',
  'body',
]);

/**
 * Sanitizes a single string by stripping control characters, null bytes,
 * script/style blocks, HTML tags, dangerous URI schemes, and inline event handlers.
 */
export function sanitizeString(value: string, fieldKey?: string): string {
  if (fieldKey && RAW_CRYPTO_FIELDS.has(fieldKey)) {
    return value;
  }

  return value
    .normalize('NFC')
    // Remove ASCII control characters except tab (\x09), LF (\x0A), CR (\x0D)
    // oxlint-disable-next-line eslint(no-control-regex)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    // Remove <script> and <style> blocks completely
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    // Remove all remaining HTML tags
    .replace(/<[^>]*>/g, '')
    // Strip dangerous URI schemes
    .replace(/\b(javascript|vbscript|data\s*:\s*text\/html)\s*:/gi, '')
    // Strip inline DOM event attributes (e.g., onerror=, onload=)
    .replace(/\bon[a-z]+\s*=/gi, '')
    .trim();
}

/**
 * Recursively sanitizes all strings within an arbitrary payload (objects, arrays, primitives)
 * while preserving Date instances, Buffers, circular structures, and opaque cryptographic fields.
 */
export function sanitizeDeep<T>(value: T, fieldKey?: string, seen = new WeakSet<object>()): T {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === 'string') {
    return sanitizeString(value, fieldKey) as unknown as T;
  }

  if (typeof value !== 'object') {
    return value;
  }

  if (value instanceof Date || Buffer.isBuffer(value)) {
    return value;
  }

  // Prevent infinite recursion on circular object references
  if (seen.has(value)) {
    return value;
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeDeep(item, fieldKey, seen)) as unknown as T;
  }

  // Only traverse plain object literals; leave complex class instances (e.g. Socket, Stream) untouched
  const proto = Object.getPrototypeOf(value);
  if (proto !== null && proto !== Object.prototype) {
    return value;
  }

  const sanitizedObj: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      continue;
    }
    sanitizedObj[key] = sanitizeDeep(val, key, seen);
  }
  return sanitizedObj as T;
}
