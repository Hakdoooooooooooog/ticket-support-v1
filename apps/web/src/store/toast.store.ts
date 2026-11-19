import { create } from 'zustand';
import { toast as sonnerToast } from 'sonner';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  type: ToastType;
  title?: string;
  message: string;
  duration?: number;
  createdAt: number;
}

export interface ToastOptions {
  title?: string;
  duration?: number;
}

interface ToastStoreState {
  toasts: ToastItem[];
  addToast: (toast: Omit<ToastItem, 'id' | 'createdAt'>) => string;
  dismissToast: (id: string) => void;
  clearAll: () => void;
}

export const MAX_VISIBLE_TOASTS = 3;

const DEDUPE_WINDOW_MS = 2000;
const recentToasts = new Map<string, number>();

export const useToastStore = create<ToastStoreState>((set) => ({
  toasts: [],

  addToast: (newToast) => {
    const dedupeKey = `${newToast.type}:${newToast.title || ''}:${newToast.message}`;
    const now = Date.now();
    const lastSeen = recentToasts.get(dedupeKey);

    if (lastSeen && now - lastSeen < DEDUPE_WINDOW_MS) {
      return '';
    }
    recentToasts.set(dedupeKey, now);

    // Prune stale deduplication entries
    if (recentToasts.size > 50) {
      for (const [key, timestamp] of recentToasts.entries()) {
        if (now - timestamp > DEDUPE_WINDOW_MS) {
          recentToasts.delete(key);
        }
      }
    }

    const id = `toast_${now}_${Math.random().toString(36).substring(2, 7)}`;
    const resolvedDuration = newToast.duration ?? 5000;
    const toastItem: ToastItem = {
      ...newToast,
      id,
      duration: resolvedDuration,
      createdAt: now,
    };

    set((state) => ({
      // Maximum 3 visible toasts at a time to prevent viewport clutter
      toasts: [...state.toasts.slice(-(MAX_VISIBLE_TOASTS - 1)), toastItem],
    }));

    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      const dispatch = sonnerToast[newToast.type];
      const syncDismiss = () => {
        set((state) => ({
          toasts: state.toasts.filter((t) => t.id !== id),
        }));
      };
      if (newToast.title) {
        dispatch(newToast.title, {
          id,
          description: newToast.message,
          duration: resolvedDuration,
          onDismiss: syncDismiss,
          onAutoClose: syncDismiss,
        });
      } else {
        dispatch(newToast.message, {
          id,
          duration: resolvedDuration,
          onDismiss: syncDismiss,
          onAutoClose: syncDismiss,
        });
      }
    }

    return id;
  },

  dismissToast: (id) => {
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      sonnerToast.dismiss(id);
    }
  },

  clearAll: () => {
    set({ toasts: [] });
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      sonnerToast.dismiss();
    }
  },
}));

/**
 * Global toast dispatch helper for imperative calls across components,
 * TanStack Query MutationCache, and business services.
 */
export const toast = {
  success: (message: string, options?: ToastOptions): string =>
    useToastStore.getState().addToast({
      type: 'success',
      message,
      title: options?.title,
      duration: options?.duration,
    }),

  error: (message: string, options?: ToastOptions): string =>
    useToastStore.getState().addToast({
      type: 'error',
      message,
      title: options?.title,
      duration: options?.duration ?? 6000,
    }),

  warning: (message: string, options?: ToastOptions): string =>
    useToastStore.getState().addToast({
      type: 'warning',
      message,
      title: options?.title,
      duration: options?.duration,
    }),

  info: (message: string, options?: ToastOptions): string =>
    useToastStore.getState().addToast({
      type: 'info',
      message,
      title: options?.title,
      duration: options?.duration,
    }),

  dismiss: (id: string): void => {
    useToastStore.getState().dismissToast(id);
  },

  clearAll: (): void => {
    useToastStore.getState().clearAll();
  },
};
