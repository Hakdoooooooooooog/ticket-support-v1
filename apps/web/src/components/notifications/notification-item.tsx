'use client';

import { Button } from '@ui/button';
import {
  AppNotification,
  getNotificationBadge,
  formatNotificationTime,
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
  let tagClass = 'ts-tag-neutral';

  switch (notification.type) {
    case 'TICKET_CREATED':
      IconComponent = Send;
      tagClass = 'ts-tag-submitted';
      break;
    case 'TICKET_FOLLOW_UP_REQUESTED':
      IconComponent = AlertTriangle;
      tagClass = 'ts-tag-pending';
      break;
    case 'TICKET_CUSTOMER_AMENDED':
    case 'TICKET_NOTE_POSTED':
      IconComponent = MessageSquare;
      tagClass = 'ts-tag-progress';
      break;
    case 'TICKET_ASSIGNED':
      IconComponent = UserCheck;
      tagClass = 'ts-tag-submitted';
      break;
    case 'TICKET_STATUS_CHANGED':
      IconComponent = RefreshCw;
      tagClass = 'ts-tag-success';
      break;
  }

  return (
    <div
      className={`p-4 rounded-xl border transition-all flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 ts-card ${
        !notification.read
          ? 'border-spruce-300 dark:border-spruce-600 shadow-xs'
          : 'opacity-80 hover:opacity-100'
      }`}
    >
      <div className="flex items-start gap-3.5 min-w-0 flex-1">
        <div className={`mt-0.5 text-xs px-2 py-0.5 rounded font-medium flex items-center gap-1 shrink-0 ${tagClass}`}>
          <IconComponent className="size-3.5" />
          <span>{formatEnumLabel(badgeMeta.label)}</span>
        </div>

        <div className="space-y-1 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`text-sm ${
                !notification.read
                  ? 'font-bold text-spruce-950 dark:text-white'
                  : 'font-medium text-spruce-700 dark:text-spruce-300'
              }`}
            >
              {notification.title}
            </span>
            <span className="text-xs text-spruce-500 dark:text-spruce-400">
              {formatNotificationTime(notification.createdAt)}
            </span>
            {!notification.read && (
              <span
                className="size-1.5 rounded-full bg-blue-600 dark:bg-blue-400 shrink-0"
                title="Unread"
              />
            )}
          </div>
          <p className="text-xs text-spruce-600 dark:text-spruce-400 leading-relaxed">
            {notification.message}
          </p>
          {notification.ticketId && (
            <div className="pt-0.5">
              <span className="font-mono text-xs text-spruce-500 dark:text-spruce-400">
                Ticket #{notification.ticketId.slice(0, 8)}
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 w-full sm:w-auto justify-end shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-spruce-200 dark:border-spruce-800">
        {!notification.read && onMarkRead && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onMarkRead(notification.id)}
            className="text-xs text-spruce-600 hover:text-spruce-950 dark:text-spruce-400 dark:hover:text-white h-8"
          >
            Mark read
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          onClick={() => onOpenTicket(notification)}
          className="ts-btn-primary text-xs h-8 gap-1.5"
        >
          <span>Open ticket</span>
          <ArrowRight className="size-3" />
        </Button>
      </div>
    </div>
  );
}
