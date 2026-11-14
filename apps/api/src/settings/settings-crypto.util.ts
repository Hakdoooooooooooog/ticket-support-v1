import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const ENCRYPTED_SECRET_PREFIX = 'enc:v1:';

export const SECRET_SETTING_FIELDS = [
  'turnstileSecretKey',
  'smtpPass',
  'sendgridApiKey',
  'discordWebhookUrl',
] as const;

/**
 * Derives a 256-bit AES key from SETTINGS_ENCRYPTION_KEY (or JWT_SECRET / NEXT_PUBLIC_ATTACHMENT_KEY).
 * Never uses a hardcoded fallback key.
 */
function deriveSettingsAes256Key(): Buffer {
  const secret =
    process.env.SETTINGS_ENCRYPTION_KEY?.trim() ||
    process.env.JWT_SECRET?.trim() ||
    process.env.NEXT_PUBLIC_ATTACHMENT_KEY?.trim();

  if (!secret) {
    throw new Error(
      'Missing SETTINGS_ENCRYPTION_KEY or JWT_SECRET configuration for settings encryption',
    );
  }

  return createHash('sha256')
    .update(`ticketsupport-settings-v1:${secret}`, 'utf8')
    .digest();
}

export function isEncryptedSettingSecret(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(ENCRYPTED_SECRET_PREFIX);
}

/**
 * Encrypts a single integration secret at rest using AES-256-GCM with a random 12-byte IV.
 * Output format: enc:v1:<iv_base64>:<authTag_base64>:<ciphertext_base64>
 */
export function encryptSettingSecret(plaintext: string | null | undefined): string | null {
  if (plaintext === null || plaintext === undefined) {
    return null;
  }

  const trimmed = plaintext.trim();
  if (!trimmed) {
    return null;
  }

  if (isEncryptedSettingSecret(trimmed)) {
    return trimmed;
  }

  const key = deriveSettingsAes256Key();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);

  const encrypted = Buffer.concat([cipher.update(trimmed, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${ENCRYPTED_SECRET_PREFIX}${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

/**
 * Decrypts an AES-256-GCM encrypted integration secret.
 * Unprefixed values are returned as-is for backward compatibility with legacy/seeded rows.
 */
export function decryptSettingSecret(stored: string | null | undefined): string | null {
  if (stored === null || stored === undefined) {
    return null;
  }

  const trimmed = stored.trim();
  if (!trimmed) {
    return null;
  }

  if (!isEncryptedSettingSecret(trimmed)) {
    return trimmed;
  }

  const payload = trimmed.slice(ENCRYPTED_SECRET_PREFIX.length);
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted system setting payload');
  }

  const [ivB64, tagB64, cipherB64] = parts;
  const iv = Buffer.from(ivB64, 'base64');
  const authTag = Buffer.from(tagB64, 'base64');
  const ciphertext = Buffer.from(cipherB64, 'base64');

  if (iv.byteLength !== 12 || authTag.byteLength !== 16) {
    throw new Error('Invalid encrypted system setting metadata');
  }

  const key = deriveSettingsAes256Key();
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

/**
 * Clones a systemSettings row and transparently decrypts all secret integration fields.
 */
export function decryptSystemSettingsRow<T extends Record<string, any> | null | undefined>(
  row: T,
): T {
  if (!row || typeof row !== 'object') {
    return row;
  }

  const cloned: Record<string, any> = { ...row };
  for (const field of SECRET_SETTING_FIELDS) {
    if (typeof cloned[field] === 'string') {
      cloned[field] = decryptSettingSecret(cloned[field]);
    }
  }
  return cloned as T;
}
