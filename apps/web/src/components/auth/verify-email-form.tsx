'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { motion, AnimatePresence } from 'framer-motion';
import { Mail, ArrowLeft, RefreshCw, AlertCircle, CheckCircle2 } from 'lucide-react';
import {
  useAuthControllerVerifyEmail,
  useAuthControllerResendVerification,
} from '../../api/endpoints/authentication/authentication';
import { OtpCodeInput } from './otp-code-input';
import { toast } from '../../store/toast.store';
import { useAuthStore } from '../../store/auth.store';

const verifyEmailFormSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Please enter the full 6-digit verification code.'),
});

type VerifyEmailFormValues = z.infer<typeof verifyEmailFormSchema>;

interface VerifyEmailFormProps {
  email: string;
  onSuccess?: () => void;
  onBackToLogin: () => void;
  onEditRegistration?: () => void;
  initialRetryAfter?: number;
}

export function VerifyEmailForm({
  email,
  onSuccess,
  onBackToLogin,
  onEditRegistration,
  initialRetryAfter = 60,
}: VerifyEmailFormProps) {
  const [countdown, setCountdown] = useState(initialRetryAfter);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const submittingRef = useRef(false);

  const setSession = useAuthStore((state) => state.setSession);

  const {
    control,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<VerifyEmailFormValues>({
    resolver: zodResolver(verifyEmailFormSchema),
    defaultValues: {
      code: '',
    },
  });

  const verifyEmailMutation = useAuthControllerVerifyEmail({
    mutation: {
      meta: { suppressGlobalToast: true },
    },
  });

  const resendMutation = useAuthControllerResendVerification({
    mutation: {
      meta: { suppressGlobalToast: true },
    },
  });

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setInterval(() => {
      setCountdown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [countdown]);

  const onValidSubmit = async (values: VerifyEmailFormValues) => {
    if (submittingRef.current || verifyEmailMutation.isPending) return;
    submittingRef.current = true;
    setErrorMessage(null);

    try {
      const res = await verifyEmailMutation.mutateAsync({
        data: {
          email,
          code: values.code,
        },
      });

      if (res && (res as any).accessToken && (res as any).user) {
        setSession({ accessToken: (res as any).accessToken, user: (res as any).user });
        toast.success('Email verified successfully! Welcome.');
        if (onSuccess) onSuccess();
      } else {
        toast.success((res as any)?.message || 'Email verified successfully.');
        onBackToLogin();
      }
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        'Invalid or expired verification code. Please check your code or request a new one.';
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      submittingRef.current = false;
    }
  };

  const handleResend = async () => {
    if (countdown > 0 || resendMutation.isPending) return;

    setErrorMessage(null);
    setStatusMessage(null);
    setValue('code', '');

    try {
      const res = await resendMutation.mutateAsync({
        data: { email },
      });

      const nextCooldown = (res as any)?.retryAfterSeconds || 60;
      setCountdown(nextCooldown);
      setStatusMessage('A new 6-digit code has been dispatched to your email.');
      toast.info('New verification code sent to your email.');
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        'Failed to resend code. Please try again.';
      setErrorMessage(msg);
      toast.error(msg);
    }
  };

  const currentCode = watch('code');

  return (
    <div className="space-y-6">
      <div className="text-center space-y-2">
        <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400 mb-1">
          <Mail className="h-6 w-6" />
        </div>
        <h3 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Verify your email
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
          We sent a 6-digit verification code to{' '}
          <span className="font-semibold text-slate-800 dark:text-slate-200 break-all">
            {email}
          </span>
        </p>
      </div>

      <AnimatePresence mode="wait">
        {errorMessage || errors.code?.message ? (
          <motion.div
            key="error-alert"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50/90 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/80 text-rose-800 dark:text-rose-200 text-xs"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
            <div className="flex-1">{errorMessage || errors.code?.message}</div>
          </motion.div>
        ) : null}

        {statusMessage ? (
          <motion.div
            key="status-alert"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50/90 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/80 text-emerald-800 dark:text-emerald-200 text-xs"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
            <div className="flex-1">{statusMessage}</div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <form onSubmit={handleSubmit(onValidSubmit)} className="space-y-6">
        <div className="py-2">
          <Controller
            name="code"
            control={control}
            render={({ field }) => (
              <OtpCodeInput
                value={field.value}
                onChange={(val) => {
                  field.onChange(val);
                  if (errorMessage) setErrorMessage(null);
                }}
                onComplete={(fullCode) => {
                  setValue('code', fullCode);
                  handleSubmit(onValidSubmit)();
                }}
                disabled={verifyEmailMutation.isPending}
                hasError={Boolean(errorMessage || errors.code)}
              />
            )}
          />
        </div>

        <button
          type="submit"
          disabled={currentCode.length !== 6 || verifyEmailMutation.isPending}
          className="w-full h-11 flex items-center justify-center gap-2 rounded-xl bg-spruce-600 hover:bg-spruce-700 active:bg-spruce-800 text-white font-medium text-sm shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-spruce-500/50 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {verifyEmailMutation.isPending ? (
            <>
              <span className="h-4 w-4 rounded-full border-2 border-white/30 border-t-white animate-orbit" />
              <span>Verifying code...</span>
            </>
          ) : (
            <span>Verify & Continue</span>
          )}
        </button>
      </form>

      <div className="space-y-4 pt-1 text-center">
        <div className="text-xs text-slate-500 dark:text-slate-400">
          Didn&apos;t receive a code?{' '}
          {countdown > 0 ? (
            <span className="font-medium text-slate-400 dark:text-slate-500">
              Resend in {countdown}s
            </span>
          ) : (
            <button
              type="button"
              onClick={handleResend}
              disabled={resendMutation.isPending}
              className="font-medium text-spruce-600 hover:text-spruce-700 dark:text-spruce-400 hover:underline inline-flex items-center gap-1 focus:outline-none"
            >
              {resendMutation.isPending ? (
                <>
                  <RefreshCw className="h-3 w-3 animate-spin" />
                  <span>Sending...</span>
                </>
              ) : (
                <span>Resend code</span>
              )}
            </button>
          )}
        </div>

        <div className="flex items-center justify-center gap-4">
          {onEditRegistration && (
            <button
              type="button"
              onClick={onEditRegistration}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-spruce-600 hover:text-spruce-700 dark:text-spruce-400 hover:underline transition-colors focus:outline-none cursor-pointer"
            >
              <span>Wrong email? Edit registration</span>
            </button>
          )}
          <button
            type="button"
            onClick={onBackToLogin}
            className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 transition-colors focus:outline-none cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to sign in</span>
          </button>
        </div>
      </div>
    </div>
  );
}
