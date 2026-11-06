'use client';

import { useState } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import {
  PlusCircle,
  ShieldCheck,
  LogOut,
  Menu,
  X,
  Bell,
  SlidersHorizontal,
  Command,
} from 'lucide-react';
import { Button } from '@ui/button';
import { ThemeToggle } from '@components/theme-toggle';
import { NotificationCenter } from '@components/notification-center';
import { QuickActionsModal } from '@components/navigation/quick-actions-modal';
import { AuthUser, getUserDisplayName, getUserInitial, cn } from '@lib/helpers';
import { useKeyHoldRateLimit } from '@hooks/use-key-hold-rate-limit';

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
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isQuickActionsOpen, setIsQuickActionsOpen] = useState(false);

  // Global listener for Cmd+K / Ctrl+K and ? to toggle Quick Actions Modal
  useKeyHoldRateLimit({
    enabled: true,
    shortcuts: [
      {
        key: 'k',
        modifiers: { ctrlOrMeta: true },
        repeatable: false,
        handler: () => setIsQuickActionsOpen((prev) => !prev),
      },
      {
        key: '?',
        repeatable: false,
        handler: () => setIsQuickActionsOpen((prev) => !prev),
      },
    ],
  });

  return (
    <header className="sticky top-0 z-30 border-b border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-950 px-3 sm:px-6 lg:px-8 h-16 flex items-center relative">
      <div className="max-w-7xl mx-auto w-full flex items-center justify-between gap-2 sm:gap-4 min-w-0">
        {/* Left Side: Brand Logo & Status */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          {backLink && (
            <Link
              href={backLink.href}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-spruce-700 dark:text-spruce-300 hover:text-spruce-950 dark:hover:text-white transition-colors py-1.5 px-2 rounded-lg border border-spruce-300 dark:border-spruce-700 bg-white dark:bg-spruce-800/80 hover:bg-spruce-100 dark:hover:bg-spruce-700 shadow-xs shrink-0"
            >
              <span aria-hidden="true">&larr;</span>
              <span className="hidden xs:inline">{backLink.label}</span>
            </Link>
          )}
          <Link href="/" className="flex items-center gap-2 shrink-0">
            <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-spruce-800 text-spruce-300 dark:bg-spruce-300 dark:text-spruce-950 font-black flex items-center justify-center text-xs sm:text-sm shadow-xs shrink-0">
              TS
            </div>
            <span className="font-extrabold text-base sm:text-lg tracking-tight text-spruce-900 dark:text-white">
              TicketSupport
            </span>
          </Link>
          {titleBadge && (
            <span className="hidden md:inline-block text-xs font-medium px-2.5 py-0.5 rounded-md ts-tag-outline shrink-0">
              {titleBadge}
            </span>
          )}

          {/* Realtime Live Dot */}
          <div className="flex items-center gap-1.5 pl-1 shrink-0">
            <span className="relative flex h-2 w-2">
              <span
                className={cn(
                  'animate-ping absolute inline-flex h-full w-full rounded-full opacity-75',
                  realtimeStatus === 'connected'
                    ? 'bg-spruce-400'
                    : realtimeStatus === 'connecting'
                      ? 'bg-amber-400'
                      : 'bg-rose-400',
                )}
              />
              <span
                className={cn(
                  'relative inline-flex rounded-full h-2 w-2',
                  realtimeStatus === 'connected'
                    ? 'bg-spruce-500'
                    : realtimeStatus === 'connecting'
                      ? 'bg-amber-500'
                      : 'bg-rose-500',
                )}
              />
            </span>
            <span
              suppressHydrationWarning
              className="hidden lg:inline text-[11px] font-medium text-spruce-500 dark:text-spruce-400"
            >
              {realtimeStatus === 'connected'
                ? 'Live connected'
                : realtimeStatus === 'connecting'
                  ? 'Connecting...'
                  : 'Offline'}
            </span>
          </div>
        </div>

        {/* Right Side: Desktop Controls */}
        <div className="hidden md:flex items-center gap-2 sm:gap-2.5 shrink-0">
          {onOpenReportTicket && (
            <Button
              type="button"
              size="sm"
              onClick={onOpenReportTicket}
              className="ts-btn-primary h-8 px-3 text-xs gap-1.5 shadow-xs"
              title="Report a ticket (C)"
              aria-label="Report a ticket (C)"
            >
              <PlusCircle className="size-4 shrink-0" />
              <span>Report a ticket</span>
            </Button>
          )}

          {/* Quick Actions Palette Trigger */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setIsQuickActionsOpen(true)}
            className="h-8 px-2.5 text-xs gap-1.5 border-spruce-300 dark:border-spruce-700"
            title="Quick actions & shortcuts (⌘K / ?)"
            aria-label="Quick actions & shortcuts (⌘K / ?)"
          >
            <Command className="size-3.5 shrink-0" />
            <span className="hidden lg:inline text-[11px] font-mono opacity-80">⌘K</span>
          </Button>

          <ThemeToggle />
          {onSelectTicket && <NotificationCenter onSelectTicket={onSelectTicket} />}

          {/* Settings & Controls link */}
          <Link href="/settings">
            <Button
              variant="outline"
              size="sm"
              className="text-xs h-8 px-2.5 gap-1.5 border-spruce-300 dark:border-spruce-700"
              title="Settings & Preferences"
              aria-label="Settings & Preferences"
            >
              <SlidersHorizontal className="size-3.5 shrink-0" />
              <span className="hidden xl:inline">Settings</span>
            </Button>
          </Link>

          {showAdminSwitch && (user?.role === 'ADMIN' || user?.role === 'AGENT') && (
            <Link href="/admin">
              <Button
                variant="outline"
                size="sm"
                className="text-xs h-8 px-3 gap-1.5"
                title="IT Admin console"
                aria-label="IT Admin console"
              >
                <ShieldCheck className="size-3.5 shrink-0" />
                <span>IT Admin console</span>
              </Button>
            </Link>
          )}
          {user && (
            <div
              suppressHydrationWarning
              className="hidden xl:flex items-center gap-2 text-xs text-spruce-700 dark:text-spruce-300 font-medium"
            >
              <span suppressHydrationWarning>{getUserDisplayName(user, 'User')}</span>
            </div>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={onSignOut}
            className="text-xs h-8 px-2.5 gap-1"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut className="size-3.5 shrink-0" />
            <span>Sign out</span>
          </Button>
        </div>

        {/* Right Side: Mobile Controls */}
        <div className="flex md:hidden items-center gap-1.5 shrink-0">
          {onOpenReportTicket && (
            <Button
              type="button"
              size="sm"
              onClick={onOpenReportTicket}
              className="ts-btn-primary h-8 px-2.5 text-xs gap-1 shadow-xs"
              title="Report a ticket"
              aria-label="Report a ticket"
            >
              <PlusCircle className="size-3.5 shrink-0" />
              <span>Report</span>
            </Button>
          )}

          {onSelectTicket && <NotificationCenter onSelectTicket={onSelectTicket} />}

          {/* Hamburger Menu Button */}
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            className="p-1.5 rounded-lg text-spruce-700 dark:text-spruce-300 hover:bg-spruce-100 dark:hover:bg-spruce-800 transition-colors"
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
                    {user.role}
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
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-semibold bg-spruce-800 hover:bg-spruce-900 text-white dark:bg-spruce-300 dark:text-spruce-950 transition-colors shadow-xs"
                  >
                    <PlusCircle className="size-4 shrink-0" />
                    <span>Report a ticket</span>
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
                  <span>Settings &amp; Preferences</span>
                </Link>

                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    setIsQuickActionsOpen(true);
                  }}
                  className="w-full flex items-center gap-2.5 py-2 px-3 rounded-lg text-xs font-semibold border border-spruce-200 dark:border-spruce-700 hover:bg-spruce-50 dark:hover:bg-spruce-800 text-spruce-900 dark:text-spruce-100 transition-colors"
                >
                  <Command className="size-4 text-spruce-600 dark:text-spruce-400 shrink-0" />
                  <span>Quick actions &amp; shortcuts (⌘K)</span>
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