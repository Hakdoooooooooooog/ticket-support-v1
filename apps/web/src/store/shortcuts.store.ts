'use client';

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

export interface LightboxCustomSettings {
  normalZoomStep: number;
  fineZoomStep: number;
  normalPanStep: number;
  turboPanStep: number;
  rotationStep: number;
  showHudBadge: boolean;
}

export interface ShortcutsSettingsState {
  shortcutsEnabled: boolean;
  keyRepeatThrottleMs: number;
  ticketNavThrottleMs: number;
  holdInitialDelayMs: number;
  holdIntervalMs: number;
  lightboxConfig: LightboxCustomSettings;

  updateSettings: (partial: Partial<Omit<ShortcutsSettingsState, 'lightboxConfig' | 'updateSettings' | 'updateLightboxConfig' | 'resetToDefaults'>>) => void;
  updateLightboxConfig: (partial: Partial<LightboxCustomSettings>) => void;
  resetToDefaults: () => void;
}

export const DEFAULT_SHORTCUTS_SETTINGS: Omit<
  ShortcutsSettingsState,
  'updateSettings' | 'updateLightboxConfig' | 'resetToDefaults'
> = {
  shortcutsEnabled: true,
  keyRepeatThrottleMs: 70,
  ticketNavThrottleMs: 160,
  holdInitialDelayMs: 300,
  holdIntervalMs: 75,
  lightboxConfig: {
    normalZoomStep: 0.25,
    fineZoomStep: 0.1,
    normalPanStep: 50,
    turboPanStep: 120,
    rotationStep: 90,
    showHudBadge: true,
  },
};

export const useShortcutsStore = create<ShortcutsSettingsState>()(
  persist(
    (set) => ({
      ...DEFAULT_SHORTCUTS_SETTINGS,

      updateSettings: (partial) =>
        set((state) => ({
          ...state,
          ...partial,
        })),

      updateLightboxConfig: (partial) =>
        set((state) => ({
          ...state,
          lightboxConfig: {
            ...state.lightboxConfig,
            ...partial,
          },
        })),

      resetToDefaults: () =>
        set(() => ({
          ...DEFAULT_SHORTCUTS_SETTINGS,
        })),
    }),
    {
      name: 'ts_shortcuts_preferences',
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
