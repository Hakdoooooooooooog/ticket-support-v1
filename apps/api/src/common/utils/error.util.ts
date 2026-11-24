const TRANSIENT_ERROR_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EHOSTUNREACH',
  'EAI_AGAIN',
  'EPIPE',
  'P1001',
  'P1002',
  'P1008',
  'P1017',
  '57P03',
]);

const TRANSIENT_MESSAGE_PATTERN =
  /ECONNREFUSED|ETIMEDOUT|ECONNRESET|EPIPE|Can't reach database server|Connection terminated|the database system is starting up|Connection refused|Connection is closed|socket hang up/i;

const PRISMA_INVOCATION_PATTERN = /^Invalid\s+`[^`]+`\s+invocation/i;

function isPrismaCodeFrameLine(line: string): boolean {
  return (
    PRISMA_INVOCATION_PATTERN.test(line) ||
    /:\d+:\d+$/.test(line) ||
    /^(?:→\s*)?\d+\b/.test(line) ||
    /^[A-Za-z]:\\/.test(line)
  );
}

/**
 * Unwraps nested AggregateError, Prisma multiline frames, and Node system errors
 * into a concise single-line message without multi-page stack dumps or local paths.
 */
export function formatNetworkError(err: unknown): string {
  if (!err) return 'Unknown error';
  if (typeof err === 'string') return err.replace(/\s+/g, ' ').trim();

  if (
    err instanceof AggregateError ||
    (typeof err === 'object' &&
      'errors' in err &&
      Array.isArray((err as { errors?: unknown[] }).errors))
  ) {
    const agg = err as { message?: string; code?: string; errors?: unknown[] };
    const subMessages = (agg.errors ?? [])
      .map((inner) => formatNetworkError(inner))
      .filter((msg) => msg.length > 0 && msg !== 'Unknown error');
    if (subMessages.length > 0) {
      return subMessages[0]!;
    }
    if (agg.message && agg.message.trim().length > 0) {
      return agg.message.replace(/\s+/g, ' ').trim();
    }
    if (agg.code) {
      return agg.code;
    }
  }

  if (err instanceof Error) {
    const sysErr = err as Error & {
      code?: string;
      address?: string;
      port?: number;
      cause?: unknown;
    };
    const rawMessage = sysErr.message?.trim() ?? '';

    if (rawMessage.includes('\n')) {
      if (sysErr.cause) {
        const causeMsg = formatNetworkError(sysErr.cause);
        if (
          causeMsg &&
          causeMsg !== 'Unknown error' &&
          causeMsg !== 'Error' &&
          !PRISMA_INVOCATION_PATTERN.test(causeMsg)
        ) {
          return causeMsg.replace(/\s+/g, ' ').trim();
        }
      }

      const meaningfulLines = rawMessage
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !isPrismaCodeFrameLine(line));

      if (meaningfulLines.length > 0) {
        return meaningfulLines[meaningfulLines.length - 1]!
          .replace(/\s+/g, ' ')
          .trim();
      }

      return isTransientConnectionError(err)
        ? 'Database connection unavailable'
        : sysErr.name || 'Database query error';
    }

    if (rawMessage) {
      return rawMessage.replace(/\s+/g, ' ').trim();
    }

    const parts = [
      sysErr.code,
      sysErr.address,
      sysErr.port !== undefined ? String(sysErr.port) : undefined,
    ].filter(Boolean);
    if (parts.length > 0) {
      return parts.join(' ');
    }
    return sysErr.name || 'Error';
  }

  return String(err).replace(/\s+/g, ' ').trim();
}

/**
 * Classifies transient TCP/socket/database-startup outages such as ECONNREFUSED
 * or Prisma pool initialization failures when backing dependencies are unavailable.
 */
export function isTransientConnectionError(err: unknown): boolean {
  const inspect = (value: unknown, depth = 0): boolean => {
    if (!value || depth > 3) return false;
    if (typeof value === 'object') {
      const obj = value as {
        name?: unknown;
        code?: unknown;
        errno?: unknown;
        message?: unknown;
        errors?: unknown[];
        cause?: unknown;
      };
      if (typeof obj.code === 'string' && TRANSIENT_ERROR_CODES.has(obj.code)) {
        return true;
      }
      if (obj.name === 'PrismaClientInitializationError') {
        return true;
      }
      if (typeof obj.message === 'string') {
        if (TRANSIENT_MESSAGE_PATTERN.test(obj.message)) {
          return true;
        }
        const hasQueryConstraintCode =
          typeof obj.code === 'string' && /^P2\d{3}$/.test(obj.code);
        if (PRISMA_INVOCATION_PATTERN.test(obj.message.trim()) && !hasQueryConstraintCode) {
          return true;
        }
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

export type DependencyServiceKey = 'database' | 'redis' | 'storage';

const activeDependencyOutages = new Set<DependencyServiceKey>();

/**
 * Logs a clean single-line warning once per outage lifecycle across the process.
 */
export function reportDependencyOutage(
  service: DependencyServiceKey,
  logger: { warn: (message: string) => void },
  message: string,
): boolean {
  if (activeDependencyOutages.has(service)) {
    return false;
  }
  activeDependencyOutages.add(service);
  logger.warn(message);
  return true;
}

/**
 * Clears an active outage flag and logs recovery once when the dependency returns.
 */
export function reportDependencyRecovery(
  service: DependencyServiceKey,
  logger?: { log: (message: string) => void },
  message?: string,
): boolean {
  if (!activeDependencyOutages.delete(service)) {
    return false;
  }
  if (logger && message) {
    logger.log(message);
  }
  return true;
}

/**
 * Resets process-wide outage state (used in isolated unit tests).
 */
export function resetDependencyOutageState(): void {
  activeDependencyOutages.clear();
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
