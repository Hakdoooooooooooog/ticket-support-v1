import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { CancelledError } from '@tanstack/react-query';
import { StatusCodes, ReasonPhrases } from 'http-status-codes';
import {
  requestResource,
  TransportError,
  orchestrateHydration,
  batchSettledPool,
  extractSettledValue,
  resolveBackoffMs,
  useConnectivityStore,
  isCanceledRequest,
  isTimeoutError,
} from '../http-transport';

describe('http-transport', () => {
  beforeEach(() => {
    useConnectivityStore.getState().resetNotices();
    useConnectivityStore.getState().setOnline(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe('requestResource & TransportError', () => {
    it('throws structured TransportError when response.ok is false (404 / 500)', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(
          JSON.stringify({
            statusCode: StatusCodes.NOT_FOUND,
            code: 'NOT_FOUND',
            message: 'Not Found: Resource does not exist.',
          }),
          { status: StatusCodes.NOT_FOUND, statusText: ReasonPhrases.NOT_FOUND },
        ),
      );

      await expect(requestResource('/api/tickets/missing')).rejects.toMatchObject({
        name: 'TransportError',
        status: StatusCodes.NOT_FOUND,
        code: 'NOT_FOUND',
        retryable: false,
        message: 'Not Found: Resource does not exist.',
      });

      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('parses Retry-After and X-RateLimit-Reset-default on 429 and sets store cooldown', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(
          JSON.stringify({ message: 'Too Many Requests: Rate limit exceeded.' }),
          {
            status: StatusCodes.TOO_MANY_REQUESTS,
            statusText: ReasonPhrases.TOO_MANY_REQUESTS,
            headers: {
              'Retry-After': '12',
            },
          },
        ),
      );

      let caught: TransportError | null = null;
      try {
        await requestResource('/api/tickets');
      } catch (err) {
        caught = err as TransportError;
      }

      expect(caught).toBeInstanceOf(TransportError);
      expect(caught?.status).toBe(StatusCodes.TOO_MANY_REQUESTS);
      expect(caught?.retryable).toBe(true);
      expect(caught?.backoffMs).toBe(12_000);
      expect(useConnectivityStore.getState().lastStatus).toBe(StatusCodes.TOO_MANY_REQUESTS);
      expect(useConnectivityStore.getState().cooldownUntil).toBeGreaterThan(Date.now());
    });

    it('flags isDegradedLatency without aborting slow in-flight requests', async () => {
      vi.useFakeTimers();

      vi.spyOn(globalThis, 'fetch').mockImplementation(
        () =>
          new Promise((resolve) => {
            setTimeout(() => {
              resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
            }, 4_500);
          }),
      );

      const reqPromise = requestResource<{ ok: boolean }>('/api/slow', {
        latencyWarnMs: 3_500,
        ttlMs: 10_000,
      });

      await vi.advanceTimersByTimeAsync(3_600);
      expect(useConnectivityStore.getState().isDegradedLatency).toBe(true);

      await vi.advanceTimersByTimeAsync(1_000);
      const data = await reqPromise;
      expect(data).toEqual({ ok: true });
    });

    it('resolves backoff from X-RateLimit-Reset-default header', () => {
      const headers = new Headers({ 'X-RateLimit-Reset-default': '8' });
      expect(resolveBackoffMs(headers)).toBe(8_000);
    });
  });

  describe('orchestrateHydration (Promise.all + Promise.allSettled)', () => {
    it('aborts sibling core and auxiliary tasks immediately when a core task fails', async () => {
      const abortedFlags = {
        coreSibling: false,
        auxiliaryWidget: false,
      };

      const runPromise = orchestrateHydration({
        core: [
          async () => {
            throw new TransportError({
              message: 'Internal Server Error.',
              status: StatusCodes.INTERNAL_SERVER_ERROR,
              statusText: ReasonPhrases.INTERNAL_SERVER_ERROR,
              uri: '/tickets',
            });
          },
          (signal) =>
            new Promise((_resolve, reject) => {
              signal.addEventListener('abort', () => {
                abortedFlags.coreSibling = true;
                reject(new DOMException('Aborted', 'AbortError'));
              });
            }),
        ],
        auxiliary: {
          agents: {
            id: 'agents',
            defaultValue: [],
            run: (signal) =>
              new Promise((_resolve, reject) => {
                signal.addEventListener('abort', () => {
                  abortedFlags.auxiliaryWidget = true;
                  reject(new DOMException('Aborted', 'AbortError'));
                });
              }),
          },
        },
      });

      await expect(runPromise).rejects.toThrow('Internal Server Error.');
      expect(abortedFlags.coreSibling).toBe(true);
      expect(abortedFlags.auxiliaryWidget).toBe(true);
    });

    it('isolates auxiliary failures and returns typed default values when core succeeds', async () => {
      const result = await orchestrateHydration({
        core: [
          async () => ({ id: 'user-1', role: 'ADMIN' }),
          async () => [{ id: 't-1', title: 'Login issue' }],
        ],
        auxiliary: {
          agents: {
            id: 'agents',
            defaultValue: [] as Array<{ id: string }>,
            run: async () => {
              throw new Error('Bad Gateway: Upstream error.');
            },
          },
          banner: {
            id: 'banner',
            defaultValue: null as string | null,
            run: async () => {
              throw new Error('Service Unavailable.');
            },
          },
          notifications: {
            id: 'notifications',
            defaultValue: { notifications: [], unreadCount: 0 },
            run: async () => ({ notifications: [{ id: 'n-1' }], unreadCount: 1 }),
          },
        },
      });

      expect(result.core[0]).toEqual({ id: 'user-1', role: 'ADMIN' });
      expect(result.core[1]).toHaveLength(1);
      expect(result.auxiliary.agents).toEqual([]);
      expect(result.auxiliary.banner).toBeNull();
      expect(result.auxiliary.notifications).toEqual({
        notifications: [{ id: 'n-1' }],
        unreadCount: 1,
      });
      expect(result.degradedModules.map((m) => m.key)).toEqual(['agents', 'banner']);
    });

    it('unwraps settled results safely when payload is undefined', () => {
      const unwrapped = extractSettledValue(
        { status: 'fulfilled', value: undefined } as PromiseSettledResult<string[] | undefined>,
        ['fallback'],
      );
      expect(unwrapped.value).toEqual(['fallback']);
      expect(unwrapped.failure).toBeInstanceOf(Error);
    });
  });

  describe('batchSettledPool concurrency guard', () => {
    it('caps concurrent workers at maxWorkers and isolates failed jobs', async () => {
      let inFlight = 0;
      let maxObserved = 0;

      const jobs = Array.from({ length: 12 }, (_, idx) => async () => {
        inFlight += 1;
        maxObserved = Math.max(maxObserved, inFlight);
        await new Promise((r) => setTimeout(r, 15));
        inFlight -= 1;
        if (idx === 3 || idx === 9) {
          throw new Error(`Attachment ${idx} failed`);
        }
        return `ok-${idx}`;
      });

      const outcomes = await batchSettledPool(jobs, 4);

      expect(maxObserved).toBeLessThanOrEqual(4);
      expect(outcomes).toHaveLength(12);
      expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(10);
      expect(outcomes.filter((o) => o.status === 'rejected')).toHaveLength(2);
    });

    it('detects AbortError, TanStack CancelledError, and Axios cancellation consistently without swallowing timeouts', () => {
      expect(isCanceledRequest(new DOMException('Aborted', 'AbortError'))).toBe(true);
      expect(isCanceledRequest({ code: 'ERR_CANCELED' })).toBe(true);
      expect(isCanceledRequest(new CancelledError())).toBe(true);
      expect(isCanceledRequest(new Error('Normal error'))).toBe(false);

      const timeoutErr = new DOMException('Operation timed out', 'TimeoutError');
      expect(isTimeoutError(timeoutErr)).toBe(true);
      expect(isCanceledRequest(timeoutErr)).toBe(false);

      const axiosAbortWithTimeoutReason = {
        code: 'ERR_CANCELED',
        name: 'CanceledError',
        config: { signal: { aborted: true, reason: timeoutErr } },
      };
      expect(isTimeoutError(axiosAbortWithTimeoutReason)).toBe(true);
      expect(isCanceledRequest(axiosAbortWithTimeoutReason)).toBe(false);
    });
  });
});
