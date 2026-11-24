"use client";

import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { ThemeToggle } from "@components/theme-toggle";
import { AuthCard, type AuthMode } from "@components/auth/auth-card";
import { DemoAccountsBar, type DevSeedAccountOption } from "@components/auth/demo-accounts-bar";
import { LoginForm, type LoginFormValues } from "@components/auth/login-form";
import { LandingShowcasePanel } from "@components/demo/landing-showcase-panel";
import type { RegisterFormValues, VerifiedInviteInfo } from "@components/auth/register-form";
import {
  useSandboxMode,
  useSecurityConfig,
} from "@lib/demo-showcase";
import {
  authControllerVerifyInvite,
  authControllerLogin,
  authControllerRegister,
} from "../api/endpoints/authentication/authentication";
import { APP_VERSION } from "@constants/env.constants";
import {
  verifyPassportSession,
  sanitizeAuthUser,
  getWorkspacePathForRole,
  extractApiErrorMessage,
  AuthUser,
} from "@lib/helpers";
import { useAuthStore } from "@store/auth.store";
import { useState, useCallback, useEffect, Suspense } from "react";
import { AnimatePresence, m } from "framer-motion";
import { AlertCircle, RefreshCw } from "lucide-react";

const RegisterForm = dynamic(
  () => import("@components/auth/register-form").then((mod) => mod.RegisterForm),
  { ssr: false },
);

const VerifyEmailForm = dynamic(
  () => import("@components/auth/verify-email-form").then((mod) => mod.VerifyEmailForm),
  { ssr: false },
);

const ForgotPasswordForm = dynamic(
  () =>
    import("@components/auth/forgot-password-form").then(
      (mod) => mod.ForgotPasswordForm,
    ),
  { ssr: false },
);

function resolveSafeRedirectPath(rawRedirect: string | null): string | null {
  if (!rawRedirect) return null;
  const trimmed = rawRedirect.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return null;
  }
  return trimmed;
}

function AuthContainer() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab")?.toLowerCase();
  const urlInviteCode =
    searchParams.get("invite") || searchParams.get("inviteCode") || "";
  const safeRedirectPath = resolveSafeRedirectPath(searchParams.get("redirect"));

  const { isSandboxEnabled: showDemoUi, isLoading: isSandboxLoading } = useSandboxMode();
  const { data: securityConfig } = useSecurityConfig(true);

  const {
    user: storedUser,
    isSessionVerified,
    sessionCheckError,
    setSession,
    ensureSessionVerified,
  } = useAuthStore();

  const [mode, setMode] = useState<AuthMode>(
    tabParam === "register" || Boolean(urlInviteCode) ? "register" : "login",
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");

  const handleSelectDevAccount = useCallback((devEmail: string, devPass: string) => {
    setEmail(devEmail);
    setPassword(devPass);
    setError(null);
  }, []);
  const [inviteCode, setInviteCode] = useState(urlInviteCode);
  const [showInviteInput, setShowInviteInput] = useState(
    Boolean(urlInviteCode),
  );
  const [inviteInfo, setInviteInfo] = useState<VerifiedInviteInfo | null>(null);
  const [isVerifyingInvite, setIsVerifyingInvite] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [cfToken, setCfToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [verificationEmail, setVerificationEmail] = useState("");
  const [retryAfterSeconds, setRetryAfterSeconds] = useState(60);

  const redirectPostAuth = useCallback(
    (user: AuthUser) => {
      if (safeRedirectPath) {
        const isAdminOnlyTarget = safeRedirectPath.startsWith("/admin");
        if (!isAdminOnlyTarget || user.role === "ADMIN" || user.role === "AGENT") {
          router.replace(safeRedirectPath);
          return;
        }
      }
      router.replace(getWorkspacePathForRole(user.role));
    },
    [router, safeRedirectPath],
  );

  useEffect(() => {
    const { isSigningOut, isSwitchingPersona, hasSignedOut } =
      useAuthStore.getState();
    if (isSigningOut || isSwitchingPersona || hasSignedOut) {
      return;
    }

    if (isSessionVerified && storedUser) {
      redirectPostAuth(storedUser);
      return;
    }

    ensureSessionVerified().then((verifiedUser) => {
      if (verifiedUser) {
        redirectPostAuth(verifiedUser);
      }
    });
  }, [
    isSessionVerified,
    storedUser,
    ensureSessionVerified,
    redirectPostAuth,
  ]);

  useEffect(() => {
    if (tabParam === "register") {
      setMode("register");
    }
  }, [tabParam]);

  useEffect(() => {
    if (urlInviteCode) {
      setMode("register");
      setInviteCode(urlInviteCode);
      setShowInviteInput(true);
      const controller = new AbortController();
      verifyCode(urlInviteCode, controller.signal);
      return () => controller.abort();
    }
  }, [urlInviteCode]);

  const verifyCode = async (code: string, signal?: AbortSignal) => {
    if (!code.trim()) {
      setInviteInfo(null);
      return;
    }
    setIsVerifyingInvite(true);
    try {
      const res = (await authControllerVerifyInvite(code.trim(), { signal }, signal)) as any;
      if (!signal?.aborted) {
        setInviteInfo(res);
        if (res?.email && !email) {
          setEmail(res.email);
        }
      }
    } catch (err: any) {
      if (signal?.aborted || err?.code === "ERR_CANCELED") return;
      setInviteInfo({
        valid: false,
        message: "Unable to verify invitation code",
      });
    } finally {
      if (!signal?.aborted) {
        setIsVerifyingInvite(false);
      }
    }
  };

  const handleModeChange = (newMode: AuthMode) => {
    setMode(newMode);
    setError(null);
    setCfToken(null);
    setTurnstileResetKey((k) => k + 1);
  };

  const handleLoginSubmit = async (values: LoginFormValues) => {
    if (showDemoUi || isSandboxLoading) return;
    setError(null);
    setIsSubmitting(true);
    setEmail(values.email);

    try {
      const res = (await authControllerLogin({
        email: values.email.trim().toLowerCase(),
        password: values.password,
        cfTurnstileToken: cfToken || undefined,
      })) as any;

      if (res?.requiresVerification) {
        setVerificationEmail(values.email.trim().toLowerCase());
        setRetryAfterSeconds(res.retryAfterSeconds || 60);
        setMode("verify-email");
        return;
      }

      const { accessToken, user } = res;
      const verified =
        (user ? sanitizeAuthUser(user) : null) ||
        (await verifyPassportSession(accessToken)) ||
        user;
      setSession({ accessToken, user: verified });
      redirectPostAuth(verified);
    } catch (err: unknown) {
      setError(
        extractApiErrorMessage(
          err,
          "Authentication failed. Check your credentials.",
        ),
      );
      setCfToken(null);
      setTurnstileResetKey((k) => k + 1);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (values: RegisterFormValues) => {
    if (showDemoUi || isSandboxLoading) return;
    setError(null);
    setIsSubmitting(true);
    setEmail(values.email);
    setFullName(values.fullName);

    try {
      const payload: {
        fullName: string;
        email: string;
        password: string;
        inviteCode?: string;
        cfTurnstileToken?: string;
      } = {
        fullName: values.fullName.trim(),
        email: values.email.trim().toLowerCase(),
        password: values.password,
        cfTurnstileToken: cfToken || undefined,
      };
      if (values.inviteCode?.trim() || inviteCode.trim()) {
        payload.inviteCode = (values.inviteCode || inviteCode).trim();
      }
      const res = (await authControllerRegister(payload as any)) as any;

      if (res?.requiresVerification) {
        setVerificationEmail(values.email.trim().toLowerCase());
        setRetryAfterSeconds(res.retryAfterSeconds || 60);
        setMode("verify-email");
        return;
      }

      const { accessToken, user } = res;
      const verified =
        (user ? sanitizeAuthUser(user) : null) ||
        (await verifyPassportSession(accessToken)) ||
        user;
      setSession({ accessToken, user: verified });
      redirectPostAuth(verified);
    } catch (err: unknown) {
      setError(
        extractApiErrorMessage(
          err,
          "Registration failed. Please verify your details.",
        ),
      );
      setCfToken(null);
      setTurnstileResetKey((k) => k + 1);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isSessionVerified && storedUser) {
    return null;
  }

  return (
    <main className="min-h-screen flex flex-col justify-center pt-16 pb-12 sm:py-12 px-4 sm:px-6 lg:px-8 bg-spruce-50 dark:bg-spruce-950 text-spruce-950 dark:text-spruce-50 relative overflow-x-clip">
      <div className="absolute top-4 right-4 z-30">
        <ThemeToggle />
      </div>

      <div
        className={
          showDemoUi
            ? "max-w-3xl w-full mx-auto space-y-6 relative z-10"
            : "max-w-md w-full mx-auto space-y-6 relative z-10"
        }
      >
        {showDemoUi ? (
          <>
            <LandingShowcasePanel />
            <p className="text-center text-xs text-spruce-600 dark:text-spruce-400">
              Manual sign-in is disabled in demo mode. Select any role above to enter the workspace.
            </p>
            <p className="text-center font-mono text-[11px] text-spruce-500/80 dark:text-spruce-400/60">
              TicketSupport · {APP_VERSION}
            </p>
          </>
        ) : (
          <div className="space-y-6">
            <div className="text-center space-y-2">
              <h1 className="text-3xl font-bold tracking-tight text-spruce-950 dark:text-white">
                TicketSupport
              </h1>
              <p className="text-sm text-spruce-600 dark:text-spruce-300/90 max-w-sm mx-auto">
                Sign in to submit support requests or manage the service desk queue.
              </p>
            </div>

            {sessionCheckError && (
              <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/50 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3">
                <span className="flex items-center gap-2">
                  <AlertCircle className="size-4 shrink-0" />
                  {sessionCheckError}
                </span>
                <button
                  type="button"
                  onClick={() => void ensureSessionVerified()}
                  className="inline-flex items-center gap-1 font-semibold underline shrink-0 cursor-pointer"
                >
                  <RefreshCw className="size-3" />
                  Retry
                </button>
              </div>
            )}

            <AuthCard
              mode={mode}
              onModeChange={handleModeChange}
              isStaffInvite={inviteInfo?.valid}
              staffRole={inviteInfo?.role}
              isDemoMode={showDemoUi}
            >
              <AnimatePresence mode="wait">
                {mode === "login" ? (
                  <m.div
                    key="mode-login"
                    initial={{ opacity: 0, x: -12 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 12 }}
                    transition={{ duration: 0.2 }}
                  >
                    <LoginForm
                      initialEmail={email}
                      initialPassword={password}
                      error={error}
                      isSubmitting={isSubmitting}
                      isDemoMode={showDemoUi}
                      isConfigLoading={isSandboxLoading}
                      onSubmit={handleLoginSubmit}
                      onForgotPassword={
                        showDemoUi ? undefined : () => handleModeChange("forgot-password")
                      }
                      turnstileEnabled={Boolean(securityConfig?.turnstileEnabled)}
                      turnstileSiteKey={
                        typeof securityConfig?.turnstileSiteKey === "string"
                          ? securityConfig.turnstileSiteKey
                          : null
                      }
                      cfToken={cfToken}
                      turnstileResetKey={turnstileResetKey}
                      onTurnstileVerify={(token) => setCfToken(token)}
                      onTurnstileExpire={() => setCfToken(null)}
                      onTurnstileError={() =>
                        setError("Bot verification widget could not load. Please retry.")
                      }
                    >
                      {!showDemoUi && (
                        <DemoAccountsBar
                          isDemoMode={showDemoUi}
                          onSelectAccount={handleSelectDevAccount}
                          devAccounts={
                            (
                              securityConfig as
                                | { devAccounts?: ReadonlyArray<DevSeedAccountOption> }
                                | undefined
                            )?.devAccounts
                          }
                          disabled={isSubmitting}
                        />
                      )}
                    </LoginForm>
                  </m.div>
                ) : mode === "register" ? (
                  <m.div
                    key="mode-register"
                    initial={{ opacity: 0, x: 12 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -12 }}
                    transition={{ duration: 0.2 }}
                  >
                    <RegisterForm
                      initialFullName={fullName}
                      initialEmail={email}
                      initialPassword={password}
                      initialInviteCode={inviteCode}
                      showInviteInput={showInviteInput}
                      setShowInviteInput={setShowInviteInput}
                      inviteInfo={inviteInfo}
                      setInviteInfo={setInviteInfo}
                      isVerifyingInvite={isVerifyingInvite}
                      onVerifyInvite={verifyCode}
                      error={error}
                      isSubmitting={isSubmitting}
                      isDemoMode={showDemoUi}
                      isConfigLoading={isSandboxLoading}
                      onSubmit={handleRegisterSubmit}
                      onSwitchToLogin={() => handleModeChange("login")}
                      turnstileEnabled={Boolean(securityConfig?.turnstileEnabled)}
                      turnstileSiteKey={
                        typeof securityConfig?.turnstileSiteKey === "string"
                          ? securityConfig.turnstileSiteKey
                          : null
                      }
                      cfToken={cfToken}
                      turnstileResetKey={turnstileResetKey}
                      onTurnstileVerify={(token) => setCfToken(token)}
                      onTurnstileExpire={() => setCfToken(null)}
                      onTurnstileError={() =>
                        setError("Bot verification widget could not load. Please retry.")
                      }
                    />
                  </m.div>
                ) : mode === "verify-email" ? (
                  <m.div
                    key="mode-verify-email"
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    transition={{ duration: 0.2 }}
                    className="p-6 pt-2"
                  >
                    <VerifyEmailForm
                      email={verificationEmail || email}
                      initialRetryAfter={retryAfterSeconds}
                      onSuccess={() => {
                        const verifiedUser = useAuthStore.getState().user;
                        if (verifiedUser) {
                          redirectPostAuth(verifiedUser);
                        } else {
                          handleModeChange("login");
                        }
                      }}
                      onBackToLogin={() => handleModeChange("login")}
                      onEditRegistration={() => handleModeChange("register")}
                    />
                  </m.div>
                ) : (
                  <m.div
                    key="mode-forgot-password"
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    transition={{ duration: 0.2 }}
                    className="p-6 pt-2"
                  >
                    <ForgotPasswordForm
                      onBackToLogin={() => handleModeChange("login")}
                      turnstileEnabled={Boolean(securityConfig?.turnstileEnabled)}
                      turnstileSiteKey={
                        typeof securityConfig?.turnstileSiteKey === "string"
                          ? securityConfig.turnstileSiteKey
                          : null
                      }
                    />
                  </m.div>
                )}
              </AnimatePresence>
            </AuthCard>

            <p className="text-center font-mono text-[11px] text-spruce-500/80 dark:text-spruce-400/60 pt-2">
              TicketSupport · {APP_VERSION}
            </p>
          </div>
        )}
      </div>
    </main>
  );
}

export default function AuthRootPage() {
  return (
    <Suspense
      fallback={
        <main
          className="min-h-screen bg-spruce-50 dark:bg-spruce-950"
          aria-busy="true"
        />
      }
    >
      <AuthContainer />
    </Suspense>
  );
}
