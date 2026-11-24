import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { STARTUP_TASK_RETRY_DELAYS_MS } from '../../constants/system.constants.js';
import {
  formatNetworkError,
  isTransientConnectionError,
  reportDependencyOutage,
  reportDependencyRecovery,
} from '../utils/error.util.js';

export interface StartupTaskDefinition {
  name: string;
  run: () => Promise<void>;
}

/**
 * Coordinates idempotent startup tasks (seeders, legacy backfills, singletons)
 * so transient PostgreSQL outages during boot never crash the process and tasks
 * self-heal automatically with exponential backoff once the database is ready.
 */
@Injectable()
export class StartupTaskRegistry implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(StartupTaskRegistry.name);
  private readonly tasks = new Map<string, StartupTaskDefinition>();
  private readonly completed = new Set<string>();
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryAttempt = 0;
  private isRunning = false;
  private isDestroyed = false;

  register(name: string, run: () => Promise<void>): void {
    this.tasks.set(name, { name, run });
  }

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test' || this.tasks.size === 0) {
      return;
    }
    void this.runPendingTasks();
  }

  onModuleDestroy(): void {
    this.isDestroyed = true;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  async runPendingTasks(): Promise<boolean> {
    if (this.isRunning || this.isDestroyed) {
      return this.completed.size === this.tasks.size;
    }
    this.isRunning = true;

    try {
      for (const [name, task] of this.tasks.entries()) {
        if (this.isDestroyed) break;
        if (this.completed.has(name)) continue;

        try {
          await task.run();
          this.completed.add(name);
        } catch (err) {
          const reason = formatNetworkError(err);
          if (isTransientConnectionError(err)) {
            const remainingCount = this.tasks.size - this.completed.size;
            reportDependencyOutage(
              'database',
              this.logger,
              `Database unreachable during startup; ${remainingCount} initialization task(s) deferred until connected.`,
            );
            break;
          } else {
            this.logger.warn(`Startup task "${name}" failed: ${reason}`);
          }
        }
      }

      const allComplete = this.completed.size === this.tasks.size;
      if (!allComplete && !this.isDestroyed) {
        this.scheduleRetry();
      } else if (allComplete) {
        const loggedRecovery = reportDependencyRecovery(
          'database',
          this.logger,
          'Database reachable; all deferred startup initialization tasks completed.',
        );
        if (!loggedRecovery && this.retryAttempt > 0) {
          this.logger.log('All deferred startup initialization tasks completed successfully.');
        }
      }
      return allComplete;
    } finally {
      this.isRunning = false;
    }
  }

  private scheduleRetry(): void {
    if (this.retryTimer || this.isDestroyed) {
      return;
    }
    const index = Math.min(this.retryAttempt, STARTUP_TASK_RETRY_DELAYS_MS.length - 1);
    const delayMs = STARTUP_TASK_RETRY_DELAYS_MS[index] ?? 30_000;
    this.retryAttempt += 1;

    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.runPendingTasks();
    }, delayMs);
  }
}
