export type RealtimeIndicatorTone = 'live' | 'pending' | 'fallback' | 'offline';

/**
 * Single source of truth for header/sidebar connection badges. Browser offline
 * state wins; a dropped Socket.IO stream while REST is healthy is shown as
 * fallback polling, never as "Offline".
 */
export function resolveRealtimeIndicator(
  isOnline: boolean,
  realtimeStatus: string | undefined,
): RealtimeIndicatorTone {
  if (!isOnline) return 'offline';
  if (realtimeStatus === 'connected') return 'live';
  if (realtimeStatus === 'connecting') return 'pending';
  return 'fallback';
}

export const REALTIME_INDICATOR_LABELS: Record<RealtimeIndicatorTone, string> = {
  live: 'Live',
  pending: 'Connecting...',
  fallback: 'Auto-sync',
  offline: 'Offline',
};

export const REALTIME_INDICATOR_DOT_CLASSES: Record<RealtimeIndicatorTone, string> = {
  live: 'bg-emerald-500',
  pending: 'bg-amber-500',
  fallback: 'bg-amber-500',
  offline: 'bg-rose-500',
};

export const REALTIME_INDICATOR_PING_CLASSES: Record<RealtimeIndicatorTone, string> = {
  live: 'bg-emerald-400',
  pending: 'bg-amber-400',
  fallback: 'bg-amber-400',
  offline: 'bg-rose-400',
};

/** Page-level banner is reserved for transport problems that affect REST data. */
export function shouldShowConnectivityBar(params: {
  isOnline: boolean;
  isDegradedLatency: boolean;
  degradedModuleCount: number;
}): boolean {
  return !params.isOnline || params.isDegradedLatency || params.degradedModuleCount > 0;
}

export function resolveSyncSuffix(isOnline: boolean, isRealtimeActive: boolean): string {
  if (!isOnline) return 'Cached view (offline)';
  return isRealtimeActive ? 'Live sync active' : 'Auto-sync active';
}
