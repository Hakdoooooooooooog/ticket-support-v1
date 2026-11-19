import { describe, it, expect, vi } from 'vitest';

vi.mock('next/server', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next/server')>();
  return {
    ...actual,
    connection: vi.fn().mockResolvedValue(undefined),
  };
});

import { GET } from '../src/app/api/health/route';

describe('Web /api/health Route Handler', () => {
  it('returns 200 OK with liveness payload and no-store cache headers', async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');

    const body = await res.json();
    expect(body.status).toBe('ok');
    expect(body.service).toBe('ticketsupport-web');
    expect(typeof body.uptimeSeconds).toBe('number');
    expect(typeof body.rssMb).toBe('number');
    expect(typeof body.timestamp).toBe('string');
  });
});
