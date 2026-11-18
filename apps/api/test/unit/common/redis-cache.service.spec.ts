import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RedisCacheService } from '../../../src/common/cache/redis-cache.service.js';
import { RealtimeService } from '../../../src/realtime/realtime.service.js';

describe('RedisCacheService', () => {
  let cache: RedisCacheService;
  let mockRedis: {
    get: ReturnType<typeof vi.fn>;
    set: ReturnType<typeof vi.fn>;
    del: ReturnType<typeof vi.fn>;
    quit: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    cache = new RedisCacheService();
    mockRedis = {
      get: vi.fn(),
      set: vi.fn().mockResolvedValue('OK'),
      del: vi.fn().mockResolvedValue(1),
      quit: vi.fn().mockResolvedValue('OK'),
    };
    cache.attachClient(mockRedis as any, true);
  });

  it('returns cached JSON payload on cache hit without calling resolver', async () => {
    mockRedis.get.mockResolvedValue(JSON.stringify({ total: 42 }));
    const resolver = vi.fn().mockResolvedValue({ total: 99 });

    const result = await cache.remember('reports:summary', 30, resolver);

    expect(result).toEqual({ total: 42 });
    expect(resolver).not.toHaveBeenCalled();
  });

  it('degrades fail-open to resolver when Redis get throws ECONNREFUSED', async () => {
    mockRedis.get.mockRejectedValue(new Error('ECONNREFUSED 127.0.0.1:6379'));
    mockRedis.set.mockRejectedValue(new Error('ECONNREFUSED 127.0.0.1:6379'));
    const resolver = vi.fn().mockResolvedValue({ total: 15 });

    const result = await cache.remember('reports:summary', 30, resolver);

    expect(result).toEqual({ total: 15 });
    expect(resolver).toHaveBeenCalledTimes(1);
  });

  it('recomputes when cached JSON is corrupted', async () => {
    mockRedis.get.mockResolvedValue('{invalid-json');
    const resolver = vi.fn().mockResolvedValue({ ok: true });

    const result = await cache.remember('incident-banners:active', 30, resolver);

    expect(result).toEqual({ ok: true });
    expect(resolver).toHaveBeenCalledTimes(1);
  });

  it('evicts keys safely without throwing if Redis fails', async () => {
    mockRedis.del.mockRejectedValue(new Error('Connection closed'));

    await expect(cache.evict(['reports:summary', 'incident-banners:active'])).resolves.toBeUndefined();
    expect(mockRedis.del).toHaveBeenCalledWith('reports:summary', 'incident-banners:active');
  });

  it('evicts relevant cache keys when RealtimeService emits domain events', async () => {
    const gateway = { broadcastDomainEvent: vi.fn() } as any;
    const realtime = new RealtimeService(gateway, cache);

    realtime.emit({
      type: 'TICKET_UPDATED',
      recipientRoles: ['ADMIN'],
      payload: { id: 'ticket-1' },
    });

    await Promise.resolve();

    expect(mockRedis.del).toHaveBeenCalledWith('reports:summary');
    expect(gateway.broadcastDomainEvent).toHaveBeenCalledTimes(1);
  });
});
