import { Injectable, ExecutionContext, Logger } from '@nestjs/common';
import { ThrottlerGuard, ThrottlerOptions, ThrottlerStorage } from '@nestjs/throttler';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { verifyJwtToken } from '../../auth/strategies/jwt.strategy.js';
import { THROTTLE_DEFAULTS, THROTTLE_HEADERS, THROTTLE_NAMES } from '../../constants/cache.constants.js';
import { isDemoModeEnabled } from '../utils/demo.util.js';

export interface ThrottlerRequestUser {
  id: string;
  email: string;
  role: 'ADMIN' | 'AGENT' | 'CUSTOMER';
}

@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  private readonly appLogger = new Logger(AppThrottlerGuard.name);

  constructor(
    options: any,
    storageService: ThrottlerStorage,
    reflector: Reflector,
  ) {
    super(options, storageService, reflector);
  }

  /**
   * Evaluates whether a specific named throttler applies to the current request.
   * Named throttlers prefixed with 'auth_' only run on routes explicitly decorated with @Throttle.
   */
  shouldSkipThrottler(context: ExecutionContext, throttler: ThrottlerOptions): boolean {
    const routeThrottles = this.reflector.getAllAndOverride<Record<string, unknown>>(
      'THROTTLER:THROTTLE',
      [context.getHandler(), context.getClass()],
    );

    if (throttler.name && throttler.name.startsWith('auth_')) {
      if (!routeThrottles || !routeThrottles[throttler.name]) {
        return true;
      }
    }

    if (throttler.name === THROTTLE_NAMES.DEFAULT && routeThrottles) {
      const hasActionThrottler = Object.keys(routeThrottles).some((key) => key.startsWith('auth_'));
      if (hasActionThrottler) {
        return true;
      }
    }

    return false;
  }

  /**
   * Resolves the verified user from the Bearer token or existing request object.
   * Caches on req._throttlerJwtUser to verify the token at most once per request.
   */
  protected resolveAuthenticatedUser(
    req: Request & { _throttlerJwtUser?: ThrottlerRequestUser | null },
  ): ThrottlerRequestUser | null {
    if (req._throttlerJwtUser !== undefined) {
      return req._throttlerJwtUser;
    }

    const user = (req as { user?: { id?: string; sub?: string; email?: string; role?: 'ADMIN' | 'AGENT' | 'CUSTOMER' } }).user;
    if (user && (user.id || user.sub)) {
      req._throttlerJwtUser = {
        id: (user.id || user.sub)!,
        email: user.email || '',
        role: user.role || 'CUSTOMER',
      };
      return req._throttlerJwtUser;
    }

    const rawHeader = req.headers?.authorization;
    let token: string | undefined;

    if (rawHeader && typeof rawHeader === 'string' && rawHeader.toLowerCase().startsWith('bearer ')) {
      token = rawHeader.slice(7).trim();
    }

    if (!token) {
      req._throttlerJwtUser = null;
      return null;
    }

    const verified = this.verifyBearerToken(token);
    if (verified && verified.sub) {
      req._throttlerJwtUser = {
        id: verified.sub,
        email: verified.email,
        role: verified.role,
      };
      return req._throttlerJwtUser;
    }

    req._throttlerJwtUser = null;
    return null;
  }

  protected verifyBearerToken(token: string) {
    return verifyJwtToken(token);
  }

  /**
   * Generates a collision-resistant tracker key.
   * In demo mode, authenticated requests include client IP so concurrent visitors
   * sharing one persona cannot exhaust each other's rate-limit buckets.
   */
  resolveTrackerKey(
    context: ExecutionContext,
    throttler: { name?: string },
    req: Request,
  ): string {
    const clientIp = req.ip || req.socket?.remoteAddress || '127.0.0.1';

    if (throttler.name && throttler.name.startsWith('auth_')) {
      const handlerName = context.getHandler()?.name || 'auth';
      return `ip:${handlerName}:${clientIp}`;
    }

    const authUser = this.resolveAuthenticatedUser(req as Request & { _throttlerJwtUser?: ThrottlerRequestUser | null });
    if (authUser && authUser.id) {
      return isDemoModeEnabled() ? `user:${authUser.id}:${clientIp}` : `user:${authUser.id}`;
    }

    return `ip:${clientIp}`;
  }

  /**
   * Computes the effective request limit, honoring route-level @Throttle limits
   * and optional environment overrides.
   */
  resolveEffectiveLimit(
    _context: ExecutionContext,
    throttler: { name?: string; limit?: number },
    req: Request,
  ): number {
    if (throttler.name === THROTTLE_NAMES.DEFAULT) {
      const authUser = this.resolveAuthenticatedUser(req as Request & { _throttlerJwtUser?: ThrottlerRequestUser | null });
      if (authUser) {
        const configuredAuthLimit = Number(process.env.THROTTLE_AUTH_USER_LIMIT);
        return !Number.isNaN(configuredAuthLimit) && configuredAuthLimit > 0
          ? configuredAuthLimit
          : THROTTLE_DEFAULTS.DEFAULT_AUTHENTICATED_LIMIT;
      }

      const configuredAnonLimit = Number(process.env.THROTTLE_DEFAULT_LIMIT);
      return !Number.isNaN(configuredAnonLimit) && configuredAnonLimit > 0
        ? configuredAnonLimit
        : (throttler.limit || THROTTLE_DEFAULTS.DEFAULT_ANONYMOUS_LIMIT);
    }

    if (throttler.name === THROTTLE_NAMES.AUTH_LOGIN) {
      const configuredLoginLimit = Number(process.env.THROTTLE_AUTH_LOGIN_LIMIT);
      return !Number.isNaN(configuredLoginLimit) && configuredLoginLimit > 0
        ? configuredLoginLimit
        : (throttler.limit || THROTTLE_DEFAULTS.AUTH_LOGIN_LIMIT);
    }

    if (throttler.name === THROTTLE_NAMES.AUTH_REGISTER) {
      const configuredRegisterLimit = Number(process.env.THROTTLE_AUTH_REGISTER_LIMIT);
      return !Number.isNaN(configuredRegisterLimit) && configuredRegisterLimit > 0
        ? configuredRegisterLimit
        : (throttler.limit || THROTTLE_DEFAULTS.AUTH_REGISTER_LIMIT);
    }

    return throttler.limit || 100;
  }

  /**
   * Core request handler executed per throttler definition.
   */
  async handleRequest(requestProps: any): Promise<boolean> {
    const { context, limit, ttl, throttler, blockDuration } = requestProps;

    if (this.shouldSkipThrottler(context, throttler)) {
      return true;
    }

    const req = context.switchToHttp().getRequest();
    const tracker = this.resolveTrackerKey(context, throttler, req);
    const effectiveLimit = this.resolveEffectiveLimit(context, { ...throttler, limit }, req);
    const throttlerName = throttler.name || THROTTLE_NAMES.DEFAULT;

    const { totalHits, timeToExpire, isBlocked, timeToBlockExpire } =
      await this.storageService.increment(
        tracker,
        ttl,
        effectiveLimit,
        blockDuration || 0,
        throttlerName,
      );

    const res = context.switchToHttp().getResponse();
    if (res && typeof res.header === 'function') {
      res.header(`${THROTTLE_HEADERS.LIMIT}-${throttlerName}`, effectiveLimit);
      res.header(
        `${THROTTLE_HEADERS.REMAINING}-${throttlerName}`,
        Math.max(0, effectiveLimit - totalHits),
      );
      res.header(
        `${THROTTLE_HEADERS.RESET}-${throttlerName}`,
        timeToBlockExpire || timeToExpire,
      );
    }

    if (isBlocked || totalHits > effectiveLimit) {
      this.appLogger.warn(
        `Rate limit exceeded for [${throttlerName}]: tracker=${tracker} hits=${totalHits} limit=${effectiveLimit}`,
      );
      await this.throwThrottlingException(context, {
        limit: effectiveLimit,
        ttl,
        key: tracker,
        tracker,
        totalHits,
        timeToExpire,
        isBlocked: true,
        timeToBlockExpire: timeToBlockExpire || timeToExpire,
      } as any);
    }

    return true;
  }
}
