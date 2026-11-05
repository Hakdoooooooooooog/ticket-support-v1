'use client';

import { useState, useEffect, type SubmitEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle } from '@ui/card';
import { Button } from '@ui/button';
import { Input } from '@ui/input';
import { Label } from '@ui/label';
import {
  Sliders,
  Bell,
  Clock,
  ShieldAlert,
  Save,
  CheckCircle,
  AlertCircle,
} from 'lucide-react';
import {
  useSettingsControllerGetOperationalSettings,
  useSettingsControllerUpdateOperationalSettings,
  getSettingsControllerGetOperationalSettingsQueryKey,
} from '@api/endpoints/settings/settings';

export function AdminOperationalSettings() {
  const queryClient = useQueryClient();
  const { data: rawSettings, isLoading } =
    useSettingsControllerGetOperationalSettings();
  const updateSettingsMutation =
    useSettingsControllerUpdateOperationalSettings();

  const [maxActiveTickets, setMaxActiveTickets] = useState(5);
  const [autoAssignEnabled, setAutoAssignEnabled] = useState(true);
  const [offHoursSlaDeferralEnabled, setOffHoursSlaDeferralEnabled] =
    useState(true);
  const [autoEscalateOnBreachEnabled, setAutoEscalateOnBreachEnabled] =
    useState(true);
  const [discordEnabled, setDiscordEnabled] = useState(false);
  const [discordWebhookUrl, setDiscordWebhookUrl] = useState('');
  const [discordRedactPii, setDiscordRedactPii] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (rawSettings) {
      const s = rawSettings as any;
      if (typeof s.maxActiveTicketsPerAgent === 'number') {
        setMaxActiveTickets(s.maxActiveTicketsPerAgent);
      }
      if (typeof s.autoAssignEnabled === 'boolean') {
        setAutoAssignEnabled(s.autoAssignEnabled);
      }
      if (typeof s.offHoursSlaDeferralEnabled === 'boolean') {
        setOffHoursSlaDeferralEnabled(s.offHoursSlaDeferralEnabled);
      }
      if (typeof s.autoEscalateOnBreachEnabled === 'boolean') {
        setAutoEscalateOnBreachEnabled(s.autoEscalateOnBreachEnabled);
      }
      if (typeof s.discordEnabled === 'boolean') {
        setDiscordEnabled(s.discordEnabled);
      }
      if (s.discordWebhookUrl !== undefined) {
        setDiscordWebhookUrl(s.discordWebhookUrl || '');
      }
      if (typeof s.discordRedactPii === 'boolean') {
        setDiscordRedactPii(s.discordRedactPii);
      }
    }
  }, [rawSettings]);

  const handleSubmit = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFeedback(null);

    const trimmedWebhook = discordWebhookUrl.trim();
    if (
      discordEnabled &&
      trimmedWebhook &&
      !trimmedWebhook.startsWith('https://discord.com/api/webhooks/') &&
      !trimmedWebhook.startsWith('https://discordapp.com/api/webhooks/')
    ) {
      setFeedback({
        type: 'error',
        message:
          'Discord webhook URL must start with https://discord.com/api/webhooks/',
      });
      return;
    }

    try {
      await updateSettingsMutation.mutateAsync({
        data: {
          maxActiveTicketsPerAgent: Number(maxActiveTickets),
          autoAssignEnabled,
          offHoursSlaDeferralEnabled,
          autoEscalateOnBreachEnabled,
          discordEnabled,
          discordWebhookUrl: trimmedWebhook || null,
          discordRedactPii,
        },
      });

      queryClient.invalidateQueries({
        queryKey: getSettingsControllerGetOperationalSettingsQueryKey(),
      });

      setFeedback({
        type: 'success',
        message: 'Operational settings saved successfully.',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message:
          err?.response?.data?.message ||
          'Failed to update operational settings.',
      });
    }
  };

  if (isLoading) {
    return (
      <div className="p-8 text-center text-xs text-spruce-500">
        Loading operational configuration...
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
          Configure workload thresholds, SLA calendar policies, and outbound notification integrations.
        </p>
      </div>

      {feedback && (
        <div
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
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Section 1: Workload & Auto-Assignment Routing */}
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
                  value={maxActiveTickets}
                  onChange={(e) => setMaxActiveTickets(Number(e.target.value))}
                  className="h-8 text-xs font-mono"
                  required
                />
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
                checked={autoAssignEnabled}
                onChange={(e) => setAutoAssignEnabled(e.target.checked)}
                className="size-4 rounded border-spruce-300 text-spruce-600 focus:ring-spruce-500 mt-0.5 cursor-pointer"
              />
            </div>
          </CardContent>
        </Card>

        {/* Section 2: SLA & Business Hours Deferral */}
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
                checked={offHoursSlaDeferralEnabled}
                onChange={(e) => setOffHoursSlaDeferralEnabled(e.target.checked)}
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
                checked={autoEscalateOnBreachEnabled}
                onChange={(e) => setAutoEscalateOnBreachEnabled(e.target.checked)}
                className="size-4 rounded border-spruce-300 text-spruce-600 focus:ring-spruce-500 mt-0.5 cursor-pointer"
              />
            </div>
          </CardContent>
        </Card>

        {/* Section 3: Outbound Discord Notifications */}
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
                checked={discordEnabled}
                onChange={(e) => setDiscordEnabled(e.target.checked)}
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
                  value={discordWebhookUrl}
                  onChange={(e) => setDiscordWebhookUrl(e.target.value)}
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
                checked={discordRedactPii}
                onChange={(e) => setDiscordRedactPii(e.target.checked)}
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
