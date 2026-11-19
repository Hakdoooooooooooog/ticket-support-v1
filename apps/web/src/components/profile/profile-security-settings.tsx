'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Mail,
  Lock,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  RotateCcw,
  Loader2,
  XCircle,
  Download,
  Trash2,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@ui/card';
import { Button } from '@ui/button';
import { Input } from '@ui/input';
import { Label } from '@ui/label';
import { OtpCodeInput } from '@components/auth/otp-code-input';
import {
  authControllerExportMyData,
  useAuthControllerRequestEmailChange,
  useAuthControllerVerifyEmailChange,
  useAuthControllerCancelEmailChange,
  useAuthControllerRequestPasswordChange,
  useAuthControllerVerifyPasswordChange,
  useAuthControllerDeleteMyAccount,
} from '@api/endpoints/authentication/authentication';
import { useAuthStore } from '@store/auth.store';
import { toast } from '@store/toast.store';
import { AuthUser, sanitizeAuthUser } from '@lib/helpers';
import { useSandboxMode, DEMO_PERSONAS } from '@lib/demo-showcase';

// Zod schemas for Profile Email Change
const requestEmailChangeSchema = z.object({
  newEmail: z.string().email('Please enter a valid email address.').trim(),
  currentPassword: z.string().min(1, 'Current password is required.'),
});

const verifyEmailChangeSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Please enter the full 6-digit code.'),
});

// Zod schema for Profile Password Change
const verifyPasswordChangeSchema = z
  .object({
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'Please enter the full 6-digit code.'),
    newPassword: z
      .string()
      .min(8, 'New password must be at least 8 characters.'),
    confirmPassword: z.string().min(1, 'Please confirm your new password.'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

type RequestEmailChangeValues = z.infer<typeof requestEmailChangeSchema>;
type VerifyEmailChangeValues = z.infer<typeof verifyEmailChangeSchema>;
type VerifyPasswordChangeValues = z.infer<typeof verifyPasswordChangeSchema>;

interface ProfileSecuritySettingsProps {
  user: AuthUser | null;
}

export function ProfileSecuritySettings({ user }: ProfileSecuritySettingsProps) {
  const router = useRouter();
  const { isSandboxEnabled } = useSandboxMode();
  const isDemo =
    isSandboxEnabled ||
    user?.isDemo === true ||
    Boolean(user?.email?.toLowerCase().endsWith('.local')) ||
    DEMO_PERSONAS.some(
      (p) => p.email.toLowerCase() === user?.email?.toLowerCase(),
    );

  // =========================================================================
  // EMAIL CHANGE STATE & MUTATIONS
  // =========================================================================
  const [emailStep, setEmailStep] = useState<1 | 2>(
    user?.pendingEmail ? 2 : 1,
  );
  const [pendingEmailTarget, setPendingEmailTarget] = useState<string>(
    user?.pendingEmail || '',
  );
  const [emailCountdown, setEmailCountdown] = useState(0);
  const [cachedCurrentPassword, setCachedCurrentPassword] = useState('');
  const [showEmailCurrentPassword, setShowEmailCurrentPassword] = useState(false);
  const [emailErrorMessage, setEmailErrorMessage] = useState<string | null>(null);
  const [isExportingData, setIsExportingData] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteErrorMessage, setDeleteErrorMessage] = useState<string | null>(null);

  const deleteAccountMutation = useAuthControllerDeleteMyAccount();

  const requestEmailMutation = useAuthControllerRequestEmailChange();
  const verifyEmailMutation = useAuthControllerVerifyEmailChange();
  const cancelEmailMutation = useAuthControllerCancelEmailChange();

  const emailFormStep1 = useForm<RequestEmailChangeValues>({
    resolver: zodResolver(requestEmailChangeSchema),
    defaultValues: { newEmail: '', currentPassword: '' },
  });

  const emailFormStep2 = useForm<VerifyEmailChangeValues>({
    resolver: zodResolver(verifyEmailChangeSchema),
    defaultValues: { code: '' },
  });

  // Countdown timer for email OTP
  useEffect(() => {
    if (emailCountdown <= 0) return;
    const timer = setInterval(() => {
      setEmailCountdown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [emailCountdown]);

  // Sync pendingEmail if user updates
  useEffect(() => {
    if (user?.pendingEmail) {
      setPendingEmailTarget(user.pendingEmail);
      setEmailStep(2);
    }
  }, [user?.pendingEmail]);

  const onRequestEmailSubmit = async (values: RequestEmailChangeValues) => {
    setEmailErrorMessage(null);
    try {
      const res = await requestEmailMutation.mutateAsync({
        data: {
          newEmail: values.newEmail,
          currentPassword: values.currentPassword,
        },
      });
      setCachedCurrentPassword(values.currentPassword);
      setPendingEmailTarget(values.newEmail);
      setEmailCountdown(res.retryAfterSeconds || 60);
      setEmailStep(2);
      toast.info('Verification code sent to your new email address.');
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        'Failed to request email change. Please check your current password.';
      setEmailErrorMessage(msg);
      toast.error(msg);
    }
  };

  const onVerifyEmailSubmit = async (values: VerifyEmailChangeValues) => {
    if (verifyEmailMutation.isPending) return;
    setEmailErrorMessage(null);
    try {
      const res = await verifyEmailMutation.mutateAsync({
        data: {
          code: values.code,
        },
      });

      const sanitized = sanitizeAuthUser(res?.user);
      if (sanitized && res?.accessToken) {
        useAuthStore.getState().setSession({
          accessToken: res.accessToken,
          user: sanitized,
        });
      }

      toast.success(res.message || 'Email address updated successfully.');
      emailFormStep1.reset();
      emailFormStep2.reset();
      setCachedCurrentPassword('');
      setPendingEmailTarget('');
      setEmailStep(1);
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        'Invalid or expired verification code.';
      setEmailErrorMessage(msg);
      toast.error(msg);
    }
  };

  const onCancelEmailChange = async () => {
    try {
      await cancelEmailMutation.mutateAsync();
      emailFormStep1.reset();
      emailFormStep2.reset();
      setCachedCurrentPassword('');
      setPendingEmailTarget('');
      setEmailStep(1);
      setEmailErrorMessage(null);
      toast.info('Pending email change cancelled.');
    } catch (err: any) {
      const msg = err?.response?.data?.message || 'Failed to cancel email change.';
      toast.error(msg);
    }
  };

  const onResendEmailCode = async () => {
    if (emailCountdown > 0 || !pendingEmailTarget) return;
    try {
      const currentPass =
        cachedCurrentPassword || emailFormStep1.getValues('currentPassword');
      if (!currentPass) {
        toast.info('Please enter your current password to authorize resending.');
        setEmailStep(1);
        return;
      }
      const res = await requestEmailMutation.mutateAsync({
        data: {
          newEmail: pendingEmailTarget,
          currentPassword: currentPass,
        },
      });
      setEmailCountdown(res.retryAfterSeconds || 60);
      toast.info('A fresh verification code has been dispatched.');
    } catch (err: any) {
      const msg = err?.response?.data?.message || 'Failed to resend code.';
      toast.error(msg);
    }
  };

  // =========================================================================
  // PASSWORD CHANGE STATE & MUTATIONS (2-Step Adapted Pipeline)
  // =========================================================================
  const [passwordStep, setPasswordStep] = useState<1 | 2>(1);
  const [passwordCountdown, setPasswordCountdown] = useState(0);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordErrorMessage, setPasswordErrorMessage] = useState<string | null>(
    null,
  );

  const requestPasswordMutation = useAuthControllerRequestPasswordChange();
  const verifyPasswordMutation = useAuthControllerVerifyPasswordChange();

  const passwordForm = useForm<VerifyPasswordChangeValues>({
    resolver: zodResolver(verifyPasswordChangeSchema),
    defaultValues: { code: '', newPassword: '', confirmPassword: '' },
  });

  // Countdown timer for password OTP
  useEffect(() => {
    if (passwordCountdown <= 0) return;
    const timer = setInterval(() => {
      setPasswordCountdown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [passwordCountdown]);

  const onRequestPasswordCode = async () => {
    setPasswordErrorMessage(null);
    try {
      const res = await requestPasswordMutation.mutateAsync();
      setPasswordCountdown(res.retryAfterSeconds || 60);
      setPasswordStep(2);
      toast.info('6-digit verification code sent to your email.');
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        'Failed to request verification code.';
      setPasswordErrorMessage(msg);
      toast.error(msg);
    }
  };

  const onVerifyPasswordSubmit = async (values: VerifyPasswordChangeValues) => {
    if (verifyPasswordMutation.isPending) return;
    setPasswordErrorMessage(null);
    try {
      const res = await verifyPasswordMutation.mutateAsync({
        data: {
          code: values.code,
          newPassword: values.newPassword,
        },
      });

      const sanitized = sanitizeAuthUser(res?.user);
      if (sanitized && res?.accessToken) {
        useAuthStore.getState().setSession({
          accessToken: res.accessToken,
          user: sanitized,
        });
      }

      toast.success(res.message || 'Password changed successfully.');
      passwordForm.reset();
      setPasswordStep(1);
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        'Failed to update password. Code may be invalid or expired.';
      setPasswordErrorMessage(msg);
      toast.error(msg);
    }
  };

  const handleExportMyData = async () => {
    setIsExportingData(true);
    try {
      const payload = await authControllerExportMyData();
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      const dateStr = new Date().toISOString().slice(0, 10);
      anchor.href = url;
      anchor.download = `ticketsupport-data-export-${dateStr}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      toast.success('Your personal data export has been downloaded.');
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message ||
          err?.message ||
          'Failed to export your personal data.',
      );
    } finally {
      setIsExportingData(false);
    }
  };

  const handleDeleteMyAccount = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    setDeleteErrorMessage(null);
    if (!deletePassword.trim()) {
      setDeleteErrorMessage('Current password is required to confirm account erasure.');
      return;
    }
    try {
      const res = await deleteAccountMutation.mutateAsync({
        data: { currentPassword: deletePassword },
      });
      toast.success(res.message || 'Your account has been anonymized.');
      await useAuthStore.getState().clearSession();
      router.replace('/');
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        'Failed to anonymize account. Please verify your password.';
      setDeleteErrorMessage(msg);
      toast.error(msg);
    }
  };

  return (
    <div className="space-y-6">
      {/* ================================================================= */}
      {/* DEMO ACCOUNT LOCKOUT CALLOUT                                       */}
      {/* ================================================================= */}
      {isDemo && (
        <Card className="border-amber-300 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30">
          <CardContent className="p-4 sm:p-5 flex items-start gap-3.5">
            <ShieldAlert className="size-5 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-xs sm:text-sm font-bold text-amber-900 dark:text-amber-200">
                Demo Account Credentials Protected
              </h3>
              <p className="text-xs text-amber-700 dark:text-amber-300 leading-relaxed">
                This account is designated as an evaluation demo account (<span className="font-mono">{user?.email}</span>). Credential modifications, including updating your registered email address and changing passwords, are locked to keep the shared playground accessible.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ================================================================= */}
      {/* SECTION 1: UPDATE EMAIL ADDRESS                                   */}
      {/* ================================================================= */}
      <Card className="border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900 shadow-xs">
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm font-semibold flex items-center gap-2 text-spruce-900 dark:text-spruce-100">
              <Mail className="size-4 text-spruce-600 dark:text-spruce-300" />
              Email Address &amp; Verification
            </CardTitle>
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60">
              <CheckCircle2 className="size-3" />
              Verified
            </span>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="p-3 rounded-lg bg-spruce-50/70 dark:bg-spruce-950/40 border border-spruce-200/60 dark:border-spruce-800/60 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-spruce-500 dark:text-spruce-400">
                Current Registered Email
              </p>
              <p className="text-xs sm:text-sm font-semibold text-spruce-900 dark:text-white truncate">
                {user?.email}
              </p>
            </div>
            {user?.pendingEmail && (
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                Change Pending
              </span>
            )}
          </div>

          <AnimatePresence mode="wait">
            {emailErrorMessage && (
              <motion.div
                key="email-error"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50/90 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/80 text-rose-800 dark:text-rose-200 text-xs"
              >
                <AlertCircle className="size-4 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
                <p className="flex-1">{emailErrorMessage}</p>
              </motion.div>
            )}
          </AnimatePresence>

          {!isDemo && emailStep === 1 && (
            <form
              onSubmit={(e: React.SubmitEvent<HTMLFormElement>) =>
                emailFormStep1.handleSubmit(onRequestEmailSubmit)(e)
              }
              className="space-y-4 pt-1"
            >
              <div>
                <Label htmlFor="newEmail" className="text-xs font-semibold">
                  New Email Address
                </Label>
                <div className="mt-1.5">
                  <Input
                    id="newEmail"
                    type="email"
                    placeholder="new.email@example.com"
                    {...emailFormStep1.register('newEmail')}
                    className="h-9 text-xs"
                  />
                </div>
                {emailFormStep1.formState.errors.newEmail && (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1">
                    {emailFormStep1.formState.errors.newEmail.message}
                  </p>
                )}
              </div>

              <div>
                <Label htmlFor="currentPassword" className="text-xs font-semibold">
                  Current Password (Authorize Change)
                </Label>
                <div className="mt-1.5 relative">
                  <Input
                    id="currentPassword"
                    type={showEmailCurrentPassword ? 'text' : 'password'}
                    placeholder="Enter current password"
                    {...emailFormStep1.register('currentPassword')}
                    className="h-9 text-xs pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowEmailCurrentPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-spruce-400 hover:text-spruce-600 dark:hover:text-spruce-200 cursor-pointer"
                  >
                    {showEmailCurrentPassword ? (
                      <EyeOff className="size-3.5" />
                    ) : (
                      <Eye className="size-3.5" />
                    )}
                  </button>
                </div>
                {emailFormStep1.formState.errors.currentPassword && (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1">
                    {emailFormStep1.formState.errors.currentPassword.message}
                  </p>
                )}
              </div>

              <div className="pt-2 flex justify-end">
                <Button
                  type="submit"
                  size="sm"
                  disabled={requestEmailMutation.isPending}
                  className="gap-2 text-xs"
                >
                  {requestEmailMutation.isPending ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Mail className="size-3.5" />
                  )}
                  Send Verification Code
                </Button>
              </div>
            </form>
          )}

          {!isDemo && emailStep === 2 && (
            <form
              onSubmit={(e: React.SubmitEvent<HTMLFormElement>) =>
                emailFormStep2.handleSubmit(onVerifyEmailSubmit)(e)
              }
              className="space-y-5 pt-1"
            >
              <div className="rounded-lg p-3 bg-spruce-50 dark:bg-spruce-950/40 border border-spruce-200 dark:border-spruce-800 text-xs text-spruce-700 dark:text-spruce-300">
                A 6-digit confirmation code was sent to{' '}
                <span className="font-semibold text-spruce-950 dark:text-white">
                  {pendingEmailTarget}
                </span>
                . Enter the code below to complete the address swap.
              </div>

              <div className="space-y-2">
                <Label className="text-xs font-semibold">
                  6-Digit Verification Code
                </Label>
                <Controller
                  control={emailFormStep2.control}
                  name="code"
                  render={({ field }) => (
                    <OtpCodeInput
                      value={field.value}
                      onChange={field.onChange}
                      onComplete={() => emailFormStep2.handleSubmit(onVerifyEmailSubmit)()}
                      disabled={verifyEmailMutation.isPending}
                      hasError={Boolean(emailFormStep2.formState.errors.code)}
                    />
                  )}
                />
                {emailFormStep2.formState.errors.code && (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1">
                    {emailFormStep2.formState.errors.code.message}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-3 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={onCancelEmailChange}
                  disabled={cancelEmailMutation.isPending || verifyEmailMutation.isPending}
                  className="text-xs gap-1.5"
                >
                  <XCircle className="size-3.5" />
                  Cancel Change
                </Button>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={onResendEmailCode}
                    disabled={emailCountdown > 0 || requestEmailMutation.isPending}
                    className="text-xs gap-1.5"
                  >
                    <RotateCcw className="size-3" />
                    {emailCountdown > 0 ? `Resend in ${emailCountdown}s` : 'Resend Code'}
                  </Button>

                  <Button
                    type="submit"
                    size="sm"
                    disabled={verifyEmailMutation.isPending}
                    className="gap-2 text-xs"
                  >
                    {verifyEmailMutation.isPending ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="size-3.5" />
                    )}
                    Confirm Email Change
                  </Button>
                </div>
              </div>
            </form>
          )}
        </CardContent>
      </Card>

      {/* ================================================================= */}
      {/* SECTION 2: PASSWORD SECURITY (2-STEP PIPELINE)                    */}
      {/* ================================================================= */}
      <Card className="border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900 shadow-xs">
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm font-semibold flex items-center gap-2 text-spruce-900 dark:text-spruce-100">
              <Lock className="size-4 text-spruce-600 dark:text-spruce-300" />
              Account Password
            </CardTitle>
            <span className="text-[11px] text-spruce-500 dark:text-spruce-400">
              2-Step OTP Protected
            </span>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <AnimatePresence mode="wait">
            {passwordErrorMessage && (
              <motion.div
                key="password-error"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50/90 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/80 text-rose-800 dark:text-rose-200 text-xs"
              >
                <AlertCircle className="size-4 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
                <p className="flex-1">{passwordErrorMessage}</p>
              </motion.div>
            )}
          </AnimatePresence>

          {!isDemo && passwordStep === 1 && (
            <div className="space-y-4">
              <p className="text-xs text-spruce-600 dark:text-spruce-300 leading-relaxed">
                To update your password, request a 6-digit verification code. The code will be dispatched directly to your registered email address (<span className="font-semibold text-spruce-900 dark:text-white">{user?.email}</span>) to ensure you authorize the change.
              </p>

              <div className="flex justify-end pt-1">
                <Button
                  type="button"
                  size="sm"
                  onClick={onRequestPasswordCode}
                  disabled={requestPasswordMutation.isPending}
                  className="gap-2 text-xs"
                >
                  {requestPasswordMutation.isPending ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <KeyRound className="size-3.5" />
                  )}
                  Send Verification Code
                </Button>
              </div>
            </div>
          )}

          {!isDemo && passwordStep === 2 && (
            <form
              onSubmit={(e: React.SubmitEvent<HTMLFormElement>) =>
                passwordForm.handleSubmit(onVerifyPasswordSubmit)(e)
              }
              className="space-y-5 pt-1"
            >
              <div className="rounded-lg p-3 bg-spruce-50 dark:bg-spruce-950/40 border border-spruce-200 dark:border-spruce-800 text-xs text-spruce-700 dark:text-spruce-300">
                A 6-digit confirmation code was sent to{' '}
                <span className="font-semibold text-spruce-950 dark:text-white">
                  {user?.email}
                </span>
                . Enter the code and choose your new password.
              </div>

              <div className="space-y-2">
                <Label className="text-xs font-semibold">
                  6-Digit Verification Code
                </Label>
                <Controller
                  control={passwordForm.control}
                  name="code"
                  render={({ field }) => (
                    <OtpCodeInput
                      value={field.value}
                      onChange={field.onChange}
                      disabled={verifyPasswordMutation.isPending}
                      hasError={Boolean(passwordForm.formState.errors.code)}
                    />
                  )}
                />
                {passwordForm.formState.errors.code && (
                  <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1">
                    {passwordForm.formState.errors.code.message}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="newPassword" className="text-xs font-semibold">
                    New Password (Min 8 Characters)
                  </Label>
                  <div className="mt-1.5 relative">
                    <Input
                      id="newPassword"
                      type={showNewPassword ? 'text' : 'password'}
                      placeholder="••••••••"
                      {...passwordForm.register('newPassword')}
                      className="h-9 text-xs pr-9"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-spruce-400 hover:text-spruce-600 dark:hover:text-spruce-200 cursor-pointer"
                    >
                      {showNewPassword ? (
                        <EyeOff className="size-3.5" />
                      ) : (
                        <Eye className="size-3.5" />
                      )}
                    </button>
                  </div>
                  {passwordForm.formState.errors.newPassword && (
                    <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1">
                      {passwordForm.formState.errors.newPassword.message}
                    </p>
                  )}
                </div>

                <div>
                  <Label htmlFor="confirmPassword" className="text-xs font-semibold">
                    Confirm New Password
                  </Label>
                  <div className="mt-1.5 relative">
                    <Input
                      id="confirmPassword"
                      type={showConfirmPassword ? 'text' : 'password'}
                      placeholder="••••••••"
                      {...passwordForm.register('confirmPassword')}
                      className="h-9 text-xs pr-9"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-spruce-400 hover:text-spruce-600 dark:hover:text-spruce-200 cursor-pointer"
                    >
                      {showConfirmPassword ? (
                        <EyeOff className="size-3.5" />
                      ) : (
                        <Eye className="size-3.5" />
                      )}
                    </button>
                  </div>
                  {passwordForm.formState.errors.confirmPassword && (
                    <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-1">
                      {passwordForm.formState.errors.confirmPassword.message}
                    </p>
                  )}
                  {passwordForm.watch('confirmPassword') && !passwordForm.formState.errors.confirmPassword && (
                    <div className="text-[11px] flex items-center gap-1.5 mt-1.5">
                      {passwordForm.watch('newPassword') === passwordForm.watch('confirmPassword') ? (
                        <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1 font-medium">
                          <CheckCircle2 className="size-3" /> Passwords match
                        </span>
                      ) : (
                        <span className="text-amber-600 dark:text-amber-400 flex items-center gap-1 font-medium">
                          <AlertCircle className="size-3" /> Passwords do not match
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    passwordForm.reset();
                    setPasswordStep(1);
                    setPasswordErrorMessage(null);
                  }}
                  disabled={verifyPasswordMutation.isPending}
                  className="text-xs"
                >
                  Cancel
                </Button>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={onRequestPasswordCode}
                    disabled={passwordCountdown > 0 || requestPasswordMutation.isPending}
                    className="text-xs gap-1.5"
                  >
                    <RotateCcw className="size-3" />
                    {passwordCountdown > 0
                      ? `Resend in ${passwordCountdown}s`
                      : 'Resend Code'}
                  </Button>

                  <Button
                    type="submit"
                    size="sm"
                    disabled={verifyPasswordMutation.isPending}
                    className="gap-2 text-xs"
                  >
                    {verifyPasswordMutation.isPending ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="size-3.5" />
                    )}
                    Update Password
                  </Button>
                </div>
              </div>
            </form>
          )}
        </CardContent>
      </Card>

      {/* ================================================================= */}
      {/* SECTION 3: PERSONAL DATA EXPORT (GDPR ART. 15/20)                 */}
      {/* ================================================================= */}
      <Card className="border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900 shadow-xs">
        <CardHeader>
          <CardTitle className="text-sm font-semibold flex items-center gap-2 text-spruce-900 dark:text-spruce-100">
            <Download className="size-4 text-spruce-600 dark:text-spruce-300" />
            Data &amp; Privacy Export
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <p className="text-xs text-spruce-600 dark:text-spruce-300 leading-relaxed max-w-xl">
            Download a machine-readable JSON archive of your account profile, submitted tickets, public comments, notifications, and article feedback.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportMyData}
            disabled={isExportingData}
            className="gap-2 text-xs shrink-0"
          >
            {isExportingData ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Download className="size-3.5" />
            )}
            Download My Data (JSON)
          </Button>
        </CardContent>
      </Card>

      {/* ================================================================= */}
      {/* SECTION 4: RIGHT TO ERASURE / ACCOUNT ANONYMIZATION (GDPR ART 17) */}
      {/* ================================================================= */}
      <Card className="border-rose-200 dark:border-rose-900/60 bg-white dark:bg-spruce-900 shadow-xs">
        <CardHeader>
          <CardTitle className="text-sm font-semibold flex items-center gap-2 text-rose-700 dark:text-rose-400">
            <Trash2 className="size-4" />
            Delete &amp; Anonymize Account
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-spruce-600 dark:text-spruce-300 leading-relaxed">
            Permanently scrub your name, email address, credentials, and outbound email logs, and revoke all active sessions. Historical ticket threads are retained in anonymized form for operational integrity.
          </p>

          {isDemo ? (
            <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
              Account deletion is disabled for shared demonstration personas.
            </p>
          ) : !showDeleteConfirm ? (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => {
                setDeleteErrorMessage(null);
                setDeletePassword('');
                setShowDeleteConfirm(true);
              }}
              className="gap-2 text-xs"
            >
              <Trash2 className="size-3.5" />
              Request Account Erasure
            </Button>
          ) : (
            <form onSubmit={handleDeleteMyAccount} className="space-y-3 max-w-md">
              <div className="space-y-1.5">
                <Label htmlFor="delete-account-password" className="text-xs font-medium">
                  Confirm Current Password
                </Label>
                <Input
                  id="delete-account-password"
                  type="password"
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  placeholder="Enter your current password"
                  disabled={deleteAccountMutation.isPending}
                  autoComplete="current-password"
                />
              </div>

              {deleteErrorMessage && (
                <p className="text-xs text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                  <AlertCircle className="size-3.5 shrink-0" />
                  <span>{deleteErrorMessage}</span>
                </p>
              )}

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowDeleteConfirm(false)}
                  disabled={deleteAccountMutation.isPending}
                  className="text-xs"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="destructive"
                  size="sm"
                  disabled={deleteAccountMutation.isPending}
                  className="gap-2 text-xs"
                >
                  {deleteAccountMutation.isPending ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="size-3.5" />
                  )}
                  Permanently Anonymize Account
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
