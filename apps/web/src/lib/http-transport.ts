import axios from 'axios';
import { CancelledError } from '@tanstack/react-query';
import { StatusCodes, getReasonPhrase } from 'http-status-codes';
import { create } from 'zustand';
import { STATUS_DICTIONARY } from './status-dictionary';
import {
  HTTP_TIMEOUTS,
  RETRYABLE_HTTP_STATUSES,
} from '@constants/network.constants';

export interface ConnectivityState {
  isOnline: boolean;
  isDegradedLatency: boolean;
  isRealtimeActive: boolean;
  consecutiveRestFailures: number;
  lastStatus: number | null;
  cooldownUntil: number | null;
  setOnline: (online: boolean) => void;
  setDegradedLatency: (degraded: boolean) => void;
  setRealtimeActive: (active: boolean) => void;
  recordRestSuccess: () => void;
  recordRestFailure: () => void;
  setCooldown: (durationMs: number) => void;
  resetNotices: () => void;
}

export const useConnectivityStore = create<ConnectivityState>((set) => ({
  // Default true during SSR/initial render to avoid hydration mismatches; synced on mount
  isOnline: true,
  isDegradedLatency: false,
  isRealtimeActive: false,
  consecutiveRestFailures: 0,
  lastStatus: null,
  cooldownUntil: null,

  setOnline: (isOnline) =>
    set((s) => ({
      isOnline,
      consecutiveRestFailures: isOnline ? 0 : s.consecutiveRestFailures,
      isDegradedLatency: isOnline ? s.isDegradedLatency : false,
    })),
  setDegradedLatency: (isDegradedLatency) => set({ isDegradedLatency }),
  setRealtimeActive: (isRealtimeActive) => set({ isRealtimeActive }),
  recordRestSuccess: () =>
    set({
      consecutiveRestFailures: 0,
      isOnline: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
    }),
  recordRestFailure: () =>
    set((s) => ({
      consecutiveRestFailures: s.consecutiveRestFailures + 1,
    })),
  setCooldown: (durationMs) =>
    set({
      lastStatus: StatusCodes.TOO_MANY_REQUESTS,
      cooldownUntil: Date.now() + durationMs,
    }),
  resetNotices: () =>
    set({
      isDegradedLatency: false,
      consecutiveRestFailures: 0,
      lastStatus: null,
      cooldownUntil: null,
    }),
}));

const RETRYABLE_TRANSPORT_STATUSES = RETRYABLE_HTTP_STATUSES;
void HTTP_TIMEOUTS;

export class TransportError extends Error {
  public readonly status: number;
  public readonly statusText: string;
  public readonly uri: string;
  public readonly code: string;
  public readonly retryable: boolean;
  public readonly backoffMs?: number;
  public readonly details?: unknown;

  constructor(init: {
    message: string;
    status: number;
    statusText: string;
    uri: string;
    code?: string;
    backoffMs?: number;
    details?: unknown;
  }) {
    super(init.message);
    this.name = 'TransportError';
    this.status = init.status;
    this.statusText = init.statusText;
    this.uri = init.uri;
    this.code = init.code || `HTTP_${init.status}`;
    this.backoffMs = init.backoffMs;
    this.details = init.details;
    this.retryable = RETRYABLE_TRANSPORT_STATUSES.has(init.status);
  }
}

export function isTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  if (typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'TimeoutError') {
    return true;
  }
  const obj = err as Record<string, any>;
  if (obj.name === 'TimeoutError' || obj.code === 'ECONNABORTED') {
    return true;
  }
  const signalReason = obj.config?.signal?.reason;
  if (signalReason && typeof signalReason === 'object' && signalReason.name === 'TimeoutError') {
    return true;
  }
  return false;
}

export function isCanceledRequest(err: unknown): boolean {
  if (!err) return false;
  if (isTimeoutError(err)) return false;
  if (axios.isCancel(err) || err instanceof CancelledError) return true;
  if (typeof DOMException !== 'undefined' && err instanceof DOMException && err.name === 'AbortError') {
    return true;
  }
  const obj = err as Record<string, any>;
  return (
    obj.name === 'AbortError' ||
    obj.name === 'CanceledError' ||
    obj.name === 'CancelledError' ||
    obj.message === 'CancelledError' ||
    obj.code === 'ERR_CANCELED' ||
    Boolean(obj.config?.signal?.aborted)
  );
}

/**
 * Extracts rate-limit backoff delay in milliseconds from Retry-After or
 * NestJS Throttler X-RateLimit-Reset-default headers.
 */
export function resolveBackoffMs(headers?: Headers | Record<string, any>): number | undefined {
  if (!headers) return undefined;
  const readHeader = (name: string): string | null => {
    if (typeof (headers as Headers).get === 'function') {
      return (headers as Headers).get(name);
    }
    const map = headers as Record<string, any>;
    return map[name] ?? map[name.toLowerCase()] ?? null;
  };

  const raw = readHeader('retry-after') ?? readHeader('x-ratelimit-reset-default');
  if (!raw) return undefined;

  const sec = Number(raw);
  if (!Number.isNaN(sec) && sec >= 0) {
    return Math.min(sec * 1000, 60_000);
  }

  const parsedDate = Date.parse(raw);
  if (!Number.isNaN(parsedDate)) {
    return Math.max(0, Math.min(parsedDate - Date.now(), 60_000));
  }
  return undefined;
}

/**
 * Links an optional upstream AbortSignal and an operation timeout to a child AbortController.
 */
export function bindAbortScope(
  upstreamSignal?: AbortSignal,
  ttlMs = 15_000,
): { controller: AbortController; release: () => void } {
  const controller = new AbortController();

  if (upstreamSignal?.aborted) {
    controller.abort(upstreamSignal.reason);
    return { controller, release: () => {} };
  }

  const onUpstreamAbort = () => controller.abort(upstreamSignal?.reason ?? 'UPSTREAM_ABORTED');
  upstreamSignal?.addEventListener('abort', onUpstreamAbort, { once: true });

  const timer =
    ttlMs > 0
      ? setTimeout(() => {
          controller.abort(new DOMException('Operation timed out', 'TimeoutError'));
        }, ttlMs)
      : null;

  const release = () => {
    if (timer) clearTimeout(timer);
    upstreamSignal?.removeEventListener('abort', onUpstreamAbort);
  };

  return { controller, release };
}

export interface ResourceRequestConfig extends RequestInit {
  ttlMs?: number;
  latencyWarnMs?: number;
  responseFormat?: 'json' | 'text' | 'blob';
}

/**
 * Hardened fetch wrapper that throws TransportError for HTTP 4xx/5xx responses,
 * flags slow requests without aborting prematurely, and links AbortSignal timeouts.
 */
export async function requestResource<T = unknown>(
  uri: string,
  config: ResourceRequestConfig = {},
): Promise<T> {
  const {
    ttlMs = 15_000,
    latencyWarnMs = 3_500,
    responseFormat = 'json',
    signal: upstreamSignal,
    ...fetchInit
  } = config;

  const { controller, release } = bindAbortScope(upstreamSignal ?? undefined, ttlMs);

  const latencyTimer =
    latencyWarnMs > 0
      ? setTimeout(() => {
          if (!controller.signal.aborted) {
            useConnectivityStore.getState().setDegradedLatency(true);
          }
        }, latencyWarnMs)
      : null;

  try {
    const response = await fetch(uri, {
      ...fetchInit,
      signal: controller.signal,
    });

    if (!response.ok) {
      if (response.status >= 502) {
        useConnectivityStore.getState().recordRestFailure();
      } else {
        useConnectivityStore.getState().recordRestSuccess();
      }
      const backoffMs = resolveBackoffMs(response.headers);
      if (response.status === StatusCodes.TOO_MANY_REQUESTS && backoffMs) {
        useConnectivityStore.getState().setCooldown(backoffMs);
      }

      let body: any = null;
      try {
        body = await response.clone().json();
      } catch {
        body = await response.text().catch(() => null);
      }

      let reasonPhrase = 'HTTP Error';
      try {
        reasonPhrase = getReasonPhrase(response.status);
      } catch {
        reasonPhrase = response.statusText || 'HTTP Error';
      }

      const fallbackMessage = STATUS_DICTIONARY[response.status] || `${reasonPhrase}.`;
      const message =
        typeof body?.message === 'string'
          ? body.message
          : Array.isArray(body?.message)
            ? body.message.join('; ')
            : fallbackMessage;

      throw new TransportError({
        message,
        status: response.status,
        statusText: response.statusText || reasonPhrase,
        uri,
        code: typeof body?.code === 'string' ? body.code : `HTTP_${response.status}`,
        backoffMs,
        details: body,
      });
    }

    useConnectivityStore.getState().recordRestSuccess();

    if (response.status === StatusCodes.NO_CONTENT) {
      return undefined as T;
    }

    if (responseFormat === 'text') return (await response.text()) as unknown as T;
    if (responseFormat === 'blob') return (await response.blob()) as unknown as T;
    return (await response.json()) as T;
  } catch (err) {
    if (!isCanceledRequest(err)) {
      if (!(err instanceof TransportError)) {
        useConnectivityStore.getState().recordRestFailure();
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        useConnectivityStore.getState().setOnline(false);
      }
    }
    throw err;
  } finally {
    if (latencyTimer) clearTimeout(latencyTimer);
    release();
  }
}

export interface AuxiliaryDescriptor<T> {
  id: string;
  run: (signal: AbortSignal) => Promise<T>;
  defaultValue: T;
}

export function extractSettledValue<T>(
  entry: PromiseSettledResult<T>,
  defaultValue: T,
): { value: T; failure: unknown | null } {
  if (entry.status === 'fulfilled' && entry.value !== undefined) {
    return { value: entry.value, failure: null };
  }
  const reason = entry.status === 'rejected' ? entry.reason : new Error('Empty payload');
  return { value: defaultValue, failure: reason };
}

/**
 * Executes core tasks via Promise.all (fail-fast with sibling cancellation)
 * and auxiliary tasks via Promise.allSettled (isolated fallbacks).
 */
export async function orchestrateHydration<
  const TCore extends readonly ((signal: AbortSignal) => Promise<any>)[],
  TAux extends Record<string, AuxiliaryDescriptor<any>>,
>(params: {
  core: TCore;
  auxiliary: TAux;
  signal?: AbortSignal;
  ttlMs?: number;
}) {
  const { controller, release } = bindAbortScope(params.signal, params.ttlMs ?? 20_000);

  try {
    const coreTasks = params.core.map((fn) => fn(controller.signal));
    const auxEntries = Object.entries(params.auxiliary) as Array<
      [keyof TAux, AuxiliaryDescriptor<any>]
    >;

    const auxSettledPromise = Promise.allSettled(
      auxEntries.map(([, desc]) => desc.run(controller.signal)),
    );

    let coreData: { [K in keyof TCore]: Awaited<ReturnType<TCore[K]>> };
    try {
      coreData = (await Promise.all(coreTasks)) as any;
    } catch (coreErr) {
      controller.abort('CORE_STAGE_ABORTED');
      // Drain auxiliary rejections so no unhandled rejection leaks
      void auxSettledPromise.catch(() => undefined);
      throw coreErr;
    }

    const settledList = await auxSettledPromise;
    const auxiliaryData = {} as {
      [K in keyof TAux]: TAux[K]['defaultValue'];
    };
    const degradedModules: Array<{
      key: keyof TAux;
      reason: unknown;
    }> = [];

    settledList.forEach((settled, idx) => {
      const [key, desc] = auxEntries[idx];
      const { value, failure } = extractSettledValue(settled, desc.defaultValue);
      auxiliaryData[key] = value;

      if (failure && !isCanceledRequest(failure)) {
        degradedModules.push({ key, reason: failure });
      }
    });

    return {
      core: coreData,
      auxiliary: auxiliaryData,
      degradedModules,
    };
  } finally {
    release();
  }
}

/**
 * Executes Promise.allSettled across jobs bounded by maxWorkers to prevent 429 bursts.
 */
export async function batchSettledPool<T>(
  jobs: Array<(signal: AbortSignal) => Promise<T>>,
  maxWorkers = 4,
  signal?: AbortSignal,
): Promise<PromiseSettledResult<T>[]> {
  if (jobs.length === 0) return [];
  const outcomes: PromiseSettledResult<T>[] = new Array(jobs.length);
  let cursor = 0;

  async function consume() {
    while (cursor < jobs.length) {
      if (signal?.aborted) {
        const abortErr = new DOMException('Aborted', 'AbortError');
        while (cursor < jobs.length) {
          outcomes[cursor++] = { status: 'rejected', reason: abortErr };
        }
        return;
      }
      const index = cursor++;
      try {
        const value = await jobs[index](signal ?? new AbortController().signal);
        outcomes[index] = { status: 'fulfilled', value };
      } catch (reason) {
        outcomes[index] = { status: 'rejected', reason };
      }
    }
  }

  const poolSize = Math.min(Math.max(1, maxWorkers), jobs.length);
  await Promise.all(Array.from({ length: poolSize }, () => consume()));
  return outcomes;
}
