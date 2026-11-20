import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  resolveRealtimeIndicator,
  shouldShowConnectivityBar,
  resolveSyncSuffix,
  REALTIME_INDICATOR_LABELS,
} from '../src/lib/realtime-indicator';
import { resolveSandboxMode } from '../src/lib/demo-showcase';
import { resolveInitialUploadsEnabled } from '../src/hooks/use-uploads-enabled';
import { parseBooleanHint } from '../src/constants/env.constants';
import { HTTP_TIMEOUTS } from '../src/constants/network.constants';

const ioMock = vi.fn((_url: string, _opts?: Record<string, unknown>) => ({
  connected: false,
  connect: vi.fn(),
  disconnect: vi.fn(),
  auth: {},
}));

vi.mock('socket.io-client', () => ({
  io: ioMock,
}));

describe('D-01: Socket.IO transport order & decoupled connectivity indicators', () => {
  afterEach(() => {
    ioMock.mockClear();
  });

  it('connects polling-first before upgrading to WebSocket', async () => {
    process.env.NEXT_PUBLIC_API_URL = 'https://ticketsupport-api.onrender.com';
    const { getRealtimeSocket, disconnectRealtimeSocket } = await import('../src/lib/socket');

    getRealtimeSocket('jwt-token-1');

    expect(ioMock).toHaveBeenCalledTimes(1);
    const [, options] = ioMock.mock.calls[0];
    expect(options?.transports).toEqual(['polling', 'websocket']);
    expect(options?.upgrade).toBe(true);
    expect(options?.rememberUpgrade).toBe(true);

    disconnectRealtimeSocket();
  });

  it('never reports Offline while browser/REST connectivity is online', () => {
    expect(resolveRealtimeIndicator(true, 'disconnected')).toBe('fallback');
    expect(REALTIME_INDICATOR_LABELS.fallback).toBe('Auto-sync');
    expect(resolveRealtimeIndicator(true, 'connecting')).toBe('pending');
    expect(resolveRealtimeIndicator(true, 'connected')).toBe('live');
    expect(resolveRealtimeIndicator(false, 'connected')).toBe('offline');
  });

  it('keeps ConnectivityBar hidden when only realtime stream is disconnected', () => {
    expect(
      shouldShowConnectivityBar({
        isOnline: true,
        isDegradedLatency: false,
        degradedModuleCount: 0,
      }),
    ).toBe(false);

    expect(
      shouldShowConnectivityBar({
        isOnline: false,
        isDegradedLatency: false,
        degradedModuleCount: 0,
      }),
    ).toBe(true);

    expect(
      shouldShowConnectivityBar({
        isOnline: true,
        isDegradedLatency: true,
        degradedModuleCount: 0,
      }),
    ).toBe(true);

    expect(
      shouldShowConnectivityBar({
        isOnline: true,
        isDegradedLatency: false,
        degradedModuleCount: 1,
      }),
    ).toBe(true);
  });

  it('aligns ticket list sync suffix with actual realtime and online state', () => {
    expect(resolveSyncSuffix(false, true)).toBe('Cached view (offline)');
    expect(resolveSyncSuffix(true, true)).toBe('Live sync active');
    expect(resolveSyncSuffix(true, false)).toBe('Auto-sync active');
  });
});

describe('D-12: Demo Mode build-time hints, uploads gating & cold-start timeouts', () => {
  it('parses boolean build-time hints cleanly', () => {
    expect(parseBooleanHint('true')).toBe(true);
    expect(parseBooleanHint(' TRUE ')).toBe(true);
    expect(parseBooleanHint('false')).toBe(false);
    expect(parseBooleanHint('')).toBeUndefined();
    expect(parseBooleanHint(undefined)).toBeUndefined();
  });

  it('seeds sandbox mode from build-time hint while loading and lets API win once resolved', () => {
    expect(
      resolveSandboxMode({
        backendEnabled: undefined,
        isLoading: true,
        isError: false,
        hint: true,
      }),
    ).toEqual({ isSandboxEnabled: true, isLoading: true });

    expect(
      resolveSandboxMode({
        backendEnabled: undefined,
        isLoading: true,
        isError: false,
        hint: undefined,
      }),
    ).toEqual({ isSandboxEnabled: false, isLoading: true });

    expect(
      resolveSandboxMode({
        backendEnabled: false,
        isLoading: false,
        isError: false,
        hint: true,
      }),
    ).toEqual({ isSandboxEnabled: false, isLoading: false });
  });

  it('avoids flashing enabled upload dropzones in demo deployments', () => {
    expect(resolveInitialUploadsEnabled(false, true)).toBe(false);
    expect(resolveInitialUploadsEnabled(undefined, true)).toBe(false);
    expect(resolveInitialUploadsEnabled(true, true)).toBe(true);
    expect(resolveInitialUploadsEnabled(undefined, false)).toBe(true);
    expect(resolveInitialUploadsEnabled(undefined, undefined)).toBe(true);
  });

  it('allocates a 60s cold-start timeout budget above the 15s default', () => {
    expect(HTTP_TIMEOUTS.COLD_START_REQUEST_MS).toBeGreaterThanOrEqual(60_000);
    expect(HTTP_TIMEOUTS.COLD_START_REQUEST_MS).toBeGreaterThan(HTTP_TIMEOUTS.REQUEST_MS);
  });
});
