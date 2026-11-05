'use client';

import Link from 'next/link';
import { PlusCircle, ShieldCheck, LogOut } from 'lucide-react';
import { Button } from '@ui/button';
import { ThemeToggle } from '@components/theme-toggle';
import { NotificationCenter } from '@components/notification-center';
import { AuthUser, getUserDisplayName, cn } from '@lib/helpers';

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
  return (
    <header className="sticky top-0 z-30 border-b border-spruce-200 dark:border-spruce-800 bg-white/95 dark:bg-spruce-950/95 backdrop-blur-md px-3 sm:px-6 lg:px-8 h-16 flex items-center overflow-x-clip">
      <div className="max-w-7xl mx-auto w-full flex items-center justify-between gap-2 sm:gap-4 min-w-0">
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

        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          {onOpenReportTicket && (
            <Button
              type="button"
              size="sm"
              onClick={onOpenReportTicket}
              className="ts-btn-primary h-8 px-2.5 sm:px-3 text-xs gap-1.5 shadow-xs"
              title="Report a ticket"
              aria-label="Report a ticket"
            >
              <PlusCircle className="size-4 shrink-0" />
              <span className="hidden sm:inline">Report a ticket</span>
            </Button>
          )}

          <ThemeToggle />
          {onSelectTicket && <NotificationCenter onSelectTicket={onSelectTicket} />}
          {showAdminSwitch && (user?.role === 'ADMIN' || user?.role === 'AGENT') && (
            <Link href="/admin">
              <Button
                variant="outline"
                size="sm"
                className="text-xs h-8 px-2 sm:px-3 gap-1.5"
                title="IT Admin console"
                aria-label="IT Admin console"
              >
                <ShieldCheck className="size-3.5 shrink-0" />
                <span className="hidden sm:inline">IT Admin console</span>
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
            className="text-xs h-8 px-2 sm:px-3 gap-1"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut className="size-3.5 shrink-0" />
            <span className="hidden sm:inline">Sign out</span>
          </Button>
        </div>
      </div>
    </header>
  );
}
