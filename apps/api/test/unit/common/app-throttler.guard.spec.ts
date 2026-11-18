import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import { AppThrottlerGuard } from '../../../src/common/throttler/app-throttler.guard.js';

describe('AppThrottlerGuard', () => {
  let guard: AppThrottlerGuard;
  let reflector: Reflector;
  let mockStorage: any;

  beforeEach(() => {
    reflector = new Reflector();
    mockStorage = {
      increment: vi.fn().mockResolvedValue({
        totalHits: 1,
        timeToExpire: 60,
        isBlocked: false,
        timeToBlockExpire: 0,
      }),
    };

    guard = new AppThrottlerGuard(
      {
        throttlers: [
          { name: 'default', ttl: 60000, limit: 120 },
          { name: 'auth_login', ttl: 60000, limit: 20 },
          { name: 'auth_register', ttl: 60000, limit: 15 },
        ],
      } as any,
      mockStorage,
      reflector,
    );
  });

  function createMockContext(options: {
    ip?: string;
    authHeader?: string;
    handlerName?: string;
    throttleMeta?: Record<string, any>;
  }): ExecutionContext {
    const handler = function mockHandler() {};
    Object.defineProperty(handler, 'name', { value: options.handlerName || 'findAll' });

    const req: any = {
      ip: options.ip || '127.0.0.1',
      headers: {
        authorization: options.authHeader,
      },
    };

    if (options.throttleMeta) {
      vi.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
        if (key === 'THROTTLER:THROTTLE') {
          return options.throttleMeta;
        }
        return undefined;
      });
    } else {
      vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);
    }

    return {
      switchToHttp: () => ({
        getRequest: () => req,
        getResponse: () => ({}),
      }),
      getHandler: () => handler,
      getClass: () => ({ name: 'MockController' }),
    } as any;
  }

  it('skips auth_* named throttlers on general routes that do not declare @Throttle({ auth_* })', async () => {
    const context = createMockContext({
      ip: '192.168.1.100',
      handlerName: 'findAllTickets',
    });

    const throttler = { name: 'auth_register', ttl: 60000, limit: 15 };
    const shouldSkip = (guard as any).shouldSkipThrottler(context, throttler);

    expect(shouldSkip).toBe(true);
  });

  it('does NOT skip auth_* named throttlers on routes that explicitly declare @Throttle({ auth_* })', async () => {
    const context = createMockContext({
      ip: '192.168.1.100',
      handlerName: 'register',
      throttleMeta: { auth_register: { limit: 15, ttl: 60000 } },
    });

    const throttler = { name: 'auth_register', ttl: 60000, limit: 15 };
    const shouldSkip = (guard as any).shouldSkipThrottler(context, throttler);

    expect(shouldSkip).toBe(false);
  });

  it('skips default throttler on routes that declare an auth_* action throttler to prevent cross-contamination', async () => {
    const context = createMockContext({
      ip: '192.168.1.100',
      handlerName: 'login',
      throttleMeta: { auth_login: { limit: 60, ttl: 60000 } },
    });

    const defaultThrottler = { name: 'default', ttl: 60000, limit: 120 };
    const shouldSkip = (guard as any).shouldSkipThrottler(context, defaultThrottler);

    expect(shouldSkip).toBe(true);
  });

  it('scopes auth_* tracker keys by action/handler name so login and register have isolated buckets', async () => {
    const loginContext = createMockContext({
      ip: '192.168.1.50',
      handlerName: 'login',
      throttleMeta: { auth_login: { limit: 20, ttl: 60000 } },
    });

    const trackerKey = (guard as any).resolveTrackerKey(
      loginContext,
      { name: 'auth_login' },
      loginContext.switchToHttp().getRequest(),
    );

    expect(trackerKey).toBe('ip:login:192.168.1.50');
  });

  it('resolves authenticated user from Bearer JWT and returns user tracker for default throttler', async () => {
    vi.stubEnv('JWT_SECRET', 'test_secret_for_unit_tests_1234567890');

    // Create a mock verifyJwtToken return
    vi.spyOn(guard as any, 'verifyBearerToken').mockReturnValue({
      sub: 'usr_abc_123',
      email: 'agent@test.com',
      role: 'AGENT',
    });

    const context = createMockContext({
      ip: '10.0.0.1',
      authHeader: 'Bearer valid.jwt.token',
      handlerName: 'findAll',
    });

    const trackerKey = (guard as any).resolveTrackerKey(
      context,
      { name: 'default' },
      context.switchToHttp().getRequest(),
    );

    expect(trackerKey).toBe('user:usr_abc_123');

    const effectiveLimit = (guard as any).resolveEffectiveLimit(
      context,
      { name: 'default', limit: 120 },
      context.switchToHttp().getRequest(),
    );

    expect(effectiveLimit).toBe(600); // Authenticated limit
  });

  it('falls back to client IP with default 120 limit when unauthenticated', async () => {
    vi.spyOn(guard as any, 'verifyBearerToken').mockReturnValue(null);

    const context = createMockContext({
      ip: '203.0.113.195',
      handlerName: 'findAll',
    });

    const trackerKey = (guard as any).resolveTrackerKey(
      context,
      { name: 'default' },
      context.switchToHttp().getRequest(),
    );

    expect(trackerKey).toBe('ip:203.0.113.195');

    const effectiveLimit = (guard as any).resolveEffectiveLimit(
      context,
      { name: 'default', limit: 120 },
      context.switchToHttp().getRequest(),
    );

    expect(effectiveLimit).toBe(120); // Unauthenticated default limit
  });

  it('ignores ?token= URL query parameter and treats request as unauthenticated', async () => {
    const verifySpy = vi.spyOn(guard as any, 'verifyBearerToken').mockReturnValue({
      sub: 'usr_abc_123',
      email: 'agent@test.com',
      role: 'AGENT',
    });

    const context = createMockContext({
      ip: '203.0.113.196',
      handlerName: 'findAll',
    });
    const req = context.switchToHttp().getRequest();
    req.query = { token: 'leaked.jwt.in.url' };

    const trackerKey = (guard as any).resolveTrackerKey(
      context,
      { name: 'default' },
      req,
    );

    expect(verifySpy).not.toHaveBeenCalled();
    expect(trackerKey).toBe('ip:203.0.113.196');
  });
});
