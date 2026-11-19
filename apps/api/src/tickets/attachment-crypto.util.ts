import {
  createCipheriv,
  createDecipheriv,
  createHash,
  hkdfSync,
  randomBytes,
} from 'node:crypto';
import { brotliCompressSync, brotliDecompressSync, constants as zlibConstants } from 'node:zlib';
import { BadRequestException } from '@nestjs/common';

export interface EncryptedAttachmentInput {
  ciphertext: string;
  iv: string;
  fileName: string;
  mimeType: string;
  originalSize?: number;
}

export interface CompressedAttachmentRecord {
  attachmentName: string;
  attachmentMimeType: string;
  attachmentCompressed: string;
  attachmentOriginalSize: number;
  attachmentCompressedSize: number;
}

export interface OnDemandAttachmentResponse {
  ticketId: string;
  fileName: string;
  mimeType: string;
  originalSize: number;
  storageType?: 'BASE64' | 'S3';
  downloadUrl?: string;
  storageKey?: string;
  dataUrl?: string;
  encrypted?: {
    ciphertext: string;
    iv: string;
  };
}

function getCandidateSecretKeys(): string[] {
  const candidates = [
    process.env.ATTACHMENT_ENCRYPTION_KEY?.trim(),
    process.env.ATTACHMENT_MASTER_KEY?.trim(),
    process.env.SETTINGS_ENCRYPTION_KEY?.trim(),
    process.env.NEXT_PUBLIC_ATTACHMENT_KEY?.trim(),
  ].filter((v): v is string => Boolean(v && v.length > 0));
  return Array.from(new Set(candidates));
}

function deriveAes256Key(): Buffer {
  const [primary] = getCandidateSecretKeys();
  if (!primary) {
    throw new Error('Missing attachment key configuration');
  }
  return createHash('sha256').update(primary, 'utf8').digest();
}

function decryptWithCandidateKeys(iv: Buffer, encryptedData: Buffer, authTag: Buffer): Buffer {
  const candidates = getCandidateSecretKeys();
  if (candidates.length === 0) {
    throw new Error('Missing attachment key configuration');
  }

  let lastError: unknown;
  for (const secret of candidates) {
    try {
      const key = createHash('sha256').update(secret, 'utf8').digest();
      const decipher = createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(authTag);
      return Buffer.concat([decipher.update(encryptedData), decipher.final()]);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Unable to decrypt attachment payload');
}

function deriveServerMasterKey(): Buffer {
  const master =
    process.env.ATTACHMENT_MASTER_KEY?.trim() ||
    process.env.SETTINGS_ENCRYPTION_KEY?.trim() ||
    process.env.ATTACHMENT_ENCRYPTION_KEY?.trim();
  if (!master) {
    throw new Error('Missing server attachment master key configuration');
  }
  return Buffer.from(master, 'utf8');
}

/**
 * Derives a unique per-object 256-bit AES key using HKDF-SHA256 bound to the
 * object's storageKey so server-only keys never leak into client JS bundles.
 */
export function deriveScopedObjectKey(storageKey: string): Buffer {
  const ikm = deriveServerMasterKey();
  const derived = hkdfSync(
    'sha256',
    ikm,
    Buffer.from(storageKey, 'utf8'),
    Buffer.from('ticketsupport:attachment:v2', 'utf8'),
    32,
  );
  return Buffer.from(derived);
}

const SEALED_MAGIC = Buffer.from('TSENC2', 'ascii');

/**
 * Seals raw attachment bytes with a per-object HKDF key (AES-256-GCM).
 * Format: [6B magic "TSENC2"][12B IV][16B AuthTag][Ciphertext]
 */
export function sealAttachmentBuffer(plainBuffer: Buffer, storageKey: string): Buffer {
  const key = deriveScopedObjectKey(storageKey);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainBuffer), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([SEALED_MAGIC, iv, authTag, encrypted]);
}

/**
 * Unseals a v2 HKDF-encrypted attachment buffer; returns input untouched if legacy format.
 */
export function unsealAttachmentBuffer(rawBuffer: Buffer, storageKey: string): Buffer {
  if (
    rawBuffer.byteLength < SEALED_MAGIC.byteLength + 28 ||
    !rawBuffer.subarray(0, SEALED_MAGIC.byteLength).equals(SEALED_MAGIC)
  ) {
    return rawBuffer;
  }

  const offset = SEALED_MAGIC.byteLength;
  const iv = rawBuffer.subarray(offset, offset + 12);
  const authTag = rawBuffer.subarray(offset + 12, offset + 28);
  const ciphertext = rawBuffer.subarray(offset + 28);

  const key = deriveScopedObjectKey(storageKey);
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export function decryptAndCompressAttachment(
  input: EncryptedAttachmentInput,
): CompressedAttachmentRecord {
  try {
    const iv = Buffer.from(input.iv, 'base64');
    const combined = Buffer.from(input.ciphertext, 'base64');

    if (iv.byteLength !== 12 || combined.byteLength <= 16) {
      throw new Error('Invalid attachment payload');
    }

    const authTag = combined.subarray(combined.byteLength - 16);
    const encryptedData = combined.subarray(0, combined.byteLength - 16);
    const decryptedBuffer = decryptWithCandidateKeys(iv, encryptedData, authTag);

    const compressedBuffer = brotliCompressSync(decryptedBuffer, {
      params: {
        [zlibConstants.BROTLI_PARAM_QUALITY]: 11,
      },
    });

    return {
      attachmentName: input.fileName.trim() || 'attachment.webp',
      attachmentMimeType: input.mimeType.trim() || 'image/webp',
      attachmentCompressed: compressedBuffer.toString('base64'),
      attachmentOriginalSize: input.originalSize || decryptedBuffer.byteLength,
      attachmentCompressedSize: compressedBuffer.byteLength,
    };
  } catch {
    throw new BadRequestException('Unable to process attachment');
  }
}

export function decompressAndEncryptAttachment(
  compressedBase64: string,
): { ciphertext: string; iv: string; decompressedSize: number } {
  const compressedBuffer = Buffer.from(compressedBase64, 'base64');
  const decompressedBuffer = brotliDecompressSync(compressedBuffer);

  const key = deriveAes256Key();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);

  const encrypted = Buffer.concat([
    cipher.update(decompressedBuffer),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  const combined = Buffer.concat([encrypted, authTag]);

  return {
    ciphertext: combined.toString('base64'),
    iv: iv.toString('base64'),
    decompressedSize: decompressedBuffer.byteLength,
  };
}

/**
 * Decompresses an inline Brotli-compressed attachment on the server for direct TLS delivery.
 */
export function decompressPlainAttachment(compressedBase64: string): {
  dataUrl: string;
  decompressedSize: number;
} {
  const compressedBuffer = Buffer.from(compressedBase64, 'base64');
  const decompressedBuffer = brotliDecompressSync(compressedBuffer);
  return {
    dataUrl: decompressedBuffer.toString('utf8'),
    decompressedSize: decompressedBuffer.byteLength,
  };
}

/**
 * Unwraps legacy v1 S3 JSON blobs (`{ ciphertext, iv }`) on the server so deprecated
 * client keys are no longer required in browser bundles.
 */
export function tryDecryptLegacyJsonAttachment(rawBuffer: Buffer): Buffer | null {
  try {
    const parsed = JSON.parse(rawBuffer.toString('utf8')) as {
      ciphertext?: string;
      iv?: string;
    };
    if (!parsed?.ciphertext || !parsed?.iv) {
      return null;
    }
    const iv = Buffer.from(parsed.iv, 'base64');
    const combined = Buffer.from(parsed.ciphertext, 'base64');
    if (iv.byteLength !== 12 || combined.byteLength <= 16) {
      return null;
    }
    const authTag = combined.subarray(combined.byteLength - 16);
    const encryptedData = combined.subarray(0, combined.byteLength - 16);
    return decryptWithCandidateKeys(iv, encryptedData, authTag);
  } catch {
    return null;
  }
}
