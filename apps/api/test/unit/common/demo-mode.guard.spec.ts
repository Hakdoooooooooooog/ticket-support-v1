import { describe, it, expect, afterEach } from 'vitest';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { DemoModeGuard } from '../../../src/common/guards/demo-mode.guard.js';

describe('DemoModeGuard', () => {
  const originalDemoMode = process.env.DEMO_MODE;
  const originalNodeEnv = process.env.NODE_ENV;
  const guard = new DemoModeGuard();

  afterEach(() => {
    if (originalDemoMode === undefined) delete process.env.DEMO_MODE;
    else process.env.DEMO_MODE = originalDemoMode;

    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
  });

  it('allows access when DEMO_MODE=true in any environment', () => {
    process.env.DEMO_MODE = 'true';
    process.env.NODE_ENV = 'production';
    expect(guard.canActivate()).toBe(true);

    process.env.NODE_ENV = 'development';
    expect(guard.canActivate()).toBe(true);
  });

  it('throws 403 Forbidden in non-production when DEMO_MODE is disabled', () => {
    process.env.DEMO_MODE = 'false';
    process.env.NODE_ENV = 'development';
    expect(() => guard.canActivate()).toThrow(ForbiddenException);

    delete process.env.DEMO_MODE;
    expect(() => guard.canActivate()).toThrow(ForbiddenException);
  });

  it('throws 404 Not Found in production when DEMO_MODE is disabled to hide demo routes', () => {
    process.env.DEMO_MODE = 'false';
    process.env.NODE_ENV = 'production';
    expect(() => guard.canActivate()).toThrow(NotFoundException);

    delete process.env.DEMO_MODE;
    expect(() => guard.canActivate()).toThrow(NotFoundException);
  });
});
