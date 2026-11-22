import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AuthController } from '../../../src/auth/auth.controller.js';
import { AuthService } from '../../../src/auth/auth.service.js';
import { Reflector } from '@nestjs/core';

describe('AuthController', () => {
  let controller: AuthController;
  let service: {
    register: ReturnType<typeof vi.fn>;
    login: ReturnType<typeof vi.fn>;
    refreshSession: ReturnType<typeof vi.fn>;
    logout: ReturnType<typeof vi.fn>;
    findAgents: ReturnType<typeof vi.fn>;
    verifyInviteCode: ReturnType<typeof vi.fn>;
    createInvite: ReturnType<typeof vi.fn>;
    listInvites: ReturnType<typeof vi.fn>;
    revokeInvite: ReturnType<typeof vi.fn>;
    adminCreateUser: ReturnType<typeof vi.fn>;
    getSecurityConfig: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    service = {
      register: vi.fn(),
      login: vi.fn(),
      refreshSession: vi.fn(),
      logout: vi.fn(),
      findAgents: vi.fn(),
      verifyInviteCode: vi.fn(),
      createInvite: vi.fn(),
      listInvites: vi.fn(),
      revokeInvite: vi.fn(),
      adminCreateUser: vi.fn(),
      getSecurityConfig: vi.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        {
          provide: AuthService,
          useValue: service,
        },
        Reflector,
      ],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  describe('register', () => {
    it('should delegate register call to authService', async () => {
      const mockResult = {
        message: 'User registered successfully',
        user: {
          id: 'user-1',
          email: 'user@example.com',
          fullName: 'New User',
          role: 'CUSTOMER' as const,
          createdAt: '2026-10-27T10:00:00.000Z',
        },
      };
      service.register.mockResolvedValue(mockResult);

      const dto = {
        fullName: 'New User',
        email: 'user@example.com',
        password: 'Password123!',
      };

      const req = { ip: '127.0.0.1' };
      const result = await controller.register(dto as any, req as any);

      expect(service.register).toHaveBeenCalledWith(dto, '127.0.0.1');
      expect(result).toEqual(mockResult);
    });
  });

  describe('login', () => {
    it('should delegate login call to authService', async () => {
      const mockAuthResult = {
        accessToken: 'test-token',
        user: {
          id: 'user-1',
          email: 'user@example.com',
          fullName: 'New User',
          role: 'CUSTOMER' as const,
          createdAt: '2026-10-27T10:00:00.000Z',
        },
        message: 'Authenticated successfully',
      };
      service.login.mockResolvedValue(mockAuthResult);

      const dto = {
        email: 'user@example.com',
        password: 'Password123!',
      };

      const req = { ip: '127.0.0.1' };
      const result = await controller.login(dto as any, req as any);

      expect(service.login).toHaveBeenCalledWith(dto, '127.0.0.1');
      expect(result).toEqual(mockAuthResult);
    });
  });

  describe('getProfile', () => {
    it('should return the authenticated user from the request', () => {
      const mockUser = {
        id: 'user-1',
        email: 'user@example.com',
        role: 'AGENT' as const,
      };

      const result = controller.getProfile({ user: mockUser });
      expect(result).toEqual(mockUser);
    });
  });

  describe('getAgents', () => {
    it('should delegate findAgents to authService', async () => {
      const mockAgents = [
        { id: 'agent-1', fullName: 'Tech Agent', email: 'agent@example.com', role: 'AGENT' },
      ];
      service.findAgents.mockResolvedValue(mockAgents);

      const result = await controller.getAgents();
      expect(service.findAgents).toHaveBeenCalled();
      expect(result).toEqual(mockAgents);
    });
  });

  describe('verifyInvite', () => {
    it('should delegate verifyInviteCode to authService', async () => {
      const mockVerification = {
        valid: true,
        email: 'invitee@example.com',
        role: 'AGENT' as const,
      };
      service.verifyInviteCode.mockResolvedValue(mockVerification);

      const result = await controller.verifyInvite('INVITE-CODE-123');
      expect(service.verifyInviteCode).toHaveBeenCalledWith('INVITE-CODE-123');
      expect(result).toEqual(mockVerification);
    });
  });

  describe('createInvite', () => {
    it('should delegate createInvite to authService with user context', async () => {
      const mockInvite = {
        id: 'inv-1',
        email: 'newagent@example.com',
        role: 'AGENT' as const,
        code: 'INVITE-CODE-ABC',
      };
      service.createInvite.mockResolvedValue(mockInvite);

      const adminUser = { id: 'admin-1', email: 'admin@example.com', role: 'ADMIN' as const };
      const dto = { email: 'newagent@example.com', role: 'AGENT' as const };

      const result = await controller.createInvite(dto, { user: adminUser });
      expect(service.createInvite).toHaveBeenCalledWith(dto, adminUser);
      expect(result).toEqual(mockInvite);
    });
  });

  describe('listInvites', () => {
    it('should delegate listInvites to authService', async () => {
      const mockInvites = [
        { id: 'inv-1', email: 'staff@example.com', role: 'AGENT', status: 'PENDING' },
      ];
      service.listInvites.mockResolvedValue(mockInvites);

      const adminUser = { id: 'admin-1', email: 'admin@example.com', role: 'ADMIN' as const };
      const result = await controller.listInvites({ user: adminUser });

      expect(service.listInvites).toHaveBeenCalledWith(adminUser);
      expect(result).toEqual(mockInvites);
    });
  });

  describe('revokeInvite', () => {
    it('should delegate revokeInvite to authService', async () => {
      service.revokeInvite.mockResolvedValue({ success: true, message: 'Revoked' });

      const adminUser = { id: 'admin-1', email: 'admin@example.com', role: 'ADMIN' as const };
      const result = await controller.revokeInvite('inv-1', { user: adminUser });

      expect(service.revokeInvite).toHaveBeenCalledWith('inv-1', adminUser);
      expect(result).toEqual({ success: true, message: 'Revoked' });
    });
  });

  describe('adminCreateUser', () => {
    it('should delegate adminCreateUser to authService', async () => {
      const mockCreated = {
        id: 'staff-1',
        email: 'staff@example.com',
        fullName: 'Staff Member',
        role: 'AGENT',
      };
      service.adminCreateUser.mockResolvedValue(mockCreated);

      const adminUser = { id: 'admin-1', email: 'admin@example.com', role: 'ADMIN' as const };
      const dto = {
        email: 'staff@example.com',
        fullName: 'Staff Member',
        password: 'Password123!',
        role: 'AGENT' as const,
      };

      const result = await controller.adminCreateUser(dto, { user: adminUser });
      expect(service.adminCreateUser).toHaveBeenCalledWith(dto, adminUser);
      expect(result).toEqual(mockCreated);
    });
  });

  describe('refresh & logout CSRF origin verification', () => {
    it('allows /auth/refresh from an allowed Origin', async () => {
      service.refreshSession.mockResolvedValue({
        accessToken: 'new-access',
        refreshToken: 'new-refresh',
        user: { id: 'u-1', email: 'u@example.com', role: 'CUSTOMER' },
      });

      const res = await controller.refresh({
        headers: { origin: 'http://localhost:3000' },
        cookies: { rt: 'old-refresh' },
      });

      expect(res.accessToken).toBe('new-access');
      expect(service.refreshSession).toHaveBeenCalledWith('old-refresh');
    });

    it('sets non-HttpOnly ts_session hint alongside HttpOnly rt cookie on refresh and clears both on failure/logout', async () => {
      const cookie = vi.fn();
      const clearCookie = vi.fn();
      service.refreshSession.mockResolvedValue({
        accessToken: 'new-access',
        refreshToken: 'new-refresh',
        user: { id: 'u-1', email: 'u@example.com', role: 'CUSTOMER' },
      });

      await controller.refresh(
        {
          headers: { origin: 'http://localhost:3000' },
          cookies: { rt: 'old-refresh' },
        },
        undefined,
        { cookie, clearCookie } as any,
      );

      expect(cookie).toHaveBeenCalledWith(
        'rt',
        'new-refresh',
        expect.objectContaining({ httpOnly: true, path: '/' }),
      );
      expect(cookie).toHaveBeenCalledWith(
        'ts_session',
        '1',
        expect.objectContaining({ httpOnly: false, path: '/' }),
      );

      service.refreshSession.mockRejectedValue(new Error('Invalid refresh token'));
      await expect(
        controller.refresh(
          {
            headers: { origin: 'http://localhost:3000' },
            cookies: { rt: 'bad-refresh' },
          },
          undefined,
          { cookie, clearCookie } as any,
        ),
      ).rejects.toThrow('Invalid refresh token');

      expect(clearCookie).toHaveBeenCalledWith(
        'rt',
        expect.objectContaining({ httpOnly: true, path: '/' }),
      );
      expect(clearCookie).toHaveBeenCalledWith(
        'ts_session',
        expect.objectContaining({ httpOnly: false, path: '/' }),
      );

      clearCookie.mockClear();
      service.logout.mockResolvedValue({ message: 'Logged out' });
      await controller.logout(
        {
          headers: { origin: 'http://localhost:3000' },
          cookies: { rt: 'new-refresh' },
        },
        undefined,
        { clearCookie } as any,
      );
      expect(clearCookie).toHaveBeenCalledWith(
        'rt',
        expect.objectContaining({ httpOnly: true, path: '/' }),
      );
      expect(clearCookie).toHaveBeenCalledWith(
        'ts_session',
        expect.objectContaining({ httpOnly: false, path: '/' }),
      );
    });

    it('rejects /auth/refresh from an untrusted Origin', async () => {
      await expect(
        controller.refresh({
          headers: { origin: 'https://evil.attacker.com' },
          cookies: { rt: 'old-refresh' },
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(service.refreshSession).not.toHaveBeenCalled();
    });

    it('rejects /auth/logout from an untrusted Referer or null Origin', async () => {
      await expect(
        controller.logout({
          headers: { referer: 'https://phishing.site/attack.html' },
          cookies: { rt: 'old-refresh' },
        }),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        controller.logout({
          headers: { origin: 'null' },
          cookies: { rt: 'old-refresh' },
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(service.logout).not.toHaveBeenCalled();
    });
  });

  describe('getSecurityConfig', () => {
    it('sets CDN edge Cache-Control on public security config and no-store when devAccounts are included', async () => {
      const setHeader = vi.fn();
      service.getSecurityConfig.mockResolvedValue({
        turnstileEnabled: false,
        turnstileSiteKey: null,
        uploadsEnabled: false,
        demoModeEnabled: true,
      });

      await controller.getSecurityConfig({ setHeader } as any);
      expect(setHeader).toHaveBeenCalledWith(
        'Cache-Control',
        'public, max-age=60, s-maxage=300, stale-while-revalidate=86400',
      );

      setHeader.mockClear();
      service.getSecurityConfig.mockResolvedValue({
        turnstileEnabled: false,
        turnstileSiteKey: null,
        uploadsEnabled: true,
        demoModeEnabled: false,
        devAccounts: [{ email: 'admin@ticketsupport.local', role: 'ADMIN' }],
      });

      await controller.getSecurityConfig({ setHeader } as any);
      expect(setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
    });
  });
});
