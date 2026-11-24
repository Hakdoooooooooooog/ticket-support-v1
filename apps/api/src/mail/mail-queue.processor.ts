import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, Optional } from '@nestjs/common';
import { Job, UnrecoverableError } from 'bullmq';
import { PrismaService } from '../database/prisma.service.js';
import { MailService } from './mail.service.js';
import { MailQueueService } from './mail-queue.service.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import { AuditService } from '../audit/audit.service.js';
import { getSystemActorEmail } from '../common/utils/actor.util.js';
import {
  createThrottledErrorNotifier,
  formatNetworkError,
  isTransientConnectionError,
  reportDependencyOutage,
} from '../common/utils/error.util.js';
import { MAIL_QUEUE_CONFIG, QUEUE_NAMES } from '../constants/queues.constants.js';

@Processor(QUEUE_NAMES.EMAIL_DELIVERY, {
  limiter: {
    max: MAIL_QUEUE_CONFIG.WORKER_LIMITER_MAX,
    duration: MAIL_QUEUE_CONFIG.WORKER_LIMITER_DURATION_MS,
  },
})
export class MailQueueProcessor extends WorkerHost {
  private readonly logger = new Logger(MailQueueProcessor.name);
  private readonly logWorkerErrorThrottled = createThrottledErrorNotifier(
    (msg) => this.logger.warn(msg),
    30_000,
  );

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailService: MailService,
    private readonly mailQueueService: MailQueueService,
    @Optional() private readonly realtimeService?: RealtimeService,
    @Optional() private readonly auditService?: AuditService,
  ) {
    super();
  }

  @OnWorkerEvent('error')
  onWorkerError(err: Error) {
    if (isTransientConnectionError(err)) {
      reportDependencyOutage(
        'redis',
        this.logger,
        'Redis unavailable; background queues, cache, and rate-limiter are running in fallback mode until recovery.',
      );
      return;
    }
    this.logWorkerErrorThrottled(
      'mail-worker-error',
      `Email queue worker error: ${formatNetworkError(err)}`,
    );
  }

  async process(job: Job<{ logId: string }>): Promise<any> {
    const { logId } = job.data;
    const log = await this.prisma.emailDeliveryLog.findUnique({
      where: { id: logId },
    });

    if (!log) {
      this.logger.warn(`Job ${job.id} referenced non-existent log ${logId}`);
      return;
    }

    const isOnlineSuppressed =
      typeof this.mailQueueService.shouldSuppressForOnlineUser === 'function'
        ? await this.mailQueueService.shouldSuppressForOnlineUser(
            log.userId,
            log.templateKey,
            log.ticketId,
          )
        : false;

    if (isOnlineSuppressed) {
      const suppressedUpdated = await this.safeUpdateLog(logId, {
        status: 'SUPPRESSED',
        jobId: null,
        lastError: 'Recipient active online',
        nextRetryAt: null,
      });
      if (suppressedUpdated) {
        this.emitRealtimeUpdate({
          logId: log.id,
          ticketId: log.ticketId,
          status: 'SUPPRESSED',
          recipientEmail: log.recipientEmail,
          error: 'Recipient active online',
        });
      }
      return { suppressed: true, reason: 'Recipient active online' };
    }

    const currentAttempt = job.attemptsMade + 1;
    const processingUpdated = await this.safeUpdateLog(logId, {
      status: 'PROCESSING',
      attemptsMade: currentAttempt,
    });

    if (!processingUpdated) {
      return;
    }

    this.emitRealtimeUpdate({
      logId: log.id,
      ticketId: log.ticketId,
      status: 'PROCESSING',
      attempt: currentAttempt,
      recipientEmail: log.recipientEmail,
    });

    try {
      const threading =
        typeof this.mailQueueService.getTicketThreadingContext === 'function'
          ? await this.mailQueueService.getTicketThreadingContext(log.ticketId)
          : { hasInitialMessageId: false, headers: undefined };

      const result = await this.mailService.sendMail({
        to: log.recipientEmail,
        subject: log.subject,
        text: log.text || '',
        html: log.html || undefined,
        headers: threading.headers,
        strictThrow: true,
      });

      if (typeof this.mailQueueService.persistInitialEmailMessageId === 'function') {
        await this.mailQueueService.persistInitialEmailMessageId(
          log.ticketId,
          result.messageId,
          threading.hasInitialMessageId,
        );
      }

      await this.safeUpdateLog(logId, {
        status: 'SENT',
        transport: result.transport,
        messageId: result.messageId || null,
        sentAt: new Date(),
        lastError: null,
        nextRetryAt: null,
      });

      this.emitRealtimeUpdate({
        logId: log.id,
        ticketId: log.ticketId,
        status: 'SENT',
        recipientEmail: log.recipientEmail,
      });

      return result;
    } catch (err: any) {
      const { isRetryable, reason } = this.mailQueueService.classifyEmailError(err);
      const maxAttempts = job.opts.attempts || 5;

      this.logger.error(
        `Email delivery attempt ${currentAttempt}/${maxAttempts} failed for ${log.recipientEmail}: ${reason}`,
      );

      // Non-retryable error (hard bounce, bad address, etc.)
      if (!isRetryable) {
        await this.safeUpdateLog(logId, {
          status: 'FAILED',
          isRetryable: false,
          lastError: reason,
          nextRetryAt: null,
        });

        if (this.auditService) {
          await this.auditService.recordEntry({
            actorEmail: getSystemActorEmail(),
            actorRole: 'ADMIN',
            action: 'EMAIL_HARD_BOUNCE',
            entityType: 'EmailDeliveryLog',
            entityId: log.id,
            summary: `Hard bounce delivery failure for ${log.recipientEmail}: ${reason}`,
            changes: {
              templateKey: log.templateKey,
              subject: log.subject,
              error: reason,
            },
          }).catch(() => {});
        }

        this.emitRealtimeUpdate({
          logId: log.id,
          ticketId: log.ticketId,
          status: 'FAILED',
          isRetryable: false,
          recipientEmail: log.recipientEmail,
          error: reason,
        });

        // Abort retries in BullMQ immediately
        throw new UnrecoverableError(reason);
      }

      // Retryable error but attempts remaining
      if (currentAttempt < maxAttempts) {
        const backoffDelayMs = 3000 * Math.pow(2, currentAttempt - 1);
        const nextRetryAt = new Date(Date.now() + backoffDelayMs);

        await this.safeUpdateLog(logId, {
          status: 'RETRYING',
          isRetryable: true,
          lastError: reason,
          nextRetryAt,
        });

        this.emitRealtimeUpdate({
          logId: log.id,
          ticketId: log.ticketId,
          status: 'RETRYING',
          isRetryable: true,
          attempt: currentAttempt,
          maxAttempts,
          nextRetryAt: nextRetryAt.toISOString(),
          recipientEmail: log.recipientEmail,
          error: reason,
        });

        throw err;
      }

      // Exhausted all attempts
      await this.safeUpdateLog(logId, {
        status: 'FAILED',
        isRetryable: true,
        lastError: `Exhausted ${maxAttempts} retry attempts: ${reason}`,
        nextRetryAt: null,
      });

      if (this.auditService) {
        await this.auditService.recordEntry({
          actorEmail: getSystemActorEmail(),
          actorRole: 'ADMIN',
          action: 'EMAIL_DELIVERY_EXHAUSTED',
          entityType: 'EmailDeliveryLog',
          entityId: log.id,
          summary: `Outbound email delivery failed after ${maxAttempts} attempts to ${log.recipientEmail}`,
          changes: {
            templateKey: log.templateKey,
            subject: log.subject,
            attempts: maxAttempts,
            lastError: reason,
          },
        }).catch(() => {});
      }

      this.emitRealtimeUpdate({
        logId: log.id,
        ticketId: log.ticketId,
        status: 'FAILED',
        isRetryable: true,
        recipientEmail: log.recipientEmail,
        error: reason,
      });

      throw err;
    }
  }

  private async safeUpdateLog(
    logId: string,
    data: Parameters<PrismaService['emailDeliveryLog']['update']>[0]['data'],
  ): Promise<boolean> {
    try {
      await this.prisma.emailDeliveryLog.update({
        where: { id: logId },
        data,
      });
      return true;
    } catch (err: any) {
      if (err?.code === 'P2025' || err?.message?.includes('Record to update not found')) {
        this.logger.warn(`Email delivery log ${logId} was removed before status update could be recorded.`);
        return false;
      }
      this.logger.error(`Failed to update email delivery log ${logId}: ${err?.message}`);
      return false;
    }
  }

  private emitRealtimeUpdate(payload: Record<string, unknown>) {
    if (this.realtimeService) {
      const recipientRoles: Array<'ADMIN' | 'AGENT'> = payload.ticketId
        ? ['ADMIN', 'AGENT']
        : ['ADMIN'];

      this.realtimeService.emit({
        type: 'EMAIL_DELIVERY_UPDATED',
        recipientRoles,
        payload,
      });
    }
  }
}
