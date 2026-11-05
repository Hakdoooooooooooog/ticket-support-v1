"use client";

import { useSyncExternalStore, useCallback } from "react";

const STORAGE_KEY = "ts_ticket_views";

interface ViewRegistry {
  [ticketId: string]: number;
}

let cachedViews: ViewRegistry = {};
let cachedRaw: string | null = null;
const listeners = new Set<() => void>();

function emitChange() {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(callback: () => void) {
  listeners.add(callback);
  const handleStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) {
      cachedRaw = null;
      callback();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    listeners.delete(callback);
    window.removeEventListener("storage", handleStorage);
  };
}

function getSnapshot(): ViewRegistry {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw !== cachedRaw) {
      cachedRaw = raw;
      cachedViews = raw ? JSON.parse(raw) : {};
    }
    return cachedViews;
  } catch {
    return {};
  }
}

function getServerSnapshot(): ViewRegistry {
  return {};
}

export function useTicketReadState() {
  const views = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const markTicketAsRead = useCallback((ticketId: string) => {
    if (!ticketId || typeof window === "undefined") return;
    try {
      const current = getSnapshot();
      const updated = { ...current, [ticketId]: Date.now() };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      cachedRaw = null;
      emitChange();
    } catch {}
  }, []);

  const markAllAsRead = useCallback((ticketIds: string[]) => {
    if (!ticketIds.length || typeof window === "undefined") return;
    try {
      const current = getSnapshot();
      const now = Date.now();
      const updated = { ...current };
      for (const id of ticketIds) {
        updated[id] = now;
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      cachedRaw = null;
      emitChange();
    } catch {}
  }, []);

  const isTicketUnread = useCallback(
    (ticketId: string, updatedAt?: string | null): boolean => {
      if (!ticketId || !updatedAt) return false;
      const lastViewed = views[ticketId];
      if (!lastViewed) return true;
      const updatedTime = new Date(updatedAt).getTime();
      return !Number.isNaN(updatedTime) && updatedTime > lastViewed;
    },
    [views]
  );

  return {
    isTicketUnread,
    markTicketAsRead,
    markAllAsRead,
  };
}
