import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const refreshMock = vi.hoisted(() => vi.fn());

vi.mock('../../lib/helpers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/helpers')>();
  return {
    ...actual,
    refreshPassportSession: (...args: unknown[]) => refreshMock(...args),
  };
});

import * as helpers from '@lib/helpers';
import { useAuthStore } from '../auth.store';

describe('useAuthStore D-03 session-hint guard', () => {
  beforeEach(() => {
    refreshMock.mockReset();
    (globalThis as any).document = { cookie: '' };
    (globalThis as any).window = {
      location: { protocol: 'http:' },
      sessionStorage: {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
      },
      localStorage: {
        removeItem: () => {},
      },
    };
    useAuthStore.setState({
      user: null,
      accessToken: null,
      isSessionVerified: false,
      isVerifyingSession: false,
      isSigningOut: false,
      hasSignedOut: false,
      sessionCheckError: null,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete (globalThis as any).document;
    delete (globalThis as any).window;
  });

  it('skips /auth/refresh on anonymous cold loads when no session hint cookie or user exists', async () => {
    refreshMock.mockResolvedValue(null);

    const result = await useAuthStore.getState().ensureSessionVerified();

    expect(helpers.hasSessionHintCookie()).toBe(false);
    expect(result).toBeNull();
    expect(refreshMock).not.toHaveBeenCalled();
    expect(useAuthStore.getState().isSessionVerified).toBe(false);
    expect(useAuthStore.getState().isVerifyingSession).toBe(false);
  });

  it('calls /auth/refresh when ts_session=1 session hint cookie is present', async () => {
    (globalThis as any).document.cookie = 'ts_session=1';
    expect(helpers.hasSessionHintCookie()).toBe(true);

    refreshMock.mockResolvedValue({
      accessToken: 'fresh-jwt',
      user: {
        id: 'user-1',
        email: 'jane@ticketsupport.local',
        fullName: 'Jane Doe',
        role: 'CUSTOMER',
      },
    });

    const result = await useAuthStore.getState().ensureSessionVerified();

    expect(useAuthStore.getState().sessionCheckError).toBeNull();
    expect(result?.id).toBe('user-1');
    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect(useAuthStore.getState().isSessionVerified).toBe(true);
    expect(useAuthStore.getState().accessToken).toBe('fresh-jwt');
  });

  it('clears ts_session hint cookie when refresh returns null (401) so subsequent cold loads stay silent', async () => {
    (globalThis as any).document.cookie = 'ts_session=1';
    refreshMock.mockResolvedValue(null);

    const first = await useAuthStore.getState().ensureSessionVerified();
    expect(first).toBeNull();
    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect((globalThis as any).document.cookie).toContain('Max-Age=0');

    // Simulate browser expiring the cookie
    (globalThis as any).document.cookie = '';
    refreshMock.mockClear();

    const second = await useAuthStore.getState().ensureSessionVerified();
    expect(second).toBeNull();
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it('never writes accessToken or PII to sessionStorage or localStorage on setSession', () => {
    const sessionWritten: Record<string, string> = {};
    const localWritten: Record<string, string> = {};
    (globalThis as any).window.sessionStorage = {
      getItem: (k: string) => sessionWritten[k] ?? null,
      setItem: (k: string, v: string) => {
        sessionWritten[k] = v;
      },
      removeItem: (k: string) => {
        delete sessionWritten[k];
      },
    };
    (globalThis as any).window.localStorage = {
      getItem: (k: string) => localWritten[k] ?? null,
      setItem: (k: string, v: string) => {
        localWritten[k] = v;
      },
      removeItem: (k: string) => {
        delete localWritten[k];
      },
    };

    useAuthStore.getState().setSession({
      accessToken: 'secret-jwt-token-should-not-persist',
      user: {
        id: 'u-99',
        email: 'jane@ticketsupport.local',
        fullName: 'Jane Doe',
        role: 'CUSTOMER',
      },
    });

    const serializedSession = JSON.stringify(sessionWritten);
    const serializedLocal = JSON.stringify(localWritten);
    expect(serializedSession).not.toContain('secret-jwt-token-should-not-persist');
    expect(serializedSession).not.toContain('jane@ticketsupport.local');
    expect(serializedSession).not.toContain('Jane Doe');
    expect(serializedLocal).not.toContain('secret-jwt-token-should-not-persist');
  });
});
