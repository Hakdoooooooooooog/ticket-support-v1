'use client';

import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  User,
  Keyboard,
  Command,
} from 'lucide-react';
import { Button } from '@ui/button';
import { AppHeader } from '@components/navigation/app-header';
import { ContextualLoader } from '@ui/contextual-loader';
import { QuickActionsModal } from '@components/navigation/quick-actions-modal';
import { useAuthStore } from '@store/auth.store';
import { useRealtimeEvents } from '@hooks/use-realtime-events';
import { getStoredSession, getUserDisplayName, getUserInitial } from '@lib/helpers';
import { getScopedShortcuts, ShortcutItem } from '@lib/shortcuts-registry';
import { useKeyHoldRateLimit } from '@hooks/use-key-hold-rate-limit';

type SettingsTab = 'shortcuts' | 'profile';

export default function SettingsPage() {
  const router = useRouter();
  const { status: realtimeStatus } = useRealtimeEvents();
  const {
    user,
    isSessionVerified,
    isVerifyingSession,
    ensureSessionVerified,
    clearSession,
  } = useAuthStore();

  const [activeTab, setActiveTab] = useState<SettingsTab>('shortcuts');
  const [isQuickActionsOpen, setIsQuickActionsOpen] = useState(false);

  // Global Ctrl+K / ? shortcut
  useKeyHoldRateLimit({
    enabled: true,
    shortcuts: [
      {
        key: 'k',
        modifiers: { ctrlOrMeta: true },
        repeatable: false,
        handler: () => setIsQuickActionsOpen(true),
      },
      {
        key: '?',
        repeatable: false,
        handler: () => setIsQuickActionsOpen(true),
      },
    ],
  });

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

  const handleSignOut = () => {
    clearSession();
    router.replace('/');
  };

  const role = user?.role || 'USER';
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

  if (!user?.fullName || isVerifyingSession || !isSessionVerified) {
    return <ContextualLoader context="portal-auth" />;
  }

  const backLink =
    role === 'ADMIN' || role === 'AGENT'
      ? { href: '/admin', label: 'IT Console' }
      : { href: '/portal', label: 'Customer Portal' };

  const roleLabel =
    role === 'ADMIN'
      ? 'Administrator'
      : role === 'AGENT'
        ? 'Support Agent'
        : 'Customer';

  return (
    <div className="min-h-screen flex flex-col bg-spruce-50 dark:bg-spruce-950 text-spruce-950 dark:text-spruce-50">
      <AppHeader
        user={user}
        realtimeStatus={realtimeStatus}
        onSignOut={handleSignOut}
        titleBadge="Settings"
        backLink={backLink}
        showAdminSwitch={role === 'ADMIN' || role === 'AGENT'}
      />

      <main className="flex-1 py-6 sm:py-10 px-3 sm:px-6 lg:px-8 overflow-x-hidden">
        <div className="max-w-4xl mx-auto space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-spruce-950 dark:text-white">
                Settings
              </h1>
              <p className="text-xs sm:text-sm text-spruce-600 dark:text-spruce-400">
                Manage your account and keyboard shortcuts.
              </p>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsQuickActionsOpen(true)}
              className="h-8.5 px-3 text-xs gap-1.5 self-start sm:self-auto border-spruce-300 dark:border-spruce-700"
            >
              <Command className="size-3.5" />
              <span>Quick Actions</span>
              <kbd className="font-mono text-[10px] px-1 py-0.2 rounded bg-spruce-100 dark:bg-spruce-800 text-spruce-700 dark:text-spruce-300">
                ⌘K
              </kbd>
            </Button>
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

          {/* TAB 2: PROFILE */}
          {activeTab === 'profile' && (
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
          )}
        </div>
      </main>

      <QuickActionsModal
        isOpen={isQuickActionsOpen}
        onClose={() => setIsQuickActionsOpen(false)}
      />
    </div>
  );
}
