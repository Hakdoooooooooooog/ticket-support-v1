'use client';

import { Button } from '@ui/button';
import { ExpandableText } from '@ui/expandable-text';
import {
  AppNotification,
  getNotificationBadge,
  formatNotificationTime,
  formatShortTicketId,
  formatEnumLabel,
} from '@lib/helpers';
import {
  MessageSquare,
  UserCheck,
  RefreshCw,
  AlertTriangle,
  ArrowRight,
  Send,
  HelpCircle,
  Check,
} from 'lucide-react';

export interface NotificationItemProps {
  notification: AppNotification;
  onMarkRead?: (id: string) => void;
  onOpenTicket: (notification: AppNotification) => void;
}

export function NotificationItem({
  notification,
  onMarkRead,
  onOpenTicket,
}: NotificationItemProps) {
  const badgeMeta = getNotificationBadge(notification.type);

  let IconComponent = HelpCircle;
  let tagClass =
    'bg-spruce-100 dark:bg-spruce-800 text-spruce-800 dark:text-spruce-200 border-spruce-200 dark:border-spruce-700';

  switch (notification.type) {
    case 'TICKET_CREATED':
      IconComponent = Send;
      tagClass =
        'bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-800';
      break;
    case 'TICKET_FOLLOW_UP_REQUESTED':
      IconComponent = AlertTriangle;
      tagClass =
        'bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-300 border-amber-200 dark:border-amber-800';
      break;
    case 'TICKET_CUSTOMER_AMENDED':
    case 'TICKET_NOTE_POSTED':
      IconComponent = MessageSquare;
      tagClass =
        'bg-spruce-100 dark:bg-spruce-800 text-spruce-900 dark:text-spruce-200 border-spruce-200 dark:border-spruce-700';
      break;
    case 'TICKET_ASSIGNED':
      IconComponent = UserCheck;
      tagClass =
        'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-800 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800';
      break;
    case 'TICKET_STATUS_CHANGED':
      IconComponent = RefreshCw;
      tagClass =
        'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
      break;
    case 'SLA_WARNING':
      IconComponent = AlertTriangle;
      tagClass =
        'bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-300 border-amber-200 dark:border-amber-800';
      break;
    case 'SLA_BREACHED':
      IconComponent = AlertTriangle;
      tagClass =
        'bg-rose-50 dark:bg-rose-950/50 text-rose-900 dark:text-rose-300 border-rose-200 dark:border-rose-800';
      break;
  }

  return (
    <div
      className={`p-4 rounded-xl border transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 ${
        !notification.read
          ? 'bg-white dark:bg-spruce-900/80 border-spruce-300 dark:border-spruce-700 shadow-xs'
          : 'bg-white/60 dark:bg-spruce-900/40 border-spruce-200/80 dark:border-spruce-800/80 opacity-85 hover:opacity-100'
      }`}
    >
      <div className="flex items-start gap-3.5 min-w-0 flex-1">
        <div
          className={`mt-0.5 text-xs px-2 py-0.5 rounded-lg border font-semibold flex items-center gap-1.5 shrink-0 ${tagClass}`}
        >
          <IconComponent className="size-3.5 shrink-0" />
          <span className="truncate">{formatEnumLabel(badgeMeta.label)}</span>
        </div>

        <div className="space-y-1 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`text-sm ${
                !notification.read
                  ? 'font-bold text-spruce-950 dark:text-white'
                  : 'font-medium text-spruce-800 dark:text-spruce-200'
              }`}
            >
              {notification.title}
            </span>
            <span className="text-[11px] text-spruce-500 dark:text-spruce-400">
              {formatNotificationTime(notification.createdAt)}
            </span>
            {!notification.read && (
              <span
                className="size-1.5 rounded-full bg-blue-600 dark:bg-blue-400 shrink-0"
                title="Unread"
              />
            )}
          </div>
          <ExpandableText
            text={notification.message}
            maxChars={160}
            maxLines={3}
            className="text-xs text-spruce-600 dark:text-spruce-300 leading-relaxed"
          />
          {notification.ticketId && (
            <div className="pt-0.5">
              <span className="font-mono text-[11px] text-spruce-500 dark:text-spruce-400 bg-spruce-100 dark:bg-spruce-800 px-1.5 py-0.5 rounded">
                Ticket {formatShortTicketId(notification.ticketId)}
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 w-full sm:w-auto justify-end shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-spruce-100 dark:border-spruce-800">
        {!notification.read && onMarkRead && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onMarkRead(notification.id)}
            className="text-xs text-spruce-600 hover:text-spruce-950 dark:text-spruce-400 dark:hover:text-white h-8 gap-1"
          >
            <Check className="size-3 text-spruce-400" />
            <span>Mark read</span>
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          onClick={() => onOpenTicket(notification)}
          className="ts-btn-primary text-xs h-8 gap-1.5 shadow-xs"
        >
          <span>Open ticket</span>
          <ArrowRight className="size-3" />
        </Button>
      </div>
    </div>
  );
}
