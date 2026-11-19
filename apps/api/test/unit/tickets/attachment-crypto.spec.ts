import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import {
  sealAttachmentBuffer,
  unsealAttachmentBuffer,
  deriveScopedObjectKey,
  tryDecryptLegacyJsonAttachment,
} from '../../../src/tickets/attachment-crypto.util.js';

describe('attachment-crypto HKDF server sealing (v2)', () => {
  const originalKey = process.env.SETTINGS_ENCRYPTION_KEY;

  beforeAll(() => {
    process.env.SETTINGS_ENCRYPTION_KEY = 'unit-test-server-master-key-32-bytes-minimum!';
  });

  afterAll(() => {
    if (originalKey === undefined) delete process.env.SETTINGS_ENCRYPTION_KEY;
    else process.env.SETTINGS_ENCRYPTION_KEY = originalKey;
  });

  it('derives distinct 256-bit AES keys per storageKey', () => {
    const k1 = deriveScopedObjectKey('attachments/a.webp');
    const k2 = deriveScopedObjectKey('attachments/b.webp');

    expect(k1.byteLength).toBe(32);
    expect(k2.byteLength).toBe(32);
    expect(k1.equals(k2)).toBe(false);
  });

  it('seals and unseals attachment payloads cleanly', () => {
    const storageKey = 'attachments/1760000-ticket-1.webp';
    const plaintext = Buffer.from('binary-image-bytes-here', 'utf8');

    const sealed = sealAttachmentBuffer(plaintext, storageKey);
    expect(sealed.subarray(0, 6).toString('ascii')).toBe('TSENC2');
    expect(sealed.equals(plaintext)).toBe(false);

    const unsealed = unsealAttachmentBuffer(sealed, storageKey);
    expect(unsealed.equals(plaintext)).toBe(true);
  });

  it('rejects unsealing when storageKey does not match or ciphertext is tampered', () => {
    const storageKey = 'attachments/1760000-ticket-1.webp';
    const sealed = sealAttachmentBuffer(Buffer.from('secret-screenshot'), storageKey);

    expect(() => unsealAttachmentBuffer(sealed, 'attachments/other.webp')).toThrow();

    const tampered = Buffer.from(sealed);
    tampered[tampered.length - 1] ^= 0xff;
    expect(() => unsealAttachmentBuffer(tampered, storageKey)).toThrow();
  });

  it('passes legacy non-TSENC2 buffers through untouched and decrypts legacy JSON blobs server-side', () => {
    const legacyJson = Buffer.from(JSON.stringify({ ciphertext: 'abc', iv: 'def' }), 'utf8');
    const result = unsealAttachmentBuffer(legacyJson, 'attachments/legacy.json');
    expect(result.equals(legacyJson)).toBe(true);

    const key = createHash('sha256')
      .update(process.env.SETTINGS_ENCRYPTION_KEY!, 'utf8')
      .digest();
    const iv = randomBytes(12);
    const sampleDataUrl = 'data:image/webp;base64,UklGRiIAAABXRUJQ';
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const enc = Buffer.concat([cipher.update(sampleDataUrl, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    const blob = Buffer.from(
      JSON.stringify({
        ciphertext: Buffer.concat([enc, tag]).toString('base64'),
        iv: iv.toString('base64'),
      }),
      'utf8',
    );
    const decrypted = tryDecryptLegacyJsonAttachment(blob);
    expect(decrypted?.toString('utf8')).toBe(sampleDataUrl);
  });
});
