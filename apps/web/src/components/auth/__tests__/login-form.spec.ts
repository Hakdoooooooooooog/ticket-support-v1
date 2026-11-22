import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { resolveSandboxMode } from '@lib/demo-showcase';
import { isLoginFormDisabled } from '../login-form';

describe('LoginForm D-15 cold-start input lock', () => {
  it('locks #login-email and #login-password while /security-config is loading (with or without build hint)', () => {
    const withHint = resolveSandboxMode({
      backendEnabled: undefined,
      isLoading: true,
      isError: false,
      hint: true,
    });
    expect(withHint).toEqual({ isSandboxEnabled: true, isLoading: true });
    expect(
      isLoginFormDisabled({
        isDemoMode: withHint.isSandboxEnabled,
        isConfigLoading: withHint.isLoading,
        isSubmitting: false,
      }),
    ).toBe(true);

    const withoutHint = resolveSandboxMode({
      backendEnabled: undefined,
      isLoading: true,
      isError: false,
      hint: undefined,
    });
    expect(withoutHint).toEqual({ isSandboxEnabled: false, isLoading: true });
    expect(
      isLoginFormDisabled({
        isDemoMode: withoutHint.isSandboxEnabled,
        isConfigLoading: withoutHint.isLoading,
        isSubmitting: false,
      }),
    ).toBe(true);
  });

  it('keeps #login-email and #login-password locked when /security-config returns 504 with NEXT_PUBLIC_DEMO_MODE=true', () => {
    const resolved504 = resolveSandboxMode({
      backendEnabled: undefined,
      isLoading: false,
      isError: true,
      hint: true,
    });

    expect(resolved504.isSandboxEnabled).toBe(true);
    expect(
      isLoginFormDisabled({
        isDemoMode: resolved504.isSandboxEnabled,
        isConfigLoading: resolved504.isLoading,
        isSubmitting: false,
      }),
    ).toBe(true);
  });

  it('unlocks #login-email and #login-password once /security-config resolves demoModeEnabled: false', () => {
    const resolvedFalse = resolveSandboxMode({
      backendEnabled: false,
      isLoading: false,
      isError: false,
      hint: true,
    });

    expect(resolvedFalse).toEqual({ isSandboxEnabled: false, isLoading: false });
    expect(
      isLoginFormDisabled({
        isDemoMode: resolvedFalse.isSandboxEnabled,
        isConfigLoading: resolvedFalse.isLoading,
        isSubmitting: false,
      }),
    ).toBe(false);
  });

  it('binds disabled={isFormLocked} directly on #login-email and #login-password and wires useSandboxMode()', () => {
    const loginSrc = fs.readFileSync(
      path.resolve(__dirname, '../login-form.tsx'),
      'utf8',
    );
    expect(loginSrc).toMatch(/id="login-email"[\s\S]*?disabled=\{isFormLocked\}/);
    expect(loginSrc).toMatch(/id="login-password"[\s\S]*?disabled=\{isFormLocked\}/);

    const pageSrc = fs.readFileSync(
      path.resolve(__dirname, '../../../app/page.tsx'),
      'utf8',
    );
    expect(pageSrc).toContain('useSandboxMode()');
    expect(pageSrc).toContain('isDemoMode={showDemoUi}');
    expect(pageSrc).toContain('isConfigLoading={isSandboxLoading}');
  });
});
