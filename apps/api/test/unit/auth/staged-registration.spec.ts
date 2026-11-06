import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import { AuthService } from '../../../src/auth/auth.service.js';
import { PrismaService } from '../../../src/database/prisma.service.js';
import { MailService } from '../../../src/mail/mail.service.js';
import { SettingsService } from '../../../src/settings/settings.service.js';
import { AuditService } from '../../../src/audit/audit.service.js';
import { emailSchema } from '../../../src/common/schemas/common.schema.js';
import bcrypt from 'bcryptjs';
import { createHash } from 'node:crypto';

describe('Staged Registration (Pattern 2 Deferred Creation) & Edge Cases', () => {
  let service: AuthService;
  let prisma: {
    user: {
      findUnique: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
    };
    stagedRegistration: {
      findUnique: ReturnType<typeof vi.fn>;
      upsert: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
      deleteMany: ReturnType<typeof vi.fn>;
    };
    invite: {
      findUnique: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
    };
    verificationToken: {
      findFirst: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
      deleteMany: ReturnType<typeof vi.fn>;
    };
    refreshToken: {
      create: ReturnType<typeof vi.fn>;
    };
    $transaction: ReturnType<typeof vi.fn>;
  };
  let mailService: {
    sendVerificationCodeEmail: ReturnType<typeof vi.fn>;
  };
  let settingsService: {
    getRawSettings: ReturnType<typeof vi.fn>;
    getPublicSecurityConfig: ReturnType<typeof vi.fn>;
  };
  let auditService: {
    record: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    prisma = {
      user: {
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
      stagedRegistration: {
        findUnique: vi.fn(),
        upsert: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      invite: {
        findUnique: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      verificationToken: {
        findFirst: vi.fn(),
        create: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        deleteMany: vi.fn(),
      },
      refreshToken: {
        create: vi.fn().mockResolvedValue({ id: 'rt-1' }),
      },
      $transaction: vi.fn((cb) => cb(prisma)),
    };

    mailService = {
      sendVerificationCodeEmail: vi.fn().mockResolvedValue({ delivered: true, transport: 'console-fallback' }),
    };

    settingsService = {
      getRawSettings: vi.fn().mockResolvedValue({ turnstileEnabled: false }),
      getPublicSecurityConfig: vi.fn().mockResolvedValue({ turnstileEnabled: false, turnstileSiteKey: null }),
    };

    auditService = {
      record: vi.fn().mockResolvedValue({ id: 'audit-1' }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        { provide: MailService, useValue: mailService },
        { provide: SettingsService, useValue: settingsService },
        { provide: AuditService, useValue: auditService },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  describe('1. Deferred Account Creation vs Demo Account Bypass', () => {
    it('stages regular customer registration in StagedRegistration WITHOUT creating a User row', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.stagedRegistration.findUnique.mockResolvedValue(null);
      prisma.stagedRegistration.upsert.mockImplementation(async ({ create }) => ({
        id: 'staged-1',
        ...create,
        createdAt: new Date(),
      }));

      const res = await service.register({
        fullName: 'Regular Customer',
        email: 'customer@example.com',
        password: 'SecurePassword123!',
      } as any);

      expect(prisma.user.create).not.toHaveBeenCalled();
      expect(prisma.stagedRegistration.upsert).toHaveBeenCalledTimes(1);
      expect(mailService.sendVerificationCodeEmail).toHaveBeenCalledWith(
        'customer@example.com',
        'Regular Customer',
        expect.stringMatching(/^\d{6}$/),
      );
      expect(res.requiresVerification).toBe(true);
      expect(res.accessToken).toBe('');
      expect(res.user.email).toBe('customer@example.com');
    });

    it('exempts demo accounts (@ticketsupport.local), inserting directly into User with emailVerified: true', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue({
        id: 'demo-user-1',
        email: 'tester@ticketsupport.local',
        fullName: 'Demo Tester',
        passwordHash: 'hash',
        role: 'CUSTOMER',
        emailVerified: true,
        createdAt: new Date(),
      });

      const res = await service.register({
        fullName: 'Demo Tester',
        email: 'tester@ticketsupport.local',
        password: 'SecurePassword123!',
      } as any);

      expect(prisma.stagedRegistration.upsert).not.toHaveBeenCalled();
      expect(prisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            email: 'tester@ticketsupport.local',
            emailVerified: true,
          }),
        }),
      );
      expect(res.requiresVerification).toBe(false);
      expect(res.accessToken.split('.')).toHaveLength(3);
      expect(mailService.sendVerificationCodeEmail).not.toHaveBeenCalled();
    });
  });

  describe('2. Keyed HMAC-SHA256 OTP Hashing (Improvement 6.2)', () => {
    it('computes domain-and-purpose-bound HMAC-SHA256 hashes that differ from plain SHA-256 and across emails', () => {
      const plainSha = createHash('sha256').update('123456').digest('hex');
      const hmacUserA = service.computeOtpHash('123456', 'alice@example.com', 'EMAIL_VERIFICATION');
      const hmacUserB = service.computeOtpHash('123456', 'bob@example.com', 'EMAIL_VERIFICATION');
      const hmacResetA = service.computeOtpHash('123456', 'alice@example.com', 'PASSWORD_RESET');

      expect(hmacUserA).not.toBe(plainSha);
      expect(hmacUserA).not.toBe(hmacUserB);
      expect(hmacUserA).not.toBe(hmacResetA);
    });
  });

  describe('3. Anti-Bombing & Double-Submit Cooldown on Staged Upsert (Improvement 6.1)', () => {
    it('does NOT send duplicate email or reset attempts if re-registered within 60-second cooldown', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      // Staged 15 seconds ago (< 60s cooldown) with 3 failed attempts
      prisma.stagedRegistration.findUnique.mockResolvedValue({
        id: 'staged-cooldown',
        email: 'cooldown@example.com',
        fullName: 'Original Name',
        passwordHash: 'oldhash',
        role: 'CUSTOMER',
        inviteCode: null,
        codeHash: 'existing-code-hash',
        attempts: 3,
        lastSentAt: new Date(Date.now() - 15 * 1000),
        expiresAt: new Date(Date.now() + 14 * 60 * 1000),
        createdAt: new Date(),
      });
      prisma.stagedRegistration.update.mockImplementation(async ({ data }) => ({
        id: 'staged-cooldown',
        email: 'cooldown@example.com',
        role: 'CUSTOMER',
        ...data,
        createdAt: new Date(),
      }));

      const res = await service.register({
        fullName: 'Updated Name',
        email: 'cooldown@example.com',
        password: 'UpdatedPassword123!',
      } as any);

      expect(mailService.sendVerificationCodeEmail).not.toHaveBeenCalled();
      expect(prisma.stagedRegistration.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { email: 'cooldown@example.com' },
          data: expect.objectContaining({
            fullName: 'Updated Name',
            passwordHash: expect.any(String),
          }),
        }),
      );
      expect(res.requiresVerification).toBe(true);
      expect(res.retryAfterSeconds).toBeGreaterThanOrEqual(40);
      expect(res.retryAfterSeconds).toBeLessThanOrEqual(46);
    });
  });

  describe('4. Deferred Invite Redemption & Atomic Verification (Edge Cases 3 & 4)', () => {
    it('does NOT mark invite accepted during register staging, and atomically claims invite + creates User on verifyEmail', async () => {
      const futureDate = new Date(Date.now() + 86400000);
      prisma.invite.findUnique.mockResolvedValue({
        id: 'inv-staff-1',
        code: 'INV-STAFF-99',
        email: 'engineer@company.com',
        role: 'AGENT',
        accepted: false,
        expiresAt: futureDate,
      });
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.stagedRegistration.findUnique.mockResolvedValue(null);
      prisma.stagedRegistration.upsert.mockImplementation(async ({ create }) => ({
        id: 'staged-staff-1',
        ...create,
        createdAt: new Date(),
      }));

      // Step 1: Register with inviteCode
      const regRes = await service.register({
        fullName: 'Staff Engineer',
        email: 'engineer@company.com',
        password: 'StaffPassword123!',
        inviteCode: 'INV-STAFF-99',
      } as any);

      expect(regRes.requiresVerification).toBe(true);
      // Invite must NOT be marked accepted during staging!
      expect(prisma.invite.update).not.toHaveBeenCalled();
      expect(prisma.user.create).not.toHaveBeenCalled();

      // Capture the OTP sent via email
      const sentOtp = mailService.sendVerificationCodeEmail.mock.calls[0][2];
      const expectedCodeHash = service.computeOtpHash(
        sentOtp,
        'engineer@company.com',
        'EMAIL_VERIFICATION',
      );

      // Step 2: Verify Email with OTP
      prisma.stagedRegistration.findUnique.mockResolvedValue({
        id: 'staged-staff-1',
        email: 'engineer@company.com',
        fullName: 'Staff Engineer',
        passwordHash: '$2b$10$hashed',
        role: 'AGENT',
        inviteCode: 'INV-STAFF-99',
        codeHash: expectedCodeHash,
        attempts: 0,
        lastSentAt: new Date(),
        expiresAt: new Date(Date.now() + 14 * 60 * 1000),
      });

      prisma.user.create.mockResolvedValue({
        id: 'user-staff-created',
        email: 'engineer@company.com',
        fullName: 'Staff Engineer',
        passwordHash: '$2b$10$hashed',
        role: 'AGENT',
        emailVerified: true,
        emailVerifiedAt: new Date(),
        createdAt: new Date(),
      });

      const verifyRes = await service.verifyEmail({
        email: 'engineer@company.com',
        code: sentOtp,
      });

      expect(prisma.invite.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'inv-staff-1', accepted: false },
          data: expect.objectContaining({ accepted: true }),
        }),
      );
      expect(prisma.user.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            email: 'engineer@company.com',
            role: 'AGENT',
            emailVerified: true,
          }),
        }),
      );
      expect(prisma.stagedRegistration.deleteMany).toHaveBeenCalledWith({
        where: { id: 'staged-staff-1' },
      });
      expect(verifyRes.requiresVerification).toBe(false);
      expect(verifyRes.user.role).toBe('AGENT');
      expect(verifyRes.accessToken.split('.')).toHaveLength(3);
    });
  });

  describe('5. Smart Login Handoff for Staged Unverified Accounts (Edge Case 7)', () => {
    it('transitions user to OTP verification screen when logging in with valid staged credentials', async () => {
      const passwordHash = await bcrypt.hash('MyStagedPass123!', 10);
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.stagedRegistration.findUnique.mockResolvedValue({
        id: 'staged-login-1',
        email: 'stageduser@example.com',
        fullName: 'Staged User',
        passwordHash,
        role: 'CUSTOMER',
        codeHash: 'hash',
        attempts: 0,
        lastSentAt: new Date(Date.now() - 10 * 1000), // Sent 10s ago
        expiresAt: new Date(Date.now() + 14 * 60 * 1000),
        createdAt: new Date(),
      });

      const res = await service.login({
        email: 'stageduser@example.com',
        password: 'MyStagedPass123!',
      });

      expect(res.requiresVerification).toBe(true);
      expect(res.accessToken).toBe('');
      expect(res.user.email).toBe('stageduser@example.com');
    });

    it('throws UnauthorizedException if password does not match staged registration', async () => {
      const passwordHash = await bcrypt.hash('MyStagedPass123!', 10);
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.stagedRegistration.findUnique.mockResolvedValue({
        id: 'staged-login-1',
        email: 'stageduser@example.com',
        fullName: 'Staged User',
        passwordHash,
        role: 'CUSTOMER',
        codeHash: 'hash',
        attempts: 0,
        lastSentAt: new Date(),
        expiresAt: new Date(Date.now() + 14 * 60 * 1000),
        createdAt: new Date(),
      });

      await expect(
        service.login({
          email: 'stageduser@example.com',
          password: 'WrongPassword!',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('6. Disposable & Burner Email Domain Rejection (Improvement 6.4)', () => {
    it('rejects disposable email domains while allowing standard and @ticketsupport.local domains', () => {
      expect(emailSchema.safeParse('spammer@mailinator.com').success).toBe(false);
      expect(emailSchema.safeParse('bot@10minutemail.com').success).toBe(false);
      expect(emailSchema.safeParse('temp@yopmail.com').success).toBe(false);

      expect(emailSchema.safeParse('real.user@gmail.com').success).toBe(true);
      expect(emailSchema.safeParse('demo@ticketsupport.local').success).toBe(true);
    });
  });
});
