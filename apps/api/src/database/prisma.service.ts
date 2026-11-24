import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';
import { DATABASE_POOL_DEFAULTS } from '../constants/system.constants.js';
import {
  formatNetworkError,
  isTransientConnectionError,
  reportDependencyOutage,
} from '../common/utils/error.util.js';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  private readonly pool: pg.Pool;

  constructor() {
    const connectionString = process.env.DATABASE_URL?.trim();
    if (!connectionString) {
      throw new Error(
        'DATABASE_URL environment variable is required and not configured',
      );
    }

    const pool = new pg.Pool({
      connectionString,
      max: DATABASE_POOL_DEFAULTS.MAX_CONNECTIONS,
      connectionTimeoutMillis: DATABASE_POOL_DEFAULTS.CONNECTION_TIMEOUT_MS,
      idleTimeoutMillis: DATABASE_POOL_DEFAULTS.IDLE_TIMEOUT_MS,
    });

    // Serialize concurrent queries on checked-out transaction clients for pg@9.0 compatibility
    const origConnect = pool.connect.bind(pool);
    pool.connect = (async (...args: unknown[]) => {
      const client = await (origConnect as (...a: unknown[]) => Promise<pg.PoolClient>)(...args);
      const taggedClient = client as pg.PoolClient & { _serializedQuery?: boolean };
      if (taggedClient && !taggedClient._serializedQuery) {
        const origQuery = taggedClient.query.bind(taggedClient);
        let queue: Promise<unknown> = Promise.resolve();
        taggedClient.query = ((...queryArgs: unknown[]) => {
          const next = queue.then(
            () => (origQuery as (...a: unknown[]) => unknown)(...queryArgs),
            () => (origQuery as (...a: unknown[]) => unknown)(...queryArgs),
          );
          queue = next;
          return next;
        }) as typeof taggedClient.query;
        taggedClient._serializedQuery = true;
      }
      return client;
    }) as typeof pool.connect;

    const adapter = new PrismaPg(pool, { disposeExternalPool: true });
    super({ adapter });
    this.pool = pool;

    this.pool.on('error', (err) => {
      this.logger.warn(`PostgreSQL pool client error: ${formatNetworkError(err)}`);
    });
  }

  async onModuleInit() {
    try {
      await this.$connect();
    } catch (err) {
      if (isTransientConnectionError(err)) {
        reportDependencyOutage(
          'database',
          this.logger,
          'Database unreachable during startup; queries and background tasks will retry automatically once connected.',
        );
        return;
      }
      throw err;
    }
  }

  async onModuleDestroy() {
    await this.$disconnect().catch(() => undefined);
  }

  /**
   * Executes a bounded readiness query to verify PostgreSQL connectivity.
   */
  async checkReadiness(timeoutMs = DATABASE_POOL_DEFAULTS.HEALTH_PING_TIMEOUT_MS): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Database readiness timeout')), timeoutMs);
      });
      await Promise.race([this.$queryRaw`SELECT 1`, timeoutPromise]);
      return true;
    } catch {
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * Acquires a PostgreSQL session advisory lock on a single dedicated pool client
   * so lock acquisition and release always execute on the exact same backend session.
   */
  async withAdvisoryLock<T>(
    lockId: number,
    work: () => Promise<T>,
  ): Promise<{ acquired: boolean; result?: T }> {
    const client = await this.pool.connect();
    let acquired = false;
    try {
      const lockRes = await client.query<{ locked: boolean }>(
        'SELECT pg_try_advisory_lock($1) AS locked',
        [lockId],
      );
      acquired = Boolean(lockRes.rows?.[0]?.locked);
      if (!acquired) {
        return { acquired: false };
      }
      const result = await work();
      return { acquired: true, result };
    } finally {
      if (acquired) {
        await client.query('SELECT pg_advisory_unlock($1)', [lockId]).catch(() => undefined);
      }
      client.release();
    }
  }
}
