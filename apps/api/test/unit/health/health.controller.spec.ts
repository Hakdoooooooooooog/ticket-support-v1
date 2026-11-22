import { describe, it, expect, vi } from 'vitest';
import { ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import helmet from 'helmet';
import request from 'supertest';
import { HealthController } from '../../../src/health/health.controller.js';

describe('HealthController', () => {
  it('returns liveness payload from getLiveness()', () => {
    const controller = new HealthController();
    const res = controller.getLiveness();

    expect(res.status).toBe('ok');
    expect(res.service).toBe('ticketsupport-api');
    expect(typeof res.uptimeSeconds).toBe('number');
    expect(typeof res.rssMb).toBe('number');
  });

  it('overrides Helmet Cross-Origin-Resource-Policy with cross-origin on GET /health/live and /health/ready (D-27)', async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [HealthController],
    }).compile();

    const app = moduleRef.createNestApplication();
    app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
    await app.init();

    try {
      for (const path of ['/health/live', '/health/ready']) {
        const res = await request(app.getHttpServer()).get(path);
        expect(res.status).toBe(200);
        expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
      }
    } finally {
      await app.close();
    }
  });

  it('returns ready when database and redis checks succeed', async () => {
    const prisma = { $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]) } as any;
    const redisCache = { ping: vi.fn().mockResolvedValue(true) } as any;
    const storageService = { isEnabled: vi.fn().mockReturnValue(true) } as any;

    const controller = new HealthController(prisma, redisCache, storageService);
    const res = await controller.getReadiness();

    expect(res.status).toBe('ready');
    expect(res.checks).toEqual({
      database: 'up',
      redis: 'up',
      storage: 'configured',
    });
  });

  it('returns degraded when database is up but redis ping fails', async () => {
    const prisma = { $queryRaw: vi.fn().mockResolvedValue([1]) } as any;
    const redisCache = { ping: vi.fn().mockResolvedValue(false) } as any;
    const storageService = { isEnabled: vi.fn().mockReturnValue(false) } as any;

    const controller = new HealthController(prisma, redisCache, storageService);
    const res = await controller.getReadiness();

    expect(res.status).toBe('degraded');
    expect(res.checks).toEqual({
      database: 'up',
      redis: 'degraded',
      storage: 'disabled',
    });
  });

  it('throws ServiceUnavailableException (503) when database check fails', async () => {
    const prisma = { $queryRaw: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')) } as any;
    const redisCache = { ping: vi.fn().mockResolvedValue(true) } as any;

    const controller = new HealthController(prisma, redisCache);

    await expect(controller.getReadiness()).rejects.toThrow(ServiceUnavailableException);
  });
});
