import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import {
  ConflictException,
  UnauthorizedException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { AuthService } from '../../../src/auth/auth.service.js';
import { PrismaService } from '../../../src/database/prisma.service.js';
import { MailService } from '../../../src/mail/mail.service.js';
import { SettingsService } from '../../../src/settings/settings.service.js';
import { AuditService } from '../../../src/audit/audit.service.js';
import bcrypt from 'bcryptjs';
import { createHash } from 'node:crypto';

describe('AuthService', () => {
  let service: AuthService;
  let prisma: {
    user: {
      findUnique: ReturnType<typeof vi.fn>;
      findFirst: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      upsert: ReturnType<typeof vi.fn>;
    };
    invite: {
      findUnique: ReturnType<typeof vi.fn>;
      findMany: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
    verificationToken: {
      findFirst: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
      deleteMany: ReturnType<typeof vi.fn>;
    };
    refreshToken: {
      findUnique: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
    };
    systemSettings: {
      upsert: ReturnType<typeof vi.fn>;
    };
    $transaction: ReturnType<typeof vi.fn>;
  };
  let mailService: {
    sendVerificationCodeEmail: ReturnType<typeof vi.fn>;
    sendPasswordResetCodeEmail: ReturnType<typeof vi.fn>;
    sendStaffInviteEmail: ReturnType<typeof vi.fn>;
  };
  let settingsService: {
    getRawSettings: ReturnType<typeof vi.fn>;
    getPublicSecurityConfig: ReturnType<typeof vi.fn>;
  };
  let auditService: {
    record: ReturnType<typeof vi.fn>;
  };

  const mockDate = new Date('2026-10-27T09:00:00.000Z');

  beforeEach(async () => {
    prisma = {
      user: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        upsert: vi.fn(),
      },
      invite: {
        findUnique: vi.fn(),
        findMany: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      verificationToken: {
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        deleteMany: vi.fn(),
      },
      refreshToken: {
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
      },
      systemSettings: {
        upsert: vi.fn().mockResolvedValue({ turnstileEnabled: false }),
      },
      $transaction: vi.fn((callback) => callback(prisma)),
    };

    mailService = {
      sendVerificationCodeEmail: vi.fn().mockResolvedValue({ success: true }),
      sendPasswordResetCodeEmail: vi.fn().mockResolvedValue({ success: true }),
      sendStaffInviteEmail: vi.fn().mockResolvedValue({ success: true }),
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

  describe('register', () => {
    it('should register a new customer, issue verification OTP, and return requiresVerification: true', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue({
        id: 'user-new',
        email: 'newuser@example.com',
        fullName: 'New Customer',
        passwordHash: '$2b$10$hashedPassword',
        role: 'CUSTOMER',
        emailVerified: false,
        createdAt: mockDate,
      });
      prisma.verificationToken.findFirst.mockResolvedValue(null);
      prisma.verificationToken.create.mockResolvedValue({ id: 'vt-1' });

      const registerDto = {
        fullName: 'New Customer',
        email: 'NEWUSER@example.com',
        password: 'SecurePassword123!',
      };

      const result = await service.register(registerDto as any);

      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { email: 'newuser@example.com' },
      });
      expect(prisma.user.create).toHaveBeenCalledWith({
        data: {
          email: 'newuser@example.com',
          fullName: 'New Customer',
          passwordHash: expect.any(String),
          role: 'CUSTOMER',
          emailVerified: false,
        },
      });
      expect(prisma.verificationToken.create).toHaveBeenCalled();
      expect(mailService.sendVerificationCodeEmail).toHaveBeenCalledWith(
        'newuser@example.com',
        'New Customer',
        expect.stringMatching(/^\d{6}$/),
      );
      expect(result.requiresVerification).toBe(true);
      expect(result.accessToken).toBe('');
      expect(result.user.id).toBe('user-new');
      expect(result.user.email).toBe('newuser@example.com');
      expect((result.user as any).passwordHash).toBeUndefined();
    });

    it('should bypass verification for demo users (@ticketsupport.local)', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue({
        id: 'user-demo',
        email: 'demo@ticketsupport.local',
        fullName: 'Demo Agent',
        passwordHash: '$2b$10$hashedPassword',
        role: 'CUSTOMER',
        emailVerified: true,
        createdAt: mockDate,
      });

      const registerDto = {
        fullName: 'Demo Agent',
        email: 'demo@ticketsupport.local',
        password: 'SecurePassword123!',
      };

      const result = await service.register(registerDto as any);

      expect(result.requiresVerification).toBe(false);
      expect(result.accessToken.split('.')).toHaveLength(3);
      expect(mailService.sendVerificationCodeEmail).not.toHaveBeenCalled();
    });

    it('should throw ForbiddenException if public registration attempts to specify AGENT role without invite', async () => {
      const registerDto = {
        fullName: 'Sneaky Agent',
        email: 'agent@example.com',
        password: 'Password123!',
        role: 'AGENT',
      };

      await expect(service.register(registerDto as any)).rejects.toThrow(ForbiddenException);
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it('should allow staff registration when a valid inviteCode is provided and email matches', async () => {
      const futureDate = new Date(Date.now() + 1000 * 60 * 60 * 24);
      prisma.invite.findUnique.mockResolvedValue({
        id: 'inv-1',
        email: 'invited@example.com',
        code: 'inv_validcode123',
        role: 'AGENT',
        accepted: false,
        expiresAt: futureDate,
      });
      prisma.invite.update.mockResolvedValue({});
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue({
        id: 'user-agent-1',
        email: 'invited@example.com',
        fullName: 'Invited Agent',
        passwordHash: 'hash',
        role: 'AGENT',
        emailVerified: false,
        createdAt: mockDate,
      });

      const registerDto = {
        fullName: 'Invited Agent',
        email: 'invited@example.com',
        password: 'Password123!',
        inviteCode: 'inv_validcode123',
      };

      const result = await service.register(registerDto as any);
      expect(result.user.role).toBe('AGENT');
      expect(prisma.invite.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'inv-1' },
          data: expect.objectContaining({ accepted: true }),
        }),
      );
      expect(result.requiresVerification).toBe(true);
    });

    it('should reject staff registration if the provided email does not match the invitation email', async () => {
      const futureDate = new Date(Date.now() + 1000 * 60 * 60 * 24);
      prisma.invite.findUnique.mockResolvedValue({
        id: 'inv-1',
        email: 'target@example.com',
        code: 'inv_validcode123',
        role: 'AGENT',
        accepted: false,
        expiresAt: futureDate,
      });

      const registerDto = {
        fullName: 'Attacker',
        email: 'wrong@example.com',
        password: 'Password123!',
        inviteCode: 'inv_validcode123',
      };

      await expect(service.register(registerDto as any)).rejects.toThrow(BadRequestException);
      expect(prisma.user.create).not.toHaveBeenCalled();
    });

    it('should throw BadRequestException if staff invitation code has expired', async () => {
      const pastDate = new Date(Date.now() - 1000 * 60);
      prisma.invite.findUnique.mockResolvedValue({
        id: 'inv-1',
        email: 'late@example.com',
        code: 'inv_expired',
        role: 'AGENT',
        accepted: false,
        expiresAt: pastDate,
      });

      const registerDto = {
        fullName: 'Late Agent',
        email: 'late@example.com',
        password: 'Password123!',
        inviteCode: 'inv_expired',
      };

      await expect(service.register(registerDto as any)).rejects.toThrow(BadRequestException);
    });

    it('should throw ConflictException if email is already registered', async () => {
      prisma.user.findUnique.mockResolvedValue({ id: 'existing-id' });

      const registerDto = {
        fullName: 'Duplicate User',
        email: 'existing@example.com',
        password: 'Password123!',
      };

      await expect(service.register(registerDto as any)).rejects.toThrow(ConflictException);
    });
  });

  describe('login', () => {
    it('should authenticate verified user and return access token when credentials match', async () => {
      const plainPassword = 'CorrectPassword123!';
      const salt = await bcrypt.genSalt(10);
      const passwordHash = await bcrypt.hash(plainPassword, salt);

      prisma.user.findUnique.mockResolvedValue({
        id: 'user-auth-id',
        email: 'login@example.com',
        fullName: 'Valid User',
        passwordHash,
        role: 'CUSTOMER',
        emailVerified: true,
        createdAt: mockDate,
      });

      const loginDto = {
        email: 'LOGIN@example.com',
        password: plainPassword,
      };

      const result = await service.login(loginDto);

      expect(result.requiresVerification).toBe(false);
      expect(result.accessToken.split('.')).toHaveLength(3);
      const decodedPayload = JSON.parse(
        Buffer.from(result.accessToken.split('.')[1], 'base64url').toString(),
      );
      expect(decodedPayload.sub).toBe('user-auth-id');
      expect(decodedPayload.email).toBe('login@example.com');
      expect(result.user.email).toBe('login@example.com');
      expect((result.user as any).passwordHash).toBeUndefined();
    });

    it('should gate unverified user, dispatch verification OTP, and return requiresVerification: true', async () => {
      const plainPassword = 'CorrectPassword123!';
      const salt = await bcrypt.genSalt(10);
      const passwordHash = await bcrypt.hash(plainPassword, salt);

      prisma.user.findUnique.mockResolvedValue({
        id: 'user-unverified',
        email: 'unverified@example.com',
        fullName: 'Unverified User',
        passwordHash,
        role: 'CUSTOMER',
        emailVerified: false,
        createdAt: mockDate,
      });
      prisma.verificationToken.findFirst.mockResolvedValue(null);

      const loginDto = {
        email: 'unverified@example.com',
        password: plainPassword,
      };

      const result = await service.login(loginDto);

      expect(result.requiresVerification).toBe(true);
      expect(result.accessToken).toBe('');
      expect(result.message).toContain('Please verify your email address');
      expect(mailService.sendVerificationCodeEmail).toHaveBeenCalledWith(
        'unverified@example.com',
        'Unverified User',
        expect.stringMatching(/^\d{6}$/),
      );
    });

    it('should throw UnauthorizedException if email is not found', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.login({ email: 'notfound@example.com', password: 'SomePassword' }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should throw UnauthorizedException if password does not match', async () => {
      const realPasswordHash = await bcrypt.hash('RealPassword123!', 10);

      prisma.user.findUnique.mockResolvedValue({
        id: 'user-auth-id',
        email: 'test@example.com',
        fullName: 'Test User',
        passwordHash: realPasswordHash,
        role: 'CUSTOMER',
        emailVerified: true,
        createdAt: mockDate,
      });

      await expect(
        service.login({ email: 'test@example.com', password: 'WrongPassword' }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('verifyEmail', () => {
    it('should verify email with valid 6-digit OTP code, mark emailVerified: true, and return token', async () => {
      const rawCode = '123456';
      const codeHash = createHash('sha256').update(rawCode).digest('hex');

      prisma.user.findUnique.mockResolvedValue({
        id: 'user-to-verify',
        email: 'verify@example.com',
        fullName: 'Verify User',
        role: 'CUSTOMER',
        emailVerified: false,
        createdAt: mockDate,
      });

      prisma.verificationToken.findFirst.mockResolvedValue({
        id: 'vt-123',
        userId: 'user-to-verify',
        codeHash,
        attempts: 0,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      });

      prisma.user.update.mockResolvedValue({
        id: 'user-to-verify',
        email: 'verify@example.com',
        fullName: 'Verify User',
        role: 'CUSTOMER',
        emailVerified: true,
        emailVerifiedAt: new Date(),
        createdAt: mockDate,
      });

      const res = await service.verifyEmail({ email: 'verify@example.com', code: '123456' });

      expect(res.requiresVerification).toBe(false);
      expect(res.accessToken.split('.')).toHaveLength(3);
      expect(prisma.verificationToken.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'vt-123', usedAt: null },
          data: expect.objectContaining({ usedAt: expect.any(Date) }),
        }),
      );
      expect(auditService.record).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({
          action: 'AUTH_EMAIL_VERIFIED',
          actorEmail: 'verify@example.com',
        }),
      );
    });

    it('should increment attempts and reject if code does not match', async () => {
      const correctHash = createHash('sha256').update('654321').digest('hex');

      prisma.user.findUnique.mockResolvedValue({
        id: 'user-to-verify',
        email: 'verify@example.com',
        emailVerified: false,
      });

      prisma.verificationToken.findFirst.mockResolvedValue({
        id: 'vt-123',
        userId: 'user-to-verify',
        codeHash: correctHash,
        attempts: 1,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      });

      await expect(
        service.verifyEmail({ email: 'verify@example.com', code: '000000' }),
      ).rejects.toThrow(BadRequestException);

      expect(prisma.verificationToken.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'vt-123', usedAt: null, attempts: { lt: 5 } },
          data: { attempts: { increment: 1 } },
        }),
      );
    });

    it('should reject if verification code has expired', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-to-verify',
        email: 'verify@example.com',
        emailVerified: false,
      });

      prisma.verificationToken.findFirst.mockResolvedValue({
        id: 'vt-expired',
        userId: 'user-to-verify',
        codeHash: createHash('sha256').update('123456').digest('hex'),
        attempts: 0,
        expiresAt: new Date(Date.now() - 1000), // Expired 1 second ago
      });

      await expect(
        service.verifyEmail({ email: 'verify@example.com', code: '123456' }),
      ).rejects.toThrow(/expired or is invalid/i);
    });

    it('should reject if max attempts (5) have been exceeded', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-to-verify',
        email: 'verify@example.com',
        emailVerified: false,
      });

      prisma.verificationToken.findFirst.mockResolvedValue({
        id: 'vt-throttled',
        userId: 'user-to-verify',
        codeHash: createHash('sha256').update('123456').digest('hex'),
        attempts: 5, // Exhausted
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      });

      await expect(
        service.verifyEmail({ email: 'verify@example.com', code: '123456' }),
      ).rejects.toThrow(/too many invalid verification attempts/i);
    });

    it('should reject if token was consumed concurrently by another request (race condition guard)', async () => {
      const codeHash = createHash('sha256').update('123456').digest('hex');

      prisma.user.findUnique.mockResolvedValue({
        id: 'user-to-verify',
        email: 'verify@example.com',
        emailVerified: false,
      });

      prisma.verificationToken.findFirst.mockResolvedValue({
        id: 'vt-concurrent',
        userId: 'user-to-verify',
        codeHash,
        attempts: 0,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      });

      // Simulate concurrent winner: updateMany returned 0 affected rows because another request marked it usedAt
      prisma.verificationToken.updateMany.mockResolvedValueOnce({ count: 0 });

      await expect(
        service.verifyEmail({ email: 'verify@example.com', code: '123456' }),
      ).rejects.toThrow(/already used or expired/i);
    });
  });

  describe('resendVerification', () => {
    it('should enforce 60-second cooldown buffer between resend attempts', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-cooldown',
        email: 'cooldown@example.com',
        emailVerified: false,
      });

      // Token created 20 seconds ago (< 60s cooldown)
      prisma.verificationToken.findFirst.mockResolvedValue({
        id: 'vt-recent',
        userId: 'user-cooldown',
        createdAt: new Date(Date.now() - 20 * 1000),
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      });

      await expect(
        service.resendVerification({ email: 'cooldown@example.com' }),
      ).rejects.toThrow(/Please wait \d+ seconds before requesting a new code/);
    });

    it('should generate and dispatch new OTP code once cooldown has elapsed', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-cooldown',
        email: 'cooldown@example.com',
        fullName: 'Cooldown User',
        emailVerified: false,
      });

      // Token created 70 seconds ago (> 60s cooldown)
      prisma.verificationToken.findFirst.mockResolvedValue({
        id: 'vt-old',
        userId: 'user-cooldown',
        createdAt: new Date(Date.now() - 70 * 1000),
        expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      });

      const res = await service.resendVerification({ email: 'cooldown@example.com' });

      expect(res.message).toContain('A new 6-digit verification code has been sent');
      expect(mailService.sendVerificationCodeEmail).toHaveBeenCalledWith(
        'cooldown@example.com',
        'Cooldown User',
        expect.stringMatching(/^\d{6}$/),
      );
    });

    it('should return generic anti-enumeration response for unregistered user without dispatching email', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      const res = await service.resendVerification({ email: 'nonexistent@example.com' });

      expect(res.message).toContain('If that email is registered');
      expect(mailService.sendVerificationCodeEmail).not.toHaveBeenCalled();
    });

    it('should return generic anti-enumeration response for already-verified user without dispatching email', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-verified',
        email: 'verified@example.com',
        fullName: 'Verified User',
        emailVerified: true,
      });

      const res = await service.resendVerification({ email: 'verified@example.com' });

      expect(res.message).toContain('If that email is registered');
      expect(mailService.sendVerificationCodeEmail).not.toHaveBeenCalled();
    });
  });

  describe('forgotPassword & resetPassword', () => {
    it('should dispatch password reset OTP for registered non-demo account', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-reset',
        email: 'reset@example.com',
        fullName: 'Reset User',
        role: 'CUSTOMER',
      });
      prisma.verificationToken.findFirst.mockResolvedValue(null);

      const res = await service.forgotPassword({ email: 'reset@example.com' });

      expect(res.message).toContain('If an account is registered with that email');
      expect(mailService.sendPasswordResetCodeEmail).toHaveBeenCalledWith(
        'reset@example.com',
        'Reset User',
        expect.stringMatching(/^\d{6}$/),
      );
    });

    it('should reset password with valid OTP, revoke active refresh sessions, and audit log', async () => {
      const rawCode = '654321';
      const codeHash = createHash('sha256').update(rawCode).digest('hex');

      prisma.user.findUnique.mockResolvedValue({
        id: 'user-reset',
        email: 'reset@example.com',
        role: 'CUSTOMER',
      });

      prisma.verificationToken.findFirst.mockResolvedValue({
        id: 'vt-pw-1',
        userId: 'user-reset',
        codeHash,
        attempts: 0,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      });

      const res = await service.resetPassword({
        email: 'reset@example.com',
        code: '654321',
        newPassword: 'NewSecurePassword123!',
      });

      expect(res.message).toContain('Password reset successfully');
      expect(prisma.user.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'user-reset' },
          data: expect.objectContaining({
            passwordHash: expect.any(String),
            emailVerified: true,
          }),
        }),
      );
      expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-reset', revokedAt: null },
        data: expect.objectContaining({ revokedAt: expect.any(Date) }),
      });
      expect(auditService.record).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({
          action: 'AUTH_PASSWORD_RESET',
          actorEmail: 'reset@example.com',
        }),
      );
    });

    it('should reject resetPassword if code has expired', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-reset',
        email: 'reset@example.com',
        role: 'CUSTOMER',
      });

      prisma.verificationToken.findFirst.mockResolvedValue({
        id: 'vt-pw-expired',
        userId: 'user-reset',
        codeHash: createHash('sha256').update('654321').digest('hex'),
        attempts: 0,
        expiresAt: new Date(Date.now() - 5000), // Expired
      });

      await expect(
        service.resetPassword({
          email: 'reset@example.com',
          code: '654321',
          newPassword: 'NewPassword123!',
        }),
      ).rejects.toThrow(/expired or is invalid/i);
    });

    it('should reject resetPassword if attempts limit is reached', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-reset',
        email: 'reset@example.com',
        role: 'CUSTOMER',
      });

      prisma.verificationToken.findFirst.mockResolvedValue({
        id: 'vt-pw-max',
        userId: 'user-reset',
        codeHash: createHash('sha256').update('654321').digest('hex'),
        attempts: 5,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      });

      await expect(
        service.resetPassword({
          email: 'reset@example.com',
          code: '654321',
          newPassword: 'NewPassword123!',
        }),
      ).rejects.toThrow(/too many invalid reset attempts/i);
    });

    it('should reject resetPassword if token was consumed concurrently', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-reset',
        email: 'reset@example.com',
        role: 'CUSTOMER',
      });

      prisma.verificationToken.findFirst.mockResolvedValue({
        id: 'vt-pw-race',
        userId: 'user-reset',
        codeHash: createHash('sha256').update('654321').digest('hex'),
        attempts: 0,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      });

      prisma.verificationToken.updateMany.mockResolvedValueOnce({ count: 0 });

      await expect(
        service.resetPassword({
          email: 'reset@example.com',
          code: '654321',
          newPassword: 'NewPassword123!',
        }),
      ).rejects.toThrow(/already used or expired/i);
    });
  });

  describe('createInvite & adminCreateUser & resendInvite', () => {
    it('should allow ADMIN to generate staff invitations, send email, and audit log', async () => {
      prisma.user.findFirst.mockResolvedValue({ id: 'admin-1', role: 'ADMIN' });
      prisma.invite.create.mockResolvedValue({
        id: 'inv-new',
        email: 'newagent@example.com',
        role: 'AGENT',
        code: 'inv_testcode',
        accepted: false,
        acceptedAt: null,
        createdAt: mockDate,
        expiresAt: new Date(Date.now() + 100000),
        createdById: 'admin-1',
        createdBy: { id: 'admin-1', fullName: 'IT Admin', email: 'admin@example.com' },
      });

      const result = await service.createInvite(
        { email: 'newagent@example.com', role: 'AGENT' },
        { id: 'admin-1', role: 'ADMIN', email: 'admin@example.com' },
      );

      expect(result.email).toBe('newagent@example.com');
      expect(result.role).toBe('AGENT');
      expect(mailService.sendStaffInviteEmail).toHaveBeenCalledWith(
        'newagent@example.com',
        'AGENT',
        'inv_testcode',
        'IT Admin',
      );
      expect(auditService.record).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({
          action: 'USER_INVITED',
          entityType: 'INVITE',
        }),
      );
    });

    it('should allow ADMIN to resend active invitation email and log INVITE_RESENT', async () => {
      prisma.invite.findUnique.mockResolvedValue({
        id: 'inv-1',
        email: 'staff@example.com',
        role: 'AGENT',
        code: 'inv_active123',
        accepted: false,
        createdBy: { id: 'admin-1', fullName: 'IT Admin', email: 'admin@example.com' },
      });

      const res = await service.resendInvite('inv-1', {
        id: 'admin-1',
        role: 'ADMIN',
        email: 'admin@example.com',
      });

      expect(res.message).toBe('Invitation email resent to staff@example.com');
      expect(mailService.sendStaffInviteEmail).toHaveBeenCalledWith(
        'staff@example.com',
        'AGENT',
        'inv_active123',
        'IT Admin',
      );
      expect(auditService.record).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({
          action: 'INVITE_RESENT',
          entityType: 'INVITE',
        }),
      );
    });

    it('should throw ForbiddenException if AGENT attempts to create an invitation', async () => {
      await expect(
        service.createInvite(
          { email: 'colleague@example.com', role: 'AGENT' },
          { id: 'agent-1', role: 'AGENT', email: 'agent@example.com' },
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should allow ADMIN to directly provision a staff account', async () => {
      prisma.user.findUnique.mockResolvedValue(null);
      prisma.user.create.mockResolvedValue({
        id: 'agent-created',
        email: 'directagent@example.com',
        fullName: 'Direct Agent',
        passwordHash: 'hash',
        role: 'AGENT',
        emailVerified: true,
        createdAt: mockDate,
      });

      const result = await service.adminCreateUser(
        {
          fullName: 'Direct Agent',
          email: 'directagent@example.com',
          password: 'Password123!',
          role: 'AGENT',
        },
        { id: 'admin-1', role: 'ADMIN', email: 'admin@example.com' },
      );

      expect(result.email).toBe('directagent@example.com');
      expect(result.role).toBe('AGENT');
    });

    it('should throw ForbiddenException if AGENT attempts to provision a staff account', async () => {
      await expect(
        service.adminCreateUser(
          {
            fullName: 'Direct Agent',
            email: 'directagent@example.com',
            password: 'Password123!',
            role: 'AGENT',
          },
          { id: 'agent-1', role: 'AGENT', email: 'agent@example.com' },
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('Invite Verification & Revocation Lifecycles', () => {
    it('should return valid: false if invite code does not exist', async () => {
      prisma.invite.findUnique.mockResolvedValue(null);

      const res = await service.verifyInviteCode('NONEXISTENT-CODE');
      expect(res.valid).toBe(false);
      expect(res.message).toBe('Invalid invitation code');
    });

    it('should return valid: false if invite code is already claimed', async () => {
      prisma.invite.findUnique.mockResolvedValue({
        id: 'inv-1',
        code: 'CLAIMED-CODE',
        email: 'claimed@example.com',
        role: 'AGENT',
        accepted: true,
        expiresAt: new Date(Date.now() + 86400000),
      });

      const res = await service.verifyInviteCode('CLAIMED-CODE');
      expect(res.valid).toBe(false);
      expect(res.message).toBe('This invitation has already been redeemed');
    });

    it('should return valid: false if invite code has expired', async () => {
      prisma.invite.findUnique.mockResolvedValue({
        id: 'inv-1',
        code: 'EXPIRED-CODE',
        email: 'expired@example.com',
        role: 'AGENT',
        accepted: false,
        expiresAt: new Date(Date.now() - 3600000),
      });

      const res = await service.verifyInviteCode('EXPIRED-CODE');
      expect(res.valid).toBe(false);
      expect(res.message).toBe('This invitation has expired');
    });

    it('should return valid invite details when code is active and unclaimed', async () => {
      prisma.invite.findUnique.mockResolvedValue({
        id: 'inv-1',
        code: 'VALID-CODE',
        email: 'agent@example.com',
        role: 'AGENT',
        accepted: false,
        expiresAt: new Date(Date.now() + 86400000),
      });

      const res = await service.verifyInviteCode('VALID-CODE');
      expect(res.valid).toBe(true);
      expect(res.email).toBe('agent@example.com');
      expect(res.role).toBe('AGENT');
    });

    it('should throw ForbiddenException when non-admin lists invites', async () => {
      await expect(
        service.listInvites({ id: 'agent-1', role: 'AGENT' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw ForbiddenException when non-admin revokes an invite', async () => {
      await expect(
        service.revokeInvite('inv-1', { id: 'agent-1', role: 'AGENT', email: 'agent@example.com' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should allow admin to revoke an existing invite', async () => {
      prisma.invite.findUnique.mockResolvedValue({
        id: 'inv-1',
        email: 'pending@example.com',
      });
      prisma.invite.delete.mockResolvedValue({ id: 'inv-1' });

      const res = await service.revokeInvite('inv-1', { id: 'admin-1', role: 'ADMIN', email: 'admin@example.com' });
      expect(res.message).toBe('Invitation revoked successfully');
      expect(prisma.invite.delete).toHaveBeenCalledWith({ where: { id: 'inv-1' } });
    });
  });

  describe('demoLogin', () => {
    const originalDemoMode = process.env.DEMO_MODE;

    afterEach(() => {
      if (originalDemoMode === undefined) delete process.env.DEMO_MODE;
      else process.env.DEMO_MODE = originalDemoMode;
    });

    it('authenticates an authorized demo account with isDemo: true when DEMO_MODE=true', async () => {
      process.env.DEMO_MODE = 'true';
      prisma.user.findUnique.mockResolvedValue({
        id: 'demo-user-1',
        email: 'customer@ticketsupport.local',
        fullName: 'Jane Doe',
        role: 'CUSTOMER',
        isDemo: true,
        emailVerified: true,
        createdAt: mockDate,
      });
      prisma.refreshToken.create.mockResolvedValue({ id: 'rt-demo-1' });
      (auditService as any).recordEntry = vi.fn().mockResolvedValue({ id: 'audit-demo-1' });

      const res = await service.demoLogin('CUSTOMER@ticketsupport.local', '127.0.0.1');
      expect(res.accessToken).toBeTruthy();
      expect(res.user.email).toBe('customer@ticketsupport.local');
      expect(res.user.isDemo).toBe(true);
    });

    it('rejects non-demo accounts with ForbiddenException even if credentials exist', async () => {
      process.env.DEMO_MODE = 'true';
      prisma.user.findUnique.mockResolvedValue({
        id: 'real-admin-1',
        email: 'founder@company.com',
        fullName: 'Real Founder',
        role: 'ADMIN',
        isDemo: false,
        emailVerified: true,
        createdAt: mockDate,
      });

      await expect(service.demoLogin('founder@company.com')).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('rejects demoLogin when DEMO_MODE is false', async () => {
      process.env.DEMO_MODE = 'false';

      await expect(service.demoLogin('customer@ticketsupport.local')).rejects.toThrow(
        ForbiddenException,
      );
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });
  });
});
