"use client";

import { useSyncExternalStore, useCallback } from "react";
import { useAuthStore } from "@store/auth.store";

const BASE_STORAGE_KEY = "ts_ticket_views";

interface ViewRegistry {
  [ticketId: string]: number;
}

const keyListeners = new Map<string, Set<() => void>>();
const keyCache = new Map<string, { raw: string | null; views: ViewRegistry }>();

function getListenersFor(key: string) {
  let listeners = keyListeners.get(key);
  if (!listeners) {
    listeners = new Set();
    keyListeners.set(key, listeners);
  }
  return listeners;
}

function emitChangeFor(key: string) {
  const listeners = keyListeners.get(key);
  if (listeners) {
    for (const listener of listeners) {
      listener();
    }
  }
}

function readStorageSnapshot(key: string): ViewRegistry {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(key);
    let cached = keyCache.get(key);
    if (!cached || cached.raw !== raw) {
      const views = raw ? JSON.parse(raw) : {};
      cached = { raw, views };
      keyCache.set(key, cached);
    }
    return cached.views;
  } catch {
    return {};
  }
}

export function useTicketReadState(explicitUserId?: string) {
  const authUserId = useAuthStore((s) => s.user?.id);
  const activeUserId = explicitUserId || authUserId;
  const activeKey = activeUserId
    ? `${BASE_STORAGE_KEY}_${activeUserId}`
    : `${BASE_STORAGE_KEY}_guest`;

  const subscribe = useCallback(
    (callback: () => void) => {
      const listeners = getListenersFor(activeKey);
      listeners.add(callback);

      const handleStorage = (e: StorageEvent) => {
        if (e.key === activeKey) {
          keyCache.delete(activeKey);
          callback();
        }
      };

      if (typeof window !== "undefined") {
        window.addEventListener("storage", handleStorage);
      }

      return () => {
        listeners.delete(callback);
        if (typeof window !== "undefined") {
          window.removeEventListener("storage", handleStorage);
        }
      };
    },
    [activeKey],
  );

  const getSnapshot = useCallback(() => {
    return readStorageSnapshot(activeKey);
  }, [activeKey]);

  const getServerSnapshot = useCallback((): ViewRegistry => ({}), []);

  const views = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const markTicketAsRead = useCallback(
    (ticketId: string) => {
      if (!ticketId || typeof window === "undefined") return;
      try {
        const current = readStorageSnapshot(activeKey);
        const updated = { ...current, [ticketId]: Date.now() };
        localStorage.setItem(activeKey, JSON.stringify(updated));
        keyCache.delete(activeKey);
        emitChangeFor(activeKey);
      } catch {}
    },
    [activeKey],
  );

  const markAllAsRead = useCallback(
    (ticketIds: string[]) => {
      if (!ticketIds.length || typeof window === "undefined") return;
      try {
        const current = readStorageSnapshot(activeKey);
        const now = Date.now();
        const updated = { ...current };
        for (const id of ticketIds) {
          updated[id] = now;
        }
        localStorage.setItem(activeKey, JSON.stringify(updated));
        keyCache.delete(activeKey);
        emitChangeFor(activeKey);
      } catch {}
    },
    [activeKey],
  );

  const isTicketUnread = useCallback(
    (ticketId: string, updatedAt?: string | null): boolean => {
      if (!ticketId || !updatedAt) return false;
      const lastViewed = views[ticketId];
      if (!lastViewed) return true;
      const updatedTime = new Date(updatedAt).getTime();
      return !Number.isNaN(updatedTime) && updatedTime > lastViewed;
    },
    [views],
  );

  return {
    isTicketUnread,
    markTicketAsRead,
    markAllAsRead,
  };
}
