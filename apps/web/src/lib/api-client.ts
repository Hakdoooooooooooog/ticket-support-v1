import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { API_BASE_URL } from '@constants/env.constants';
import { AUTH_EXCLUDED_REFRESH_PATHS, HTTP_TIMEOUTS } from '@constants/network.constants';
import { sanitizePayload } from './helpers';
import { useConnectivityStore } from './http-transport';

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  timeout: HTTP_TIMEOUTS.REQUEST_MS,
});

let tokenGetter: (() => string | null) | null = null;
let sessionSetter: ((session: { accessToken: string; user?: any }) => void) | null = null;
let authFailureHandler: (() => void) | null = null;

let isRefreshing = false;
let failedQueue: Array<{
  resolve: (token: string) => void;
  reject: (err: any) => void;
}> = [];

function processQueue(error: any, token: string | null = null) {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else if (token) {
      prom.resolve(token);
    }
  });
  failedQueue = [];
}

let refreshPromise: Promise<{ accessToken: string; user?: any } | null> | null = null;

/**
 * Single-flight refresh token operation ensuring concurrent 401s or parallel
 * calls across Axios and raw fetch/store share a single in-flight /auth/refresh call.
 */
export async function refreshSessionSingleFlight(): Promise<{ accessToken: string; user?: any } | null> {
  if (refreshPromise) {
    return refreshPromise;
  }

  refreshPromise = (async () => {
    try {
      const refreshRes = await axios.post<{
        accessToken: string;
        user?: any;
      }>(
        `${API_BASE_URL}/auth/refresh`,
        {},
        {
          withCredentials: true,
          timeout: HTTP_TIMEOUTS.REQUEST_MS,
        },
      );

      const data = refreshRes.data ? sanitizePayload(refreshRes.data) : refreshRes.data;
      if (sessionSetter && data?.accessToken) {
        sessionSetter({
          accessToken: data.accessToken,
          user: data.user,
        });
      }
      return data;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export function registerAuthTokenGetter(getter: () => string | null): void {
  tokenGetter = getter;
}

export function registerAuthSessionHandler(
  setter: (session: { accessToken: string; user?: any }) => void,
  onFailure?: () => void,
): void {
  sessionSetter = setter;
  if (onFailure) {
    authFailureHandler = onFailure;
  }
}

type TimedAxiosConfig = InternalAxiosRequestConfig & {
  _retry?: boolean;
  _startedAt?: number;
};

apiClient.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    (config as TimedAxiosConfig)._startedAt = Date.now();

    if (!config.headers.Authorization && tokenGetter) {
      const activeToken = tokenGetter();
      if (activeToken) {
        config.headers.Authorization = `Bearer ${activeToken}`;
      }
    }

    if (config.data && typeof config.data === 'object') {
      config.data = sanitizePayload(config.data);
    }
    if (config.params && typeof config.params === 'object') {
      config.params = sanitizePayload(config.params);
    }

    return config;
  },
  (error) => Promise.reject(error),
);

apiClient.interceptors.response.use(
  (response) => {
    useConnectivityStore.getState().recordRestSuccess();
    const startedAt = (response.config as TimedAxiosConfig)?._startedAt;
    if (startedAt) {
      const elapsed = Date.now() - startedAt;
      useConnectivityStore
        .getState()
        .setDegradedLatency(elapsed >= HTTP_TIMEOUTS.SLOW_RESPONSE_WARN_MS);
    }

    if (
      response.config.responseType === 'blob' ||
      response.config.responseType === 'arraybuffer' ||
      response.config.responseType === 'stream'
    ) {
      return response;
    }
    if (response.data !== undefined && response.data !== null) {
      response.data = sanitizePayload(response.data);
    }
    return response;
  },
  async (error: AxiosError) => {
    if (axios.isCancel(error) || error.code === 'ERR_CANCELED' || (error.config as any)?.signal?.aborted) {
      return Promise.reject(error);
    }

    const status = error.response?.status;
    if (!status || status >= 502) {
      useConnectivityStore.getState().recordRestFailure();
    } else if (status < 500) {
      useConnectivityStore.getState().recordRestSuccess();
    }

    const originalRequest = error.config as TimedAxiosConfig | undefined;

    if (!originalRequest) {
      return Promise.reject(error);
    }

    const url = originalRequest.url || '';
    const isAuthEndpoint = AUTH_EXCLUDED_REFRESH_PATHS.some((path) => url.includes(path));

    if (error.response?.status === 401 && !originalRequest._retry && !isAuthEndpoint) {
      if (isRefreshing) {
        return new Promise<string>((resolve, reject) => {
          const entry = { resolve, reject };
          failedQueue.push(entry);

          const signal = originalRequest.signal as AbortSignal | undefined;
          if (signal && typeof signal.addEventListener === 'function') {
            signal.addEventListener(
              'abort',
              () => {
                failedQueue = failedQueue.filter((item) => item !== entry);
                reject(new axios.CanceledError('Request aborted while waiting for token refresh'));
              },
              { once: true },
            );
          }
        })
          .then((token) => {
            if (originalRequest.signal?.aborted) {
              return Promise.reject(new axios.CanceledError('Request aborted while waiting for token refresh'));
            }
            originalRequest.headers.Authorization = `Bearer ${token}`;
            return apiClient(originalRequest);
          })
          .catch((err) => Promise.reject(err));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const refreshData = await refreshSessionSingleFlight();
        const newAccessToken = refreshData?.accessToken;

        if (!newAccessToken) {
          throw new Error('Refresh request returned no access token');
        }

        processQueue(null, newAccessToken);

        if (originalRequest.signal?.aborted) {
          return Promise.reject(new axios.CanceledError('Request aborted'));
        }

        originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
        return apiClient(originalRequest);
      } catch (refreshErr) {
        processQueue(refreshErr, null);
        // Only invalidate session on explicit 401/403 from refresh, not transient network outages
        const refreshStatus = (refreshErr as AxiosError)?.response?.status;
        if (authFailureHandler && (refreshStatus === 401 || refreshStatus === 403 || !refreshStatus ? refreshStatus === 401 || refreshStatus === 403 : false)) {
          authFailureHandler();
        }
        return Promise.reject(refreshErr);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  },
);
