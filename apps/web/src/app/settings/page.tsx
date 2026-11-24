'use client';

import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  User,
  Keyboard,
  Bell,
  Mail,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import { AppHeader } from '@components/navigation/app-header';
import { ConnectivityBar } from '@components/navigation/connectivity-bar';
import { ContextualLoader } from '@ui/contextual-loader';
import { Button } from '@ui/button';
import { ShortcutKeys } from '@ui/shortcut-keys';
import { useAuthStore } from '@store/auth.store';
import { useShortcutsStore } from '@store/shortcuts.store';
import { useRealtimeEvents } from '@hooks/use-realtime-events';
import { useClientPlatform } from '@hooks/use-client-platform';
import { useUploadsEnabled } from '@hooks/use-uploads-enabled';
import { getUserDisplayName, getUserInitial } from '@lib/helpers';
import {
  formatShortcutCompact,
  getPlatformLabel,
  type PlatformPreference,
} from '@lib/platform';
import {
  findShortcutConflict,
  getScopedShortcuts,
  keyboardEventToBindingKeys,
  resolveShortcutIsSequence,
  resolveShortcutKeys,
  type ShortcutItem,
} from '@lib/shortcuts-registry';
import {
  useUserNotificationPreferences,
  useUpdateUserNotificationPreferences,
} from '@lib/email-delivery-api';
import { toast } from '@store/toast.store';
import { ProfileSecuritySettings } from '@components/profile/profile-security-settings';

type SettingsTab = 'shortcuts' | 'notifications' | 'profile';

export default function SettingsPage() {
  const router = useRouter();
  const { status: realtimeStatus } = useRealtimeEvents();
  const { uploadsEnabled } = useUploadsEnabled();
  const {
    user,
    isSessionVerified,
    isVerifyingSession,
    isSigningOut,
    ensureSessionVerified,
    clearSession,
  } = useAuthStore();

  const [activeTab, setActiveTab] = useState<SettingsTab>('profile');
  const [capturingShortcutId, setCapturingShortcutId] = useState<string | null>(null);
  const [remapFeedback, setRemapFeedback] = useState<{
    id: string;
    type: 'error';
    message: string;
  } | null>(null);

  const { detectedPlatform, effectivePlatform } = useClientPlatform();
  const shortcutsEnabled = useShortcutsStore((s) => s.shortcutsEnabled);
  const disableSingleKeyShortcuts = useShortcutsStore(
    (s) => s.disableSingleKeyShortcuts,
  );
  const platformOverride = useShortcutsStore((s) => s.platformOverride);
  const customBindings = useShortcutsStore((s) => s.customBindings);
  const updateShortcutSettings = useShortcutsStore((s) => s.updateSettings);
  const setPlatformOverride = useShortcutsStore((s) => s.setPlatformOverride);
  const setCustomBinding = useShortcutsStore((s) => s.setCustomBinding);
  const resetCustomBinding = useShortcutsStore((s) => s.resetCustomBinding);
  const resetAllShortcutSettings = useShortcutsStore((s) => s.resetToDefaults);

  // Verify auth session
  useEffect(() => {
    if (useAuthStore.getState().isSigningOut || (isSessionVerified && user)) return;
    ensureSessionVerified().then((verified) => {
      if (!verified) router.replace('/');
    });
  }, [isSessionVerified, user, ensureSessionVerified, router]);

  const { data: prefData, isLoading: isLoadingPrefs } = useUserNotificationPreferences({
    enabled: isSessionVerified && Boolean(user),
  });
  const updatePrefsMutation = useUpdateUserNotificationPreferences();

  const handleSignOut = () => {
    void clearSession();
    router.replace('/');
  };

  const role = user?.role || 'USER';
  const isStaff = role === 'ADMIN' || role === 'AGENT';

  const scopedShortcuts = useMemo(() => {
    return getScopedShortcuts(role, '/settings');
  }, [role]);

  // Group shortcuts by category
  const categorizedShortcuts = useMemo(() => {
    const groups: Record<string, ShortcutItem[]> = {};
    for (const item of scopedShortcuts) {
      if (!groups[item.category]) groups[item.category] = [];
      groups[item.category].push(item);
    }
    return groups;
  }, [scopedShortcuts]);

  const handleToggleMaster = async (enabled: boolean) => {
    try {
      await updatePrefsMutation.mutateAsync({
        emailNotificationsEnabled: enabled,
      });
      toast.success(
        enabled
          ? 'Email notifications enabled.'
          : 'Email notifications disabled.',
      );
    } catch {
      toast.error('Failed to update email preferences');
    }
  };

  const handleToggleEvent = async (eventKey: string, enabled: boolean) => {
    try {
      await updatePrefsMutation.mutateAsync({
        preferences: {
          [eventKey]: enabled,
        },
      });
      toast.success('Notification preferences updated.');
    } catch {
      toast.error('Failed to update event notification preference');
    }
  };

  useEffect(() => {
    if (!capturingShortcutId) return;

    const handleCaptureKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape') {
        setCapturingShortcutId(null);
        setRemapFeedback(null);
        return;
      }

      const capturedKeys = keyboardEventToBindingKeys(e);
      if (!capturedKeys) {
        if (
          e.key !== 'Control' &&
          e.key !== 'Meta' &&
          e.key !== 'Alt' &&
          e.key !== 'Shift'
        ) {
          setRemapFeedback({
            id: capturingShortcutId,
            type: 'error',
            message: 'Browser-reserved or unsupported key combination. Try another key.',
          });
        }
        return;
      }

      const conflict = findShortcutConflict(
        capturingShortcutId,
        capturedKeys,
        role,
        customBindings,
      );
      if (conflict) {
        setRemapFeedback({
          id: capturingShortcutId,
          type: 'error',
          message: `Conflicts with "${conflict.label}" (${formatShortcutCompact(
            resolveShortcutKeys(conflict.id, customBindings),
            effectivePlatform,
            resolveShortcutIsSequence(conflict.id, customBindings),
          )}).`,
        });
        return;
      }

      setCustomBinding(capturingShortcutId, capturedKeys);
      setCapturingShortcutId(null);
      setRemapFeedback(null);
      toast.success(
        `Updated shortcut to ${formatShortcutCompact(capturedKeys, effectivePlatform)}.`,
      );
    };

    window.addEventListener('keydown', handleCaptureKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleCaptureKeyDown, { capture: true });
    };
  }, [
    capturingShortcutId,
    role,
    customBindings,
    effectivePlatform,
    setCustomBinding,
  ]);

  if (isSigningOut) {
    return null;
  }

  if (!user?.fullName || isVerifyingSession || !isSessionVerified) {
    return <ContextualLoader context="portal-auth" />;
  }

  const backLink = isStaff
    ? { href: '/admin', label: 'IT Console' }
    : { href: '/portal', label: 'Customer Portal' };

  const roleLabel =
    role === 'ADMIN'
      ? 'Administrator'
      : role === 'AGENT'
        ? 'Support Agent'
        : 'Customer';

  const masterEnabled = prefData?.emailNotificationsEnabled ?? true;
  const preferences = prefData?.preferences || {};

  const customerEvents = [
    {
      key: 'TICKET_CREATED',
      title: 'Ticket Opening Confirmation',
      desc: 'Receive confirmation email with ticket ID whenever you open a request.',
    },
    {
      key: 'TICKET_ASSIGNED',
      title: 'Specialist Assignment Updates',
      desc: 'Notifies when an IT support engineer is assigned to investigate your ticket.',
    },
    {
      key: 'TICKET_NOTE_POSTED',
      title: 'Support replies',
      desc: 'Get notified as soon as an agent replies to your ticket.',
    },
    {
      key: 'TICKET_FOLLOW_UP_REQUESTED',
      title: 'Action required: reply requested',
      desc: uploadsEnabled
        ? 'Alerts when support needs extra details or screenshots.'
        : 'Alerts when support needs extra details from you.',
    },
    {
      key: 'TICKET_STATUS_CHANGED',
      title: 'Resolution & Status Transitions',
      desc: 'Notifies when your issue is marked as resolved, closed, or reopened.',
    },
  ];

  const staffEvents = [
    {
      key: 'TICKET_CREATED',
      title: 'New Customer Ticket Alerts',
      desc: 'Dispatches when a customer opens a new ticket in the queue.',
    },
    {
      key: 'TICKET_ASSIGNED',
      title: 'Ticket Queue Assignments',
      desc: 'Notifies when an incident or service request is assigned to you.',
    },
    {
      key: 'TICKET_CUSTOMER_AMENDED',
      title: 'Customer Amendments & Attachments',
      desc: 'Alerts when customer uploads additional details or logs.',
    },
    {
      key: 'TICKET_FOLLOW_UP_REQUESTED',
      title: 'Follow-Up / Clarification Requests',
      desc: 'Dispatches when information requests are submitted to customers.',
    },
    {
      key: 'TICKET_NOTE_POSTED',
      title: 'Team Notes & Public Updates',
      desc: 'Dispatched when colleagues post resolution notes.',
    },
    {
      key: 'TICKET_STATUS_CHANGED',
      title: 'Ticket Status Changes',
      desc: 'Alerts when tickets are reopened or closed.',
    },
    {
      key: 'SLA_WARNING',
      title: 'SLA Imminent Warning (75% Threshold)',
      desc: 'Proactive warnings before a ticket breaches guaranteed SLA time.',
    },
    {
      key: 'SLA_BREACHED',
      title: 'SLA Breach Incident Notifications',
      desc: 'High-severity alerts when response or resolution time breaches.',
    },
  ];

  const relevantEvents = isStaff ? staffEvents : customerEvents;

  return (
    <div className="min-h-screen flex flex-col bg-spruce-50 dark:bg-spruce-950 text-spruce-950 dark:text-spruce-50">
      <AppHeader
        user={user}
        realtimeStatus={realtimeStatus}
        onSignOut={handleSignOut}
        onSelectTicket={(ticketId) =>
          router.push(isStaff ? `/admin?ticketId=${ticketId}` : `/portal?ticketId=${ticketId}`)
        }
        titleBadge="Settings"
        backLink={backLink}
        showAdminSwitch={isStaff}
      />
      <ConnectivityBar realtimeStatus={realtimeStatus} />

      <main className="flex-1 py-6 sm:py-10 px-3 sm:px-6 lg:px-8 overflow-x-hidden">
        <div className="max-w-4xl mx-auto space-y-6">
          {/* Header */}
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-spruce-950 dark:text-white">
              Settings
            </h1>
            <p className="text-xs sm:text-sm text-spruce-600 dark:text-spruce-400">
              Manage your notifications, keyboard shortcuts, and account profile.
            </p>
          </div>

          {/* Navigation Tabs */}
          <div className="flex items-center gap-2 border-b border-spruce-200 dark:border-spruce-800 overflow-x-auto">
            <button
              type="button"
              onClick={() => setActiveTab('shortcuts')}
              className={`flex items-center gap-2 py-2.5 px-4 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                activeTab === 'shortcuts'
                  ? 'border-spruce-700 dark:border-spruce-300 text-spruce-950 dark:text-white'
                  : 'border-transparent text-spruce-500 hover:text-spruce-800 dark:hover:text-spruce-200'
              }`}
            >
              <Keyboard className="size-3.5" />
              <span>Shortcuts</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('notifications')}
              className={`flex items-center gap-2 py-2.5 px-4 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                activeTab === 'notifications'
                  ? 'border-spruce-700 dark:border-spruce-300 text-spruce-950 dark:text-white'
                  : 'border-transparent text-spruce-500 hover:text-spruce-800 dark:hover:text-spruce-200'
              }`}
            >
              <Bell className="size-3.5" />
              <span>Notifications</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              className={`flex items-center gap-2 py-2.5 px-4 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                activeTab === 'profile'
                  ? 'border-spruce-700 dark:border-spruce-300 text-spruce-950 dark:text-white'
                  : 'border-transparent text-spruce-500 hover:text-spruce-800 dark:hover:text-spruce-200'
              }`}
            >
              <User className="size-3.5" />
              <span>Profile</span>
            </button>
          </div>

          {/* TAB 1: SHORTCUTS */}
          {activeTab === 'shortcuts' && (
            <div className="space-y-6">
              {/* OS Keycap & WCAG 2.1.4 Controls */}
              <div className="p-5 sm:p-6 rounded-xl border border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold text-spruce-950 dark:text-white">
                      Keyboard &amp; OS Preferences
                    </h2>
                    <p className="text-xs text-spruce-500 dark:text-spruce-400 mt-0.5">
                      Detected OS:{' '}
                      <span suppressHydrationWarning className="font-semibold text-spruce-800 dark:text-spruce-200">
                        {getPlatformLabel(detectedPlatform)}
                      </span>
                    </p>
                  </div>

                  {(Object.keys(customBindings).length > 0 ||
                    !shortcutsEnabled ||
                    disableSingleKeyShortcuts ||
                    platformOverride !== 'auto') && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        resetAllShortcutSettings();
                        setCapturingShortcutId(null);
                        setRemapFeedback(null);
                        toast.success('Keyboard shortcuts restored to defaults.');
                      }}
                      className="h-7 text-xs gap-1.5"
                    >
                      <RotateCcw className="size-3" />
                      <span>Reset all defaults</span>
                    </Button>
                  )}
                </div>

                {/* Keycap layout selector */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-3 border-t border-spruce-100 dark:border-spruce-800/60">
                  <div>
                    <p className="text-xs font-semibold text-spruce-900 dark:text-white">
                      Modifier key display
                    </p>
                    <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                      Show Ctrl / Alt (Windows/Linux) or ⌘ / ⌥ (macOS). Stored locally only.
                    </p>
                  </div>
                  <div
                    role="group"
                    aria-label="Modifier key display layout"
                    className="grid grid-cols-3 sm:inline-flex w-full sm:w-auto items-center p-0.5 rounded-lg bg-spruce-100 dark:bg-spruce-800 border border-spruce-200 dark:border-spruce-700"
                  >
                    {(
                      [
                        { id: 'auto', label: 'Auto' },
                        { id: 'windows', label: 'Windows / Linux' },
                        { id: 'mac', label: 'macOS' },
                      ] as ReadonlyArray<{ id: PlatformPreference; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={platformOverride === opt.id}
                        onClick={() => setPlatformOverride(opt.id)}
                        className={`px-2 sm:px-2.5 py-1 rounded-md text-[11px] font-semibold text-center transition-colors cursor-pointer ${
                          platformOverride === opt.id
                            ? 'bg-white dark:bg-spruce-950 text-spruce-950 dark:text-white shadow-2xs'
                            : 'text-spruce-600 dark:text-spruce-300 hover:text-spruce-950 dark:hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Global Enable & WCAG 2.1.4 Single-Key Safeguard */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-spruce-100 dark:border-spruce-800/60">
                  <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-spruce-50/70 dark:bg-spruce-950/40 border border-spruce-200/70 dark:border-spruce-800">
                    <div>
                      <p className="text-xs font-semibold text-spruce-900 dark:text-white">
                        Enable keyboard shortcuts
                      </p>
                      <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                        Esc remains active for dismissing dialogs.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={shortcutsEnabled}
                      aria-label="Enable keyboard shortcuts"
                      onClick={() =>
                        updateShortcutSettings({ shortcutsEnabled: !shortcutsEnabled })
                      }
                      className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                        shortcutsEnabled
                          ? 'bg-spruce-700 dark:bg-spruce-400'
                          : 'bg-spruce-300 dark:bg-spruce-700'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block size-4 rounded-full bg-white dark:bg-spruce-950 shadow-xs transition-transform ${
                          shortcutsEnabled ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-spruce-50/70 dark:bg-spruce-950/40 border border-spruce-200/70 dark:border-spruce-800">
                    <div>
                      <p className="text-xs font-semibold text-spruce-900 dark:text-white">
                        Disable single-key shortcuts
                      </p>
                      <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                        Keep modifier shortcuts active while ignoring bare keys.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={disableSingleKeyShortcuts}
                      aria-label="Disable single-key shortcuts"
                      onClick={() =>
                        updateShortcutSettings({
                          disableSingleKeyShortcuts: !disableSingleKeyShortcuts,
                        })
                      }
                      className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                        disableSingleKeyShortcuts
                          ? 'bg-spruce-700 dark:bg-spruce-400'
                          : 'bg-spruce-300 dark:bg-spruce-700'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block size-4 rounded-full bg-white dark:bg-spruce-950 shadow-xs transition-transform ${
                          disableSingleKeyShortcuts ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>

              {Object.entries(categorizedShortcuts).map(([category, items]) => (
                <div
                  key={category}
                  className="p-5 sm:p-6 rounded-xl border border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900 shadow-xs space-y-3"
                >
                  <h2 className="text-xs font-bold uppercase tracking-wider text-spruce-500 dark:text-spruce-400">
                    {category}
                  </h2>

                  <div className="divide-y divide-spruce-100 dark:divide-spruce-800/60">
                    {items.map((item) => {
                      const effectiveKeys = resolveShortcutKeys(item.id, customBindings);
                      const effectiveIsSeq = resolveShortcutIsSequence(item.id, customBindings);
                      const isCustomized = Boolean(customBindings[item.id]);
                      const isCapturing = capturingShortcutId === item.id;
                      const rowError =
                        remapFeedback && remapFeedback.id === item.id
                          ? remapFeedback.message
                          : null;

                      return (
                        <div
                          key={item.id}
                          className="py-3 first:pt-0 last:pb-0 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0 pr-2 flex-1">
                              <div className="flex items-center gap-2">
                                <p className="text-xs sm:text-sm font-medium text-spruce-900 dark:text-white">
                                  {item.label}
                                </p>
                                {isCustomized && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300/70 dark:border-amber-800">
                                    Custom
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-spruce-500 dark:text-spruce-400 mt-0.5">
                                {item.description}
                              </p>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {isCapturing ? (
                                <span
                                  role="status"
                                  aria-live="polite"
                                  className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/50 border border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200 animate-pulse"
                                >
                                  Press new keys (Esc to cancel)
                                </span>
                              ) : (
                                <ShortcutKeys
                                  keys={effectiveKeys}
                                  isSequence={effectiveIsSeq}
                                  kbdClassName="px-2 py-0.5 text-[11px]"
                                />
                              )}

                              {item.remappable && (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRemapFeedback(null);
                                      setCapturingShortcutId(isCapturing ? null : item.id);
                                    }}
                                    className="px-2 py-1 rounded text-[11px] font-semibold border border-spruce-200 dark:border-spruce-700 text-spruce-700 dark:text-spruce-300 hover:bg-spruce-100 dark:hover:bg-spruce-800 transition-colors cursor-pointer"
                                  >
                                    {isCapturing ? 'Cancel' : 'Edit'}
                                  </button>
                                  {isCustomized && !isCapturing && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        resetCustomBinding(item.id);
                                        setRemapFeedback(null);
                                        toast.success(`Reset "${item.label}" to default.`);
                                      }}
                                      aria-label={`Reset ${item.label} shortcut to default`}
                                      className="px-2 py-1 rounded text-[11px] font-medium text-spruce-500 hover:text-spruce-900 dark:hover:text-white hover:underline cursor-pointer"
                                    >
                                      Reset
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>

                          {rowError && (
                            <p
                              role="alert"
                              className="text-[11px] font-medium text-rose-600 dark:text-rose-400"
                            >
                              {rowError}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* TAB 2: NOTIFICATIONS */}
          {activeTab === 'notifications' && (
            <div className="space-y-6">
              {/* Master Email Toggle Card */}
              <div className="p-5 sm:p-6 rounded-xl border border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900 shadow-xs space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Mail className="size-4 text-spruce-600 dark:text-spruce-300" />
                      <h2 className="text-sm font-bold text-spruce-900 dark:text-white">
                        Outbound Email Notifications
                      </h2>
                    </div>
                    <p className="text-xs text-spruce-500 dark:text-spruce-400">
                      Deliver ticket updates, responses, and alerts to {user?.email}.
                    </p>
                  </div>

                  <input
                    type="checkbox"
                    checked={masterEnabled}
                    disabled={isLoadingPrefs || updatePrefsMutation.isPending}
                    onChange={(e) => handleToggleMaster(e.target.checked)}
                    className="size-5 rounded border-spruce-300 text-spruce-700 focus:ring-spruce-500 cursor-pointer"
                  />
                </div>
                {user?.role === 'ADMIN' && (
                  <p className="text-[11px] text-spruce-600 dark:text-spruce-300 bg-spruce-50 dark:bg-spruce-800/60 border border-spruce-200 dark:border-spruce-700 rounded-lg px-3 py-2">
                    When Discord webhook integration is enabled in Operational Settings, admin ticket-creation and SLA alert emails are routed to Discord instead of email while in-app notifications remain active.
                  </p>
                )}
              </div>

              {/* Event-specific preferences */}
              <div className="p-5 sm:p-6 rounded-xl border border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900 shadow-xs space-y-4">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-spruce-500 dark:text-spruce-400">
                    Event Notification Preferences ({roleLabel})
                  </h3>
                  <p className="text-xs text-spruce-500 dark:text-spruce-400 mt-0.5">
                    Toggle individual event alerts to customize which updates create in-app notifications and trigger outbound emails.
                  </p>
                </div>

                <div className="divide-y divide-spruce-100 dark:divide-spruce-800/60 pt-1">
                  {relevantEvents.map((evt) => {
                    const isChecked = preferences[evt.key] !== false;

                    return (
                      <div
                        key={evt.key}
                        className="py-3.5 first:pt-2 last:pb-0 flex items-center justify-between gap-4"
                      >
                        <div className="min-w-0 pr-3">
                          <p className="text-xs sm:text-sm font-semibold text-spruce-900 dark:text-white">
                            {evt.title}
                          </p>
                          <p className="text-xs text-spruce-500 dark:text-spruce-400 mt-0.5">
                            {evt.desc}
                          </p>
                        </div>

                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={updatePrefsMutation.isPending}
                          onChange={(e) => handleToggleEvent(evt.key, e.target.checked)}
                          className="size-4 rounded border-spruce-300 text-spruce-700 focus:ring-spruce-500 cursor-pointer"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: PROFILE */}
          {activeTab === 'profile' && (
            <div className="space-y-6">
              <div className="p-5 sm:p-6 rounded-xl border border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900 shadow-xs space-y-6">
                <div className="flex items-center gap-4">
                  <div className="size-14 rounded-full bg-spruce-800 text-spruce-200 dark:bg-spruce-200 dark:text-spruce-900 font-extrabold flex items-center justify-center text-lg shrink-0 shadow-xs">
                    {getUserInitial(user as any)}
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-spruce-900 dark:text-white truncate">
                      {getUserDisplayName(user, 'User')}
                    </h2>
                    <div className="mt-1">
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-spruce-100 dark:bg-spruce-800 text-spruce-700 dark:text-spruce-300 border border-spruce-200 dark:border-spruce-700">
                        {roleLabel}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="pt-4 border-t border-spruce-100 dark:border-spruce-800 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-3.5 rounded-lg bg-spruce-50/70 dark:bg-spruce-950/40 border border-spruce-200/60 dark:border-spruce-800/60">
                    <span className="text-[11px] font-medium text-spruce-500 dark:text-spruce-400">
                      Full Name
                    </span>
                    <p className="text-xs sm:text-sm font-semibold text-spruce-900 dark:text-white mt-0.5">
                      {user?.fullName || 'Not provided'}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-lg bg-spruce-50/70 dark:bg-spruce-950/40 border border-spruce-200/60 dark:border-spruce-800/60">
                    <span className="text-[11px] font-medium text-spruce-500 dark:text-spruce-400">
                      Email Address
                    </span>
                    <p className="text-xs sm:text-sm font-semibold text-spruce-900 dark:text-white mt-0.5">
                      {user?.email || 'Not provided'}
                    </p>
                  </div>
                </div>
              </div>

              <ProfileSecuritySettings user={user} />
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
