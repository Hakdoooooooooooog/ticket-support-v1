import { Injectable, ExecutionContext, Logger } from '@nestjs/common';
import { ThrottlerGuard, ThrottlerOptions, ThrottlerStorage } from '@nestjs/throttler';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { verifyJwtToken } from '../../auth/strategies/jwt.strategy.js';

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

    // 1. If this is an auth_* throttler, only run if the route explicitly declared it
    if (throttler.name && throttler.name.startsWith('auth_')) {
      if (!routeThrottles || !routeThrottles[throttler.name]) {
        return true;
      }
    }

    // 2. If this is the 'default' throttler, skip it on routes that declare specialized auth_* throttlers
    // so general site IP traffic does not exhaust login/register quotas and vice-versa.
    if (throttler.name === 'default' && routeThrottles) {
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
  protected resolveAuthenticatedUser(req: Request & { _throttlerJwtUser?: ThrottlerRequestUser | null }): ThrottlerRequestUser | null {
    if (req._throttlerJwtUser !== undefined) {
      return req._throttlerJwtUser;
    }

    // 1. Check if passport / guard already populated req.user
    const user = (req as any).user;
    if (user && (user.id || user.sub)) {
      req._throttlerJwtUser = {
        id: user.id || user.sub,
        email: user.email || '',
        role: user.role || 'CUSTOMER',
      };
      return req._throttlerJwtUser;
    }

    // 2. Decode & verify Authorization: Bearer <token> or query ?token=
    const rawHeader = req.headers?.authorization;
    let token: string | undefined;

    if (rawHeader && typeof rawHeader === 'string' && rawHeader.toLowerCase().startsWith('bearer ')) {
      token = rawHeader.slice(7).trim();
    } else if (req.query?.token && typeof req.query.token === 'string') {
      token = req.query.token.trim();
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
   * For auth_* throttlers: ip:<handlerName>:<clientIp>
   * For default throttler:
   *   - Authenticated: user:<userId>
   *   - Unauthenticated: ip:<clientIp>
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

    const authUser = this.resolveAuthenticatedUser(req as any);
    if (authUser && authUser.id) {
      return `user:${authUser.id}`;
    }

    return `ip:${clientIp}`;
  }

  /**
   * Computes the effective request limit.
   * Authenticated users receive a generous limit (default 600 req/60s).
   * Unauthenticated traffic is bounded by the default 120 req/60s limit.
   */
  resolveEffectiveLimit(
    context: ExecutionContext,
    throttler: { name?: string; limit?: number },
    req: Request,
  ): number {
    if (throttler.name === 'default') {
      const authUser = this.resolveAuthenticatedUser(req as any);
      if (authUser) {
        const configuredAuthLimit = Number(process.env.THROTTLE_AUTH_USER_LIMIT);
        return !isNaN(configuredAuthLimit) && configuredAuthLimit > 0
          ? configuredAuthLimit
          : 600;
      }

      const configuredAnonLimit = Number(process.env.THROTTLE_DEFAULT_LIMIT);
      return !isNaN(configuredAnonLimit) && configuredAnonLimit > 0
        ? configuredAnonLimit
        : (throttler.limit || 120);
    }

    if (throttler.name === 'auth_login') {
      const configuredLoginLimit = Number(process.env.THROTTLE_AUTH_LOGIN_LIMIT);
      return !isNaN(configuredLoginLimit) && configuredLoginLimit > 0
        ? configuredLoginLimit
        : Math.max(throttler.limit || 60, 60);
    }

    if (throttler.name === 'auth_register') {
      const configuredRegisterLimit = Number(process.env.THROTTLE_AUTH_REGISTER_LIMIT);
      return !isNaN(configuredRegisterLimit) && configuredRegisterLimit > 0
        ? configuredRegisterLimit
        : Math.max(throttler.limit || 30, 30);
    }

    return throttler.limit || 100;
  }

  /**
   * Core request handler executed per throttler definition.
   */
  async handleRequest(requestProps: any): Promise<boolean> {
    const { context, limit, ttl, throttler, blockDuration } = requestProps;

    // Skip auth_* throttlers on non-auth routes
    if (this.shouldSkipThrottler(context, throttler)) {
      return true;
    }

    const req = context.switchToHttp().getRequest();
    const tracker = this.resolveTrackerKey(context, throttler, req);
    const effectiveLimit = this.resolveEffectiveLimit(context, { ...throttler, limit }, req);

    const { totalHits, timeToExpire, isBlocked, timeToBlockExpire } =
      await this.storageService.increment(
        tracker,
        ttl,
        effectiveLimit,
        blockDuration || 0,
        throttler.name || 'default',
      );

    const res = context.switchToHttp().getResponse();
    if (res && typeof res.header === 'function') {
      res.header(`X-RateLimit-Limit-${throttler.name || 'default'}`, effectiveLimit);
      res.header(
        `X-RateLimit-Remaining-${throttler.name || 'default'}`,
        Math.max(0, effectiveLimit - totalHits),
      );
      res.header(
        `X-RateLimit-Reset-${throttler.name || 'default'}`,
        timeToBlockExpire || timeToExpire,
      );
    }

    if (isBlocked || totalHits > effectiveLimit) {
      this.appLogger.warn(
        `Rate limit exceeded for [${throttler.name || 'default'}]: tracker=${tracker} hits=${totalHits} limit=${effectiveLimit}`,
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
