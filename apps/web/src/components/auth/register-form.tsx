"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Eye, EyeOff, ShieldAlert, ArrowRight, UserCheck } from "lucide-react";
import { CardContent, CardFooter } from "@ui/card";
import { Input } from "@ui/input";
import { Label } from "@ui/label";
import { Button } from "@ui/button";
import { Badge } from "@ui/badge";
import { AnimatePresence, motion } from "framer-motion";
import type { TurnstileWidgetHandle } from "./turnstile-widget";
import { DEMO_PERSONAS, useSwitchDemoPersona } from "@lib/demo-showcase";

const TurnstileWidget = dynamic(
  () => import("./turnstile-widget").then((mod) => mod.TurnstileWidget),
  { ssr: false },
);

export const DISPOSABLE_EMAIL_DOMAINS = new Set([
  "mailinator.com",
  "tempmail.com",
  "temp-mail.org",
  "10minutemail.com",
  "guerrillamail.com",
  "yopmail.com",
  "trashmail.com",
  "sharklasers.com",
  "throwawaymail.com",
  "getnada.com",
  "maildrop.cc",
]);

const DOMAIN_TYPO_SUGGESTIONS: Record<string, string> = {
  "gmial.com": "gmail.com",
  "gmai.com": "gmail.com",
  "gamil.com": "gmail.com",
  "gmail.co": "gmail.com",
  "gnail.com": "gmail.com",
  "yaho.com": "yahoo.com",
  "yahooo.com": "yahoo.com",
  "hotmial.com": "hotmail.com",
  "hotmal.com": "hotmail.com",
  "outlok.com": "outlook.com",
  "oulook.com": "outlook.com",
  "iclod.com": "icloud.com",
};

export function getEmailTypoSuggestion(email: string): string | null {
  const trimmed = email.trim();
  const atIndex = trimmed.lastIndexOf("@");
  if (atIndex <= 0) return null;
  const localPart = trimmed.slice(0, atIndex);
  const domainPart = trimmed.slice(atIndex + 1).toLowerCase();
  if (domainPart === "ticketsupport.local") return null;
  const correctedDomain = DOMAIN_TYPO_SUGGESTIONS[domainPart];
  return correctedDomain ? `${localPart}@${correctedDomain}` : null;
}

export const registerFormSchema = z
  .object({
    fullName: z.string().trim().min(2, { message: "Full name must be at least 2 characters" }),
    email: z
      .email({ message: "Must be a valid email address" })
      .refine(
        (email) => {
          const normalized = email.trim().toLowerCase();
          if (normalized.endsWith("@ticketsupport.local")) return true;
          const domain = normalized.split("@")[1] || "";
          return !DISPOSABLE_EMAIL_DOMAINS.has(domain);
        },
        { message: "Disposable or temporary email addresses are not permitted" },
      ),
    password: z.string().min(6, { message: "Password must be at least 6 characters" }),
    confirmPassword: z.string().min(1, { message: "Please confirm your password" }),
    inviteCode: z.string().trim().optional(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export type RegisterFormValues = z.infer<typeof registerFormSchema>;

export interface VerifiedInviteInfo {
  valid: boolean;
  email?: string;
  role?: "AGENT" | "ADMIN";
  invitedBy?: string;
  message?: string;
}

export interface RegisterFormProps {
  initialFullName?: string;
  initialEmail?: string;
  initialPassword?: string;
  initialInviteCode?: string;
  showInviteInput: boolean;
  setShowInviteInput: (val: boolean) => void;
  inviteInfo: VerifiedInviteInfo | null;
  setInviteInfo: (val: VerifiedInviteInfo | null) => void;
  isVerifyingInvite: boolean;
  onVerifyInvite: (code: string) => void;
  error: string | null;
  isSubmitting: boolean;
  isDemoMode?: boolean;
  onSubmit: (values: RegisterFormValues) => void;
  onSwitchToLogin?: () => void;
  turnstileSiteKey?: string | null;
  turnstileEnabled?: boolean;
  cfToken?: string | null;
  turnstileResetKey?: number;
  onTurnstileVerify?: (token: string) => void;
  onTurnstileExpire?: () => void;
  onTurnstileError?: () => void;
}

export function RegisterForm({
  initialFullName = "",
  initialEmail = "",
  initialPassword = "",
  initialInviteCode = "",
  showInviteInput,
  setShowInviteInput,
  inviteInfo,
  setInviteInfo,
  isVerifyingInvite,
  onVerifyInvite,
  error,
  isSubmitting,
  isDemoMode = false,
  onSubmit,
  onSwitchToLogin,
  turnstileSiteKey,
  turnstileEnabled = false,
  cfToken,
  turnstileResetKey = 0,
  onTurnstileVerify,
  onTurnstileExpire,
  onTurnstileError,
}: RegisterFormProps) {
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const turnstileRef = useRef<TurnstileWidgetHandle>(null);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: {
      fullName: initialFullName,
      email: initialEmail,
      password: initialPassword,
      confirmPassword: initialPassword,
      inviteCode: initialInviteCode,
    },
  });

  useEffect(() => {
    setValue("fullName", initialFullName);
  }, [initialFullName, setValue]);

  useEffect(() => {
    setValue("email", initialEmail);
  }, [initialEmail, setValue]);

  useEffect(() => {
    setValue("password", initialPassword);
  }, [initialPassword, setValue]);

  useEffect(() => {
    setValue("inviteCode", initialInviteCode);
  }, [initialInviteCode, setValue]);

  useEffect(() => {
    if (turnstileResetKey > 0) {
      turnstileRef.current?.reset();
    }
  }, [turnstileResetKey]);

  const watchedEmail = watch("email") || "";
  const watchedInviteCode = watch("inviteCode") || "";
  const emailTypoSuggestion = getEmailTypoSuggestion(watchedEmail);

  const { switchPersona, isSwitching, switchingEmail } = useSwitchDemoPersona();

  if (isDemoMode) {
    return (
      <div
        role="region"
        aria-label="Demo Mode Registration Notice"
        className="space-y-4"
      >
        <CardContent className="space-y-4 pt-2">
          <div className="rounded-xl border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/40 p-3.5 space-y-2">
            <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
              <ShieldAlert className="size-4 shrink-0 text-amber-700 dark:text-amber-300" />
              <h3 className="text-sm font-semibold tracking-tight">
                Registration disabled in Demo Mode
              </h3>
            </div>
            <p className="text-xs text-amber-800/90 dark:text-amber-300/80 leading-relaxed">
              Use the pre-configured accounts below to switch between customer and staff views.
            </p>
          </div>

          <div className="space-y-2 pt-1">
            <div className="grid grid-cols-1 gap-2">
              {DEMO_PERSONAS.slice(0, 2).map((persona) => (
                <button
                  key={persona.email}
                  type="button"
                  disabled={isSwitching}
                  onClick={() => switchPersona(persona.email)}
                  className="flex items-center justify-between p-2.5 rounded-xl border border-spruce-200/80 dark:border-spruce-800 bg-white/60 dark:bg-spruce-900/50 hover:bg-spruce-100/70 dark:hover:bg-spruce-800/60 transition-all text-left cursor-pointer disabled:opacity-50"
                >
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-spruce-900 dark:text-white flex items-center gap-1.5">
                      <UserCheck className="size-3.5 text-spruce-600 dark:text-spruce-400" />
                      {persona.name}
                    </p>
                    <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                      {persona.roleLabel}
                    </p>
                  </div>
                  <span className="text-[11px] font-semibold text-spruce-600 dark:text-spruce-300">
                    {switchingEmail === persona.email ? "Switching..." : "Launch →"}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </CardContent>

        <CardFooter className="flex flex-col gap-2.5">
          <Button asChild className="w-full h-11 font-semibold gap-2 shadow-sm">
            <Link href="/demo">
              <span>View all demo roles</span>
              <ArrowRight className="size-4 ml-auto" />
            </Link>
          </Button>
          <p className="text-center text-[11px] text-spruce-500 dark:text-spruce-400">
            Already have a view open?{" "}
            {onSwitchToLogin ? (
              <button
                type="button"
                onClick={onSwitchToLogin}
                className="font-semibold underline hover:text-spruce-700 dark:hover:text-spruce-200 cursor-pointer"
              >
                Sign In
              </button>
            ) : (
              <Link href="/" className="font-semibold underline hover:text-spruce-700 dark:hover:text-spruce-200">
                Sign In
              </Link>
            )}
          </p>
        </CardFooter>
      </div>
    );
  }

  const isDemoAccount =
    watchedEmail.toLowerCase().trim().endsWith("@ticketsupport.local");

  const isFormLocked = isDemoMode || isSubmitting;
  const requiresTurnstile = Boolean(
    !isDemoMode && !isDemoAccount && turnstileEnabled && turnstileSiteKey,
  );
  const missingTurnstileToken = requiresTurnstile && cfToken === null;

  return (
    <form
      onSubmit={handleSubmit((values) => {
        if (!isDemoMode && !missingTurnstileToken) {
          onSubmit(values);
        }
      })}
    >
      <fieldset disabled={isFormLocked} className="disabled:opacity-65">
      <CardContent className="space-y-4">
        <AnimatePresence mode="wait">
          {error ? (
            <motion.div
              key="register-error"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="p-3 text-xs font-medium rounded-xl bg-rose-50/90 text-rose-800 border border-rose-200 dark:bg-rose-950/50 dark:text-rose-200 dark:border-rose-800"
            >
              {error}
            </motion.div>
          ) : null}
        </AnimatePresence>

        {inviteInfo && (
          <div
            className={`p-3 rounded-lg border text-xs space-y-1 ${
              inviteInfo.valid
                ? "bg-spruce-500/15 border-spruce-400/30 text-spruce-800 dark:text-spruce-200"
                : "bg-amber-500/15 border-amber-500/30 text-amber-800 dark:text-amber-200"
            }`}
          >
            {inviteInfo.valid ? (
              <div className="flex items-center justify-between gap-2">
                <span>
                  <strong>Staff Invitation Detected:</strong> Role:{" "}
                  <Badge variant="default" className="ml-1 text-[10px]">
                    {inviteInfo.role === "ADMIN"
                      ? "Administrator"
                      : "Support Engineer"}
                  </Badge>
                </span>
              </div>
            ) : (
              <span>
                {inviteInfo.message || "Invalid or expired invitation code."}
              </span>
            )}
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="register-fullName">Full Name</Label>
          <Input
            id="register-fullName"
            placeholder="e.g. Jane Doe"
            {...register("fullName")}
            autoComplete="name"
            aria-invalid={Boolean(errors.fullName)}
          />
          {errors.fullName?.message && (
            <p className="text-[11px] text-rose-600 dark:text-rose-400">
              {errors.fullName.message}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="register-email">Email Address</Label>
          <Input
            id="register-email"
            type="email"
            placeholder="name@company.com"
            {...register("email")}
            autoComplete="email"
            aria-invalid={Boolean(errors.email)}
          />
          {errors.email?.message && (
            <p className="text-[11px] text-rose-600 dark:text-rose-400">
              {errors.email.message}
            </p>
          )}
          <AnimatePresence mode="wait">
            {emailTypoSuggestion ? (
              <motion.div
                key="email-typo-suggestion"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-200"
              >
                <span>
                  Did you mean <strong className="font-mono">{emailTypoSuggestion}</strong>?
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setValue("email", emailTypoSuggestion, { shouldValidate: true })
                  }
                  className="font-semibold underline hover:text-amber-950 dark:hover:text-white cursor-pointer shrink-0"
                >
                  Apply fix
                </button>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="register-password">Password</Label>
          <div className="relative">
            <Input
              id="register-password"
              type={showPassword ? "text" : "password"}
              placeholder="Minimum 6 characters"
              {...register("password")}
              autoComplete="new-password"
              aria-invalid={Boolean(errors.password)}
              className="pr-10"
            />
            <button
              type="button"
              disabled={isFormLocked}
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer disabled:cursor-not-allowed"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {errors.password?.message && (
            <p className="text-[11px] text-rose-600 dark:text-rose-400">
              {errors.password.message}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="register-confirmPassword">Confirm Password</Label>
          <div className="relative">
            <Input
              id="register-confirmPassword"
              type={showConfirmPassword ? "text" : "password"}
              placeholder="Re-enter your password"
              {...register("confirmPassword")}
              autoComplete="new-password"
              aria-invalid={Boolean(errors.confirmPassword)}
              className="pr-10"
            />
            <button
              type="button"
              disabled={isFormLocked}
              onClick={() => setShowConfirmPassword((prev) => !prev)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer disabled:cursor-not-allowed"
              aria-label={showConfirmPassword ? "Hide password" : "Show password"}
            >
              {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {errors.confirmPassword?.message && (
            <p className="text-[11px] text-rose-600 dark:text-rose-400">
              {errors.confirmPassword.message}
            </p>
          )}
        </div>

        {/* Staff invitation code toggle (Invite-only mechanism) */}
        <div className="pt-1">
          {!showInviteInput ? (
            <button
              type="button"
              disabled={isFormLocked}
              onClick={() => setShowInviteInput(true)}
              className="text-xs text-spruce-600 hover:text-spruce-800 dark:text-spruce-300 dark:hover:text-spruce-100 hover:underline font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:no-underline"
            >
              Have an IT staff invitation code?
            </button>
          ) : (
            <div className="space-y-2 p-3.5 rounded-lg bg-spruce-50 dark:bg-spruce-950/80 border border-spruce-200 dark:border-spruce-800">
              <div className="flex items-center justify-between">
                <Label
                  htmlFor="register-inviteCode"
                  className="text-xs font-semibold text-spruce-900 dark:text-spruce-200"
                >
                  Staff Invitation Code
                </Label>
                <button
                  type="button"
                  disabled={isFormLocked}
                  onClick={() => {
                    setShowInviteInput(false);
                    setValue("inviteCode", "");
                    setInviteInfo(null);
                  }}
                  className="text-[11px] text-spruce-400 hover:text-spruce-600 dark:text-spruce-400 dark:hover:text-spruce-200 cursor-pointer disabled:cursor-not-allowed"
                >
                  Cancel
                </button>
              </div>
              <div className="flex gap-2">
                <Input
                  id="register-inviteCode"
                  placeholder="e.g. inv_xxxxxxxxxxxx"
                  {...register("inviteCode")}
                  className="text-xs h-8"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => onVerifyInvite(watchedInviteCode)}
                  disabled={isFormLocked || isVerifyingInvite || !watchedInviteCode.trim()}
                  className="text-xs h-8 shrink-0"
                >
                  {isVerifyingInvite ? "Checking..." : "Apply"}
                </Button>
              </div>
              <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                IT Support Engineers and Administrators must be invited by an IT
                Administrator.
              </p>
            </div>
          )}
        </div>

        {requiresTurnstile && turnstileSiteKey ? (
          <div className="pt-1">
            <TurnstileWidget
              ref={turnstileRef}
              siteKey={turnstileSiteKey}
              action="register"
              onVerify={(token) => {
                onTurnstileVerify?.(token);
              }}
              onExpire={() => {
                onTurnstileExpire?.();
              }}
              onError={() => {
                onTurnstileExpire?.();
                onTurnstileError?.();
              }}
            />
          </div>
        ) : null}
      </CardContent>

      <CardFooter className="flex flex-col gap-4">
        <Button
          type="submit"
          className="w-full h-11"
          disabled={isFormLocked || missingTurnstileToken}
        >
          {isSubmitting ? (
            <div className="flex items-center justify-center gap-2">
              <span className="h-4 w-4 rounded-full border-2 border-white/30 border-t-white animate-orbit" />
              <span>Creating Account...</span>
            </div>
          ) : inviteInfo?.valid ? (
            "Activate Staff Account"
          ) : (
            "Create Customer Account"
          )}
        </Button>
      </CardFooter>
      </fieldset>
    </form>
  );
}
