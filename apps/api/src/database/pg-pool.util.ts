import type pg from 'pg';
import { DATABASE_POOL_DEFAULTS } from '../constants/system.constants.js';

/**
 * Normalizes PostgreSQL connection strings for pg@8 + Supabase compatibility.
 * Adds `uselibpqcompat=true` for `sslmode=require`/`prefer` (when no custom
 * `sslrootcert` is provided) and defaults Supabase hosts to TLS so `pg` does not
 * fail on Supabase's internal CA or emit deprecation warnings.
 */
export function normalizePgConnectionString(connectionString: string): string {
  const trimmed = connectionString.trim();
  if (!trimmed) {
    throw new Error('DATABASE_URL environment variable is required and not configured');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return trimmed;
  }

  const hostname = parsed.hostname.toLowerCase();
  const isSupabaseHost =
    hostname.endsWith('.supabase.co') || hostname.endsWith('.supabase.com');
  const sslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
  const hasExplicitSsl = parsed.searchParams.has('ssl');
  const hasRootCert = parsed.searchParams.has('sslrootcert');
  const hasLibpqCompat = parsed.searchParams.has('uselibpqcompat');

  if (
    hasExplicitSsl ||
    hasRootCert ||
    sslMode === 'disable' ||
    sslMode === 'verify-full' ||
    sslMode === 'verify-ca' ||
    sslMode === 'no-verify'
  ) {
    return trimmed;
  }

  if ((sslMode === 'require' || sslMode === 'prefer') && !hasLibpqCompat) {
    parsed.searchParams.set('uselibpqcompat', 'true');
    return parsed.toString();
  }

  if (!sslMode && isSupabaseHost) {
    parsed.searchParams.set('sslmode', 'require');
    parsed.searchParams.set('uselibpqcompat', 'true');
    return parsed.toString();
  }

  return trimmed;
}

/**
 * Builds the `pg.PoolConfig` used by PrismaService.
 */
export function buildPgPoolConfig(connectionString: string): pg.PoolConfig {
  return {
    connectionString: normalizePgConnectionString(connectionString),
    max: DATABASE_POOL_DEFAULTS.MAX_CONNECTIONS,
    connectionTimeoutMillis: DATABASE_POOL_DEFAULTS.CONNECTION_TIMEOUT_MS,
    idleTimeoutMillis: DATABASE_POOL_DEFAULTS.IDLE_TIMEOUT_MS,
  };
}
