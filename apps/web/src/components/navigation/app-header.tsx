'use client';

import { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  PlusCircle,
  ShieldCheck,
  LogOut,
  Menu,
  X,
  Bell,
  SlidersHorizontal,
  Keyboard,
  Search,
  ChevronDown,
} from 'lucide-react';
import { Button } from '@ui/button';
import { ThemeToggle } from '@components/theme-toggle';
import { TimezoneBadge } from '@ui/timezone-badge';
import { NotificationCenter } from '@components/notification-center';
import { DemoShowcaseDock } from '@components/demo/demo-showcase-dock';
import { ShortcutKeys } from '@ui/shortcut-keys';
import { AuthUser, getUserDisplayName, getUserInitial, cn } from '@lib/helpers';
import { useKeyHoldRateLimit } from '@hooks/use-key-hold-rate-limit';
import { useClientPlatform } from '@hooks/use-client-platform';
import { useShortcutsStore } from '@store/shortcuts.store';
import {
  bindingToKeyMatcher,
  resolveShortcutIsSequence,
  resolveShortcutKeys,
} from '@lib/shortcuts-registry';
import { formatShortcutAriaLabel, formatShortcutCompact } from '@lib/platform';
import { useConnectivityStore } from '@lib/http-transport';
import {
  REALTIME_INDICATOR_DOT_CLASSES,
  REALTIME_INDICATOR_LABELS,
  resolveRealtimeIndicator,
} from '@lib/realtime-indicator';

const QuickActionsModal = dynamic(
  () =>
    import('@components/navigation/quick-actions-modal').then(
      (m) => m.QuickActionsModal,
    ),
  { ssr: false },
);

export interface AppHeaderProps {
  user: AuthUser | null;
  realtimeStatus?: 'connected' | 'connecting' | 'disconnected' | 'idle';
  onSignOut: () => void;
  onSelectTicket?: (ticketId: string) => void;
  onOpenReportTicket?: () => void;
  titleBadge?: string;
  showAdminSwitch?: boolean;
  backLink?: { href: string; label: string };
}

export function AppHeader({
  user,
  realtimeStatus = 'connected',
  onSignOut,
  onSelectTicket,
  onOpenReportTicket,
  titleBadge = 'Customer portal',
  showAdminSwitch = true,
  backLink,
}: AppHeaderProps) {
  const router = useRouter();
  const isOnline = useConnectivityStore((s) => s.isOnline);
  const realtimeTone = resolveRealtimeIndicator(isOnline, realtimeStatus);
  const { effectivePlatform } = useClientPlatform();
  const customBindings = useShortcutsStore((s) => s.customBindings);

  const quickActionsKeys = resolveShortcutKeys('global-quick-actions', customBindings);
  const quickActionsIsSeq = resolveShortcutIsSequence('global-quick-actions', customBindings);
  const settingsKeys = resolveShortcutKeys('global-settings', customBindings);
  const settingsIsSeq = resolveShortcutIsSequence('global-settings', customBindings);
  const focusSearchKeys = resolveShortcutKeys('global-focus-search', customBindings);
  const focusSearchIsSeq = resolveShortcutIsSequence('global-focus-search', customBindings);
  const newTicketKeys = resolveShortcutKeys('portal-report-ticket', customBindings);
  const newTicketCompact = formatShortcutCompact(newTicketKeys, effectivePlatform);
  const quickActionsCompact = formatShortcutCompact(
    quickActionsKeys,
    effectivePlatform,
    quickActionsIsSeq,
  );
  const quickActionsAria = formatShortcutAriaLabel(
    quickActionsKeys,
    effectivePlatform,
    quickActionsIsSeq,
  );

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isQuickActionsOpen, setIsQuickActionsOpen] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

  // Global listener for quick actions, G S sequence (Settings), and search focus
  useKeyHoldRateLimit({
    enabled: true,
    shortcuts: [
      {
        ...bindingToKeyMatcher(quickActionsKeys, quickActionsIsSeq),
        repeatable: false,
        handler: () => setIsQuickActionsOpen((prev) => !prev),
      },
      {
        ...bindingToKeyMatcher(settingsKeys, settingsIsSeq),
        repeatable: false,
        handler: () => router.push('/settings'),
      },
      {
        ...bindingToKeyMatcher(focusSearchKeys, focusSearchIsSeq),
        repeatable: false,
        handler: (e) => {
          const inputs = Array.from(
            document.querySelectorAll<HTMLInputElement>('[data-search-input="true"]')
          );
          const target = inputs.find((el) => el.offsetParent !== null) || inputs[0];
          if (target) {
            e.preventDefault();
            target.focus();
            target.select();
          }
        },
      },
    ],
  });

  // Close user dropdown menu when Escape is pressed
  useKeyHoldRateLimit({
    enabled: isUserMenuOpen,
    priority: 'drawer',
    shortcuts: [
      {
        key: 'Escape',
        repeatable: false,
        handler: () => setIsUserMenuOpen(false),
      },
    ],
  });

  // Close user menu on click outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        userMenuRef.current &&
        !userMenuRef.current.contains(event.target as Node)
      ) {
        setIsUserMenuOpen(false);
      }
    }
    if (isUserMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isUserMenuOpen]);

  const roleLabel =
    user?.role === 'ADMIN'
      ? 'Administrator'
      : user?.role === 'AGENT'
        ? 'Support Agent'
        : 'Customer';

  return (
    <header className="sticky top-0 z-30 border-b border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-950 px-3 sm:px-6 lg:px-8 h-16 flex items-center">
      <div className="max-w-7xl mx-auto w-full flex items-center justify-between gap-2 sm:gap-4 min-w-0">
        {/* Left Side: Brand Logo, Context Badge & Realtime Status */}
        <div className="flex items-center gap-1.5 sm:gap-3 min-w-0">
          {backLink && (
            <Link
              href={backLink.href}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-spruce-700 dark:text-spruce-300 hover:text-spruce-950 dark:hover:text-white transition-colors py-1.5 px-2 rounded-lg border border-spruce-300 dark:border-spruce-700 bg-white dark:bg-spruce-800/80 hover:bg-spruce-100 dark:hover:bg-spruce-700 shadow-2xs shrink-0"
            >
              <span aria-hidden="true">&larr;</span>
              <span className="hidden sm:inline">{backLink.label}</span>
            </Link>
          )}

          <Link href="/" className="flex items-center gap-1.5 sm:gap-2 min-w-0 shrink group">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-spruce-800 text-spruce-300 dark:bg-spruce-300 dark:text-spruce-950 font-black flex items-center justify-center text-xs sm:text-sm shadow-2xs group-hover:scale-105 transition-transform shrink-0">
              TS
            </div>
            <span
              className={cn(
                'font-extrabold text-sm sm:text-lg tracking-tight text-spruce-900 dark:text-white truncate',
                backLink && 'hidden sm:inline',
              )}
            >
              TicketSupport
            </span>
          </Link>

          {titleBadge && (
            <div className="hidden md:flex items-center gap-2.5">
              <span aria-hidden="true" className="text-spruce-300 dark:text-spruce-700">
                /
              </span>
              <span className="text-xs font-medium text-spruce-600 dark:text-spruce-400 shrink-0">
                {titleBadge}
              </span>
            </div>
          )}

          {/* Realtime Status Dot */}
          <div className="flex items-center gap-1.5 pl-1 shrink-0">
            <span
              aria-hidden="true"
              className={cn(
                'inline-flex rounded-full h-2 w-2',
                REALTIME_INDICATOR_DOT_CLASSES[realtimeTone],
              )}
            />
            <span
              suppressHydrationWarning
              className="hidden xl:inline text-[11px] font-medium text-spruce-500 dark:text-spruce-400"
            >
              {REALTIME_INDICATOR_LABELS[realtimeTone]}
            </span>
          </div>
        </div>

        {/* Right Side: Desktop Controls */}
        <div className="hidden md:flex items-center gap-2 shrink-0">
          <TimezoneBadge className="hidden lg:inline-flex" />

          {/* Action: New Ticket */}
          {onOpenReportTicket && (
            <Button
              type="button"
              size="sm"
              onClick={onOpenReportTicket}
              className="ts-btn-primary h-8 px-3 text-xs gap-1.5 shadow-2xs cursor-pointer"
              title={`New ticket (${newTicketCompact})`}
              aria-label={`New ticket (${formatShortcutAriaLabel(newTicketKeys, effectivePlatform)})`}
            >
              <PlusCircle className="size-3.5 shrink-0" />
              <span>New ticket</span>
            </Button>
          )}

          {/* Quick Actions Search Pill */}
          <button
            type="button"
            onClick={() => setIsQuickActionsOpen(true)}
            className="h-8 px-2.5 sm:px-3 text-xs flex items-center gap-2 rounded-lg border border-spruce-200 dark:border-spruce-800 bg-spruce-50/70 dark:bg-spruce-900/60 hover:bg-spruce-100 dark:hover:bg-spruce-800 text-spruce-500 dark:text-spruce-400 hover:text-spruce-800 dark:hover:text-spruce-200 transition-colors shadow-2xs cursor-pointer"
            title={`Search or quick actions (${quickActionsCompact})`}
            aria-label={`Search or quick actions (${quickActionsAria})`}
          >
            <Search className="size-3.5 shrink-0" />
            <span className="hidden xl:inline text-xs font-normal">Search or action...</span>
            <ShortcutKeys
              keys={quickActionsKeys}
              isSequence={quickActionsIsSeq}
              compact
              className="hidden sm:inline-flex"
            />
          </button>

          <div className="h-4 w-px bg-spruce-200 dark:bg-spruce-800 mx-1" />

          {/* Utilities: Demo Guide, Theme & Notifications */}
          <div className="flex items-center gap-1.5">
            <DemoShowcaseDock variant="header" />
            <ThemeToggle />
            {onSelectTicket && <NotificationCenter onSelectTicket={onSelectTicket} />}
          </div>

          <div className="h-4 w-px bg-spruce-200 dark:bg-spruce-800 mx-1" />

          {/* User Account Menu Dropdown */}
          {user && (
            <div ref={userMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setIsUserMenuOpen((prev) => !prev)}
                className="flex items-center gap-2 py-1 px-1.5 sm:px-2 rounded-lg hover:bg-spruce-100 dark:hover:bg-spruce-800/70 border border-transparent hover:border-spruce-200 dark:hover:border-spruce-700/80 transition-colors cursor-pointer group"
                aria-expanded={isUserMenuOpen}
                aria-haspopup="true"
                title="Account menu"
              >
                <div className="size-7 rounded-full bg-spruce-800 text-spruce-200 dark:bg-spruce-200 dark:text-spruce-900 font-bold flex items-center justify-center text-xs shrink-0 shadow-2xs group-hover:scale-105 transition-transform">
                  {getUserInitial(user as any)}
                </div>
                <span
                  suppressHydrationWarning
                  className="hidden lg:inline text-xs font-medium text-spruce-800 dark:text-spruce-200 truncate max-w-[130px]"
                >
                  {getUserDisplayName(user, 'User')}
                </span>
                <ChevronDown className="size-3.5 text-spruce-400 group-hover:text-spruce-600 dark:group-hover:text-spruce-200 transition-colors shrink-0" />
              </button>

              <AnimatePresence>
                {isUserMenuOpen && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.95, y: -6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: -6 }}
                    transition={{ duration: 0.15, ease: 'easeOut' }}
                    className="absolute right-0 top-full mt-2 w-64 rounded-xl border border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900 shadow-xl z-50 overflow-hidden text-left"
                  >
                    {/* User Info Header */}
                    <div className="p-3.5 border-b border-spruce-100 dark:border-spruce-800 bg-spruce-50/70 dark:bg-spruce-950/40">
                      <div className="flex items-center gap-2.5">
                        <div className="size-9 rounded-full bg-spruce-800 text-spruce-200 dark:bg-spruce-200 dark:text-spruce-900 font-bold flex items-center justify-center text-xs shrink-0 shadow-2xs">
                          {getUserInitial(user as any)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p
                            suppressHydrationWarning
                            className="text-xs font-bold text-spruce-950 dark:text-white truncate"
                          >
                            {getUserDisplayName(user, 'User')}
                          </p>
                          <p
                            suppressHydrationWarning
                            className="text-[11px] text-spruce-500 dark:text-spruce-400 truncate"
                          >
                            {user?.email}
                          </p>
                        </div>
                      </div>
                      <div className="mt-2.5">
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-spruce-100 dark:bg-spruce-800 text-spruce-700 dark:text-spruce-300">
                          {roleLabel}
                        </span>
                      </div>
                    </div>

                    {/* Navigation Links */}
                    <div className="p-1.5 space-y-0.5 text-xs">
                      <Link
                        href="/settings"
                        onClick={() => setIsUserMenuOpen(false)}
                        className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-spruce-700 dark:text-spruce-300 hover:bg-spruce-100 dark:hover:bg-spruce-800 hover:text-spruce-950 dark:hover:text-white transition-colors group cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5">
                          <SlidersHorizontal className="size-3.5 text-spruce-500 group-hover:text-spruce-700 dark:group-hover:text-spruce-200" />
                          <span>Settings</span>
                        </div>
                        <ShortcutKeys
                          keys={settingsKeys}
                          isSequence={settingsIsSeq}
                          compact
                          kbdClassName="text-[10px] text-spruce-500 bg-transparent border-0 shadow-none px-0"
                        />
                      </Link>

                      {showAdminSwitch && (user?.role === 'ADMIN' || user?.role === 'AGENT') && (
                        <Link
                          href="/admin"
                          onClick={() => setIsUserMenuOpen(false)}
                          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-spruce-700 dark:text-spruce-300 hover:bg-spruce-100 dark:hover:bg-spruce-800 hover:text-spruce-950 dark:hover:text-white transition-colors group cursor-pointer"
                        >
                          <ShieldCheck className="size-3.5 text-spruce-500 group-hover:text-spruce-700 dark:group-hover:text-spruce-200" />
                          <span>IT admin console</span>
                        </Link>
                      )}
                    </div>

                    {/* Sign Out Button */}
                    <div className="p-1.5 border-t border-spruce-100 dark:border-spruce-800">
                      <button
                        type="button"
                        onClick={() => {
                          setIsUserMenuOpen(false);
                          onSignOut();
                        }}
                        className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors cursor-pointer"
                      >
                        <LogOut className="size-3.5" />
                        <span>Sign out</span>
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
        </div>

        {/* Right Side: Mobile Controls */}
        <div className="flex md:hidden items-center gap-1 sm:gap-1.5 shrink-0">
          {onOpenReportTicket && (
            <Button
              type="button"
              size="sm"
              onClick={onOpenReportTicket}
              className="ts-btn-primary h-8 px-2 sm:px-2.5 text-xs gap-1 shadow-2xs"
              title="New ticket"
              aria-label="New ticket"
            >
              <PlusCircle className="size-3.5 shrink-0" />
              <span className="hidden sm:inline">New ticket</span>
              <span className="sm:hidden">New</span>
            </Button>
          )}

          <DemoShowcaseDock variant="header" />

          {onSelectTicket && <NotificationCenter onSelectTicket={onSelectTicket} />}

          {/* Hamburger Menu Button */}
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            className="p-1.5 rounded-lg text-spruce-700 dark:text-spruce-300 hover:bg-spruce-100 dark:hover:bg-spruce-800 transition-colors cursor-pointer"
            title={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-label={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={isMobileMenuOpen}
          >
            {isMobileMenuOpen ? (
              <X className="size-5 shrink-0" />
            ) : (
              <Menu className="size-5 shrink-0" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile Slide-Down Menu */}
      <AnimatePresence>
        {isMobileMenuOpen && (
          <>
            {/* Scrim Overlay */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              onClick={() => setIsMobileMenuOpen(false)}
              className="fixed inset-0 top-16 z-40 bg-black/35 md:hidden"
            />

            {/* Menu Panel */}
            <motion.div
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="absolute top-16 inset-x-0 z-50 bg-white dark:bg-spruce-900 border-b border-spruce-200 dark:border-spruce-800 shadow-2xl p-4 space-y-4 md:hidden"
            >
              {/* User Profile Info */}
              <div className="flex items-center justify-between pb-3 border-b border-spruce-100 dark:border-spruce-800">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="size-8 rounded-full bg-spruce-800 text-spruce-200 dark:bg-spruce-200 dark:text-spruce-900 font-bold flex items-center justify-center text-xs shrink-0">
                    {getUserInitial(user as any)}
                  </div>
                  <div className="min-w-0">
                    <p
                      suppressHydrationWarning
                      className="text-xs font-bold text-spruce-950 dark:text-white truncate"
                    >
                      {getUserDisplayName(user, 'User')}
                    </p>
                    <p
                      suppressHydrationWarning
                      className="text-[11px] text-spruce-500 dark:text-spruce-400 truncate"
                    >
                      {user?.email || 'Customer portal user'}
                    </p>
                  </div>
                </div>

                {user?.role && (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-spruce-100 dark:bg-spruce-800 text-spruce-700 dark:text-spruce-300 shrink-0">
                    {roleLabel}
                  </span>
                )}
              </div>

              {/* Navigation Action Buttons */}
              <div className="space-y-2">
                {onOpenReportTicket && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      onOpenReportTicket();
                    }}
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-semibold bg-spruce-800 hover:bg-spruce-900 text-white dark:bg-spruce-300 dark:text-spruce-950 transition-colors shadow-2xs"
                  >
                    <PlusCircle className="size-4 shrink-0" />
                    <span>New ticket</span>
                  </button>
                )}

                {showAdminSwitch && (user?.role === 'ADMIN' || user?.role === 'AGENT') && (
                  <Link
                    href="/admin"
                    onClick={() => setIsMobileMenuOpen(false)}
                    className="w-full flex items-center gap-2.5 py-2 px-3 rounded-lg text-xs font-semibold border border-spruce-200 dark:border-spruce-700 hover:bg-spruce-50 dark:hover:bg-spruce-800 text-spruce-900 dark:text-spruce-100 transition-colors"
                  >
                    <ShieldCheck className="size-4 text-spruce-600 dark:text-spruce-400 shrink-0" />
                    <span>Open IT Admin console</span>
                  </Link>
                )}

                <Link
                  href="/notifications"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="w-full flex items-center gap-2.5 py-2 px-3 rounded-lg text-xs font-semibold border border-spruce-200 dark:border-spruce-700 hover:bg-spruce-50 dark:hover:bg-spruce-800 text-spruce-900 dark:text-spruce-100 transition-colors"
                >
                  <Bell className="size-4 text-spruce-600 dark:text-spruce-400 shrink-0" />
                  <span>Notification center</span>
                </Link>

                <Link
                  href="/settings"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="w-full flex items-center gap-2.5 py-2 px-3 rounded-lg text-xs font-semibold border border-spruce-200 dark:border-spruce-700 hover:bg-spruce-50 dark:hover:bg-spruce-800 text-spruce-900 dark:text-spruce-100 transition-colors"
                >
                  <SlidersHorizontal className="size-4 text-spruce-600 dark:text-spruce-400 shrink-0" />
                  <span>Settings</span>
                </Link>

                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    setIsQuickActionsOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 py-2 px-3 rounded-lg text-xs font-semibold border border-spruce-200 dark:border-spruce-700 hover:bg-spruce-50 dark:hover:bg-spruce-800 text-spruce-900 dark:text-spruce-100 transition-colors"
                >
                  <Keyboard className="size-4 text-spruce-600 dark:text-spruce-400 shrink-0" aria-hidden="true" />
                  <span suppressHydrationWarning>
                    Quick actions ({quickActionsCompact})
                  </span>
                </button>
              </div>

              {/* Theme Toggle in Mobile Menu */}
              <div className="pt-2 border-t border-spruce-100 dark:border-spruce-800 flex items-center justify-between">
                <span className="text-xs font-semibold text-spruce-700 dark:text-spruce-300">
                  Theme appearance
                </span>
                <ThemeToggle align="right" />
              </div>

              {/* Sign Out Button */}
              <div className="pt-2 border-t border-spruce-100 dark:border-spruce-800">
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    onSignOut();
                  }}
                  className="w-full flex items-center gap-2 py-2 px-3 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                >
                  <LogOut className="size-4 shrink-0" />
                  <span>Sign out</span>
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <QuickActionsModal
        isOpen={isQuickActionsOpen}
        onClose={() => setIsQuickActionsOpen(false)}
        onOpenReportTicket={onOpenReportTicket}
      />
    </header>
  );
}
