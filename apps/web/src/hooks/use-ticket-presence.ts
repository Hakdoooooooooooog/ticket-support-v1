'use client';

import { useEffect, useState, useRef } from 'react';
import { useAuthStore } from '@store/auth.store';
import { getRealtimeSocket } from '@lib/socket';

export interface PresenceViewer {
  userId: string;
  email: string;
  fullName: string;
  role: 'ADMIN' | 'AGENT' | 'CUSTOMER';
  joinedAt?: string;
}

export interface TypingAgent {
  userId: string;
  email: string;
  fullName: string;
}

export interface UseTicketPresenceOptions {
  ticketId: string | null;
  isTyping?: boolean;
}

export function useTicketPresence({ ticketId, isTyping = false }: UseTicketPresenceOptions) {
  const user = useAuthStore((s) => s.user);
  const accessToken = useAuthStore((s) => s.accessToken);

  const [otherViewers, setOtherViewers] = useState<PresenceViewer[]>([]);
  const [typingAgents, setTypingAgents] = useState<TypingAgent[]>([]);

  const activeTicketIdRef = useRef<string | null>(ticketId);
  useEffect(() => {
    activeTicketIdRef.current = ticketId;
  }, [ticketId]);

  // Track viewers and listen for presence broadcasts
  useEffect(() => {
    if (!accessToken || !ticketId || typeof window === 'undefined') {
      return;
    }

    // Only staff participate in collision tracking and receive collision alerts
    if (user?.role !== 'ADMIN' && user?.role !== 'AGENT') {
      return;
    }

    const socket = getRealtimeSocket(accessToken);
    const IDLE_TIMEOUT_MS = 2 * 60 * 1000;

    let isCurrentlyViewing = false;
    let isIdle = false;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    let lastActivityResetAt = 0;

    const emitLeave = () => {
      if (!isCurrentlyViewing) return;
      isCurrentlyViewing = false;
      socket.emit('ticket:leave', { ticketId });
    };

    const syncPresence = () => {
      const isVisible = document.visibilityState === 'visible';
      const hasFocus = typeof document.hasFocus === 'function' ? document.hasFocus() : true;
      const shouldView = isVisible && hasFocus && !isIdle;

      if (shouldView && !isCurrentlyViewing) {
        isCurrentlyViewing = true;
        socket.emit('ticket:view', { ticketId });
      } else if (!shouldView && isCurrentlyViewing) {
        emitLeave();
      }
    };

    const scheduleIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        isIdle = true;
        syncPresence();
      }, IDLE_TIMEOUT_MS);
    };

    const handleUserActivity = () => {
      const now = Date.now();
      if (!isIdle && now - lastActivityResetAt < 1000) {
        return;
      }
      lastActivityResetAt = now;
      if (isIdle) {
        isIdle = false;
        syncPresence();
      }
      scheduleIdleTimer();
    };

    const onPresence = (data: { ticketId: string; viewers: PresenceViewer[] }) => {
      if (data.ticketId !== activeTicketIdRef.current) return;
      const filtered = (data.viewers || []).filter((v) => v.userId !== user?.id);
      setOtherViewers(filtered);
    };

    const onTyping = (data: {
      ticketId: string;
      userId: string;
      email: string;
      fullName: string;
      isTyping: boolean;
    }) => {
      if (data.ticketId !== activeTicketIdRef.current || data.userId === user?.id) {
        return;
      }

      setTypingAgents((prev) => {
        if (data.isTyping) {
          if (prev.some((a) => a.userId === data.userId)) return prev;
          return [
            ...prev,
            {
              userId: data.userId,
              email: data.email,
              fullName: data.fullName || data.email,
            },
          ];
        } else {
          return prev.filter((a) => a.userId !== data.userId);
        }
      });
    };

    const onConnect = () => {
      isCurrentlyViewing = false;
      syncPresence();
    };

    socket.on('connect', onConnect);
    socket.on('ticket:presence', onPresence);
    socket.on('ticket:typing', onTyping);

    document.addEventListener('visibilitychange', syncPresence);
    window.addEventListener('focus', syncPresence);
    window.addEventListener('blur', syncPresence);
    window.addEventListener('pagehide', emitLeave);

    const activityEvents = ['mousemove', 'keydown', 'mousedown', 'scroll', 'touchstart'] as const;
    for (const evt of activityEvents) {
      window.addEventListener(evt, handleUserActivity, { passive: true });
    }

    // Initial presence check & idle timer
    syncPresence();
    scheduleIdleTimer();

    return () => {
      if (idleTimer) clearTimeout(idleTimer);
      document.removeEventListener('visibilitychange', syncPresence);
      window.removeEventListener('focus', syncPresence);
      window.removeEventListener('blur', syncPresence);
      window.removeEventListener('pagehide', emitLeave);
      for (const evt of activityEvents) {
        window.removeEventListener(evt, handleUserActivity);
      }
      emitLeave();
      socket.off('connect', onConnect);
      socket.off('ticket:presence', onPresence);
      socket.off('ticket:typing', onTyping);
      setOtherViewers([]);
      setTypingAgents([]);
    };
  }, [ticketId, accessToken, user?.id, user?.role]);

  // Transmit typing status
  useEffect(() => {
    if (!accessToken || !ticketId || user?.role === 'CUSTOMER') return;
    const socket = getRealtimeSocket(accessToken);
    socket.emit('ticket:typing', { ticketId, isTyping });

    return () => {
      if (isTyping) {
        socket.emit('ticket:typing', { ticketId, isTyping: false });
      }
    };
  }, [isTyping, ticketId, accessToken, user?.role]);

  return {
    otherViewers,
    typingAgents,
    hasCollision: otherViewers.length > 0,
  };
}
