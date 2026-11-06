'use client';

import { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle } from '@ui/card';
import { Button } from '@ui/button';
import { Input } from '@ui/input';
import { Label } from '@ui/label';
import { ContextualLoader } from '@ui/contextual-loader';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Sliders,
  Bell,
  Clock,
  ShieldAlert,
  Save,
  CheckCircle,
  AlertCircle,
  ShieldCheck,
  Mail,
  Send,
} from 'lucide-react';
import {
  useSettingsControllerGetOperationalSettings,
  useSettingsControllerUpdateOperationalSettings,
  useSettingsControllerSendTestEmail,
  getSettingsControllerGetOperationalSettingsQueryKey,
} from '@api/endpoints/settings/settings';
import { toast } from '@store/toast.store';

export const operationalSettingsFormSchema = z.object({
  maxActiveTicketsPerAgent: z.number().int().min(1).max(50),
  autoAssignEnabled: z.boolean(),
  offHoursSlaDeferralEnabled: z.boolean(),
  autoEscalateOnBreachEnabled: z.boolean(),
  discordEnabled: z.boolean(),
  discordWebhookUrl: z.string().optional(),
  discordRedactPii: z.boolean(),
  turnstileEnabled: z.boolean(),
  turnstileSiteKey: z.string().optional(),
  turnstileSecretKey: z.string().optional(),
  smtpHost: z.string().optional(),
  smtpPort: z.number().int().min(1).max(65535),
  smtpUser: z.string().optional(),
  smtpPass: z.string().optional(),
  smtpFrom: z.string().optional(),
});

export type OperationalSettingsFormValues = z.infer<
  typeof operationalSettingsFormSchema
>;

const testEmailSchema = z.object({
  toEmail: z.string().trim(),
});

type TestEmailFormValues = z.infer<typeof testEmailSchema>;

export function AdminOperationalSettings() {
  const queryClient = useQueryClient();
  const { data: rawSettings, isLoading } =
    useSettingsControllerGetOperationalSettings();
  const updateSettingsMutation =
    useSettingsControllerUpdateOperationalSettings();
  const sendTestEmailMutation = useSettingsControllerSendTestEmail();

  const [hasTurnstileSecretKey, setHasTurnstileSecretKey] = useState(false);
  const [hasSmtpPass, setHasSmtpPass] = useState(false);
  const [isTestEmailOpen, setIsTestEmailOpen] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<OperationalSettingsFormValues>({
    resolver: zodResolver(operationalSettingsFormSchema),
    defaultValues: {
      maxActiveTicketsPerAgent: 5,
      autoAssignEnabled: true,
      offHoursSlaDeferralEnabled: true,
      autoEscalateOnBreachEnabled: true,
      discordEnabled: false,
      discordWebhookUrl: '',
      discordRedactPii: false,
      turnstileEnabled: false,
      turnstileSiteKey: '',
      turnstileSecretKey: '',
      smtpHost: '',
      smtpPort: 587,
      smtpUser: '',
      smtpPass: '',
      smtpFrom: '',
    },
  });

  const testEmailForm = useForm<TestEmailFormValues>({
    resolver: zodResolver(testEmailSchema),
    defaultValues: { toEmail: '' },
  });

  useEffect(() => {
    if (rawSettings) {
      const s = rawSettings as any;
      reset({
        maxActiveTicketsPerAgent: s.maxActiveTicketsPerAgent ?? 5,
        autoAssignEnabled: s.autoAssignEnabled ?? true,
        offHoursSlaDeferralEnabled: s.offHoursSlaDeferralEnabled ?? true,
        autoEscalateOnBreachEnabled: s.autoEscalateOnBreachEnabled ?? true,
        discordEnabled: s.discordEnabled ?? false,
        discordWebhookUrl: s.discordWebhookUrl ?? '',
        discordRedactPii: s.discordRedactPii ?? false,
        turnstileEnabled: s.turnstileEnabled ?? false,
        turnstileSiteKey: s.turnstileSiteKey ?? '',
        turnstileSecretKey: '',
        smtpHost: s.smtpHost ?? '',
        smtpPort: s.smtpPort ?? 587,
        smtpUser: s.smtpUser ?? '',
        smtpPass: '',
        smtpFrom: s.smtpFrom ?? '',
      });
      setHasTurnstileSecretKey(Boolean(s.hasTurnstileSecretKey));
      setHasSmtpPass(Boolean(s.hasSmtpPass));
    }
  }, [rawSettings, reset]);

  const onValidSettingsSubmit = async (data: OperationalSettingsFormValues) => {
    setFeedback(null);

    const trimmedWebhook = (data.discordWebhookUrl || '').trim();
    if (
      data.discordEnabled &&
      trimmedWebhook &&
      !trimmedWebhook.startsWith('https://discord.com/api/webhooks/') &&
      !trimmedWebhook.startsWith('https://discordapp.com/api/webhooks/')
    ) {
      const msg = 'Discord webhook URL must start with https://discord.com/api/webhooks/';
      setFeedback({ type: 'error', message: msg });
      toast.error(msg);
      return;
    }

    const trimmedSiteKey = (data.turnstileSiteKey || '').trim();
    const trimmedSecretKey = (data.turnstileSecretKey || '').trim();

    if (data.turnstileEnabled && !trimmedSiteKey && !hasTurnstileSecretKey && !trimmedSecretKey) {
      const msg = 'Both Turnstile Site Key and Secret Key must be configured before enabling protection.';
      setFeedback({ type: 'error', message: msg });
      toast.error(msg);
      return;
    }

    try {
      const payload: Record<string, unknown> = {
        maxActiveTicketsPerAgent: Number(data.maxActiveTicketsPerAgent),
        autoAssignEnabled: data.autoAssignEnabled,
        offHoursSlaDeferralEnabled: data.offHoursSlaDeferralEnabled,
        autoEscalateOnBreachEnabled: data.autoEscalateOnBreachEnabled,
        discordEnabled: data.discordEnabled,
        discordWebhookUrl: trimmedWebhook || null,
        discordRedactPii: data.discordRedactPii,
        turnstileEnabled: data.turnstileEnabled,
        turnstileSiteKey: trimmedSiteKey || null,
        smtpHost: (data.smtpHost || '').trim() || null,
        smtpPort: Number(data.smtpPort) || 587,
        smtpUser: (data.smtpUser || '').trim() || null,
        smtpFrom: (data.smtpFrom || '').trim() || null,
      };

      // Write-only preservation: only send secrets if explicitly modified
      if (trimmedSecretKey) {
        payload.turnstileSecretKey = trimmedSecretKey;
      }
      const trimmedSmtpPass = (data.smtpPass || '').trim();
      if (trimmedSmtpPass) {
        payload.smtpPass = trimmedSmtpPass;
      }

      await updateSettingsMutation.mutateAsync({
        data: payload as any,
      });

      queryClient.invalidateQueries({
        queryKey: getSettingsControllerGetOperationalSettingsQueryKey(),
      });

      const successMsg = 'Operational settings saved and applied successfully.';
      setFeedback({
        type: 'success',
        message: successMsg,
      });
      toast.success(successMsg);
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        'Failed to update operational settings.';
      setFeedback({
        type: 'error',
        message: msg,
      });
      toast.error(msg);
    }
  };

  const onTestEmailSubmit = async (values: TestEmailFormValues) => {
    try {
      const res = (await sendTestEmailMutation.mutateAsync({
        data: {
          toEmail: values.toEmail.trim() || undefined,
        },
      })) as any;

      const msg = res?.message || 'Test email dispatched successfully!';
      toast.success(msg);
      setIsTestEmailOpen(false);
      testEmailForm.reset();
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        'Failed to dispatch test email. Check your SMTP credentials.';
      toast.error(msg);
    }
  };

  if (isLoading) {
    return (
      <div className="py-8">
        <ContextualLoader
          context="operational-settings"
          label="Loading System Configuration"
          sublabel="Retrieving Turnstile, SMTP, routing parameters, and SLA policies..."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl pb-12">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-spruce-950 dark:text-spruce-50 flex items-center gap-2">
          <Sliders className="size-5 text-spruce-600 dark:text-spruce-300" />
          Operational System Settings
        </h2>
        <p className="text-xs text-spruce-600 dark:text-spruce-400 mt-1">
          Configure workload thresholds, Cloudflare Turnstile bot protection, SMTP outbound delivery, and notifications.
        </p>
      </div>

      <AnimatePresence mode="wait">
        {feedback ? (
          <motion.div
            key="settings-feedback"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            role="alert"
            className={`p-3.5 rounded-xl border text-xs flex items-center gap-2.5 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-200'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <AlertCircle className="size-4 shrink-0 text-rose-600 dark:text-rose-400" />
            )}
            <span>{feedback.message}</span>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <form onSubmit={handleSubmit(onValidSettingsSubmit)} className="space-y-6">
        {/* Section 1: Cloudflare Turnstile Bot Protection */}
        <Card className="border-spruce-200 dark:border-spruce-800">
          <CardHeader>
            <CardTitle className="text-sm font-semibold flex items-center gap-2 text-spruce-900 dark:text-spruce-100">
              <ShieldCheck className="size-4 text-spruce-600 dark:text-spruce-300" />
              Cloudflare Turnstile Bot Protection
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-0.5">
                <Label htmlFor="turnstileEnabled" className="text-xs font-semibold cursor-pointer">
                  Enable Turnstile Bot Challenge Gate
                </Label>
                <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                  Protects customer registration, login, and forgot password routes against automated credential stuffing and bot spam. Demo accounts remain strictly exempt.
                </p>
              </div>
              <input
                id="turnstileEnabled"
                type="checkbox"
                {...register('turnstileEnabled')}
                className="size-4 rounded border-spruce-300 text-spruce-600 focus:ring-spruce-500 mt-0.5 cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-spruce-100 dark:border-spruce-800">
              <div className="space-y-1.5">
                <Label htmlFor="turnstileSiteKey" className="text-xs font-semibold">
                  Turnstile Site Key (Public)
                </Label>
                <Input
                  id="turnstileSiteKey"
                  type="text"
                  placeholder="0x4AAAAAA..."
                  {...register('turnstileSiteKey')}
                  className="h-8 text-xs font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="turnstileSecretKey" className="text-xs font-semibold">
                  Turnstile Secret Key (Write-Only)
                </Label>
                <Input
                  id="turnstileSecretKey"
                  type="password"
                  placeholder={
                    hasTurnstileSecretKey
                      ? '•••••••••••• (configured - leave empty to keep)'
                      : '0x4AAAAAA...'
                  }
                  {...register('turnstileSecretKey')}
                  className="h-8 text-xs font-mono"
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Section 2: Outbound SMTP Delivery Settings */}
        <Card className="border-spruce-200 dark:border-spruce-800">
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-sm font-semibold flex items-center gap-2 text-spruce-900 dark:text-spruce-100">
              <Mail className="size-4 text-spruce-600 dark:text-spruce-300" />
              Outbound SMTP &amp; Email Delivery
            </CardTitle>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsTestEmailOpen(!isTestEmailOpen)}
              className="text-xs h-7 px-2.5 flex items-center gap-1.5"
            >
              <Send className="size-3 text-spruce-600" />
              <span>Send Test Email</span>
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
              Configure SMTP credentials for sending 6-digit email verification codes, password resets, and staff invitations. In dev/test environments without SMTP, preview emails are rendered to the console.
            </p>

            <AnimatePresence mode="wait">
              {isTestEmailOpen ? (
                <motion.div
                  key="test-email-panel"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="p-3.5 rounded-xl bg-spruce-50/70 dark:bg-spruce-950/60 border border-spruce-200 dark:border-spruce-800 space-y-2 overflow-hidden"
                >
                  <Label htmlFor="testEmailRecipient" className="text-xs font-semibold">
                    Target Recipient Address (Optional, defaults to your admin account)
                  </Label>
                  <div className="flex gap-2">
                    <Input
                      id="testEmailRecipient"
                      type="email"
                      placeholder="admin@company.com"
                      {...testEmailForm.register('toEmail')}
                      className="h-8 text-xs font-mono flex-1"
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={sendTestEmailMutation.isPending}
                      onClick={testEmailForm.handleSubmit(onTestEmailSubmit)}
                      className="h-8 text-xs shrink-0"
                    >
                      {sendTestEmailMutation.isPending ? 'Sending...' : 'Dispatch Test'}
                    </Button>
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="space-y-1.5 md:col-span-2">
                <Label htmlFor="smtpHost" className="text-xs font-semibold">
                  SMTP Host
                </Label>
                <Input
                  id="smtpHost"
                  type="text"
                  placeholder="smtp.mailgun.org / smtp.sendgrid.net"
                  {...register('smtpHost')}
                  className="h-8 text-xs font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="smtpPort" className="text-xs font-semibold">
                  SMTP Port
                </Label>
                <Input
                  id="smtpPort"
                  type="number"
                  placeholder="587"
                  {...register('smtpPort', { valueAsNumber: true })}
                  className="h-8 text-xs font-mono"
                />
                {errors.smtpPort?.message && (
                  <p className="text-[11px] text-rose-600">{errors.smtpPort.message}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="smtpUser" className="text-xs font-semibold">
                  SMTP Username
                </Label>
                <Input
                  id="smtpUser"
                  type="text"
                  placeholder="postmaster@company.com"
                  {...register('smtpUser')}
                  className="h-8 text-xs font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="smtpPass" className="text-xs font-semibold">
                  SMTP Password (Write-Only)
                </Label>
                <Input
                  id="smtpPass"
                  type="password"
                  placeholder={
                    hasSmtpPass
                      ? '•••••••••••• (configured - leave empty to keep)'
                      : 'Enter SMTP password'
                  }
                  {...register('smtpPass')}
                  className="h-8 text-xs font-mono"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="smtpFrom" className="text-xs font-semibold">
                Sender Address (From)
              </Label>
              <Input
                id="smtpFrom"
                type="text"
                placeholder="TicketSupport <no-reply@company.com>"
                {...register('smtpFrom')}
                className="h-8 text-xs"
              />
            </div>
          </CardContent>
        </Card>

        {/* Section 3: Workload & Auto-Assignment Routing */}
        <Card className="border-spruce-200 dark:border-spruce-800">
          <CardHeader>
            <CardTitle className="text-sm font-semibold flex items-center gap-2 text-spruce-900 dark:text-spruce-100">
              <ShieldAlert className="size-4 text-spruce-600 dark:text-spruce-300" />
              Workload &amp; Auto-Assignment Routing
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <div>
              <Label htmlFor="maxActiveTickets" className="text-xs font-semibold">
                Maximum Active Tickets Per Agent
              </Label>
              <div className="mt-1.5 max-w-xs">
                <Input
                  id="maxActiveTickets"
                  type="number"
                  min={1}
                  max={50}
                  {...register('maxActiveTicketsPerAgent', { valueAsNumber: true })}
                  className="h-8 text-xs font-mono"
                  required
                />
                {errors.maxActiveTicketsPerAgent?.message && (
                  <p className="text-[11px] text-rose-600">
                    {errors.maxActiveTicketsPerAgent.message}
                  </p>
                )}
              </div>
              <p className="text-[11px] text-spruce-500 dark:text-spruce-400 mt-1">
                Upper bound for concurrent active tickets (&apos;OPEN&apos;, &apos;IN_PROGRESS&apos;, &apos;WAITING_ON_CUSTOMER&apos;) assigned to a single support engineer. Once reached, excess tickets fall back to the unassigned triage queue.
              </p>
            </div>

            <div className="flex items-start justify-between gap-4 pt-3 border-t border-spruce-100 dark:border-spruce-800">
              <div className="space-y-0.5">
                <Label htmlFor="autoAssignEnabled" className="text-xs font-semibold cursor-pointer">
                  Automated Least-Loaded Routing
                </Label>
                <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                  Toggles automated least-loaded and skill-based ticket routing. When disabled, newly created tickets remain unassigned in the triage queue for manual claiming.
                </p>
              </div>
              <input
                id="autoAssignEnabled"
                type="checkbox"
                {...register('autoAssignEnabled')}
                className="size-4 rounded border-spruce-300 text-spruce-600 focus:ring-spruce-500 mt-0.5 cursor-pointer"
              />
            </div>
          </CardContent>
        </Card>

        {/* Section 4: SLA & Business Hours Deferral */}
        <Card className="border-spruce-200 dark:border-spruce-800">
          <CardHeader>
            <CardTitle className="text-sm font-semibold flex items-center gap-2 text-spruce-900 dark:text-spruce-100">
              <Clock className="size-4 text-spruce-600 dark:text-spruce-300" />
              SLA &amp; Business Calendar Rules
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-0.5">
                <Label htmlFor="offHoursSlaDeferralEnabled" className="text-xs font-semibold cursor-pointer">
                  Off-Hours SLA Clock Deferral
                </Label>
                <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                  When enabled, non-urgent tickets submitted outside business hours anchor their SLA calculation to the next calendar opening. Urgent tickets remain 24/7.
                </p>
              </div>
              <input
                id="offHoursSlaDeferralEnabled"
                type="checkbox"
                {...register('offHoursSlaDeferralEnabled')}
                className="size-4 rounded border-spruce-300 text-spruce-600 focus:ring-spruce-500 mt-0.5 cursor-pointer"
              />
            </div>

            <div className="flex items-start justify-between gap-4 pt-3 border-t border-spruce-100 dark:border-spruce-800">
              <div className="space-y-0.5">
                <Label htmlFor="autoEscalateOnBreachEnabled" className="text-xs font-semibold cursor-pointer">
                  Auto-Escalate on First Response Breach
                </Label>
                <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                  Automatically escalates ticket priority (Low &rarr; Medium &rarr; High) upon first response SLA breach to expedite resolution.
                </p>
              </div>
              <input
                id="autoEscalateOnBreachEnabled"
                type="checkbox"
                {...register('autoEscalateOnBreachEnabled')}
                className="size-4 rounded border-spruce-300 text-spruce-600 focus:ring-spruce-500 mt-0.5 cursor-pointer"
              />
            </div>
          </CardContent>
        </Card>

        {/* Section 5: Outbound Discord Notifications */}
        <Card className="border-spruce-200 dark:border-spruce-800">
          <CardHeader>
            <CardTitle className="text-sm font-semibold flex items-center gap-2 text-spruce-900 dark:text-spruce-100">
              <Bell className="size-4 text-spruce-600 dark:text-spruce-300" />
              Discord Webhook Alerts &amp; Dispatch
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-0.5">
                <Label htmlFor="discordEnabled" className="text-xs font-semibold cursor-pointer">
                  Enable Outbound Discord Webhook
                </Label>
                <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                  Enables outbound webhook notifications to your designated Discord channel for ticket dispatch, SLA alerts, and resolution updates.
                </p>
              </div>
              <input
                id="discordEnabled"
                type="checkbox"
                {...register('discordEnabled')}
                className="size-4 rounded border-spruce-300 text-spruce-600 focus:ring-spruce-500 mt-0.5 cursor-pointer"
              />
            </div>

            <div>
              <Label htmlFor="discordWebhookUrl" className="text-xs font-semibold">
                Discord Webhook Endpoint URL
              </Label>
              <div className="mt-1.5">
                <Input
                  id="discordWebhookUrl"
                  type="url"
                  placeholder="https://discord.com/api/webhooks/..."
                  {...register('discordWebhookUrl')}
                  className="h-8 text-xs font-mono"
                />
              </div>
              <p className="text-[11px] text-spruce-500 dark:text-spruce-400 mt-1">
                Target Discord channel webhook endpoint (must start with https://discord.com/api/webhooks/).
              </p>
            </div>

            <div className="flex items-start justify-between gap-4 pt-3 border-t border-spruce-100 dark:border-spruce-800">
              <div className="space-y-0.5">
                <Label htmlFor="discordRedactPii" className="text-xs font-semibold cursor-pointer">
                  Mask Customer PII in Discord Embeds
                </Label>
                <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                  Masks customer full names and email addresses in outbound Discord notifications to ensure data privacy.
                </p>
              </div>
              <input
                id="discordRedactPii"
                type="checkbox"
                {...register('discordRedactPii')}
                className="size-4 rounded border-spruce-300 text-spruce-600 focus:ring-spruce-500 mt-0.5 cursor-pointer"
              />
            </div>
          </CardContent>
        </Card>

        <div className="flex justify-end pt-2">
          <Button
            type="submit"
            disabled={updateSettingsMutation.isPending}
            className="flex items-center gap-2 h-9 px-4 text-xs font-semibold bg-spruce-600 hover:bg-spruce-700 text-white"
          >
            <Save className="size-4" />
            {updateSettingsMutation.isPending ? 'Saving Settings...' : 'Save Operational Settings'}
          </Button>
        </div>
      </form>
    </div>
  );
}
