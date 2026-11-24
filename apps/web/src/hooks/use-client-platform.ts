'use client';

import { useSyncExternalStore } from 'react';
import {
  ClientPlatform,
  EffectivePlatform,
  PlatformPreference,
  detectClientPlatform,
  resolveEffectivePlatform,
} from '@lib/platform';
import { useShortcutsStore } from '@store/shortcuts.store';

let cachedClientPlatform: ClientPlatform | null = null;

function subscribeNoop(): () => void {
  return () => {};
}

function getClientPlatformSnapshot(): ClientPlatform {
  if (cachedClientPlatform === null) {
    cachedClientPlatform = detectClientPlatform();
  }
  return cachedClientPlatform;
}

function getServerPlatformSnapshot(): ClientPlatform {
  return 'unknown';
}

export interface ClientPlatformInfo {
  detectedPlatform: ClientPlatform;
  effectivePlatform: EffectivePlatform;
  platformOverride: PlatformPreference;
  isMac: boolean;
}

/**
 * Hydration-safe client OS detection hook.
 * Returns `'unknown'` during SSR (`effectivePlatform: 'windows'` fallback) and
 * resolves to the actual detected OS on mount via `useSyncExternalStore`.
 */
export function useClientPlatform(): ClientPlatformInfo {
  const detectedPlatform = useSyncExternalStore(
    subscribeNoop,
    getClientPlatformSnapshot,
    getServerPlatformSnapshot,
  );
  const platformOverride = useShortcutsStore((s) => s.platformOverride);
  const effectivePlatform = resolveEffectivePlatform(
    platformOverride,
    detectedPlatform,
  );

  return {
    detectedPlatform,
    effectivePlatform,
    platformOverride,
    isMac: effectivePlatform === 'mac',
  };
}
