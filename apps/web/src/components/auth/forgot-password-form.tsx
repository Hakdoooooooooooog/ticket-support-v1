'use client';

import dynamic from 'next/dynamic';
import React, { useState, useEffect, useRef } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { motion, AnimatePresence } from 'framer-motion';
import { KeyRound, ArrowLeft, AlertCircle, Lock, Mail, RefreshCw, Eye, EyeOff } from 'lucide-react';
import {
  useAuthControllerForgotPassword,
  useAuthControllerResetPassword,
} from '../../api/endpoints/authentication/authentication';
import { OtpCodeInput } from './otp-code-input';
import type { TurnstileWidgetHandle } from './turnstile-widget';
import { toast } from '../../store/toast.store';

const TurnstileWidget = dynamic(
  () => import('./turnstile-widget').then((mod) => mod.TurnstileWidget),
  { ssr: false },
);

export const forgotPasswordStep1Schema = z.object({
  email: z.email({ message: 'Please enter a valid email address.' }),
});

export const forgotPasswordStep2Schema = z
  .object({
    code: z.string().trim().regex(/^\d{6}$/, 'Please enter the full 6-digit reset code.'),
    newPassword: z.string().min(6, { message: 'Password must be at least 6 characters.' }),
    confirmPassword: z.string().min(1, { message: 'Please confirm your password.' }),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

export type ForgotPasswordStep1Values = z.infer<typeof forgotPasswordStep1Schema>;
export type ForgotPasswordStep2Values = z.infer<typeof forgotPasswordStep2Schema>;

interface ForgotPasswordFormProps {
  onBackToLogin: () => void;
  turnstileSiteKey?: string | null;
  turnstileEnabled?: boolean;
}

export function ForgotPasswordForm({
  onBackToLogin,
  turnstileSiteKey,
  turnstileEnabled = false,
}: ForgotPasswordFormProps) {
  const [step, setStep] = useState<1 | 2>(1);
  const [submittedEmail, setSubmittedEmail] = useState('');
  const [cfToken, setCfToken] = useState<string | null>(null);
  const turnstileRef = useRef<TurnstileWidgetHandle>(null);

  const [countdown, setCountdown] = useState(60);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const formStep1 = useForm<ForgotPasswordStep1Values>({
    resolver: zodResolver(forgotPasswordStep1Schema),
    defaultValues: { email: '' },
  });

  const formStep2 = useForm<ForgotPasswordStep2Values>({
    resolver: zodResolver(forgotPasswordStep2Schema),
    defaultValues: { code: '', newPassword: '', confirmPassword: '' },
  });

  const forgotMutation = useAuthControllerForgotPassword({
    mutation: {
      meta: { suppressGlobalToast: true },
    },
  });

  const resetMutation = useAuthControllerResetPassword({
    mutation: {
      meta: { suppressGlobalToast: true },
    },
  });

  const watchedEmail = formStep1.watch('email') || '';
  const isDemoUser = watchedEmail.toLowerCase().trim().endsWith('@ticketsupport.local');

  const requiresTurnstile = Boolean(turnstileEnabled && turnstileSiteKey && !isDemoUser);

  useEffect(() => {
    if (step !== 2 || countdown <= 0) return;
    const timer = setInterval(() => {
      setCountdown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [step, countdown]);

  const onStep1Submit = async (values: ForgotPasswordStep1Values) => {
    if (requiresTurnstile && !cfToken && !isDemoUser) {
      setErrorMessage('Please complete the security bot verification.');
      return;
    }

    setErrorMessage(null);

    try {
      const res = await forgotMutation.mutateAsync({
        data: {
          email: values.email.toLowerCase(),
          cfTurnstileToken: cfToken || undefined,
        },
      });

      setSubmittedEmail(values.email.toLowerCase());
      setCountdown((res as any)?.retryAfterSeconds || 60);
      setStep(2);
      toast.info('If that email is registered, a 6-digit reset code has been sent.');
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        'Failed to request password reset code.';
      setErrorMessage(msg);
      setCfToken(null);
      turnstileRef.current?.reset();
      toast.error(msg);
    }
  };

  const onStep2Submit = async (values: ForgotPasswordStep2Values) => {
    setErrorMessage(null);

    try {
      const res = await resetMutation.mutateAsync({
        data: {
          email: submittedEmail,
          code: values.code.trim(),
          newPassword: values.newPassword,
        },
      });

      toast.success((res as any)?.message || 'Password reset successfully! Please sign in.');
      onBackToLogin();
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        'Invalid or expired reset code. Please try again.';
      setErrorMessage(msg);
      toast.error(msg);
    }
  };

  const handleResendOtp = async () => {
    if (countdown > 0 || forgotMutation.isPending) return;

    if (requiresTurnstile) {
      setCfToken(null);
      setStep(1);
      toast.info('Please complete the verification check to resend your reset code.');
      return;
    }

    try {
      const res = await forgotMutation.mutateAsync({
        data: {
          email: submittedEmail,
        },
      });

      setCountdown((res as any)?.retryAfterSeconds || 60);
      toast.info('New password reset code dispatched.');
    } catch (err: any) {
      const msg = err?.response?.data?.message || 'Failed to resend code.';
      toast.error(msg);
    }
  };

  return (
    <div className="space-y-6">
      <div className="text-center space-y-2">
        <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-spruce-50 dark:bg-spruce-950/60 border border-spruce-200 dark:border-spruce-800 text-spruce-600 dark:text-spruce-400 mb-1">
          <KeyRound className="h-6 w-6" />
        </div>
        <h3 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          {step === 1 ? 'Reset your password' : 'Enter reset code'}
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
          {step === 1
            ? 'Enter your account email and we will send you a 6-digit password reset code.'
            : `Enter the 6-digit code sent to ${submittedEmail} and choose your new password.`}
        </p>
      </div>

      <AnimatePresence mode="wait">
        {errorMessage ||
        formStep1.formState.errors.email?.message ||
        formStep2.formState.errors.code?.message ||
        formStep2.formState.errors.newPassword?.message ||
        formStep2.formState.errors.confirmPassword?.message ? (
          <motion.div
            key="error-alert"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50/90 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/80 text-rose-800 dark:text-rose-200 text-xs"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
            <div className="flex-1">
              {errorMessage ||
                formStep1.formState.errors.email?.message ||
                formStep2.formState.errors.code?.message ||
                formStep2.formState.errors.newPassword?.message ||
                formStep2.formState.errors.confirmPassword?.message}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <AnimatePresence mode="wait">
        {step === 1 ? (
          <motion.form
            key="step-1-form"
            initial={{ opacity: 0, x: -16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 16 }}
            onSubmit={formStep1.handleSubmit(onStep1Submit)}
            className="space-y-4"
          >
            <div className="space-y-1.5">
              <label
                htmlFor="reset-email"
                className="text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Email Address
              </label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  id="reset-email"
                  type="email"
                  placeholder="name@company.com"
                  {...formStep1.register('email')}
                  className="w-full h-10 pl-10 pr-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-spruce-500 focus:ring-2 focus:ring-spruce-400/30"
                />
              </div>
            </div>

            {requiresTurnstile && turnstileSiteKey ? (
              <TurnstileWidget
                ref={turnstileRef}
                siteKey={turnstileSiteKey}
                action="forgot-password"
                onVerify={(token) => {
                  setCfToken(token);
                  if (errorMessage) setErrorMessage(null);
                }}
                onError={() => {
                  setCfToken(null);
                  setErrorMessage('Bot security check encountered an error.');
                }}
                onExpire={() => setCfToken(null)}
              />
            ) : null}

            <button
              type="submit"
              disabled={forgotMutation.isPending || (requiresTurnstile && !cfToken)}
              className="w-full h-11 flex items-center justify-center gap-2 rounded-xl bg-spruce-600 hover:bg-spruce-700 active:bg-spruce-800 text-white font-medium text-sm shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-spruce-500/50 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {forgotMutation.isPending ? (
                <>
                  <span className="h-4 w-4 rounded-full border-2 border-white/30 border-t-white animate-orbit" />
                  <span>Sending code...</span>
                </>
              ) : (
                <span>Send Reset Code</span>
              )}
            </button>
          </motion.form>
        ) : (
          <motion.form
            key="step-2-form"
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -16 }}
            onSubmit={formStep2.handleSubmit(onStep2Submit)}
            className="space-y-4"
          >
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block text-center">
                6-Digit Reset Code
              </label>
              <Controller
                name="code"
                control={formStep2.control}
                render={({ field }) => (
                  <OtpCodeInput
                    value={field.value}
                    onChange={(val) => {
                      field.onChange(val);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    disabled={resetMutation.isPending}
                    hasError={Boolean(errorMessage || formStep2.formState.errors.code)}
                  />
                )}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="new-password"
                className="text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                New Password
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  id="new-password"
                  type={showNewPassword ? 'text' : 'password'}
                  placeholder="••••••••••••"
                  {...formStep2.register('newPassword')}
                  className="w-full h-10 pl-10 pr-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-spruce-500 focus:ring-2 focus:ring-spruce-400/30"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                  aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                >
                  {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="confirm-password"
                className="text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                Confirm New Password
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  id="confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  placeholder="••••••••••••"
                  {...formStep2.register('confirmPassword')}
                  className="w-full h-10 pl-10 pr-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-spruce-500 focus:ring-2 focus:ring-spruce-400/30"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                  aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={resetMutation.isPending || formStep2.watch('code').length !== 6}
              className="w-full h-11 flex items-center justify-center gap-2 rounded-xl bg-spruce-600 hover:bg-spruce-700 active:bg-spruce-800 text-white font-medium text-sm shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-spruce-500/50 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {resetMutation.isPending ? (
                <>
                  <span className="h-4 w-4 rounded-full border-2 border-white/30 border-t-white animate-orbit" />
                  <span>Resetting password...</span>
                </>
              ) : (
                <span>Reset Password & Sign In</span>
              )}
            </button>

            <div className="text-center pt-1 text-xs text-slate-500 dark:text-slate-400">
              {countdown > 0 ? (
                <span>Resend code in {countdown}s</span>
              ) : (
                <button
                  type="button"
                  onClick={handleResendOtp}
                  disabled={forgotMutation.isPending}
                  className="font-medium text-spruce-600 hover:text-spruce-700 dark:text-spruce-400 hover:underline inline-flex items-center gap-1 focus:outline-none"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Resend code</span>
                </button>
              )}
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      <div className="text-center pt-2">
        <button
          type="button"
          onClick={onBackToLogin}
          className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 transition-colors focus:outline-none"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to sign in</span>
        </button>
      </div>
    </div>
  );
}
