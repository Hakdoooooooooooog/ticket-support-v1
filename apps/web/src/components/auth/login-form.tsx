"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, ReactNode } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Eye, EyeOff } from "lucide-react";
import { CardContent, CardFooter } from "@ui/card";
import { Input } from "@ui/input";
import { Label } from "@ui/label";
import { Button } from "@ui/button";
import { AnimatePresence, motion } from "framer-motion";
import type { TurnstileWidgetHandle } from "./turnstile-widget";

const TurnstileWidget = dynamic(
  () => import("./turnstile-widget").then((mod) => mod.TurnstileWidget),
  { ssr: false },
);

export const loginFormSchema = z.object({
  email: z.email({ message: "Must be a valid email address" }),
  password: z.string().min(1, { message: "Password is required" }),
});

export type LoginFormValues = z.infer<typeof loginFormSchema>;

export interface LoginFormProps {
  initialEmail?: string;
  initialPassword?: string;
  error: string | null;
  isSubmitting: boolean;
  isDemoMode?: boolean;
  isConfigLoading?: boolean;
  onSubmit: (values: LoginFormValues) => void;
  onForgotPassword?: () => void;
  turnstileSiteKey?: string | null;
  turnstileEnabled?: boolean;
  cfToken?: string | null;
  turnstileResetKey?: number;
  onTurnstileVerify?: (token: string) => void;
  onTurnstileExpire?: () => void;
  onTurnstileError?: () => void;
  children?: ReactNode;
}

export function isLoginFormDisabled(params: {
  isDemoMode?: boolean;
  isConfigLoading?: boolean;
  isSubmitting?: boolean;
}): boolean {
  return Boolean(
    params.isDemoMode || params.isConfigLoading || params.isSubmitting,
  );
}

export function LoginForm({
  initialEmail = "",
  initialPassword = "",
  error,
  isSubmitting,
  isDemoMode = false,
  isConfigLoading = false,
  onSubmit,
  onForgotPassword,
  turnstileSiteKey,
  turnstileEnabled = false,
  cfToken,
  turnstileResetKey = 0,
  onTurnstileVerify,
  onTurnstileExpire,
  onTurnstileError,
  children,
}: LoginFormProps) {
  const [showPassword, setShowPassword] = useState(false);
  const turnstileRef = useRef<TurnstileWidgetHandle>(null);
  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: {
      email: initialEmail,
      password: initialPassword,
    },
  });

  useEffect(() => {
    setValue("email", initialEmail);
  }, [initialEmail, setValue]);

  useEffect(() => {
    setValue("password", initialPassword);
  }, [initialPassword, setValue]);

  useEffect(() => {
    if (turnstileResetKey > 0) {
      turnstileRef.current?.reset();
    }
  }, [turnstileResetKey]);

  const isFormLocked = isLoginFormDisabled({
    isDemoMode,
    isConfigLoading,
    isSubmitting,
  });
  const requiresTurnstile = Boolean(
    !isDemoMode && turnstileEnabled && turnstileSiteKey,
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
      <CardContent className="space-y-4">
        <fieldset disabled={isFormLocked} className="space-y-4 disabled:opacity-65">
        <AnimatePresence mode="wait">
          {error ? (
            <motion.div
              key="login-error"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="p-3 text-xs font-medium rounded-xl bg-rose-50/90 text-rose-800 border border-rose-200 dark:bg-rose-950/50 dark:text-rose-200 dark:border-rose-800"
            >
              {error}
            </motion.div>
          ) : null}
        </AnimatePresence>

        <div className="space-y-1.5">
          <Label htmlFor="login-email">Email Address</Label>
          <Input
            id="login-email"
            type="email"
            placeholder="name@company.com"
            disabled={isFormLocked}
            {...register("email")}
            autoComplete="email"
            aria-invalid={Boolean(errors.email)}
          />
          {errors.email?.message && (
            <p className="text-[11px] text-rose-600 dark:text-rose-400">
              {errors.email.message}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="login-password">Password</Label>
            {onForgotPassword && !isDemoMode && (
              <button
                type="button"
                disabled={isFormLocked}
                onClick={onForgotPassword}
                className="text-xs text-spruce-600 dark:text-spruce-400 hover:underline font-medium"
              >
                Forgot password?
              </button>
            )}
          </div>
          <div className="relative">
            <Input
              id="login-password"
              type={showPassword ? "text" : "password"}
              placeholder="Enter your password"
              disabled={isFormLocked}
              {...register("password")}
              autoComplete="current-password"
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

        {requiresTurnstile && turnstileSiteKey ? (
          <div className="pt-1">
            <TurnstileWidget
              ref={turnstileRef}
              siteKey={turnstileSiteKey}
              action="login"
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
        </fieldset>
      </CardContent>

      <CardFooter className="flex flex-col gap-4">
        <fieldset disabled={isFormLocked} className="w-full disabled:opacity-65">
          <Button
            type="submit"
            className="w-full h-11"
            disabled={isFormLocked || missingTurnstileToken}
          >
            {isSubmitting ? (
              <div className="flex items-center justify-center gap-2">
                <span className="h-4 w-4 rounded-full border-2 border-white/30 border-t-white animate-orbit" />
                <span>Authenticating...</span>
              </div>
            ) : (
              "Sign In"
            )}
          </Button>
        </fieldset>
        {children}
      </CardFooter>
    </form>
  );
}
