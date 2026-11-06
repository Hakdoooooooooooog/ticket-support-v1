'use client';

import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  User,
  SlidersHorizontal,
  RotateCcw,
  ShieldCheck,
  Check,
  Sparkles,
  Command,
  ArrowRight,
  Info,
} from 'lucide-react';
import { Button } from '@ui/button';
import { AppHeader } from '@components/navigation/app-header';
import { ContextualLoader } from '@ui/contextual-loader';
import { QuickActionsModal } from '@components/navigation/quick-actions-modal';
import { useAuthStore } from '@store/auth.store';
import { useShortcutsStore, DEFAULT_SHORTCUTS_SETTINGS } from '@store/shortcuts.store';
import { useRealtimeEvents } from '@hooks/use-realtime-events';
import { useMounted } from '@hooks/use-mounted';
import { getStoredSession, getUserDisplayName, getUserInitial } from '@lib/helpers';
import { getScopedShortcuts } from '@lib/shortcuts-registry';
import { useKeyHoldRateLimit } from '@hooks/use-key-hold-rate-limit';

type SettingsTab = 'profile' | 'controls';

export default function SettingsPage() {
  const router = useRouter();
  const isMounted = useMounted();
  const { status: realtimeStatus } = useRealtimeEvents();
  const {
    user,
    isSessionVerified,
    isVerifyingSession,
    ensureSessionVerified,
    clearSession,
  } = useAuthStore();

  const shortcutsStore = useShortcutsStore();
  const [activeTab, setActiveTab] = useState<SettingsTab>('controls');
  const [isQuickActionsOpen, setIsQuickActionsOpen] = useState(false);
  const [saveToast, setSaveToast] = useState(false);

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

  if (!user?.fullName || isVerifyingSession || !isSessionVerified) {
    return <ContextualLoader context="portal-auth" />;
  }

  const backLink =
    role === 'ADMIN' || role === 'AGENT'
      ? { href: '/admin', label: 'IT Console' }
      : { href: '/portal', label: 'Customer Portal' };

  const triggerToast = () => {
    setSaveToast(true);
    setTimeout(() => setSaveToast(false), 2000);
  };

  return (
    <div className="min-h-screen flex flex-col bg-spruce-50 dark:bg-spruce-950 text-spruce-950 dark:text-spruce-50">
      <AppHeader
        user={user}
        realtimeStatus={realtimeStatus}
        onSignOut={handleSignOut}
        titleBadge="User Settings"
        backLink={backLink}
        showAdminSwitch={role === 'ADMIN' || role === 'AGENT'}
      />

      <main className="flex-1 py-6 sm:py-10 px-3 sm:px-6 lg:px-8 overflow-x-hidden">
        <div className="max-w-5xl mx-auto space-y-6 sm:space-y-8">
          {/* Header Title */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-spruce-950 dark:text-white">
                Account &amp; System Preferences
              </h1>
              <p className="text-xs sm:text-sm text-spruce-600 dark:text-spruce-400">
                Configure keyboard rate limits, control sensitivities, and inspect your role-scoped permissions.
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
              onClick={() => setActiveTab('controls')}
              className={`flex items-center gap-2 py-2.5 px-4 text-xs font-semibold border-b-2 transition-colors cursor-pointer ${
                activeTab === 'controls'
                  ? 'border-spruce-700 dark:border-spruce-300 text-spruce-950 dark:text-white'
                  : 'border-transparent text-spruce-500 hover:text-spruce-800 dark:hover:text-spruce-200'
              }`}
            >
              <SlidersHorizontal className="size-3.5" />
              <span>Controls &amp; Shortcuts</span>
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
              <span>Profile &amp; Account</span>
            </button>
          </div>

          {/* TAB 1: CONTROLS & SHORTCUTS */}
          {activeTab === 'controls' && (
            <div className="space-y-6">
              {/* Rate Limiting & Keyboard Customization Card */}
              <div className="p-5 sm:p-6 rounded-xl border border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900 shadow-sm space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-spruce-100 dark:border-spruce-800">
                  <div>
                    <h2 className="text-sm sm:text-base font-bold text-spruce-900 dark:text-white">
                      Keyboard Rate-Limiting &amp; Press-and-Hold
                    </h2>
                    <p className="text-xs text-spruce-500 dark:text-spruce-400">
                      Customize responsiveness and cadence when holding down navigation and zoom controls.
                    </p>
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      shortcutsStore.resetToDefaults();
                      triggerToast();
                    }}
                    className="h-8 px-2.5 text-xs gap-1.5 self-start sm:self-auto"
                  >
                    <RotateCcw className="size-3" />
                    <span>Reset to Defaults</span>
                  </Button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Key Repeat Throttle */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-spruce-800 dark:text-spruce-200">
                        Zoom &amp; Canvas Key Repeat Throttle
                      </label>
                      <span className="font-mono text-xs text-spruce-600 dark:text-spruce-300 bg-spruce-100 dark:bg-spruce-800 px-2 py-0.5 rounded">
                        {shortcutsStore.keyRepeatThrottleMs} ms
                      </span>
                    </div>
                    <input
                      type="range"
                      min={30}
                      max={200}
                      step={5}
                      value={shortcutsStore.keyRepeatThrottleMs}
                      onChange={(e) => {
                        shortcutsStore.updateSettings({
                          keyRepeatThrottleMs: Number(e.target.value),
                        });
                        triggerToast();
                      }}
                      className="w-full accent-spruce-700 dark:accent-spruce-300 cursor-pointer"
                    />
                    <p className="text-[11px] text-spruce-500">
                      Interval between repeated executions when holding <kbd className="font-mono">+</kbd> / <kbd className="font-mono">-</kbd>.
                    </p>
                  </div>

                  {/* Ticket Nav Throttle */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-spruce-800 dark:text-spruce-200">
                        Ticket Detail Triage Hold Cadence (<kbd className="font-mono">J</kbd>/<kbd className="font-mono">K</kbd>)
                      </label>
                      <span className="font-mono text-xs text-spruce-600 dark:text-spruce-300 bg-spruce-100 dark:bg-spruce-800 px-2 py-0.5 rounded">
                        {shortcutsStore.ticketNavThrottleMs} ms
                      </span>
                    </div>
                    <input
                      type="range"
                      min={80}
                      max={400}
                      step={10}
                      value={shortcutsStore.ticketNavThrottleMs}
                      onChange={(e) => {
                        shortcutsStore.updateSettings({
                          ticketNavThrottleMs: Number(e.target.value),
                        });
                        triggerToast();
                      }}
                      className="w-full accent-spruce-700 dark:accent-spruce-300 cursor-pointer"
                    />
                    <p className="text-[11px] text-spruce-500">
                      Pacing when holding down arrow or J/K keys in ticket triage.
                    </p>
                  </div>
                </div>

                <div className="pt-4 border-t border-spruce-100 dark:border-spruce-800">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-spruce-400 mb-4">
                    Image Lightbox Control Parameters
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-spruce-700 dark:text-spruce-300">
                        Normal Zoom Step
                      </label>
                      <select
                        value={shortcutsStore.lightboxConfig.normalZoomStep}
                        onChange={(e) => {
                          shortcutsStore.updateLightboxConfig({
                            normalZoomStep: Number(e.target.value),
                          });
                          triggerToast();
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-spruce-200 dark:border-spruce-700 bg-white dark:bg-spruce-800 text-xs text-spruce-900 dark:text-white"
                      >
                        <option value={0.15}>0.15x (Gentle)</option>
                        <option value={0.25}>0.25x (Default standard)</option>
                        <option value={0.5}>0.50x (Fast)</option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-spruce-700 dark:text-spruce-300">
                        Shift Fine Zoom Step
                      </label>
                      <select
                        value={shortcutsStore.lightboxConfig.fineZoomStep}
                        onChange={(e) => {
                          shortcutsStore.updateLightboxConfig({
                            fineZoomStep: Number(e.target.value),
                          });
                          triggerToast();
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-spruce-200 dark:border-spruce-700 bg-white dark:bg-spruce-800 text-xs text-spruce-900 dark:text-white"
                      >
                        <option value={0.05}>0.05x (Micro)</option>
                        <option value={0.1}>0.10x (Default fine)</option>
                        <option value={0.15}>0.15x (Moderate)</option>
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-spruce-700 dark:text-spruce-300">
                        Rotation Angle Step
                      </label>
                      <select
                        value={shortcutsStore.lightboxConfig.rotationStep}
                        onChange={(e) => {
                          shortcutsStore.updateLightboxConfig({
                            rotationStep: Number(e.target.value),
                          });
                          triggerToast();
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-spruce-200 dark:border-spruce-700 bg-white dark:bg-spruce-800 text-xs text-spruce-900 dark:text-white"
                      >
                        <option value={45}>45° (Octant)</option>
                        <option value={90}>90° (Quarter turn - standard)</option>
                        <option value={180}>180° (Half turn)</option>
                      </select>
                    </div>
                  </div>
                </div>

                {saveToast && (
                  <div className="inline-flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                    <Check className="size-3.5" />
                    <span>Preferences saved instantly to browser storage</span>
                  </div>
                )}
              </div>

              {/* Scoped Keyboard Shortcuts Cheat-Sheet */}
              <div className="p-5 sm:p-6 rounded-xl border border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900 shadow-sm space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm sm:text-base font-bold text-spruce-900 dark:text-white">
                      Active Shortcuts for Your Scope ({role})
                    </h2>
                    <p className="text-xs text-spruce-500 dark:text-spruce-400">
                      Shortcuts permitted by your authorization level.
                    </p>
                  </div>
                  <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-spruce-100 dark:bg-spruce-800 text-spruce-700 dark:text-spruce-300">
                    {role} Level
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                  {scopedShortcuts.map((item) => (
                    <div
                      key={item.id}
                      className="p-3 rounded-lg border border-spruce-200/80 dark:border-spruce-800 bg-spruce-50/50 dark:bg-spruce-950/40 flex flex-col justify-between gap-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-spruce-900 dark:text-white">
                            {item.label}
                          </p>
                          <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                            {item.description}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {item.keys.map((k) => (
                            <kbd
                              key={k}
                              className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white dark:bg-spruce-900 border border-spruce-300 dark:border-spruce-700 font-semibold text-spruce-800 dark:text-spruce-200"
                            >
                              {k}
                            </kbd>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[10px] text-spruce-400 pt-1 border-t border-spruce-200/40 dark:border-spruce-800/40">
                        <span>{item.category}</span>
                        <span className="font-mono">
                          {item.repeatable ? 'Continuous hold' : 'Discrete single-shot'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: PROFILE & ACCOUNT */}
          {activeTab === 'profile' && (
            <div className="p-5 sm:p-6 rounded-xl border border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900 shadow-sm space-y-6">
              <div className="flex items-center gap-4 pb-6 border-b border-spruce-100 dark:border-spruce-800">
                <div className="size-14 rounded-full bg-spruce-800 text-spruce-200 dark:bg-spruce-200 dark:text-spruce-900 font-extrabold flex items-center justify-center text-lg shrink-0 shadow-sm">
                  {getUserInitial(user as any)}
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-spruce-900 dark:text-white truncate">
                    {getUserDisplayName(user, 'User')}
                  </h2>
                  <p className="text-xs text-spruce-500 dark:text-spruce-400 truncate">
                    {user?.email}
                  </p>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-spruce-100 dark:bg-spruce-800 text-spruce-700 dark:text-spruce-300">
                      {role} Scope
                    </span>
                    <span className="text-[11px] text-spruce-400">
                      User ID: {user?.id}
                    </span>
                  </div>
                </div>
              </div>

              {/* Notice regarding future profile updates */}
              <div className="p-3.5 rounded-lg border border-spruce-200 dark:border-spruce-700/80 bg-spruce-50 dark:bg-spruce-950/60 flex items-start gap-2.5 text-xs text-spruce-600 dark:text-spruce-300">
                <Info className="size-4 text-spruce-500 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-spruce-900 dark:text-white">Profile Overview:</span>
                  <p className="mt-0.5">
                    Your account identity and role assignments are authenticated via IT directory credentials. Editable profile attributes will be enabled in a future release.
                  </p>
                </div>
              </div>

              {/* Readonly Form Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-spruce-700 dark:text-spruce-300">
                    Full Name
                  </label>
                  <input
                    type="text"
                    disabled
                    value={user?.fullName || ''}
                    className="w-full px-3 py-2 rounded-lg border border-spruce-200 dark:border-spruce-700 bg-spruce-100/70 dark:bg-spruce-800/60 text-xs text-spruce-700 dark:text-spruce-300 cursor-not-allowed"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-spruce-700 dark:text-spruce-300">
                    Email Address
                  </label>
                  <input
                    type="email"
                    disabled
                    value={user?.email || ''}
                    className="w-full px-3 py-2 rounded-lg border border-spruce-200 dark:border-spruce-700 bg-spruce-100/70 dark:bg-spruce-800/60 text-xs text-spruce-700 dark:text-spruce-300 cursor-not-allowed"
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-spruce-100 dark:border-spruce-800 flex justify-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleSignOut}
                  className="text-xs h-9 px-4 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-900 hover:bg-rose-50 dark:hover:bg-rose-950"
                >
                  Sign Out of Account
                </Button>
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
