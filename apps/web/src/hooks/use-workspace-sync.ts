'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { useQueryClient, onlineManager } from '@tanstack/react-query';
import {
  ticketsControllerFindAll,
  ticketsControllerFindPaginated,
} from '../api/endpoints/tickets/tickets';
import { authControllerGetAgents } from '../api/endpoints/authentication/authentication';
import { incidentBannersControllerFindActive } from '../api/endpoints/incident-banners/incident-banners';
import { notificationsControllerGetMyNotifications } from '../api/endpoints/notifications/notifications';
import { cannedResponsesControllerFindAll } from '../api/endpoints/canned-responses/canned-responses';
import {
  CANNED_RESPONSES,
  type AuthUser,
  type NotificationListResponse,
} from '@lib/helpers';
import type { Ticket } from '@components/ticket-list';
import {
  orchestrateHydration,
  isCanceledRequest,
  isTimeoutError,
  useConnectivityStore,
  type AuxiliaryDescriptor,
} from '@lib/http-transport';
import { parseClientError, type NormalizedApiError } from '@lib/status-dictionary';
import { getRealtimeSocket } from '@lib/socket';
import { useAuthStore } from '@store/auth.store';

export interface WorkspaceSyncOptions {
  scope: 'staff' | 'portal';
  enabled: boolean;
}

const DEFAULT_NOTIFICATIONS: NotificationListResponse = {
  notifications: [],
  unreadCount: 0,
};

const MODULE_QUERY_KEY_MAP: Record<string, readonly unknown[]> = {
  agents: ['agents'],
  incidentBanners: ['incident-banners', 'active'],
  notifications: ['notifications'],
  cannedResponses: ['/canned-responses'],
};

/**
 * Coordinates staged workspace hydration using Promise.all (core) and
 * Promise.allSettled (auxiliary) while syncing browser offline/slow-network telemetry.
 */
export function useWorkspaceSync({ scope, enabled }: WorkspaceSyncOptions) {
  const queryClient = useQueryClient();
  const { user, ensureSessionVerified } = useAuthStore();
  const scopeControllerRef = useRef<AbortController | null>(null);

  const [syncPhase, setSyncPhase] = useState<'idle' | 'syncing' | 'ready' | 'core-error'>('idle');
  const [coreError, setCoreError] = useState<NormalizedApiError | null>(null);
  const [degradedModules, setDegradedModules] = useState<string[]>([]);
  const [isResyncing, setIsResyncing] = useState(false);

  const runHydration = useCallback(
    async (isManualResync = false) => {
      if (!enabled) return;

      scopeControllerRef.current?.abort('HYDRATION_SUPERSEDED');
      const controller = new AbortController();
      scopeControllerRef.current = controller;

      if (isManualResync) {
        setIsResyncing(true);
        const activeToken = useAuthStore.getState().accessToken;
        if (activeToken) {
          const sock = getRealtimeSocket(activeToken);
          if (!sock.connected) {
            sock.connect();
          }
        }
      } else {
        setSyncPhase('syncing');
      }
      setCoreError(null);

      try {
        const fetchQueryResilient = async <TData>(
          signal: AbortSignal,
          options: Parameters<typeof queryClient.fetchQuery<TData>>[0],
        ): Promise<TData> => {
          const existingState = queryClient.getQueryState(options.queryKey);
          if (existingState?.status === 'error' && isCanceledRequest(existingState.error)) {
            queryClient.resetQueries({ queryKey: options.queryKey, exact: true });
          }
          try {
            return await queryClient.fetchQuery<TData>(options);
          } catch (err) {
            // If a sibling QueryObserver unmounted (StrictMode or tab switch) and cancelled
            // the shared query while our hydration scope is still live, re-fetch cleanly once.
            if (isCanceledRequest(err) && !signal.aborted) {
              queryClient.resetQueries({ queryKey: options.queryKey, exact: true });
              return queryClient.fetchQuery<TData>(options);
            }
            throw err;
          }
        };

        const auxiliary: Record<string, AuxiliaryDescriptor<any>> = {
          incidentBanners: {
            id: 'incidentBanners',
            defaultValue: [],
            run: (signal) =>
              fetchQueryResilient(signal, {
                queryKey: ['incident-banners', 'active'],
                queryFn: ({ signal: querySignal }) =>
                  incidentBannersControllerFindActive({ signal: querySignal }, querySignal),
                staleTime: isManualResync ? 0 : 60_000,
              }),
          },
          notifications: {
            id: 'notifications',
            defaultValue: DEFAULT_NOTIFICATIONS,
            run: (signal) =>
              fetchQueryResilient<NotificationListResponse>(signal, {
                queryKey: ['notifications', user?.id || 'me'],
                queryFn: ({ signal: querySignal }) =>
                  notificationsControllerGetMyNotifications(
                    { signal: querySignal },
                    querySignal,
                  ) as unknown as Promise<NotificationListResponse>,
                staleTime: isManualResync ? 0 : 30_000,
              }),
          },
        };

        if (scope === 'staff') {
          auxiliary.agents = {
            id: 'agents',
            defaultValue: [] as AuthUser[],
            run: (signal) =>
              fetchQueryResilient<AuthUser[]>(signal, {
                queryKey: ['agents'],
                queryFn: ({ signal: querySignal }) =>
                  authControllerGetAgents(
                    { signal: querySignal },
                    querySignal,
                  ) as unknown as Promise<AuthUser[]>,
                staleTime: isManualResync ? 0 : 60_000,
              }),
          };
          auxiliary.cannedResponses = {
            id: 'cannedResponses',
            defaultValue: CANNED_RESPONSES,
            run: (signal) =>
              fetchQueryResilient(signal, {
                queryKey: ['/canned-responses'],
                queryFn: ({ signal: querySignal }) =>
                  cannedResponsesControllerFindAll({ signal: querySignal }, querySignal),
                staleTime: isManualResync ? 0 : 5 * 60_000,
              }),
          };
        }

        const navConn = typeof navigator !== 'undefined' ? (navigator as any).connection : undefined;
        const isConstrainedNetwork = Boolean(
          navConn?.saveData ||
            navConn?.effectiveType === 'slow-2g' ||
            navConn?.effectiveType === '2g' ||
            navConn?.effectiveType === '3g' ||
            (typeof navConn?.rtt === 'number' && navConn.rtt > 600),
        );

        const outcome = await orchestrateHydration({
          signal: controller.signal,
          ttlMs: isConstrainedNetwork ? 45_000 : 25_000,
          core: [
            async () => {
              const verified = await ensureSessionVerified();
              if (!verified) {
                throw new Error('Unauthorized: Authentication required.');
              }
              return verified;
            },
            (signal) =>
              scope === 'portal'
                ? fetchQueryResilient(signal, {
                    queryKey: ['tickets', 'paginated', { page: '1', limit: '10' }],
                    queryFn: ({ signal: querySignal }) =>
                      ticketsControllerFindPaginated(
                        { page: '1', limit: '10' },
                        { signal: querySignal },
                        querySignal,
                      ),
                    staleTime: isManualResync ? 0 : 30_000,
                  })
                : fetchQueryResilient<Ticket[]>(signal, {
                    queryKey: ['tickets'],
                    queryFn: ({ signal: querySignal }) =>
                      ticketsControllerFindAll(
                        undefined,
                        { signal: querySignal },
                        querySignal,
                      ) as unknown as Promise<Ticket[]>,
                    staleTime: isManualResync ? 0 : 30_000,
                  }),
          ],
          auxiliary,
        });

        if (scopeControllerRef.current !== controller || controller.signal.aborted) {
          return;
        }

        setDegradedModules(outcome.degradedModules.map((m) => String(m.key)));
        setSyncPhase('ready');
        useConnectivityStore.getState().resetNotices();
      } catch (err) {
        if (scopeControllerRef.current !== controller) return;
        if (isCanceledRequest(err)) return;
        if (controller.signal.aborted && !isTimeoutError(controller.signal.reason) && !isTimeoutError(err)) {
          return;
        }
        setCoreError(parseClientError(err));
        setSyncPhase('core-error');
      } finally {
        if (scopeControllerRef.current === controller) {
          setIsResyncing(false);
        }
      }
    },
    [enabled, ensureSessionVerified, queryClient, scope, user?.id],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;

    useConnectivityStore.getState().setOnline(navigator.onLine);
    const unsubscribeOnline = onlineManager.subscribe((isOnline) => {
      useConnectivityStore.getState().setOnline(isOnline);
    });

    const navConn = (navigator as any).connection;
    const evaluateConnection = () => {
      if (!navConn) return;
      const slow =
        navConn.saveData === true ||
        navConn.effectiveType === 'slow-2g' ||
        navConn.effectiveType === '2g' ||
        (typeof navConn.rtt === 'number' && navConn.rtt > 600);
      useConnectivityStore.getState().setDegradedLatency(slow);
    };

    evaluateConnection();
    navConn?.addEventListener?.('change', evaluateConnection);

    if (enabled) {
      void runHydration(false);
    }

    return () => {
      scopeControllerRef.current?.abort('WORKSPACE_UNMOUNTED');
      unsubscribeOnline();
      navConn?.removeEventListener?.('change', evaluateConnection);
    };
  }, [enabled, runHydration]);

  const retryModule = useCallback(
    async (moduleKey: string) => {
      const targetQueryKey = MODULE_QUERY_KEY_MAP[moduleKey] || [moduleKey];
      const results = await Promise.allSettled([
        queryClient.refetchQueries({ queryKey: targetQueryKey, exact: false }),
      ]);
      if (results[0].status === 'fulfilled') {
        const hasRemainingError = queryClient
          .getQueryCache()
          .findAll({ queryKey: targetQueryKey })
          .some((q) => q.state.status === 'error');
        if (!hasRemainingError) {
          setDegradedModules((prev) => prev.filter((k) => k !== moduleKey));
        }
      }
    },
    [queryClient],
  );

  return {
    syncPhase,
    coreError,
    degradedModules,
    isResyncing,
    resyncWorkspace: () => runHydration(true),
    retryModule,
  };
}
