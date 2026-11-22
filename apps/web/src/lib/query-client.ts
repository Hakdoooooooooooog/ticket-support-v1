import { QueryClient, MutationCache, QueryCache } from '@tanstack/react-query';
import { StatusCodes } from 'http-status-codes';
import { toast } from '../store/toast.store';
import { parseClientError } from './status-dictionary';
import {
  isCanceledRequest,
  resolveBackoffMs,
  useConnectivityStore,
} from './http-transport';
import {
  HTTP_TIMEOUTS,
  QUERY_CLIENT_DEFAULTS,
  RETRYABLE_HTTP_STATUSES,
} from '@constants/network.constants';

function getHttpStatus(error: unknown): number | undefined {
  const err = error as Record<string, any>;
  return err?.status ?? err?.response?.status;
}

export function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: QUERY_CLIENT_DEFAULTS.STALE_TIME_MS,
        gcTime: QUERY_CLIENT_DEFAULTS.GC_TIME_MS,
        refetchOnWindowFocus: false,
        networkMode: 'online',
        // Disable REST polling while Socket.IO realtime stream is connected;
        // automatically fall back to 20s polling when disconnected.
        refetchInterval: () => {
          const { isRealtimeActive, isOnline } = useConnectivityStore.getState();
          if (!isOnline || isRealtimeActive) return false;
          return QUERY_CLIENT_DEFAULTS.FALLBACK_POLL_MS;
        },
        retry: (failureCount, error) => {
          if (isCanceledRequest(error)) return false;
          const status = getHttpStatus(error);
          if (status && status >= StatusCodes.BAD_REQUEST && status < StatusCodes.INTERNAL_SERVER_ERROR) {
            if (!RETRYABLE_HTTP_STATUSES.has(status)) return false;
          }
          return failureCount < 2;
        },
        retryDelay: (attemptIndex, error) => {
          const err = error as Record<string, any>;
          const headerDelay =
            err?.backoffMs ?? resolveBackoffMs(err?.response?.headers);
          if (headerDelay && headerDelay > 0) {
            useConnectivityStore.getState().setCooldown(headerDelay);
            return headerDelay;
          }
          const ceiling = Math.min(HTTP_TIMEOUTS.QUERY_BACKOFF_CEILING_MS, 1000 * 2 ** attemptIndex);
          return Math.floor(Math.random() * ceiling);
        },
      },
      mutations: {
        retry: 0,
      },
    },
    mutationCache: new MutationCache({
      onError: (error, _variables, _context, mutation) => {
        if (isCanceledRequest(error) || mutation.meta?.suppressGlobalToast) return;
        const normalized = parseClientError(error);
        if (normalized.status === StatusCodes.TOO_MANY_REQUESTS) {
          toast.warning(normalized.userMessage);
          return;
        }
        toast.error(normalized.userMessage);
      },
    }),
    queryCache: new QueryCache({
      onError: (error, query) => {
        if (isCanceledRequest(error) || query.meta?.suppressGlobalToast) return;
        if (query.state.data !== undefined) return;
        const normalized = parseClientError(error);
        if (normalized.code === 'WAF_BLOCKED') return;
        toast.error(normalized.userMessage);
      },
    }),
  });
}

let browserQueryClient: QueryClient | undefined = undefined;

export function getQueryClient() {
  if (typeof window === 'undefined') {
    return makeQueryClient();
  } else {
    if (!browserQueryClient) browserQueryClient = makeQueryClient();
    return browserQueryClient;
  }
}
