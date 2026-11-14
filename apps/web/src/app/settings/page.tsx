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
} from 'lucide-react';
import { AppHeader } from '@components/navigation/app-header';
import { ContextualLoader } from '@ui/contextual-loader';
import { useAuthStore } from '@store/auth.store';
import { useRealtimeEvents } from '@hooks/use-realtime-events';
import { getStoredSession, getUserDisplayName, getUserInitial } from '@lib/helpers';
import { getScopedShortcuts, ShortcutItem } from '@lib/shortcuts-registry';
import {
  useUserNotificationPreferences,
  useUpdateUserNotificationPreferences,
} from '@lib/email-delivery-api';
import { toast } from '@store/toast.store';
import { ProfileSecuritySettings } from '@components/profile/profile-security-settings';
import { isDemoModeUiVisible } from '@lib/demo-showcase';

type SettingsTab = 'shortcuts' | 'notifications' | 'profile';

export default function SettingsPage() {
  const isDemoMode = isDemoModeUiVisible();
  const router = useRouter();
  const { status: realtimeStatus } = useRealtimeEvents();
  const {
    user,
    isSessionVerified,
    isVerifyingSession,
    isSwitchingPersona,
    ensureSessionVerified,
    clearSession,
  } = useAuthStore();

  const [activeTab, setActiveTab] = useState<SettingsTab>('profile');

  // Verify auth session
  useEffect(() => {
    if (isSessionVerified && user) return;
    const stored = getStoredSession();
    if (!stored?.accessToken && !user) {
      router.replace('/');
      return;
    }
    ensureSessionVerified().then((verified) => {
      if (!verified) router.replace('/');
    });
  }, [isSessionVerified, user, ensureSessionVerified, router]);

  const { data: prefData, isLoading: isLoadingPrefs } = useUserNotificationPreferences();
  const updatePrefsMutation = useUpdateUserNotificationPreferences();

  const handleSignOut = () => {
    clearSession();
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

  if (
    !user?.fullName ||
    isVerifyingSession ||
    !isSessionVerified ||
    isSwitchingPersona
  ) {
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
      title: 'Support Replies & Staff Notes',
      desc: 'Get notified as soon as an IT engineer updates your ticket.',
    },
    {
      key: 'TICKET_FOLLOW_UP_REQUESTED',
      title: 'Action Required: Diagnostic Info Requests',
      desc: 'Alerts when support engineers need clarification or screenshots.',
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

      <main className="flex-1 py-6 sm:py-10 px-3 sm:px-6 lg:px-8 overflow-x-hidden">
        <div className="max-w-4xl mx-auto space-y-6">
          {/* Header */}
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-spruce-950 dark:text-white flex items-center flex-wrap gap-2.5">
              <span>Settings</span>
              {isDemoMode && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-100/90 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700/80">
                  <span className="size-1.5 rounded-full bg-amber-500 animate-pulse" />
                  Demo Showcase
                </span>
              )}
            </h1>
            <p className="text-xs sm:text-sm text-spruce-600 dark:text-spruce-400">
              Manage your notifications, keyboard shortcuts, and account profile.
            </p>
          </div>

          {/* Navigation Tabs */}
          <div className="flex items-center gap-2 border-b border-spruce-200 dark:border-spruce-800">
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
              {Object.entries(categorizedShortcuts).map(([category, items]) => (
                <div
                  key={category}
                  className="p-5 sm:p-6 rounded-xl border border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900 shadow-xs space-y-3"
                >
                  <h2 className="text-xs font-bold uppercase tracking-wider text-spruce-500 dark:text-spruce-400">
                    {category}
                  </h2>

                  <div className="divide-y divide-spruce-100 dark:divide-spruce-800/60">
                    {items.map((item) => (
                      <div
                        key={item.id}
                        className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-4"
                      >
                        <div className="min-w-0 pr-2">
                          <p className="text-xs sm:text-sm font-medium text-spruce-900 dark:text-white">
                            {item.label}
                          </p>
                          <p className="text-xs text-spruce-500 dark:text-spruce-400 mt-0.5">
                            {item.description}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {item.keys.map((k) => (
                            <kbd
                              key={k}
                              className="font-mono text-[11px] px-2 py-0.5 rounded bg-spruce-100 dark:bg-spruce-800 border border-spruce-300/80 dark:border-spruce-700 font-semibold text-spruce-800 dark:text-spruce-200 shadow-2xs"
                            >
                              {k}
                            </kbd>
                          ))}
                        </div>
                      </div>
                    ))}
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
                    <p className="text-xs text-spruce-500 dark:text-spruce-400 truncate">
                      {user?.email}
                    </p>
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
