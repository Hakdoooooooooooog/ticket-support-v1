"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  authControllerDemoLogin,
  useAuthControllerGetSecurityConfig,
} from "@api/endpoints/authentication/authentication";
import {
  DEMO_ACTION_COOLDOWN_MS,
  DEMO_COLD_START_NOTICE_MS,
  DEMO_PERSONAS,
  DEMO_POST_RESPONSE_SETTLE_MS,
  type DemoPersonaMeta,
  type SandboxChecklistItem,
} from "@constants/sandbox.constants";
import { STORAGE_KEYS } from "@constants/admin.constants";
import { DOM_EVENTS, HTTP_TIMEOUTS } from "@constants/network.constants";
import { getWsBaseUrl, INITIAL_DEMO_MODE_HINT } from "@constants/env.constants";
import {
  extractApiErrorMessage,
  getWorkspacePathForRole,
  sanitizeAuthUser,
} from "@lib/helpers";
import { useAuthStore } from "@store/auth.store";
import { useTicketsStore } from "@store/tickets.store";
import { toast } from "@store/toast.store";

export { DEMO_ACTION_COOLDOWN_MS, DEMO_PERSONAS, DEMO_POST_RESPONSE_SETTLE_MS };
export type { DemoPersonaMeta, SandboxChecklistItem };

const COLD_START_RETRY_STATUSES = new Set([502, 503, 504]);
const MAX_DEMO_LOGIN_ATTEMPTS = 3; // Covers ~75s across Netlify's ~26s proxy cutoff
const DEMO_LOGIN_RETRY_DELAY_MS = 2000;

let hasFiredDirectWarmup = false;

function isRetryableColdStartError(err: unknown): boolean {
  const e = err as {
    code?: string;
    message?: string;
    response?: { status?: number };
    status?: number;
  };
  const status = e?.response?.status ?? e?.status;
  if (typeof status === "number" && COLD_START_RETRY_STATUSES.has(status)) {
    return true;
  }
  if (
    e?.code === "ECONNABORTED" ||
    e?.code === "ETIMEDOUT" ||
    e?.code === "ERR_NETWORK"
  ) {
    return true;
  }
  return /timeout|504|502|503|network error/i.test(e?.message ?? "");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Shared TanStack Query hook for GET /auth/security-config so landing forms and
 * workspace shells deduplicate security & sandbox mode configuration fetches.
 * Gates returned data/loading state behind client mount so SSR and initial
 * hydration renders always match even if a parent/sibling finishes fetching early.
 */
export function useSecurityConfig(enabled = true) {
  const [hasMounted, setHasMounted] = useState(false);
  useEffect(() => {
    setHasMounted(true);
  }, []);

  const query = useAuthControllerGetSecurityConfig({
    query: {
      enabled: enabled && hasMounted,
      staleTime: 5 * 60 * 1000,
      retry: 1,
    },
    // Tolerate free-tier API cold starts instead of aborting at the default 15s
    request: { timeout: HTTP_TIMEOUTS.COLD_START_REQUEST_MS },
  });

  return {
    ...query,
    data: hasMounted ? query.data : undefined,
    isLoading: !hasMounted || query.isLoading,
    isError: hasMounted ? query.isError : false,
  };
}

/**
 * Pure resolver: backend `demoModeEnabled` wins once known; until then fall back to
 * the build-time hint (or `false`, failing closed when no hint is configured).
 */
export function resolveSandboxMode(params: {
  backendEnabled: boolean | undefined;
  isLoading: boolean;
  isError: boolean;
  hint: boolean | undefined;
}): { isSandboxEnabled: boolean; isLoading: boolean } {
  if (typeof params.backendEnabled === "boolean") {
    return { isSandboxEnabled: params.backendEnabled, isLoading: false };
  }
  return {
    isSandboxEnabled: params.hint ?? false,
    isLoading: !params.isError && params.isLoading,
  };
}

/**
 * Resolves whether interactive sandbox mode is active from the backend
 * security config (`DEMO_MODE`), seeded by `NEXT_PUBLIC_DEMO_MODE` until confirmed.
 */
export function useSandboxMode(): {
  isSandboxEnabled: boolean;
  isLoading: boolean;
} {
  const { data, isLoading, isError } = useSecurityConfig(true);
  return resolveSandboxMode({
    backendEnabled: (data as { demoModeEnabled?: boolean } | undefined)
      ?.demoModeEnabled,
    isLoading,
    isError,
    hint: INITIAL_DEMO_MODE_HINT,
  });
}

export function readCompletedChecklistSteps(): Set<SandboxChecklistItem["id"]> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEYS.SANDBOX_CHECKLIST);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed) : new Set();
  } catch {
    return new Set();
  }
}

export function recordSandboxChecklistStep(
  stepId: SandboxChecklistItem["id"],
): void {
  if (typeof window === "undefined") return;
  try {
    const completed = readCompletedChecklistSteps();
    if (!completed.has(stepId)) {
      completed.add(stepId);
      window.sessionStorage.setItem(
        STORAGE_KEYS.SANDBOX_CHECKLIST,
        JSON.stringify(Array.from(completed)),
      );
      window.dispatchEvent(
        new CustomEvent(DOM_EVENTS.SANDBOX_STEP_COMPLETED, {
          detail: { stepId },
        }),
      );
    }
  } catch {
    // Ignore storage errors in restricted browsing modes
  }
}

let demoActionInFlight = false;
let demoActionLockStartedAt = 0;
let demoActionCooldownUntil = 0;

export function isDemoActionCoolingDown(now = Date.now()): boolean {
  return demoActionInFlight || now < demoActionCooldownUntil;
}

export function tryAcquireDemoActionLock(now = Date.now()): boolean {
  if (isDemoActionCoolingDown(now)) {
    return false;
  }
  demoActionInFlight = true;
  demoActionLockStartedAt = now;
  return true;
}

export function releaseDemoActionLock(now = Date.now()): number {
  demoActionInFlight = false;
  const elapsed = Math.max(0, now - demoActionLockStartedAt);
  const remainingMs = Math.max(
    DEMO_POST_RESPONSE_SETTLE_MS,
    DEMO_ACTION_COOLDOWN_MS - elapsed,
  );
  demoActionCooldownUntil = now + remainingMs;
  return remainingMs;
}

export function resetDemoActionLockForTests(): void {
  demoActionInFlight = false;
  demoActionLockStartedAt = 0;
  demoActionCooldownUntil = 0;
  hasFiredDirectWarmup = false;
}

/**
 * Starts waking Render directly (bypassing Netlify's ~26s proxy timeout) while
 * subscribing to GET /auth/security-config via shared TanStack Query cache.
 */
export function useApiColdStartWarmup(enabled = true) {
  useSecurityConfig(enabled);

  useEffect(() => {
    if (!enabled || hasFiredDirectWarmup || typeof window === "undefined") {
      return;
    }
    const apiOrigin = getWsBaseUrl();
    if (!apiOrigin || !apiOrigin.startsWith("http")) return;

    hasFiredDirectWarmup = true;
    void fetch(`${apiOrigin.replace(/\/$/, "")}/health/live`, {
      mode: "no-cors",
      cache: "no-store",
    }).catch(() => {
      // Best-effort warmup only
    });
  }, [enabled]);
}

/**
 * Shared 1-click passwordless persona switcher calling POST /auth/demo-login.
 */
export function useSwitchDemoPersona() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);

  const [switchingEmail, setSwitchingEmail] = useState<string | null>(null);
  const [isCoolingDown, setIsCoolingDown] = useState(false);
  const [isWakingCloud, setIsWakingCloud] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cooldownTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!useAuthStore.getState().isSessionVerified) {
      return;
    }
    router.prefetch("/portal");
    router.prefetch("/admin");
  }, [router]);

  // Reset stale cooldown/switching state on mount (Next.js Router Cache / Activity restore) AND on cleanup
  useEffect(() => {
    if (!isDemoActionCoolingDown()) {
      setIsCoolingDown(false);
      setSwitchingEmail(null);
      setIsWakingCloud(false);
    }

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (cooldownTimerRef.current) {
        clearTimeout(cooldownTimerRef.current);
        cooldownTimerRef.current = null;
      }
      setIsCoolingDown(false);
      setSwitchingEmail(null);
      setIsWakingCloud(false);
      useAuthStore.getState().setSwitchingPersona(false);
    };
  }, []);

  // Ensure demo cards are never locked after logging out
  useEffect(() => {
    if (!user && !isDemoActionCoolingDown()) {
      setIsCoolingDown(false);
      setSwitchingEmail(null);
      setIsWakingCloud(false);
    }
  }, [user]);

  const switchPersona = useCallback(
    async (email: string, options?: { redirectTo?: string }) => {
      const { user: currentUser, isSessionVerified: currentVerified } =
        useAuthStore.getState();
      const currentPath =
        typeof window !== "undefined" ? window.location.pathname : "";

      if (
        currentVerified &&
        currentUser?.email?.toLowerCase() === email.toLowerCase() &&
        currentPath !== "/" &&
        (!options?.redirectTo || currentPath === options.redirectTo)
      ) {
        return null;
      }

      if (!tryAcquireDemoActionLock()) {
        return null;
      }

      if (cooldownTimerRef.current) {
        clearTimeout(cooldownTimerRef.current);
        cooldownTimerRef.current = null;
      }

      useAuthStore.getState().setSwitchingPersona(true);
      setIsCoolingDown(true);
      setSwitchingEmail(email);
      setIsWakingCloud(false);

      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        setIsWakingCloud(true);
      }, DEMO_COLD_START_NOTICE_MS);

      try {
        let res: any = null;
        let lastErr: unknown = null;

        for (let attempt = 1; attempt <= MAX_DEMO_LOGIN_ATTEMPTS; attempt++) {
          try {
            res = (await authControllerDemoLogin(
              { email },
              { timeout: HTTP_TIMEOUTS.COLD_START_REQUEST_MS },
            )) as any;
            lastErr = null;
            break;
          } catch (err) {
            lastErr = err;
            const shouldRetry =
              attempt < MAX_DEMO_LOGIN_ATTEMPTS &&
              isRetryableColdStartError(err);
            if (!shouldRetry) {
              throw err;
            }
            // Keep the waking banner visible across Netlify 504 retries while Render boots
            setIsWakingCloud(true);
            await sleep(DEMO_LOGIN_RETRY_DELAY_MS);
          }
        }

        if (lastErr) {
          throw lastErr;
        }

        const userPayload = res?.user;
        const accessToken = res?.accessToken;

        if (!userPayload || !accessToken) {
          throw new Error("Invalid session payload from demo login endpoint");
        }

        const sanitized = sanitizeAuthUser(userPayload);
        if (!sanitized) {
          throw new Error(
            "Invalid user profile returned from demo login endpoint",
          );
        }

        await queryClient.cancelQueries();
        queryClient.clear();
        useTicketsStore.getState().resetTicketsStore();
        useAuthStore.getState().setSession({
          accessToken,
          user: sanitized,
        });

        recordSandboxChecklistStep("switch-persona");
        toast.success(`Signed in as ${sanitized.fullName}`);

        const targetPath =
          options?.redirectTo || getWorkspacePathForRole(sanitized.role);
        const currentPathname =
          typeof window !== "undefined" ? window.location.pathname : "";

        if (currentPathname === targetPath) {
          router.replace(targetPath);
        } else {
          router.push(targetPath);
        }

        if (typeof window !== "undefined") {
          window.requestAnimationFrame(() => {
            useAuthStore.getState().setSwitchingPersona(false);
          });
        } else {
          useAuthStore.getState().setSwitchingPersona(false);
        }

        return sanitized;
      } catch (err) {
        useAuthStore.getState().setSwitchingPersona(false);
        const msg = extractApiErrorMessage(
          err,
          "Could not switch demo persona.",
        );
        toast.error(msg);
        return null;
      } finally {
        if (timerRef.current) {
          clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        const remainingMs = releaseDemoActionLock();
        setSwitchingEmail(null);
        setIsWakingCloud(false);
        cooldownTimerRef.current = setTimeout(() => {
          setIsCoolingDown(false);
          cooldownTimerRef.current = null;
        }, remainingMs);
      }
    },
    [queryClient, router],
  );

  return {
    switchPersona,
    switchingEmail,
    isSwitching: Boolean(switchingEmail) || isCoolingDown,
    isWakingCloud,
  };
}