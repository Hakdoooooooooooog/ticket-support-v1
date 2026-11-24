'use client';

import * as Sentry from '@sentry/nextjs';
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import {
  AuthUser,
  AuthSession,
  clearStoredSession,
  hasSessionHintCookie,
  setClientSessionHint,
  clearClientSessionHint,
  verifyPassportSession,
  refreshPassportSession,
  logoutPassportSession,
  sanitizeAuthUser,
  extractApiErrorMessage,
} from '@lib/helpers';
import { resetAllClientState } from '@lib/session-cleanup';
import {
  registerAuthTokenGetter,
  registerAuthSessionHandler,
} from '@lib/api-client';

export interface AuthState {
  user: AuthUser | null;
  accessToken: string | null;
  isSessionVerified: boolean;
  isVerifyingSession: boolean;
  isSwitchingPersona: boolean;
  isSigningOut: boolean;
  hasSignedOut: boolean;
  sessionCheckError: string | null;

  setSession: (session: AuthSession) => void;
  clearSession: () => Promise<void>;
  setSwitchingPersona: (switching: boolean) => void;
  ensureSessionVerified: () => Promise<AuthUser | null>;
}

let inFlightVerification: Promise<AuthUser | null> | null = null;
let inFlightLogout: Promise<void> | null = null;

function syncSentryAuthContext(user: AuthUser | null): void {
  if (user) {
    Sentry.setUser({ id: user.id });
    Sentry.setTag('user.role', user.role);
  } else {
    Sentry.setUser(null);
    Sentry.setTag('user.role', undefined);
  }
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      user: null,
      accessToken: null,
      isSessionVerified: false,
      isVerifyingSession: false,
      isSwitchingPersona: false,
      isSigningOut: false,
      hasSignedOut: false,
      sessionCheckError: null,

      setSwitchingPersona: (switching: boolean) => {
        set({ isSwitchingPersona: switching });
      },

      setSession: (session: AuthSession) => {
        const sanitizedUser = sanitizeAuthUser(session.user);
        if (!sanitizedUser) return;

        // If switching between different accounts on the same browser, purge lingering state
        const currentUserId = get().user?.id;
        if (currentUserId && currentUserId !== sanitizedUser.id) {
          resetAllClientState();
        }

        setClientSessionHint();
        syncSentryAuthContext(sanitizedUser);
        set({
          user: sanitizedUser,
          accessToken: session.accessToken,
          isSessionVerified: true,
          isVerifyingSession: false,
          isSigningOut: false,
          hasSignedOut: false,
          sessionCheckError: null,
        });
      },

      clearSession: async () => {
        inFlightVerification = null;
        clearClientSessionHint();
        syncSentryAuthContext(null);
        set({
          user: null,
          accessToken: null,
          isSessionVerified: false,
          isVerifyingSession: false,
          isSwitchingPersona: false,
          isSigningOut: true,
          hasSignedOut: true,
          sessionCheckError: null,
        });

        if (inFlightLogout) {
          return inFlightLogout;
        }

        inFlightLogout = (async () => {
          try {
            const socketModule = await import('@lib/socket');
            socketModule.disconnectRealtimeSocket();
          } catch {
            // Ignore socket module load errors during sign-out
          }
          resetAllClientState();

          try {
            await logoutPassportSession();
          } finally {
            set({ isSigningOut: false });
            inFlightLogout = null;
          }
        })();

        return inFlightLogout;
      },

      ensureSessionVerified: async () => {
        if (inFlightLogout) {
          await inFlightLogout;
          return null;
        }

        const state = get();
        if (state.isSigningOut || state.hasSignedOut) {
          if (state.isVerifyingSession) {
            set({ isVerifyingSession: false });
          }
          return null;
        }

        // Already verified in this session with an in-memory access token -> 0ms return
        if (state.isSessionVerified && state.user && state.accessToken) {
          return state.user;
        }

        const token = state.accessToken;

        if (inFlightVerification) {
          return inFlightVerification;
        }

        set({ isVerifyingSession: true, sessionCheckError: null });

        const verificationPromise = (async () => {
          try {
            if (inFlightLogout || get().isSigningOut) {
              return null;
            }

            // 1. If an in-memory access token exists, verify it with /auth/me
            if (token) {
              const verifiedUser = await verifyPassportSession(token);
              if (inFlightLogout || get().isSigningOut) {
                return null;
              }
              if (verifiedUser) {
                const sanitized = sanitizeAuthUser(verifiedUser)!;
                syncSentryAuthContext(sanitized);
                set({
                  user: sanitized,
                  accessToken: token,
                  isSessionVerified: true,
                  isVerifyingSession: false,
                  sessionCheckError: null,
                });
                return sanitized;
              }
            }

            if (inFlightLogout || get().isSigningOut) {
              return null;
            }

            // 2. Skip /auth/refresh on anonymous cold loads when neither session hint cookie nor cached user exists
            if (!hasSessionHintCookie() && !get().user) {
              clearStoredSession();
              syncSentryAuthContext(null);
              set({
                user: null,
                accessToken: null,
                isSessionVerified: false,
                isVerifyingSession: false,
                sessionCheckError: null,
              });
              return null;
            }

            // 3. Access token is absent or expired: attempt silent refresh via httpOnly rt cookie
            const refreshed = await refreshPassportSession();
            if (inFlightLogout || get().isSigningOut) {
              return null;
            }
            if (refreshed) {
              setClientSessionHint();
              const sanitized = sanitizeAuthUser(refreshed.user)!;
              syncSentryAuthContext(sanitized);
              set({
                user: sanitized,
                accessToken: refreshed.accessToken,
                isSessionVerified: true,
                isVerifyingSession: false,
                sessionCheckError: null,
              });
              return sanitized;
            }

            // 4. Unauthenticated or session completely expired (401/403)
            clearClientSessionHint();
            clearStoredSession();
            syncSentryAuthContext(null);
            set({
              user: null,
              accessToken: null,
              isSessionVerified: false,
              isVerifyingSession: false,
              sessionCheckError: null,
            });
            return null;
          } catch (err) {
            set({
              isSessionVerified: false,
              isVerifyingSession: false,
              sessionCheckError: extractApiErrorMessage(
                err,
                'Unable to reach workspace server. Please retry.',
              ),
            });
            return null;
          }
        })();

        inFlightVerification = verificationPromise;
        try {
          return await verificationPromise;
        } finally {
          if (inFlightVerification === verificationPromise) {
            inFlightVerification = null;
          }
        }
      },
    }),
    {
      name: 'ts_auth',
      storage: createJSONStorage(() => {
        if (typeof window !== 'undefined') {
          return window.sessionStorage;
        }
        return {
          getItem: () => null,
          setItem: () => {},
          removeItem: () => {},
        };
      }),
      partialize: (state) => ({
        // PRIVACY & SECURITY: PII (email, fullName), credentials (accessToken),
        // and session verification flags are omitted from browser storage and
        // maintained strictly in runtime memory so reloads verify via httpOnly rt cookie.
        user: state.user
          ? {
              id: state.user.id,
              role: state.user.role,
            }
          : null,
      }),
    },
  ),
);

// Register in-memory token getter with the API client
registerAuthTokenGetter(() => {
  return useAuthStore.getState().accessToken || null;
});

// Register session refresh handler to update store automatically when axios interceptor rotates tokens
registerAuthSessionHandler(
  (session) => {
    if (useAuthStore.getState().isSigningOut || inFlightLogout) {
      return;
    }
    if (session.user) {
      useAuthStore.getState().setSession({
        accessToken: session.accessToken,
        user: session.user,
      });
    } else {
      useAuthStore.setState({ accessToken: session.accessToken });
    }
  },
  () => {
    void useAuthStore.getState().clearSession();
  },
);
