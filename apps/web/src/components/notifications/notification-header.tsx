'use client';

import { Button } from '@ui/button';
import { RefreshCw, CheckCheck, Bell } from 'lucide-react';

export interface NotificationHeaderProps {
  unreadCount: number;
  onMarkAllRead: () => void;
  isMarkingAllRead: boolean;
  onRefresh: () => void;
  isRefreshing: boolean;
}

export function NotificationHeader({
  unreadCount,
  onMarkAllRead,
  isMarkingAllRead,
  onRefresh,
  isRefreshing,
}: NotificationHeaderProps) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-spruce-200 dark:border-spruce-800 pb-5">
      <div className="space-y-1">
        <div className="flex items-center gap-2.5">
          <div className="size-8 rounded-lg bg-spruce-100 dark:bg-spruce-800/80 flex items-center justify-center text-spruce-800 dark:text-spruce-200 shrink-0">
            <Bell className="size-4" />
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-spruce-950 dark:text-white">
            Notification center
          </h1>
          {unreadCount > 0 ? (
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 inline-flex items-center gap-1.5 shadow-xs">
              <span className="size-1.5 rounded-full bg-blue-600 dark:bg-blue-400 animate-pulse" />
              {unreadCount} unread
            </span>
          ) : (
            <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-spruce-100 dark:bg-spruce-800/60 text-spruce-600 dark:text-spruce-400">
              All caught up
            </span>
          )}
        </div>
        <p className="text-xs text-spruce-600 dark:text-spruce-400">
          Real-time incident updates, assignment alerts, customer amendments, and resolution notices.
        </p>
      </div>

      <div className="flex items-center gap-2 self-start sm:self-auto">
        {unreadCount > 0 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onMarkAllRead}
            disabled={isMarkingAllRead}
            className="text-xs h-8 gap-1.5 border-spruce-300 dark:border-spruce-700 hover:bg-spruce-100 dark:hover:bg-spruce-800 text-spruce-800 dark:text-spruce-200"
          >
            <CheckCheck className="size-3.5 text-spruce-500" />
            <span>{isMarkingAllRead ? 'Marking...' : 'Mark all read'}</span>
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRefresh}
          disabled={isRefreshing}
          className="text-xs h-8 gap-1.5 border-spruce-300 dark:border-spruce-700 hover:bg-spruce-100 dark:hover:bg-spruce-800 text-spruce-700 dark:text-spruce-300"
          title="Refresh notifications"
        >
          <RefreshCw className={`size-3.5 ${isRefreshing ? 'animate-spin text-spruce-600' : 'text-spruce-400'}`} />
          <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
        </Button>
      </div>
    </div>
  );
}
