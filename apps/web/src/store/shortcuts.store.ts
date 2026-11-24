'use client';

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { PlatformPreference } from '@lib/platform';
import { sanitizeCustomBindings } from '@lib/shortcuts-registry';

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
  disableSingleKeyShortcuts: boolean;
  platformOverride: PlatformPreference;
  customBindings: Record<string, string[]>;
  keyRepeatThrottleMs: number;
  ticketNavThrottleMs: number;
  holdInitialDelayMs: number;
  holdIntervalMs: number;
  lightboxConfig: LightboxCustomSettings;

  updateSettings: (
    partial: Partial<
      Omit<
        ShortcutsSettingsState,
        | 'lightboxConfig'
        | 'updateSettings'
        | 'updateLightboxConfig'
        | 'setPlatformOverride'
        | 'setCustomBinding'
        | 'resetCustomBinding'
        | 'resetAllCustomBindings'
        | 'resetToDefaults'
      >
    >,
  ) => void;
  updateLightboxConfig: (partial: Partial<LightboxCustomSettings>) => void;
  setPlatformOverride: (platform: PlatformPreference) => void;
  setCustomBinding: (shortcutId: string, keys: string[]) => void;
  resetCustomBinding: (shortcutId: string) => void;
  resetAllCustomBindings: () => void;
  resetToDefaults: () => void;
}

export const DEFAULT_SHORTCUTS_SETTINGS: Omit<
  ShortcutsSettingsState,
  | 'updateSettings'
  | 'updateLightboxConfig'
  | 'setPlatformOverride'
  | 'setCustomBinding'
  | 'resetCustomBinding'
  | 'resetAllCustomBindings'
  | 'resetToDefaults'
> = {
  shortcutsEnabled: true,
  disableSingleKeyShortcuts: false,
  platformOverride: 'auto',
  customBindings: {},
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

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function sanitizePlatformOverride(value: unknown): PlatformPreference {
  if (value === 'auto' || value === 'mac' || value === 'windows' || value === 'linux') {
    return value;
  }
  return DEFAULT_SHORTCUTS_SETTINGS.platformOverride;
}

export const useShortcutsStore = create<ShortcutsSettingsState>()(
  persist(
    (set) => ({
      ...DEFAULT_SHORTCUTS_SETTINGS,

      updateSettings: (partial) =>
        set((state) => ({
          ...state,
          ...partial,
          ...(partial.platformOverride !== undefined
            ? { platformOverride: sanitizePlatformOverride(partial.platformOverride) }
            : {}),
          ...(partial.customBindings !== undefined
            ? { customBindings: sanitizeCustomBindings(partial.customBindings) }
            : {}),
        })),

      updateLightboxConfig: (partial) =>
        set((state) => ({
          ...state,
          lightboxConfig: {
            ...state.lightboxConfig,
            ...partial,
          },
        })),

      setPlatformOverride: (platform) =>
        set({
          platformOverride: sanitizePlatformOverride(platform),
        }),

      setCustomBinding: (shortcutId, keys) =>
        set((state) => {
          const sanitized = sanitizeCustomBindings({
            ...state.customBindings,
            [shortcutId]: keys,
          });
          return { customBindings: sanitized };
        }),

      resetCustomBinding: (shortcutId) =>
        set((state) => {
          const next = { ...state.customBindings };
          delete next[shortcutId];
          return { customBindings: next };
        }),

      resetAllCustomBindings: () =>
        set({
          customBindings: {},
        }),

      resetToDefaults: () =>
        set(() => ({
          ...DEFAULT_SHORTCUTS_SETTINGS,
          customBindings: {},
          lightboxConfig: { ...DEFAULT_SHORTCUTS_SETTINGS.lightboxConfig },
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
      merge: (persistedState, currentState) => {
        const persisted =
          persistedState && typeof persistedState === 'object'
            ? (persistedState as Record<string, unknown>)
            : {};
        const persistedLightbox =
          persisted.lightboxConfig && typeof persisted.lightboxConfig === 'object'
            ? (persisted.lightboxConfig as Record<string, unknown>)
            : {};

        return {
          ...currentState,
          shortcutsEnabled:
            typeof persisted.shortcutsEnabled === 'boolean'
              ? persisted.shortcutsEnabled
              : DEFAULT_SHORTCUTS_SETTINGS.shortcutsEnabled,
          disableSingleKeyShortcuts:
            typeof persisted.disableSingleKeyShortcuts === 'boolean'
              ? persisted.disableSingleKeyShortcuts
              : DEFAULT_SHORTCUTS_SETTINGS.disableSingleKeyShortcuts,
          platformOverride: sanitizePlatformOverride(persisted.platformOverride),
          customBindings: sanitizeCustomBindings(persisted.customBindings),
          keyRepeatThrottleMs: clampNumber(
            persisted.keyRepeatThrottleMs,
            20,
            1000,
            DEFAULT_SHORTCUTS_SETTINGS.keyRepeatThrottleMs,
          ),
          ticketNavThrottleMs: clampNumber(
            persisted.ticketNavThrottleMs,
            40,
            1000,
            DEFAULT_SHORTCUTS_SETTINGS.ticketNavThrottleMs,
          ),
          holdInitialDelayMs: clampNumber(
            persisted.holdInitialDelayMs,
            100,
            2000,
            DEFAULT_SHORTCUTS_SETTINGS.holdInitialDelayMs,
          ),
          holdIntervalMs: clampNumber(
            persisted.holdIntervalMs,
            20,
            1000,
            DEFAULT_SHORTCUTS_SETTINGS.holdIntervalMs,
          ),
          lightboxConfig: {
            normalZoomStep: clampNumber(
              persistedLightbox.normalZoomStep,
              0.05,
              2,
              DEFAULT_SHORTCUTS_SETTINGS.lightboxConfig.normalZoomStep,
            ),
            fineZoomStep: clampNumber(
              persistedLightbox.fineZoomStep,
              0.01,
              1,
              DEFAULT_SHORTCUTS_SETTINGS.lightboxConfig.fineZoomStep,
            ),
            normalPanStep: clampNumber(
              persistedLightbox.normalPanStep,
              5,
              300,
              DEFAULT_SHORTCUTS_SETTINGS.lightboxConfig.normalPanStep,
            ),
            turboPanStep: clampNumber(
              persistedLightbox.turboPanStep,
              10,
              500,
              DEFAULT_SHORTCUTS_SETTINGS.lightboxConfig.turboPanStep,
            ),
            rotationStep: clampNumber(
              persistedLightbox.rotationStep,
              5,
              180,
              DEFAULT_SHORTCUTS_SETTINGS.lightboxConfig.rotationStep,
            ),
            showHudBadge:
              typeof persistedLightbox.showHudBadge === 'boolean'
                ? persistedLightbox.showHudBadge
                : DEFAULT_SHORTCUTS_SETTINGS.lightboxConfig.showHudBadge,
          },
        };
      },
    },
  ),
);
