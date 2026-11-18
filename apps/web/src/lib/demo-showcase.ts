"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { authControllerDemoLogin } from "@api/endpoints/authentication/authentication";
import { customInstance } from "@lib/custom-instance";
import {
  extractApiErrorMessage,
  getWorkspacePathForRole,
  sanitizeAuthUser,
} from "@lib/helpers";
import { useAuthStore } from "@store/auth.store";
import { useTicketsStore } from "@store/tickets.store";
import { toast } from "@store/toast.store";

export interface DemoPersonaMeta {
  email: string;
  name: string;
  shortLabel: string;
  roleLabel: string;
  role: "CUSTOMER" | "AGENT" | "ADMIN";
  category: "portal" | "operations";
  tagline: string;
  accentClass: string;
}

export const DEMO_PERSONAS: DemoPersonaMeta[] = [
  {
    email: "customer@ticketsupport.local",
    name: "Jane Doe",
    shortLabel: "Jane (Customer)",
    roleLabel: "Customer Portal",
    role: "CUSTOMER",
    category: "portal",
    tagline: "Submit requests, browse instant guides & rate resolved tickets",
    accentClass:
      "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-800",
  },
  {
    email: "agent@ticketsupport.local",
    name: "Sam Chen",
    shortLabel: "Sam (Support Agent)",
    roleLabel: "Support Specialist",
    role: "AGENT",
    category: "operations",
    tagline: "Triage incidents, post internal notes & use slash templates",
    accentClass:
      "bg-sky-100 text-sky-800 border-sky-300 dark:bg-sky-950/70 dark:text-sky-300 dark:border-sky-800",
  },
  {
    email: "elena@ticketsupport.local",
    name: "Elena Rostova",
    shortLabel: "Elena (Billing Agent)",
    roleLabel: "Billing & Account Agent",
    role: "AGENT",
    category: "portal",
    tagline: "Handle billing inquiries, quotes & customer follow-ups",
    accentClass:
      "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-800",
  },
  {
    email: "admin@ticketsupport.local",
    name: "Alex Rivera",
    shortLabel: "Alex (Admin)",
    roleLabel: "Operations Admin",
    role: "ADMIN",
    category: "operations",
    tagline: "Manage SLA policies, CSAT reports, audit logs & system queues",
    accentClass:
      "bg-purple-100 text-purple-800 border-purple-300 dark:bg-purple-950/70 dark:text-purple-300 dark:border-purple-800",
  },
];

export function isDemoModeUiVisible(): boolean {
  return process.env.NEXT_PUBLIC_HIDE_DEMO_MODE !== "true";
}

export const DEMO_ACTION_COOLDOWN_MS = 800;
export const DEMO_POST_RESPONSE_SETTLE_MS = 400;

let demoActionInFlight = false;
let demoActionLockStartedAt = 0;
let demoActionCooldownUntil = 0;

/**
 * Returns true if any demo role-switch or simulation action is currently
 * running or within its post-action debounce/cooldown window.
 */
export function isDemoActionCoolingDown(now = Date.now()): boolean {
  return demoActionInFlight || now < demoActionCooldownUntil;
}

/**
 * Synchronously acquires the shared demo action lock before dispatching an API
 * call so rapid double-clicks or back-to-back button presses cannot overlap.
 */
export function tryAcquireDemoActionLock(now = Date.now()): boolean {
  if (isDemoActionCoolingDown(now)) {
    return false;
  }
  demoActionInFlight = true;
  demoActionLockStartedAt = now;
  return true;
}

/**
 * Releases the in-flight lock and enforces the remaining cooldown / post-response
 * settle delay, returning the remaining milliseconds buttons should stay locked.
 */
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
}

let warmupDispatched = false;

/**
 * Fires a lightweight non-blocking ping on initial landing load so sleeping
 * Render free-tier containers wake up before the evaluator clicks a demo role.
 */
export function useApiColdStartWarmup(enabled = true) {
  useEffect(() => {
    if (!enabled || warmupDispatched || !isDemoModeUiVisible()) return;
    warmupDispatched = true;
    customInstance({ url: "/auth/security-config", method: "GET" }).catch(
      () => {},
    );
  }, [enabled]);
}

/**
 * Shared 1-click passwordless persona switcher calling POST /auth/demo-login.
 * Surfaces a helpful cold-start indicator if the cloud backend takes >2.5s.
 */
export function useSwitchDemoPersona() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [switchingEmail, setSwitchingEmail] = useState<string | null>(null);
  const [isCoolingDown, setIsCoolingDown] = useState(false);
  const [isWakingCloud, setIsWakingCloud] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const switchResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cooldownTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    router.prefetch("/portal");
    router.prefetch("/admin");
  }, [router]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (switchResetTimerRef.current) clearTimeout(switchResetTimerRef.current);
      if (cooldownTimerRef.current) clearTimeout(cooldownTimerRef.current);
    };
  }, []);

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
      if (switchResetTimerRef.current) {
        clearTimeout(switchResetTimerRef.current);
        switchResetTimerRef.current = null;
      }
      timerRef.current = setTimeout(() => {
        setIsWakingCloud(true);
      }, 2500);

      try {
        const res = (await authControllerDemoLogin({ email })) as any;
        const userPayload = res?.user;
        const accessToken = res?.accessToken;

        if (!userPayload || !accessToken) {
          throw new Error("Invalid session payload from demo login endpoint");
        }

        const sanitized = sanitizeAuthUser(userPayload);
        if (!sanitized) {
          throw new Error("Invalid user profile returned from demo login endpoint");
        }

        await queryClient.cancelQueries();
        queryClient.clear();
        useTicketsStore.getState().resetTicketsStore();
        useAuthStore.getState().setSession({
          accessToken,
          user: sanitized,
        });

        toast.success(`Signed in as ${sanitized.fullName}`);

        const targetPath =
          options?.redirectTo || getWorkspacePathForRole(sanitized.role);
        const currentPathname =
          typeof window !== "undefined" ? window.location.pathname : "";

        if (currentPathname === targetPath) {
          router.replace(targetPath);
          if (typeof window !== "undefined") {
            window.requestAnimationFrame(() => {
              useAuthStore.getState().setSwitchingPersona(false);
            });
          } else {
            useAuthStore.getState().setSwitchingPersona(false);
          }
        } else {
          if (typeof window !== "undefined") {
            window.requestAnimationFrame(() => {
              router.push(targetPath);
            });
          } else {
            router.push(targetPath);
          }
          switchResetTimerRef.current = setTimeout(() => {
            useAuthStore.getState().setSwitchingPersona(false);
            switchResetTimerRef.current = null;
          }, 600);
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
