"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { ContextualLoader } from "@ui/contextual-loader";
import { ThemeToggle } from "@components/theme-toggle";
import { AuthCard, type AuthMode } from "@components/auth/auth-card";
import { LoginForm, type LoginFormValues } from "@components/auth/login-form";
import {
  RegisterForm,
  type RegisterFormValues,
  VerifiedInviteInfo,
} from "@components/auth/register-form";
import { VerifyEmailForm } from "@components/auth/verify-email-form";
import { ForgotPasswordForm } from "@components/auth/forgot-password-form";
import { DemoAccountsBar } from "@components/auth/demo-accounts-bar";
import { LandingShowcasePanel } from "@components/demo/landing-showcase-panel";
import {
  isDemoModeUiVisible,
  useApiColdStartWarmup,
} from "@lib/demo-showcase";
import {
  authControllerVerifyInvite,
  authControllerLogin,
  authControllerRegister,
  useGetAuthControllerGetSecurityConfigQueryData,
} from "../api/endpoints/authentication/authentication";
import { useQuery } from "@tanstack/react-query";
import { customInstance } from "../lib/custom-instance";
import { APP_VERSION } from "@lib/constants";
import {
  verifyPassportSession,
  sanitizeAuthUser,
  getWorkspacePathForRole,
  extractApiErrorMessage,
  AuthUser,
} from "@lib/helpers";
import { useAuthStore } from "@store/auth.store";
import { useState, useCallback, useEffect, type SubmitEvent, Suspense } from "react";
import { AnimatePresence, motion } from "framer-motion";

function AuthContainer() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlInviteCode =
    searchParams.get("invite") || searchParams.get("inviteCode") || "";
  const showDemoUi = isDemoModeUiVisible();
  useApiColdStartWarmup(showDemoUi);

  const {
    user: storedUser,
    isSessionVerified,
    isVerifyingSession,
    setSession,
    ensureSessionVerified,
  } = useAuthStore();

  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [inviteCode, setInviteCode] = useState(urlInviteCode);
  const [showInviteInput, setShowInviteInput] = useState(
    Boolean(urlInviteCode),
  );
  const [inviteInfo, setInviteInfo] = useState<VerifiedInviteInfo | null>(null);
  const [isVerifyingInvite, setIsVerifyingInvite] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [cfToken, setCfToken] = useState<string | null>(null);
  const [verificationEmail, setVerificationEmail] = useState("");
  const [retryAfterSeconds, setRetryAfterSeconds] = useState(60);

  // Fetch public bot security configuration
  const { data: securityConfig } = useQuery({
    queryKey: ['/auth/security-config'],
    queryFn: () =>
      customInstance<{ turnstileEnabled: boolean; turnstileSiteKey: string | null }>({
        url: '/auth/security-config',
        method: 'GET',
      }),
    staleTime: 5 * 60 * 1000,
  });

  const redirectByUserRole = useCallback(
    (user: AuthUser) => {
      router.replace(getWorkspacePathForRole(user.role));
    },
    [router],
  );

  useEffect(() => {
    if (useAuthStore.getState().isSigningOut) {
      return;
    }

    if (isSessionVerified && storedUser) {
      redirectByUserRole(storedUser);
      return;
    }

    ensureSessionVerified().then((verifiedUser) => {
      if (verifiedUser) {
        redirectByUserRole(verifiedUser);
      }
    });
  }, [
    isSessionVerified,
    storedUser,
    ensureSessionVerified,
    redirectByUserRole,
  ]);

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

  if (isVerifyingSession && !storedUser) {
    return (
      <ContextualLoader
        context="auth-session"
        label="Signing You In"
        sublabel="Checking your account and opening your workspace..."
      />
    );
  }

  const handleLoginSubmit = async (values: LoginFormValues) => {
    if (showDemoUi) return;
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
      const verified = (user ? sanitizeAuthUser(user) : null) || (await verifyPassportSession(accessToken)) || user;
      setSession({ accessToken, user: verified });
      redirectByUserRole(verified);
    } catch (err: unknown) {
      setError(
        extractApiErrorMessage(
          err,
          "Authentication failed. Check your credentials.",
        ),
      );
      setCfToken(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (values: RegisterFormValues) => {
    if (showDemoUi) return;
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
      const verified = (user ? sanitizeAuthUser(user) : null) || (await verifyPassportSession(accessToken)) || user;
      setSession({ accessToken, user: verified });
      redirectByUserRole(verified);
    } catch (err: unknown) {
      setError(
        extractApiErrorMessage(
          err,
          "Authentication failed. Check your credentials.",
        ),
      );
      setCfToken(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSelectDevAccount = (devEmail: string, devPass: string) => {
    setEmail(devEmail);
    setPassword(devPass);
    setError(null);
    setCfToken(null);
  };

  return (
    <main className="min-h-screen flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8 bg-spruce-50 dark:bg-spruce-950 text-spruce-950 dark:text-spruce-50 relative overflow-x-clip">
      {/* Ambient Top Aurora Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 -top-40 -z-10 transform-gpu overflow-hidden blur-3xl sm:-top-80"
      >
        <div
          style={{
            clipPath:
              "polygon(74.1% 44.1%, 100% 61.6%, 97.5% 26.9%, 85.5% 0.1%, 80.7% 2%, 72.5% 32.5%, 60.2% 62.4%, 52.4% 68.1%, 47.5% 58.3%, 45.2% 34.5%, 27.5% 76.7%, 0.1% 64.9%, 17.9% 100%, 27.6% 76.8%, 76.1% 97.7%, 74.1% 44.1%)",
          }}
          className="relative left-[calc(50%-11rem)] aspect-[1155/678] w-[36.125rem] -translate-x-1/2 rotate-[30deg] bg-gradient-to-tr from-spruce-400/20 to-spruce-600/30 opacity-40 sm:left-[calc(50%-30rem)] sm:w-[72.1875rem]"
        />
      </div>

      <div className="absolute top-4 right-4 z-10">
        <ThemeToggle />
      </div>
      <div
        className={
          showDemoUi
            ? "max-w-6xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center relative z-10"
            : "max-w-md w-full mx-auto space-y-7 relative z-10"
        }
      >
        {showDemoUi && (
          <div className="lg:col-span-7">
            <LandingShowcasePanel />
          </div>
        )}

        <div
          className={
            showDemoUi
              ? "lg:col-span-5 max-w-md w-full mx-auto space-y-5"
              : "space-y-7"
          }
        >
          {!showDemoUi && (
            <div className="text-center space-y-3">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-spruce-800 dark:text-spruce-300 bg-spruce-100 dark:bg-spruce-900/90 rounded-full border border-spruce-200 dark:border-spruce-700/80 shadow-sm backdrop-blur-sm">
                <span className="w-1.5 h-1.5 rounded-full bg-spruce-500 dark:spruce-400 animate-pulse" />
                <span>Support desk</span>
              </div>
              <h1 className="text-4xl font-extrabold tracking-tight text-spruce-950 dark:text-white drop-shadow-sm">
                TicketSupport
              </h1>
              <p className="text-sm text-spruce-600 dark:text-spruce-300/90 max-w-sm mx-auto">
                Sign in to submit support requests or manage the service desk queue.
              </p>
            </div>
          )}

        <AuthCard
          mode={mode}
          onModeChange={(newMode) => {
            setMode(newMode);
            setError(null);
          }}
          isStaffInvite={inviteInfo?.valid}
          staffRole={inviteInfo?.role}
          isDemoMode={showDemoUi}
        >
          <AnimatePresence mode="wait">
            {mode === "login" ? (
              <motion.div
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
                  onSubmit={handleLoginSubmit}
                  onForgotPassword={
                    showDemoUi ? undefined : () => setMode("forgot-password")
                  }
                  turnstileEnabled={securityConfig?.turnstileEnabled}
                  turnstileSiteKey={securityConfig?.turnstileSiteKey}
                  onTurnstileVerify={(token) => setCfToken(token)}
                  onTurnstileExpire={() => setCfToken(null)}
                >
                  {!showDemoUi && (
                    <DemoAccountsBar
                      onSelectAccount={handleSelectDevAccount}
                      disabled={isSubmitting}
                    />
                  )}
                </LoginForm>
              </motion.div>
            ) : mode === "register" ? (
              <motion.div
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
                  onSubmit={handleRegisterSubmit}
                  turnstileEnabled={securityConfig?.turnstileEnabled}
                  turnstileSiteKey={securityConfig?.turnstileSiteKey}
                  onTurnstileVerify={(token) => setCfToken(token)}
                  onTurnstileExpire={() => setCfToken(null)}
                />
              </motion.div>
            ) : mode === "verify-email" ? (
              <motion.div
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
                      redirectByUserRole(verifiedUser);
                    } else {
                      setMode("login");
                    }
                  }}
                  onBackToLogin={() => setMode("login")}
                  onEditRegistration={() => setMode("register")}
                />
              </motion.div>
            ) : (
              <motion.div
                key="mode-forgot-password"
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.2 }}
                className="p-6 pt-2"
              >
                <ForgotPasswordForm
                  onBackToLogin={() => setMode("login")}
                  turnstileEnabled={securityConfig?.turnstileEnabled}
                  turnstileSiteKey={securityConfig?.turnstileSiteKey}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </AuthCard>

        <p className="text-center font-mono text-[11px] text-spruce-500/80 dark:text-spruce-400/60 pt-2">
          TicketSupport · {APP_VERSION}
        </p>
        </div>
      </div>
    </main>
  );
}

export default function AuthRootPage() {
  return (
    <Suspense
      fallback={
        <ContextualLoader
          context="auth-session"
          label="Loading Authentication"
          sublabel="Please wait..."
        />
      }
    >
      <AuthContainer />
    </Suspense>
  );
}
