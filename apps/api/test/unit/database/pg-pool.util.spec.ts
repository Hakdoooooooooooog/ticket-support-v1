import { describe, it, expect } from 'vitest';
import {
  buildPgPoolConfig,
  normalizePgConnectionString,
} from '../../../src/database/pg-pool.util.js';
import { DATABASE_POOL_DEFAULTS } from '../../../src/constants/system.constants.js';

describe('pg-pool.util', () => {
  describe('normalizePgConnectionString', () => {
    it('leaves local PostgreSQL connection strings without sslmode untouched', () => {
      const url = 'postgresql://postgres:postgres@localhost:5432/ticketsupport?schema=public';
      expect(normalizePgConnectionString(url)).toBe(url);
    });

    it('adds uselibpqcompat=true for sslmode=require without sslrootcert', () => {
      const input =
        'postgresql://postgres.ref:pass@aws-0-ap-southeast-2.pooler.supabase.com:5432/postgres?sslmode=require';
      const normalized = new URL(normalizePgConnectionString(input));
      expect(normalized.searchParams.get('sslmode')).toBe('require');
      expect(normalized.searchParams.get('uselibpqcompat')).toBe('true');
    });

    it('adds sslmode=require and uselibpqcompat=true for Supabase hosts missing sslmode', () => {
      const direct = 'postgresql://postgres:secret@db.rtpzkauluzfnniogqufr.supabase.co:5432/postgres';
      const pooler =
        'postgresql://postgres.rtpzkauluzfnniogqufr:secret@aws-0-ap-southeast-2.pooler.supabase.com:5432/postgres';

      for (const input of [direct, pooler]) {
        const normalized = new URL(normalizePgConnectionString(input));
        expect(normalized.searchParams.get('sslmode')).toBe('require');
        expect(normalized.searchParams.get('uselibpqcompat')).toBe('true');
      }
    });

    it('preserves explicit verify-full, sslrootcert, and sslmode=disable settings', () => {
      const verifyFull =
        'postgresql://postgres:secret@db.rtpzkauluzfnniogqufr.supabase.co:5432/postgres?sslmode=verify-full';
      const withCa =
        'postgresql://postgres:secret@db.rtpzkauluzfnniogqufr.supabase.co:5432/postgres?sslmode=require&sslrootcert=/certs/prod-ca.crt';
      const disabled =
        'postgresql://postgres:secret@db.rtpzkauluzfnniogqufr.supabase.co:5432/postgres?sslmode=disable';

      expect(normalizePgConnectionString(verifyFull)).toBe(verifyFull);
      expect(normalizePgConnectionString(withCa)).toBe(withCa);
      expect(normalizePgConnectionString(disabled)).toBe(disabled);
    });
  });

  describe('buildPgPoolConfig', () => {
    it('applies DATABASE_POOL_DEFAULTS alongside normalized connectionString', () => {
      const config = buildPgPoolConfig(
        'postgresql://postgres:secret@db.rtpzkauluzfnniogqufr.supabase.co:5432/postgres',
      );
      expect(config.max).toBe(DATABASE_POOL_DEFAULTS.MAX_CONNECTIONS);
      expect(config.connectionTimeoutMillis).toBe(DATABASE_POOL_DEFAULTS.CONNECTION_TIMEOUT_MS);
      expect(config.idleTimeoutMillis).toBe(DATABASE_POOL_DEFAULTS.IDLE_TIMEOUT_MS);
      const parsed = new URL(String(config.connectionString));
      expect(parsed.searchParams.get('sslmode')).toBe('require');
      expect(parsed.searchParams.get('uselibpqcompat')).toBe('true');
    });
  });
});
