"use client";

import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  notificationsControllerGetMyNotifications,
  notificationsControllerMarkRead,
  notificationsControllerMarkAllRead,
} from "../api/endpoints/notifications/notifications";
import {
  AppNotification,
  NotificationListResponse,
  formatNotificationTime,
  getNotificationBadge,
  formatEnumLabel,
} from "@lib/helpers";
import { Button } from "@ui/button";
import { IconButton } from "@ui/icon-button";
import { useState, useRef, useEffect, useMemo, useId } from "react";
import { useAuthStore } from "@store/auth.store";
import {
  Bell,
  MessageSquare,
  UserCheck,
  RefreshCw,
  AlertTriangle,
  Send,
  HelpCircle,
} from "lucide-react";

interface NotificationCenterProps {
  onSelectTicket?: (ticketId: string) => void;
  className?: string;
}

export function NotificationCenter({
  onSelectTicket,
  className = "",
}: NotificationCenterProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverId = useId();
  const queryClient = useQueryClient();
  const { user, accessToken, isSessionVerified } = useAuthStore();

  const queryKey = useMemo(
    () => ["notifications", user?.id || "me"],
    [user?.id],
  );

  const { data, refetch } = useQuery<NotificationListResponse>({
    queryKey,
    enabled: isSessionVerified && Boolean(accessToken),
    queryFn: async ({ signal }) => {
      const res = (await notificationsControllerGetMyNotifications({ signal }, signal)) as any;
      return res;
    },
    staleTime: 0,
    refetchOnMount: "always",
  });

  // When user clicks the bell icon, immediately fetch latest notifications
  useEffect(() => {
    if (isOpen) {
      void refetch();
    }
  }, [isOpen, refetch]);

  const markReadMutation = useMutation({
    mutationFn: async (id: string) => {
      await notificationsControllerMarkRead(id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  const markAllReadMutation = useMutation({
    mutationFn: async () => {
      await notificationsControllerMarkAllRead();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    }
    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  const unreadCount = data?.unreadCount || 0;
  const notifications = data?.notifications || [];
  const visibleNotifications = notifications.slice(0, 5);

  const handleNotificationClick = (notif: AppNotification) => {
    if (!notif.read) {
      markReadMutation.mutate(notif.id);
    }
    if (onSelectTicket) {
      onSelectTicket(notif.ticketId);
    }
    setIsOpen(false);
  };

  const getTagMeta = (type: AppNotification["type"]) => {
    switch (type) {
      case "TICKET_CREATED":
        return { tagClass: "ts-tag-submitted", Icon: Send };
      case "TICKET_FOLLOW_UP_REQUESTED":
        return { tagClass: "ts-tag-pending", Icon: AlertTriangle };
      case "TICKET_CUSTOMER_AMENDED":
      case "TICKET_NOTE_POSTED":
        return { tagClass: "ts-tag-progress", Icon: MessageSquare };
      case "TICKET_ASSIGNED":
        return { tagClass: "ts-tag-submitted", Icon: UserCheck };
      case "TICKET_STATUS_CHANGED":
        return { tagClass: "ts-tag-success", Icon: RefreshCw };
      case "SLA_WARNING":
        return { tagClass: "ts-tag-pending", Icon: AlertTriangle };
      case "SLA_BREACHED":
        return { tagClass: "ts-tag-danger", Icon: AlertTriangle };
      default:
        return { tagClass: "ts-tag-neutral", Icon: HelpCircle };
    }
  };

  return (
    <div ref={containerRef} className={`relative inline-block ${className}`}>
      <IconButton
        ref={triggerRef}
        label="View notifications"
        aria-expanded={isOpen}
        aria-controls={popoverId}
        aria-haspopup="dialog"
        onClick={() => setIsOpen((prev) => !prev)}
        className="relative"
      >
        <Bell className="size-4.5" />

        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-blue-600 dark:bg-blue-500 text-[10px] font-bold text-white shadow-xs animate-pulse">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </IconButton>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            id={popoverId}
            role="dialog"
            aria-label="Notifications"
            key="notification-dropdown"
            initial={{ opacity: 0, scale: 0.95, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: -6 }}
            transition={{ duration: 0.15, ease: "easeOut" }}
            className="fixed inset-x-3 top-16 sm:inset-x-auto sm:top-full sm:absolute sm:right-0 mt-2 w-auto sm:w-96 rounded-xl border border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900 shadow-2xl z-50 overflow-hidden text-left"
          >
          <div className="flex items-center justify-between p-3.5 border-b border-spruce-200 dark:border-spruce-800 bg-spruce-50/80 dark:bg-spruce-950/60">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-sm text-spruce-950 dark:text-white">
                Notifications
              </span>
              {unreadCount > 0 && (
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-full ts-tag-outline">
                  {unreadCount} unread
                </span>
              )}
            </div>

            {unreadCount > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => markAllReadMutation.mutate()}
                disabled={markAllReadMutation.isPending}
                className="h-7 px-2 text-[11px] text-spruce-600 dark:text-spruce-400 hover:text-spruce-950 dark:hover:text-white"
              >
                Mark all read
              </Button>
            )}
          </div>

          <div className="max-h-[380px] overflow-y-auto [overflow-y:overlay] divide-y divide-spruce-100 dark:divide-spruce-800/60">
            {notifications.length === 0 ? (
              <div className="p-8 text-center space-y-1.5">
                <div className="text-xs font-semibold text-spruce-700 dark:text-spruce-300">
                  All caught up
                </div>
                <div className="text-xs text-spruce-500 dark:text-spruce-400">
                  No pending notifications in your feed.
                </div>
                <div className="pt-2">
                  <Link
                    href="/notifications"
                    onClick={() => setIsOpen(false)}
                    className="text-xs text-spruce-600 dark:text-spruce-300 hover:underline"
                  >
                    View notification history &rarr;
                  </Link>
                </div>
              </div>
            ) : (
              visibleNotifications.map((notif) => {
                const badgeMeta = getNotificationBadge(notif.type);
                const { tagClass, Icon } = getTagMeta(notif.type);

                return (
                  <button
                    key={notif.id}
                    type="button"
                    onClick={() => handleNotificationClick(notif)}
                    className={`w-full text-left p-3.5 flex items-start gap-3 transition-colors hover:bg-spruce-50 dark:hover:bg-spruce-800/60 ${
                      !notif.read ? "bg-spruce-100/40 dark:bg-spruce-800/25" : ""
                    }`}
                  >
                    <div
                      className={`flex h-6 px-2 shrink-0 items-center justify-center rounded text-xs font-medium gap-1 ${tagClass}`}
                    >
                      <Icon className="size-3" />
                      <span>{formatEnumLabel(badgeMeta.label)}</span>
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-xs truncate ${
                            !notif.read
                              ? "font-bold text-spruce-950 dark:text-white"
                              : "font-medium text-spruce-700 dark:text-spruce-300"
                          }`}
                        >
                          {notif.title}
                        </span>
                        <span className="text-[10px] text-spruce-400 shrink-0">
                          {formatNotificationTime(notif.createdAt)}
                        </span>
                      </div>
                      <p className="text-xs text-spruce-600 dark:text-spruce-400 line-clamp-2 leading-relaxed">
                        {notif.message}
                      </p>
                    </div>

                    {!notif.read && (
                      <span className="size-2 rounded-full bg-blue-600 dark:bg-blue-400 shrink-0 mt-1.5 shadow-xs" />
                    )}
                  </button>
                );
              })
            )}
          </div>

          <div className="p-2.5 border-t border-spruce-200 dark:border-spruce-800 bg-spruce-50/80 dark:bg-spruce-950/80 text-center">
            <Link
              href="/notifications"
              onClick={() => setIsOpen(false)}
              className="inline-flex items-center justify-center gap-1.5 w-full py-1.5 px-3 text-xs font-semibold text-spruce-700 dark:text-spruce-300 hover:text-spruce-950 dark:hover:text-white hover:bg-spruce-100 dark:hover:bg-spruce-800/60 rounded-md transition-colors"
            >
              <span>View all notifications</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded-full ts-tag-outline">
                {notifications.length}
              </span>
              <span aria-hidden="true">&rarr;</span>
            </Link>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
    </div>
  );
}
