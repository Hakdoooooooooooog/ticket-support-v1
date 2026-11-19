import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { AuthService } from '../../../src/auth/auth.service.js';

describe('AuthService - Turnstile Hardening & Edge Cases', () => {
  let authService: AuthService;
  let settingsService: any;
  let prisma: any;
  let mailService: any;
  let auditService: any;

  beforeEach(() => {
    settingsService = {
      getRawSettings: vi.fn().mockResolvedValue({
        turnstileEnabled: true,
        turnstileSecretKey: '1x0000000000000000000000000000000AA',
        turnstileSiteKey: '1x00000000000000000000AA',
      }),
      getPublicSecurityConfig: vi.fn().mockResolvedValue({
        turnstileEnabled: true,
        turnstileSiteKey: '1x00000000000000000000AA',
      }),
    };

    prisma = {
      user: { findUnique: vi.fn() },
      verificationToken: { findFirst: vi.fn(), updateMany: vi.fn(), create: vi.fn() },
      $transaction: vi.fn((fn: any) => fn(prisma)),
    };

    mailService = { sendMail: vi.fn(), sendOtpEmail: vi.fn() };
    auditService = { record: vi.fn() };

    authService = new AuthService(
      prisma,
      mailService,
      settingsService,
      auditService,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('bypasses turnstile validation for demo accounts without calling fetch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    await authService.verifyTurnstileToken(undefined, 'admin@ticketsupport.local', '127.0.0.1', 'login');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('rejects missing or empty turnstile token when turnstile is enabled', async () => {
    await expect(
      authService.verifyTurnstileToken('', 'customer@external.com', '192.168.1.1', 'login'),
    ).rejects.toThrow(BadRequestException);
  });

  it('validates successful token with remoteip and idempotency key', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      json: async () => ({
        success: true,
        action: 'login',
        challenge_ts: new Date().toISOString(),
      }),
    } as any);

    await authService.verifyTurnstileToken('valid-token-123', 'customer@external.com', '203.0.113.195', 'login');

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const callBody = fetchSpy.mock.calls[0][1]?.body as URLSearchParams;
    expect(callBody.get('remoteip')).toBe('203.0.113.195');
    expect(callBody.get('idempotency_key')).toBeTruthy();
    expect(callBody.get('response')).toBe('valid-token-123');
  });

  it('prevents replay attacks by rejecting identical token submitted a second time', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      json: async () => ({
        success: true,
        action: 'login',
        challenge_ts: new Date().toISOString(),
      }),
    } as any);

    // First use passes
    await authService.verifyTurnstileToken('replay-token-unique', 'user1@external.com', '1.2.3.4', 'login');

    // Second use of the exact same token should immediately reject with replay error
    await expect(
      authService.verifyTurnstileToken('replay-token-unique', 'user2@external.com', '1.2.3.4', 'login'),
    ).rejects.toThrow(/already been spent/i);
  });

  it('allows repeated verification of the Cloudflare dummy testing token (XXXX.DUMMY.TOKEN.XXXX)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
      }),
    } as any);

    await expect(
      authService.verifyTurnstileToken('XXXX.DUMMY.TOKEN.XXXX', 'admin@ticketsupport.local', '127.0.0.1', 'login'),
    ).resolves.not.toThrow();

    await expect(
      authService.verifyTurnstileToken('XXXX.DUMMY.TOKEN.XXXX', 'agent@ticketsupport.local', '127.0.0.1', 'login'),
    ).resolves.not.toThrow();
  });

  it('rejects when token was generated for a different action context', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      json: async () => ({
        success: true,
        action: 'forgot-password', // Mismatch: token was solved on forgot-password form
        challenge_ts: new Date().toISOString(),
      }),
    } as any);

    await expect(
      authService.verifyTurnstileToken('hijacked-token-456', 'customer@external.com', '1.2.3.4', 'register'),
    ).rejects.toThrow(/context mismatch/i);
  });

  it('rejects stale tokens whose challenge timestamp is older than 5 minutes', async () => {
    const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      json: async () => ({
        success: true,
        action: 'login',
        challenge_ts: tenMinutesAgo,
      }),
    } as any);

    await expect(
      authService.verifyTurnstileToken('stale-token-789', 'customer@external.com', '1.2.3.4', 'login'),
    ).rejects.toThrow(/expired/i);
  });

  it('handles network timeouts or upstream fetch errors cleanly', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Network connection aborted'));

    await expect(
      authService.verifyTurnstileToken('timeout-token', 'customer@external.com', '1.2.3.4', 'login'),
    ).rejects.toThrow(BadRequestException);
  });
});
