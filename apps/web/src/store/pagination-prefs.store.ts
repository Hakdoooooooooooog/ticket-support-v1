'use client';

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export interface PaginationPrefsState {
  limits: Record<string, number>;
  setPreferredLimit: (scopeKey: string, limit: number) => void;
  resetAllPrefs: () => void;
}

export const usePaginationPrefsStore = create<PaginationPrefsState>()(
  persist(
    (set) => ({
      limits: {},
      setPreferredLimit: (scopeKey: string, limit: number) => {
        if (!scopeKey || !Number.isFinite(limit) || limit < 1) return;
        set((state) => ({
          limits: {
            ...state.limits,
            [scopeKey]: Math.floor(limit),
          },
        }));
      },
      resetAllPrefs: () => set({ limits: {} }),
    }),
    {
      name: 'ts_pagination_prefs',
      storage: createJSONStorage(() => {
        if (typeof window !== 'undefined' && window.localStorage) {
          return window.localStorage;
        }
        return {
          getItem: () => null,
          setItem: () => {},
          removeItem: () => {},
        };
      }),
    },
  ),
);
