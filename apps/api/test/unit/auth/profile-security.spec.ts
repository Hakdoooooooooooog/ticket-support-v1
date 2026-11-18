import { describe, it, expect, beforeEach, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import { AuthService } from '../../../src/auth/auth.service.js';
import {
  ForbiddenException,
  UnauthorizedException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';

describe('AuthService - Profile Security & OTP Lifecycle', () => {
  let service: AuthService;
  let mockPrisma: any;
  let mockMailQueueService: any;
  let mockAuditService: any;

  const testUser = {
    id: 'user-standard-1',
    email: 'charlie@example.com',
    fullName: 'Charlie Bucket',
    passwordHash: '',
    role: 'CUSTOMER',
    isDemo: false,
    pendingEmail: null as string | null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const demoUser = {
    id: 'demo-user-1',
    email: 'agent@ticketsupport.local',
    fullName: 'Demo Agent',
    passwordHash: '',
    role: 'AGENT',
    isDemo: true,
    pendingEmail: null as string | null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  let tokensStore: any[] = [];
  let userStore: any[] = [];

  beforeEach(async () => {
    testUser.passwordHash = await bcrypt.hash('CorrectPassword123!', 10);
    demoUser.passwordHash = await bcrypt.hash('DemoPassword123!', 10);
    testUser.pendingEmail = null;
    demoUser.pendingEmail = null;

    tokensStore = [];
    userStore = [testUser, demoUser];

    mockPrisma = {
      user: {
        findUnique: vi.fn(async (args: any) => {
          if (args.where.id) {
            return userStore.find((u) => u.id === args.where.id) || null;
          }
          if (args.where.email) {
            return userStore.find((u) => u.email === args.where.email) || null;
          }
          return null;
        }),
        findFirst: vi.fn(async (args: any) => {
          if (args.where.pendingEmail) {
            return (
              userStore.find(
                (u) =>
                  u.pendingEmail === args.where.pendingEmail &&
                  (!args.where.id?.not || u.id !== args.where.id.not),
              ) || null
            );
          }
          return null;
        }),
        update: vi.fn(async (args: any) => {
          const u = userStore.find((x) => x.id === args.where.id);
          if (u) {
            Object.assign(u, args.data);
          }
          return u;
        }),
      },
      verificationToken: {
        findFirst: vi.fn(async (args: any) => {
          return (
            tokensStore.find(
              (t) =>
                t.userId === args.where.userId &&
                t.purpose === args.where.purpose &&
                t.usedAt === null,
            ) || null
          );
        }),
        findMany: vi.fn(async (args: any) => {
          return tokensStore.filter((t) => t.userId === args.where.userId);
        }),
        create: vi.fn(async (args: any) => {
          const rec = {
            id: `token-${Date.now()}-${Math.random()}`,
            attempts: 0,
            usedAt: null,
            ...args.data,
            createdAt: new Date(),
          };
          tokensStore.push(rec);
          return rec;
        }),
        updateMany: vi.fn(async (args: any) => {
          let count = 0;
          for (const t of tokensStore) {
            if (args.where.id && t.id !== args.where.id) continue;
            if (args.where.usedAt === null && t.usedAt !== null) continue;
            if (args.data.usedAt) t.usedAt = args.data.usedAt;
            if (args.data.attempts?.increment) {
              t.attempts = (t.attempts || 0) + 1;
            }
            count++;
          }
          return { count };
        }),
        deleteMany: vi.fn(async (args: any) => {
          const prevLen = tokensStore.length;
          tokensStore = tokensStore.filter(
            (t) =>
              !(
                t.userId === args.where.userId &&
                (!args.where.purpose || t.purpose === args.where.purpose)
              ),
          );
          return { count: prevLen - tokensStore.length };
        }),
      },
      refreshToken: {
        create: vi.fn(async (args: any) => ({
          id: 'rt-1',
          ...args.data,
          createdAt: new Date(),
        })),
        deleteMany: vi.fn(async () => ({ count: 1 })),
      },
      $transaction: vi.fn(async (fn: any) => fn(mockPrisma)),
    };

    mockMailQueueService = {
      enqueueEmail: vi.fn(async () => ({ jobId: 'mock-job-1' })),
    };

    mockAuditService = {
      record: vi.fn(async () => ({ id: 'audit-1' })),
    };

    service = new AuthService(
      mockPrisma as any,
      {} as any,
      {} as any,
      mockAuditService as any,
      mockMailQueueService as any,
    );
  });

  describe('requestEmailChange', () => {
    it('blocks demo accounts from requesting email changes', async () => {
      await expect(
        service.requestEmailChange(demoUser.id, {
          newEmail: 'new-email@example.com',
          currentPassword: 'DemoPassword123!',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects an incorrect current password', async () => {
      await expect(
        service.requestEmailChange(testUser.id, {
          newEmail: 'new-email@example.com',
          currentPassword: 'WrongPassword!',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('rejects an email that already belongs to another user', async () => {
      await expect(
        service.requestEmailChange(testUser.id, {
          newEmail: demoUser.email,
          currentPassword: 'CorrectPassword123!',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('rejects an email that is already pending by another user', async () => {
      demoUser.pendingEmail = 'contested@example.com';
      await expect(
        service.requestEmailChange(testUser.id, {
          newEmail: 'contested@example.com',
          currentPassword: 'CorrectPassword123!',
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('issues OTP, sets pendingEmail, and enqueues VERIFICATION_CODE email', async () => {
      const res = await service.requestEmailChange(testUser.id, {
        newEmail: 'charlie.new@example.com',
        currentPassword: 'CorrectPassword123!',
      });

      expect(res.message).toContain('Verification code sent');
      expect(testUser.pendingEmail).toBe('charlie.new@example.com');
      expect(mockMailQueueService.enqueueEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          recipientEmail: 'charlie.new@example.com',
          templateKey: 'VERIFICATION_CODE',
        }),
      );
      expect(mockAuditService.record).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          action: 'AUTH_EMAIL_CHANGE_REQUESTED',
          actorEmail: testUser.email,
        }),
      );
    });
  });

  describe('verifyEmailChange', () => {
    it('verifies 6-digit OTP and switches user email address', async () => {
      testUser.pendingEmail = 'charlie.verified@example.com';
      const rawCode = '123456';
      const codeHash = service.computeOtpHash(
        rawCode,
        testUser.pendingEmail,
        'EMAIL_CHANGE',
      );
      tokensStore.push({
        id: 'tok-1',
        userId: testUser.id,
        email: testUser.pendingEmail,
        codeHash,
        purpose: 'EMAIL_CHANGE',
        attempts: 0,
        usedAt: null,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      });

      const res = await service.verifyEmailChange(testUser.id, { code: rawCode });

      expect(res.user.email).toBe('charlie.verified@example.com');
      expect(testUser.email).toBe('charlie.verified@example.com');
      expect(testUser.pendingEmail).toBeNull();
      expect(res.accessToken).toBeDefined();
      expect(mockAuditService.record).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          action: 'AUTH_EMAIL_CHANGED',
          actorEmail: 'charlie.verified@example.com',
        }),
      );
    });

    it('rejects invalid OTP codes and tracks attempts', async () => {
      testUser.pendingEmail = 'charlie.verified@example.com';
      const codeHash = service.computeOtpHash(
        '123456',
        testUser.pendingEmail,
        'EMAIL_CHANGE',
      );
      tokensStore.push({
        id: 'tok-1',
        userId: testUser.id,
        email: testUser.pendingEmail,
        codeHash,
        purpose: 'EMAIL_CHANGE',
        attempts: 0,
        usedAt: null,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      });

      await expect(
        service.verifyEmailChange(testUser.id, { code: '999999' }),
      ).rejects.toThrow(BadRequestException);

      expect(tokensStore[0].attempts).toBe(1);
    });

    it('locks out verification when attempts reach limit', async () => {
      testUser.pendingEmail = 'charlie.verified@example.com';
      const rawCode = '123456';
      const codeHash = service.computeOtpHash(
        rawCode,
        testUser.pendingEmail,
        'EMAIL_CHANGE',
      );
      tokensStore.push({
        id: 'tok-1',
        userId: testUser.id,
        email: testUser.pendingEmail,
        codeHash,
        purpose: 'EMAIL_CHANGE',
        attempts: 5,
        usedAt: null,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      });

      await expect(
        service.verifyEmailChange(testUser.id, { code: rawCode }),
      ).rejects.toThrow('Too many invalid verification attempts');
    });
  });

  describe('cancelEmailChange', () => {
    it('clears pendingEmail on cancellation and records audit', async () => {
      testUser.pendingEmail = 'pending@example.com';
      const res = await service.cancelEmailChange(testUser.id);

      expect(res.message).toContain('cancelled');
      expect(testUser.pendingEmail).toBeNull();
      expect(mockAuditService.record).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          action: 'AUTH_EMAIL_CHANGE_CANCELLED',
          actorEmail: testUser.email,
        }),
      );
    });
  });

  describe('password change pipeline', () => {
    it('requests password change OTP sent to user email', async () => {
      const res = await service.requestPasswordChange(testUser.id);

      expect(res.message).toContain('Verification code sent');
      expect(mockMailQueueService.enqueueEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          recipientEmail: testUser.email,
          templateKey: 'PASSWORD_RESET',
        }),
      );
    });

    it('rejects updating password to the exact same current password', async () => {
      const rawCode = '654321';
      const codeHash = service.computeOtpHash(
        rawCode,
        testUser.email,
        'PASSWORD_RESET',
      );
      tokensStore.push({
        id: 'tok-pw-1',
        userId: testUser.id,
        email: testUser.email,
        codeHash,
        purpose: 'PASSWORD_RESET',
        attempts: 0,
        usedAt: null,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      });

      await expect(
        service.verifyPasswordChange(testUser.id, {
          code: rawCode,
          newPassword: 'CorrectPassword123!',
        }),
      ).rejects.toThrow('New password must be different from your current password.');
    });

    it('verifies OTP, cancels any stale pending email, and updates password hash', async () => {
      testUser.pendingEmail = 'stale.pending@example.com';
      const rawCode = '654321';
      const codeHash = service.computeOtpHash(
        rawCode,
        testUser.email,
        'PASSWORD_RESET',
      );
      tokensStore.push({
        id: 'tok-pw-1',
        userId: testUser.id,
        email: testUser.email,
        codeHash,
        purpose: 'PASSWORD_RESET',
        attempts: 0,
        usedAt: null,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      });

      const res = await service.verifyPasswordChange(testUser.id, {
        code: rawCode,
        newPassword: 'BrandNewSecurePassword456!',
      });

      expect(res.message).toContain('Password changed successfully');
      expect(res.accessToken).toBeDefined();
      expect(testUser.pendingEmail).toBeNull(); // Pending email safely cancelled upon password change
      const match = await bcrypt.compare(
        'BrandNewSecurePassword456!',
        testUser.passwordHash,
      );
      expect(match).toBe(true);
      expect(mockAuditService.record).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          action: 'AUTH_PASSWORD_CHANGED',
          actorEmail: testUser.email,
        }),
      );
    });
  });

  describe('Personal Data Export (exportMyData)', () => {
    it('exports user profile, tickets (excluding internal notes for customers), comments, notifications, and article feedback', async () => {
      mockPrisma.ticket = {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 't-1',
            title: 'VPN issue',
            description: 'Cannot connect',
            status: 'OPEN',
            priority: 'MEDIUM',
            department: 'TECHNICAL_SUPPORT',
            csatRating: null,
            csatComment: null,
            csatRatedAt: null,
            createdAt: new Date('2026-01-01T00:00:00.000Z'),
            updatedAt: new Date('2026-01-01T00:00:00.000Z'),
            comments: [
              {
                id: 'c-1',
                content: 'Public update',
                isInternal: false,
                createdAt: new Date('2026-01-01T01:00:00.000Z'),
              },
            ],
          },
        ]),
      };
      mockPrisma.comment = { findMany: vi.fn().mockResolvedValue([]) };
      mockPrisma.notification = { findMany: vi.fn().mockResolvedValue([]) };
      mockPrisma.articleFeedback = { findMany: vi.fn().mockResolvedValue([]) };
      mockAuditService.recordEntry = vi.fn().mockResolvedValue({});

      const result = await service.exportMyData(testUser.id, '203.0.113.9');

      expect(result.user.email).toBe(testUser.email);
      expect((result.user as any).passwordHash).toBeUndefined();
      expect(result.tickets).toHaveLength(1);
      expect(mockPrisma.ticket.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { creatorId: testUser.id },
          select: expect.objectContaining({
            comments: expect.objectContaining({
              where: { isInternal: false },
            }),
          }),
        }),
      );
      expect(mockAuditService.recordEntry).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'USER_DATA_EXPORTED',
          entityId: testUser.id,
          ip: '203.0.113.9',
        }),
      );
    });
  });

  describe('Right to Erasure (anonymizeMyAccount)', () => {
    it('blocks demonstration accounts from being anonymized', async () => {
      await expect(
        service.anonymizeMyAccount(demoUser.id, {
          currentPassword: 'DemoPassword123!',
        }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects an incorrect password before anonymizing', async () => {
      await expect(
        service.anonymizeMyAccount(testUser.id, {
          currentPassword: 'WrongPassword!',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('anonymizes user PII, revokes refresh tokens, deletes verification tokens, scrubs email logs, and records audit', async () => {
      mockPrisma.refreshToken = { updateMany: vi.fn().mockResolvedValue({ count: 2 }) };
      mockPrisma.verificationToken.deleteMany = vi.fn().mockResolvedValue({ count: 1 });
      mockPrisma.emailDeliveryLog = { updateMany: vi.fn().mockResolvedValue({ count: 4 }) };

      const res = await service.anonymizeMyAccount(
        testUser.id,
        { currentPassword: 'CorrectPassword123!' },
        '198.51.100.42',
      );

      expect(res.message).toContain('anonymized');
      expect(testUser.email).toBe(`deleted-${testUser.id}@anonymized.local`);
      expect(testUser.fullName).toBe('Deleted User');
      expect(mockPrisma.refreshToken.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId: testUser.id, revokedAt: null } }),
      );
      expect(mockPrisma.verificationToken.deleteMany).toHaveBeenCalledWith({
        where: { userId: testUser.id },
      });
      expect(mockPrisma.emailDeliveryLog.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: testUser.id },
          data: expect.objectContaining({ recipientEmail: '[REDACTED]' }),
        }),
      );
      expect(mockAuditService.record).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          action: 'USER_ANONYMIZED',
          actorEmail: `deleted-${testUser.id}@anonymized.local`,
          entityId: testUser.id,
        }),
      );
    });
  });
});
