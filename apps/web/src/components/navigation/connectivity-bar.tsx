'use client';

import { WifiOff, Gauge, RefreshCw, AlertTriangle } from 'lucide-react';
import { useConnectivityStore } from '@lib/http-transport';
import { Button } from '@ui/button';

export interface ConnectivityBarProps {
  degradedModules?: string[];
  isResyncing?: boolean;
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
  const { isOnline, isDegradedLatency, isRealtimeActive } = useConnectivityStore();

  const isStreamDisconnected =
    realtimeStatus !== undefined
      ? realtimeStatus === 'disconnected'
      : !isRealtimeActive;

  const hasTransportWarning = !isOnline || isDegradedLatency || isStreamDisconnected;
  const hasDegradedModules = degradedModules.length > 0;

  if (!hasTransportWarning && !hasDegradedModules) {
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
          {!isOnline ? (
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
          ) : hasDegradedModules ? (
            <>
              <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                <strong>Partial data loaded:</strong>{' '}
                {degradedModules.map((k) => MODULE_LABELS[k] || k).join(', ')} unavailable; fallback defaults active.
              </span>
            </>
          ) : (
            <>
              <WifiOff className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                <strong>Live updates paused:</strong> Reconnecting real-time stream; periodic fallback polling active.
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
