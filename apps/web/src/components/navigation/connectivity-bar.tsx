'use client';

import { WifiOff, Gauge, RefreshCw, AlertTriangle } from 'lucide-react';
import { useConnectivityStore } from '@lib/http-transport';
import { shouldShowConnectivityBar } from '@lib/realtime-indicator';
import { Button } from '@ui/button';

export interface ConnectivityBarProps {
  degradedModules?: string[];
  isResyncing?: boolean;
  /**
   * Retained for call-site compatibility. A dropped realtime stream alone no longer
   * raises a page banner; header/sidebar badges report fallback polling instead.
   */
  realtimeStatus?: 'connected' | 'connecting' | 'disconnected';
  onResync?: () => void;
  onRetryModule?: (moduleKey: string) => void;
}

const MODULE_LABELS: Record<string, string> = {
  agents: 'Team Directory',
  incidentBanners: 'Incident Alerts',
  notifications: 'Notifications',
  cannedResponses: 'Canned Templates',
};

export function ConnectivityBar({
  degradedModules = [],
  isResyncing = false,
  realtimeStatus,
  onResync,
  onRetryModule,
}: ConnectivityBarProps) {
  const isOnline = useConnectivityStore((s) => s.isOnline);
  const isDegradedLatency = useConnectivityStore((s) => s.isDegradedLatency);
  const consecutiveRestFailures = useConnectivityStore((s) => s.consecutiveRestFailures);

  const hasDegradedModules = degradedModules.length > 0;
  const isEffectiveOffline = !isOnline || consecutiveRestFailures >= 2;
  const showMajorBanner = shouldShowConnectivityBar({
    isOnline: !isEffectiveOffline,
    isDegradedLatency,
    degradedModuleCount: degradedModules.length,
  });

  if (!showMajorBanner) {
    if (realtimeStatus === 'disconnected') {
      return (
        <div
          role="status"
          aria-live="polite"
          data-testid="live-updates-paused-notice"
          className="w-full rounded-lg border border-spruce-200 dark:border-spruce-800 bg-spruce-50/80 dark:bg-spruce-900/50 px-3.5 py-2 text-xs text-spruce-700 dark:text-spruce-300 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-block size-2 rounded-full bg-amber-500 shrink-0" aria-hidden="true" />
            <span>
              <strong>Live updates paused</strong> — auto-refreshing in the background.
            </span>
          </div>
          {onResync && (
            <button
              type="button"
              disabled={isResyncing}
              onClick={onResync}
              className="text-[11px] font-semibold text-spruce-700 dark:text-spruce-200 hover:underline disabled:text-slate-500 cursor-pointer"
            >
              {isResyncing ? 'Refreshing...' : 'Refresh now'}
            </button>
          )}
        </div>
      );
    }
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="connectivity-status-bar"
      className="w-full rounded-xl border border-amber-500/35 bg-amber-50/90 dark:bg-amber-950/35 px-4 py-2.5 text-xs text-amber-950 dark:text-amber-200 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {isEffectiveOffline ? (
            <>
              <WifiOff className="size-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <span>
                <strong>Offline:</strong> Connection lost. Showing cached data until connectivity returns.
              </span>
            </>
          ) : isDegradedLatency ? (
            <>
              <Gauge className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                <strong>Slow connection detected:</strong> Network responses are slower than normal.
              </span>
            </>
          ) : (
            <>
              <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                <strong>Partial data loaded:</strong>{' '}
                {degradedModules.map((k) => MODULE_LABELS[k] || k).join(', ')} unavailable; fallback defaults active.
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {hasDegradedModules &&
            onRetryModule &&
            degradedModules.map((key) => (
              <Button
                key={key}
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onRetryModule(key)}
                className="h-7 px-2.5 text-[11px] border-amber-400/50 dark:border-amber-700 cursor-pointer"
              >
                Retry {MODULE_LABELS[key] || key}
              </Button>
            ))}

          {onResync && (
            <Button
              type="button"
              size="sm"
              variant="default"
              disabled={isResyncing}
              onClick={onResync}
              data-testid="connectivity-reload-btn"
              className="h-7 gap-1.5 px-3 text-[11px] cursor-pointer"
            >
              <RefreshCw className={`size-3.5 ${isResyncing ? 'animate-spin' : ''}`} />
              <span>{isResyncing ? 'Reloading...' : 'Reload Data'}</span>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
