import { describe, it, expect, vi } from 'vitest';
import { of, throwError } from 'rxjs';
import { lastValueFrom } from 'rxjs';
import {
  PiiRedactingLoggingInterceptor,
  redactPii,
  maskEmail,
  maskName,
  maskPhone,
  maskIp,
  scrubInlinePii,
} from '../../../src/common/interceptors/pii-logging.interceptor.js';

describe('PiiRedactingLoggingInterceptor & PII/SPII Utilities', () => {
  describe('maskEmail, maskName, maskPhone & maskIp', () => {
    it('should mask email local part while preserving domain', () => {
      expect(maskEmail('jane.doe@example.com')).toBe('j***@example.com');
      expect(maskEmail('invalid-email')).toBe('[REDACTED_EMAIL]');
    });

    it('should mask each word of a full name', () => {
      expect(maskName('Jane Marie Doe')).toBe('J*** M*** D***');
      expect(maskName('')).toBe('[REDACTED_PII]');
    });

    it('should mask phone numbers keeping only last 4 digits', () => {
      expect(maskPhone('+1-555-123-4567')).toBe('***-***-4567');
      expect(maskPhone('123')).toBe('[REDACTED_PHONE]');
    });

    it('should mask IPv4 and IPv6 addresses while keeping loopback intact', () => {
      expect(maskIp('192.168.1.100')).toBe('192.168.***.***');
      expect(maskIp('2001:0db8:85a3:0000:0000:8a2e:0370:7334')).toBe('2001:0db8:****:****');
      expect(maskIp('127.0.0.1')).toBe('127.0.0.1');
      expect(maskIp('::1')).toBe('::1');
    });
  });

  describe('scrubInlinePii', () => {
    it('should scrub inline emails, phone numbers, Bearer JWTs, SSNs, and credit cards inside free text', () => {
      const text =
        'Contact user@company.org or call +1-555-234-5678. SSN: 123-45-6789. Card: 4111-2222-3333-4444. Token: Bearer eyJhbGci.eyJzdWI.sig123';
      const scrubbed = scrubInlinePii(text);

      expect(scrubbed).not.toContain('user@company.org');
      expect(scrubbed).toContain('u***@company.org');
      expect(scrubbed).not.toContain('555-234-5678');
      expect(scrubbed).toContain('[REDACTED_PHONE]');
      expect(scrubbed).not.toContain('123-45-6789');
      expect(scrubbed).toContain('[REDACTED_SSN]');
      expect(scrubbed).not.toContain('4111-2222-3333-4444');
      expect(scrubbed).toContain('[REDACTED_CARD]');
      expect(scrubbed).toContain('Bearer [REDACTED]');
    });

    it('should replace base64 data URLs in inline text with concise token', () => {
      const text = 'Here is screenshot: data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      const scrubbed = scrubInlinePii(text);
      expect(scrubbed).toContain('[DATA_URL: image]');
      expect(scrubbed).not.toContain('iVBORw0KGgoAAAANSUhEUg');
    });

    it('should NOT mistake Unix timestamps, UUIDs, or CUIDs in URLs/filenames as phone numbers or cards', () => {
      const text =
        'Attachment at attachments/1762345678901-d5396b2d-111f-47af-a949-bf650e1764fb-test-crash-screenshot.png on ticket cmvt11adl00039ouro3qqaoa3';
      const scrubbed = scrubInlinePii(text);
      expect(scrubbed).not.toContain('[REDACTED_PHONE]');
      expect(scrubbed).not.toContain('[REDACTED_CARD]');
      expect(scrubbed).toContain('1762345678901-d5396b2d-111f-47af-a949-bf650e1764fb');
      expect(scrubbed).toContain('cmvt11adl00039ouro3qqaoa3');
    });
  });

  describe('redactPii & SPII Protection', () => {
    it('should redact SPII (passwords, tokens, credit cards, SSN, bank accounts) without mutating original payload', () => {
      const original = {
        email: 'customer@ticketsupport.com',
        fullName: 'Alice Wonderland',
        password: 'SuperSecretPassword!',
        accessToken: 'eyJhbGciOiJIUzI1NiJ9.payload.sig',
        creditCard: '4532123456789012',
        cvv: '123',
        ssn: '000-12-3456',
        bankAccount: '9876543210',
        phone: '+1-555-987-6543',
        ip: '10.0.0.15',
        address: '123 Main St, Suite 400',
        nested: {
          description: 'Please email admin@corp.io about my issue',
        },
      };

      const redacted = redactPii(original) as Record<string, any>;

      expect(redacted.email).toBe('c***@ticketsupport.com');
      expect(redacted.fullName).toBe('A*** W***');
      expect(redacted.password).toBe('[REDACTED]');
      expect(redacted.accessToken).toBe('[REDACTED]');
      expect(redacted.creditCard).toBe('[REDACTED]');
      expect(redacted.cvv).toBe('[REDACTED]');
      expect(redacted.ssn).toBe('[REDACTED]');
      expect(redacted.bankAccount).toBe('[REDACTED]');
      expect(redacted.phone).toBe('***-***-6543');
      expect(redacted.ip).toBe('10.0.***.***');
      expect(redacted.address).toBe('[REDACTED_ADDRESS]');
      expect(redacted.nested.description).toBe('Please email a***@corp.io about my issue');

      // Original must remain untouched
      expect(original.email).toBe('customer@ticketsupport.com');
      expect(original.password).toBe('SuperSecretPassword!');
      expect(original.creditCard).toBe('4532123456789012');
    });

    it('summarizes excessively long encrypted image payloads and image hashes instead of dumping raw string', () => {
      const hugeCiphertext = 'a'.repeat(50000); // 50KB ciphertext
      const longImageHash = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
      const payload = {
        fileName: 'screenshot.png',
        mimeType: 'image/png',
        ciphertext: hugeCiphertext,
        iv: '123456789012',
        imageHash: longImageHash,
      };

      const redacted = redactPii(payload) as Record<string, any>;

      expect(redacted.fileName).toBe('screenshot.png');
      expect(redacted.mimeType).toBe('image/png');
      expect(redacted.ciphertext).toContain('[ENCRYPTED_PAYLOAD:');
      expect(redacted.ciphertext).toContain('50000 chars');
      expect(redacted.ciphertext).not.toContain('aaaaa');
      expect(redacted.iv).toBe('[OMITTED]');
      expect(redacted.imageHash).toBe('[HASH: e3b0c442...52b855 (64 chars)]');
    });

    it('preserves storageKey, downloadUrl, ticketId, and UUIDs in response payloads without false positive phone/card masking', () => {
      const responsePayload = {
        ticketId: 'cmvt11adl00039ouro3qqaoa3',
        storageType: 'S3',
        storageKey:
          'attachments/1762345678901-d5396b2d-111f-47af-a949-bf650e1764fb-test-crash-screenshot.png',
        downloadUrl:
          'http://localhost:9000/ticketsupport-attachments/attachments/1762345678901-d5396b2d-111f-47af-a949-bf650e1764fb-test-crash-screenshot.png',
      };

      const redacted = redactPii(responsePayload) as Record<string, any>;

      expect(redacted.ticketId).toBe('cmvt11adl00039ouro3qqaoa3');
      expect(redacted.storageType).toBe('S3');
      expect(redacted.storageKey).toBe(
        'attachments/1762345678901-d5396b2d-111f-47af-a949-bf650e1764fb-test-crash-screenshot.png',
      );
      expect(redacted.storageKey).not.toContain('[REDACTED_PHONE]');
      expect(redacted.storageKey).not.toContain('[REDACTED_CARD]');
      expect(redacted.downloadUrl).not.toContain('[REDACTED_PHONE]');
      expect(redacted.downloadUrl).not.toContain('[REDACTED_CARD]');
    });

    it('truncates excessively long text fields', () => {
      const longText = 'A'.repeat(500);
      const redacted = redactPii({ notes: longText }) as Record<string, any>;
      expect(redacted.notes).toContain('[truncated 500 chars]');
      expect(redacted.notes.length).toBeLessThan(200);
    });
  });

  describe('PiiRedactingLoggingInterceptor.intercept', () => {
    it('should log PII-redacted request/response while returning unredacted data to caller', async () => {
      const interceptor = new PiiRedactingLoggingInterceptor();
      const logSpy = vi.spyOn((interceptor as any).logger, 'log').mockImplementation(() => {});

      const mockContext: any = {
        getType: () => 'http',
        switchToHttp: () => ({
          getRequest: () => ({
            method: 'POST',
            originalUrl: '/auth/login',
            body: {
              email: 'darenz@example.com',
              password: 'MySecretPassword123!',
            },
          }),
          getResponse: () => ({
            statusCode: 200,
          }),
        }),
      };

      const responsePayload = {
        accessToken: 'jwt.token.value',
        user: {
          id: 'u1',
          email: 'darenz@example.com',
          fullName: 'Darenz Jasper',
        },
      };

      const next = {
        handle: () => of(responsePayload),
      };

      const result = await lastValueFrom(interceptor.intercept(mockContext, next));

      // Caller still receives original unredacted response
      expect(result).toEqual(responsePayload);

      // Logger received strictly redacted string
      expect(logSpy).toHaveBeenCalledTimes(1);
      const loggedMessage = logSpy.mock.calls[0][0] as string;
      expect(loggedMessage).toContain('POST /auth/login 200');
      expect(loggedMessage).toContain('d***@example.com');
      expect(loggedMessage).toContain('D*** J***');
      expect(loggedMessage).toContain('[REDACTED]');
      expect(loggedMessage).not.toContain('darenz@example.com');
      expect(loggedMessage).not.toContain('Darenz Jasper');
      expect(loggedMessage).not.toContain('MySecretPassword123!');
      expect(loggedMessage).not.toContain('jwt.token.value');
    });

    it('omits req body logging for read-only GET requests', async () => {
      const interceptor = new PiiRedactingLoggingInterceptor();
      const logSpy = vi.spyOn((interceptor as any).logger, 'log').mockImplementation(() => {});

      const mockContext: any = {
        getType: () => 'http',
        switchToHttp: () => ({
          getRequest: () => ({
            method: 'GET',
            originalUrl: '/tickets?status=OPEN',
            body: {},
          }),
          getResponse: () => ({
            statusCode: 200,
          }),
        }),
      };

      const next = {
        handle: () => of([{ id: 'ticket-1' }, { id: 'ticket-2' }]),
      };

      await lastValueFrom(interceptor.intercept(mockContext, next));

      expect(logSpy).toHaveBeenCalledTimes(1);
      const loggedMessage = logSpy.mock.calls[0][0] as string;
      expect(loggedMessage).toContain('GET /tickets?status=OPEN 200');
      expect(loggedMessage).toContain('res=[Array(2)]');
      expect(loggedMessage).not.toContain('req=');
    });

    it('logs error message in err="..." when request fails', async () => {
      const interceptor = new PiiRedactingLoggingInterceptor();
      const warnSpy = vi.spyOn((interceptor as any).logger, 'warn').mockImplementation(() => {});

      const mockContext: any = {
        getType: () => 'http',
        switchToHttp: () => ({
          getRequest: () => ({
            method: 'POST',
            originalUrl: '/tickets',
            body: { title: 'Bug' },
          }),
          getResponse: () => ({
            statusCode: 400,
          }),
        }),
      };

      const next = {
        handle: () =>
          throwError(() => ({
            status: 400,
            response: { message: ['Title must be at least 5 characters long'] },
          })),
      };

      await expect(lastValueFrom(interceptor.intercept(mockContext, next))).rejects.toBeDefined();

      expect(warnSpy).toHaveBeenCalledTimes(1);
      const warnedMessage = warnSpy.mock.calls[0][0] as string;
      expect(warnedMessage).toContain('POST /tickets 400');
      expect(warnedMessage).toContain('err="Title must be at least 5 characters long"');
    });

    it('redacts operational system integration keys and inline webhook/SendGrid tokens', () => {
      const payload = {
        smtpPass: 'my-smtp-app-password',
        sendgridApiKey: 'SG.1234567890abcdef.secretpart123456',
        turnstileSecretKey: '0x4AAAAAA_turnstile_secret',
        discordWebhookUrl: 'https://discord.com/api/webhooks/123456789012345678/super-secret-token',
        webhookUrl: 'https://discordapp.com/api/webhooks/987654321098765432/another-secret-token',
        notes:
          'Testing SG.abcdef123456.ghijkl789012 and https://discord.com/api/webhooks/111222333444555666/inline-token',
      };

      const redacted = redactPii(payload) as Record<string, any>;

      expect(redacted.smtpPass).toBe('[REDACTED]');
      expect(redacted.sendgridApiKey).toBe('[REDACTED]');
      expect(redacted.turnstileSecretKey).toBe('[REDACTED]');
      expect(redacted.discordWebhookUrl).toBe('[REDACTED]');
      expect(redacted.webhookUrl).toBe('[REDACTED]');
      expect(redacted.notes).not.toContain('SG.abcdef123456.ghijkl789012');
      expect(redacted.notes).not.toContain('inline-token');
      expect(redacted.notes).toContain('[REDACTED_TOKEN]');
      expect(redacted.notes).toContain('https://discord.com/api/webhooks/111222333444555666/[REDACTED]');
    });
  });
});
