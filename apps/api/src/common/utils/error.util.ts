/**
 * Unwraps nested AggregateError and Node system errors into a concise single-line
 * message without multi-page stack dumps.
 */
export function formatNetworkError(err: unknown): string {
  if (!err) return 'Unknown error';
  if (typeof err === 'string') return err;

  if (err instanceof AggregateError || (typeof err === 'object' && 'errors' in err && Array.isArray((err as { errors?: unknown[] }).errors))) {
    const agg = err as { message?: string; code?: string; errors?: unknown[] };
    const subMessages = (agg.errors ?? [])
      .map((inner) => formatNetworkError(inner))
      .filter((msg) => msg.length > 0 && msg !== 'Unknown error');
    if (subMessages.length > 0) {
      return subMessages[0]!;
    }
    if (agg.message && agg.message.trim().length > 0) {
      return agg.message.trim();
    }
    if (agg.code) {
      return agg.code;
    }
  }

  if (err instanceof Error) {
    const sysErr = err as Error & { code?: string; address?: string; port?: number };
    const message = sysErr.message?.trim();
    if (message) {
      return message;
    }
    const parts = [sysErr.code, sysErr.address, sysErr.port !== undefined ? String(sysErr.port) : undefined].filter(Boolean);
    if (parts.length > 0) {
      return parts.join(' ');
    }
    return sysErr.name || 'Error';
  }

  return String(err);
}

/**
 * Classifies transient TCP/socket/database-startup outages such as ECONNREFUSED
 * or Prisma pool initialization failures when Docker dependencies are still starting.
 */
export function isTransientConnectionError(err: unknown): boolean {
  const transientCodes = new Set([
    'ECONNREFUSED',
    'ECONNRESET',
    'ETIMEDOUT',
    'ENOTFOUND',
    'EHOSTUNREACH',
    'EAI_AGAIN',
    'P1001',
    'P1002',
    'P1008',
    'P1017',
    '57P03',
  ]);

  const inspect = (value: unknown, depth = 0): boolean => {
    if (!value || depth > 3) return false;
    if (typeof value === 'object') {
      const obj = value as { code?: unknown; errno?: unknown; message?: unknown; errors?: unknown[]; cause?: unknown };
      if (typeof obj.code === 'string' && transientCodes.has(obj.code)) {
        return true;
      }
      if (typeof obj.message === 'string' && /ECONNREFUSED|ETIMEDOUT|Can't reach database server|Connection terminated/i.test(obj.message)) {
        return true;
      }
      if (Array.isArray(obj.errors) && obj.errors.some((item) => inspect(item, depth + 1))) {
        return true;
      }
      if (obj.cause && inspect(obj.cause, depth + 1)) {
        return true;
      }
    }
    return false;
  };

  return inspect(err);
}

/**
 * Returns a rate-limited log helper that suppresses identical noisy warnings
 * within `cooldownMs` (default 30 seconds).
 */
export function createThrottledErrorNotifier(
  onLog: (message: string) => void,
  cooldownMs = 30_000,
): (key: string, message: string) => void {
  const lastLoggedAt = new Map<string, number>();

  return (key: string, message: string) => {
    const now = Date.now();
    const prev = lastLoggedAt.get(key) ?? 0;
    if (now - prev >= cooldownMs) {
      lastLoggedAt.set(key, now);
      onLog(message);
    }
  };
}
