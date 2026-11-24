import { Injectable, Logger, NotFoundException, OnModuleInit, Optional } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../database/prisma.service.js';
import { MailService } from './mail.service.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import { AuditService } from '../audit/audit.service.js';
import {
  EmailTemplateKey,
} from './templates/email-template.types.js';
import { EnterpriseEmailBuilder } from './templates/enterprise-email-builder.js';
import { getSystemActorEmail } from '../common/utils/actor.util.js';
import {
  createThrottledErrorNotifier,
  formatNetworkError,
  isTransientConnectionError,
  reportDependencyOutage,
} from '../common/utils/error.util.js';
import {
  DEBOUNCED_TICKET_TEMPLATES,
  MAIL_QUEUE_CONFIG,
  MAIL_QUEUE_JOB_NAME,
  MAIL_QUEUE_PRODUCER_TIMEOUT_MS,
  QUEUE_NAMES,
} from '../constants/queues.constants.js';

export { DEBOUNCED_TICKET_TEMPLATES };

export interface EnqueueEmailParams {
  recipientEmail: string;
  templateKey: EmailTemplateKey;
  variables: Record<string, unknown>;
  userId?: string | null;
  ticketId?: string | null;
  notificationId?: string | null;
}

export interface EmailLogsFilterDto {
  status?: string;
  limit?: number;
  offset?: number;
  search?: string;
}

@Injectable()
export class MailQueueService implements OnModuleInit {
  private readonly logger = new Logger(MailQueueService.name);
  private readonly logQueueErrorThrottled = createThrottledErrorNotifier(
    (msg) => this.logger.warn(msg),
    30_000,
  );

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailService: MailService,
    @Optional() @InjectQueue(QUEUE_NAMES.EMAIL_DELIVERY) private readonly emailQueue?: Queue,
    @Optional() private readonly realtimeService?: RealtimeService,
    @Optional() private readonly auditService?: AuditService,
  ) {}

  onModuleInit(): void {
    if (this.emailQueue && typeof this.emailQueue.on === 'function') {
      this.emailQueue.on('error', (err) => {
        if (isTransientConnectionError(err)) {
          reportDependencyOutage(
            'redis',
            this.logger,
            'Redis unavailable; background queues, cache, and rate-limiter are running in fallback mode until recovery.',
          );
          return;
        }
        this.logQueueErrorThrottled(
          'email-queue-error',
          `Email delivery queue error (${formatNetworkError(err)}); direct fallback active.`,
        );
      });
    }
  }

  private async isQueueBrokerReady(): Promise<boolean> {
    if (!this.emailQueue) return false;
    if (typeof this.emailQueue.waitUntilReady !== 'function') {
      return true;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const readyPromise = this.emailQueue.waitUntilReady().then(() => true);
      const timeoutPromise = new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), 300);
      });
      return await Promise.race([readyPromise, timeoutPromise]);
    } catch {
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async addJobWithTimeout(
    jobName: string,
    data: { logId: string },
    opts: Record<string, unknown>,
  ): Promise<{ id?: string | number } | null> {
    if (!this.emailQueue || !(await this.isQueueBrokerReady())) {
      return null;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('BullMQ email enqueue timeout')),
          MAIL_QUEUE_PRODUCER_TIMEOUT_MS,
        );
      });
      return await Promise.race([
        this.emailQueue.add(jobName, data, opts),
        timeoutPromise,
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * Classifies email errors into transient (soft bounce / retryable) vs permanent (hard bounce / non-retryable)
   */
  classifyEmailError(err: any): { isRetryable: boolean; reason: string } {
    const rawMsg = err?.message || err?.response || String(err || 'Unknown error');
    const msg = rawMsg.toLowerCase();
    const code = err?.responseCode || err?.code;

    // Soft bounces: Mailbox full, quota exceeded, temporary rate limit, or greylisting (should be retried)
    const isMailboxQuotaOrRateLimit =
      msg.includes('mailbox full') ||
      msg.includes('over quota') ||
      msg.includes('quota exceeded') ||
      msg.includes('insufficient system storage') ||
      msg.includes('4.2.2') ||
      msg.includes('5.2.2') ||
      msg.includes('rate limit') ||
      msg.includes('too many connections') ||
      msg.includes('temporarily deferred') ||
      msg.includes('try again later') ||
      code === 421 ||
      code === 450 ||
      code === 451 ||
      code === 452;

    if (isMailboxQuotaOrRateLimit) {
      return { isRetryable: true, reason: rawMsg };
    }

    // Hard bounces and permanent non-retryable recipient/syntax/host errors
    if (
      code === 550 ||
      code === 551 ||
      code === 552 ||
      code === 553 ||
      code === 554 ||
      msg.includes('5.1.1') ||
      msg.includes('5.1.2') ||
      msg.includes('5.1.3') ||
      msg.includes('5.1.6') ||
      msg.includes('5.1.10') ||
      msg.includes('5.2.1') ||
      msg.includes('user not found') ||
      msg.includes('user unknown') ||
      msg.includes('no such user') ||
      msg.includes('unknown user') ||
      msg.includes('invalid recipient') ||
      msg.includes('recipient rejected') ||
      msg.includes('recipient address rejected') ||
      msg.includes('address rejected') ||
      msg.includes('does not exist') ||
      msg.includes('mailbox unavailable') ||
      msg.includes('mailbox not found') ||
      msg.includes('domain not found') ||
      msg.includes('unrouteable address') ||
      msg.includes('account disabled') ||
      msg.includes('invalid template') ||
      msg.includes('missing template') ||
      msg.includes('handlebars') ||
      (msg.includes('sender address') && msg.includes('invalid')) ||
      msg.includes('blocked in production to protect internal network')
    ) {
      return { isRetryable: false, reason: rawMsg };
    }

    // Transient network, timeout, rate-limit, or temporary SMTP 4xx/5xx errors
    return { isRetryable: true, reason: rawMsg };
  }

  /**
   * Enqueues an email into PostgreSQL outbox and dispatches to BullMQ queue
   */
  async enqueueEmail(params: EnqueueEmailParams) {
    try {
      const config = await this.mailService.getSmtpConfig();
      const templateConfig = config.emailTemplates?.[params.templateKey];

      const shouldDebounce = Boolean(
        this.emailQueue &&
          params.ticketId &&
          DEBOUNCED_TICKET_TEMPLATES.has(params.templateKey),
      );

      let effectiveVariables: Record<string, unknown> = {
        ...params.variables,
        ...(params.variables?.messageSnippet
          ? { rawSnippet: params.variables.messageSnippet }
          : {}),
      };

      if (
        shouldDebounce &&
        params.ticketId &&
        typeof this.prisma?.emailDeliveryLog?.findMany === 'function'
      ) {
        const debounceWindowStart = new Date(Date.now() - 45000);
        const priorLogs = await this.prisma.emailDeliveryLog.findMany({
          where: {
            ticketId: params.ticketId,
            recipientEmail: params.recipientEmail,
            templateKey: params.templateKey,
            OR: [
              { status: 'QUEUED' },
              { status: 'SUPPRESSED', createdAt: { gte: debounceWindowStart } },
            ],
          },
          orderBy: { createdAt: 'asc' },
          select: { variables: true },
        });

        if (priorLogs.length > 0) {
          const allSnippets = priorLogs
            .map((row: any) => {
              const vars = row?.variables as Record<string, unknown> | null;
              const raw = vars?.rawSnippet ?? vars?.messageSnippet;
              return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
            })
            .filter((s): s is string => Boolean(s));

          const currentSnippet =
            typeof params.variables?.messageSnippet === 'string' &&
            params.variables.messageSnippet.trim()
              ? params.variables.messageSnippet.trim()
              : null;

          if (currentSnippet) {
            allSnippets.push(currentSnippet);
          }

          const maxDigestItems = 5;
          const bundledSnippets = allSnippets.slice(-maxDigestItems);
          const bundledOmittedCount = Math.max(0, allSnippets.length - maxDigestItems);
          const bundledCount = priorLogs.length + 1;

          effectiveVariables = {
            ...effectiveVariables,
            bundledCount,
            bundledSnippets,
            bundledOmittedCount,
            ...(bundledSnippets.length > 0
              ? {
                  messageSnippet: bundledSnippets
                    .map((s, idx) => `${idx + 1}. ${s}`)
                    .join('\n'),
                }
              : {}),
          };
        }
      }

      // Pre-render template for durable outbox storage and previewing
      const rendered = EnterpriseEmailBuilder.render({
        templateKey: params.templateKey,
        config: templateConfig,
        variables: effectiveVariables,
      });

      // Coalesced in-app notifications reuse the same notificationId across rapid updates;
      // detach it from any prior delivery log so the newest log does not hit P2002 on @unique notificationId.
      if (
        params.notificationId &&
        typeof this.prisma?.emailDeliveryLog?.updateMany === 'function'
      ) {
        await this.prisma.emailDeliveryLog.updateMany({
          where: { notificationId: params.notificationId },
          data: { notificationId: null },
        });
      }

      const log = await this.prisma.emailDeliveryLog.create({
        data: {
          userId: params.userId || null,
          ticketId: params.ticketId || null,
          notificationId: params.notificationId || null,
          recipientEmail: params.recipientEmail,
          templateKey: params.templateKey,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          variables: effectiveVariables as any,
          status: 'QUEUED',
          isRetryable: true,
          attemptsMade: 0,
          maxAttempts: 5,
        },
      });

      this.emitRealtimeUpdate({
        logId: log.id,
        ticketId: log.ticketId,
        status: 'QUEUED',
        recipientEmail: log.recipientEmail,
      });

      if (this.emailQueue) {
        try {
          const shouldDebounce = Boolean(
            params.ticketId && DEBOUNCED_TICKET_TEMPLATES.has(params.templateKey),
          );

          if (shouldDebounce && params.ticketId) {
            await this.suppressPriorQueuedLogs(
              params.ticketId,
              params.recipientEmail,
              params.templateKey,
              log.id,
            );
          }

          const deduplicationId =
            shouldDebounce && params.ticketId
              ? `ticket-email:${params.ticketId}:${params.recipientEmail}:${params.templateKey}`
              : undefined;

          const job = await this.addJobWithTimeout(
            MAIL_QUEUE_JOB_NAME,
            { logId: log.id },
            {
              ...(deduplicationId
                ? {
                    delay: MAIL_QUEUE_CONFIG.DEBOUNCE_WINDOW_MS,
                    deduplication: {
                      id: deduplicationId,
                      ttl: MAIL_QUEUE_CONFIG.DEBOUNCE_WINDOW_MS,
                      extend: true,
                      replace: true,
                    },
                  }
                : {}),
              attempts: MAIL_QUEUE_CONFIG.MAX_ATTEMPTS,
              backoff: {
                type: 'exponential',
                delay: MAIL_QUEUE_CONFIG.BACKOFF_BASE_MS,
              },
              removeOnComplete: { age: 3600, count: 100 },
              removeOnFail: { age: 86400, count: 500 },
            },
          );

          if (job) {
            if (job.id) {
              await this.prisma.emailDeliveryLog.update({
                where: { id: log.id },
                data: { jobId: String(job.id) },
              });
            }
            return log;
          }
        } catch (queueErr) {
          this.logger.warn(
            `Failed to enqueue email to BullMQ Redis queue (${formatNetworkError(queueErr)}). Falling back to direct dispatch.`,
          );
        }
      }

      // Direct fallback if queue is not available (e.g. testing or redis offline)
      await this.processDirectly(log.id);
      return log;
    } catch (err: any) {
      this.logger.error(`Failed to register email outbox delivery: ${err?.message}`);
      return null;
    }
  }

  async getTicketThreadingContext(ticketId?: string | null): Promise<{
    headers?: Record<string, string>;
    hasInitialMessageId: boolean;
  }> {
    if (!ticketId || typeof this.prisma?.ticket?.findUnique !== 'function') {
      return { hasInitialMessageId: false };
    }
    try {
      const ticket = await this.prisma.ticket.findUnique({
        where: { id: ticketId },
        select: { initialEmailMessageId: true },
      });
      if (ticket?.initialEmailMessageId) {
        return {
          hasInitialMessageId: true,
          headers: {
            'In-Reply-To': ticket.initialEmailMessageId,
            References: ticket.initialEmailMessageId,
          },
        };
      }
    } catch {
      // Ignore threading lookup failures
    }
    return { hasInitialMessageId: false };
  }

  async persistInitialEmailMessageId(
    ticketId?: string | null,
    messageId?: string | null,
    hasInitialMessageId = false,
  ): Promise<void> {
    if (
      !ticketId ||
      !messageId ||
      hasInitialMessageId ||
      typeof this.prisma?.ticket?.updateMany !== 'function'
    ) {
      return;
    }
    try {
      await this.prisma.ticket.updateMany({
        where: { id: ticketId, initialEmailMessageId: null },
        data: { initialEmailMessageId: messageId },
      });
    } catch {
      // Ignore persistence errors
    }
  }

  private async suppressPriorQueuedLogs(
    ticketId: string,
    recipientEmail: string,
    templateKey: EmailTemplateKey,
    excludeLogId: string,
  ): Promise<void> {
    try {
      const priorLogs = await this.prisma.emailDeliveryLog.findMany({
        where: {
          ticketId,
          recipientEmail,
          templateKey,
          status: 'QUEUED',
          id: { not: excludeLogId },
        },
        select: { id: true },
      });

      if (priorLogs.length === 0) {
        return;
      }

      const ids = priorLogs.map((item) => item.id);
      await this.prisma.emailDeliveryLog.updateMany({
        where: { id: { in: ids } },
        data: {
          status: 'SUPPRESSED',
          jobId: null,
          notificationId: null,
          lastError: 'Superseded by newer update',
        },
      });

      for (const id of ids) {
        this.emitRealtimeUpdate({
          logId: id,
          ticketId,
          status: 'SUPPRESSED',
          recipientEmail,
          error: 'Superseded by newer update',
        });
      }
    } catch (err: any) {
      this.logger.warn(`Failed to suppress prior queued logs: ${err?.message}`);
    }
  }

  async shouldSuppressForOnlineUser(
    userId?: string | null,
    templateKey?: string | null,
    ticketId?: string | null,
  ): Promise<boolean> {
    if (
      !userId ||
      !templateKey ||
      !ticketId ||
      !DEBOUNCED_TICKET_TEMPLATES.has(templateKey as EmailTemplateKey)
    ) {
      return false;
    }
    if (typeof this.realtimeService?.isUserViewingTicket === 'function') {
      return this.realtimeService.isUserViewingTicket(userId, ticketId);
    }
    return false;
  }

  /**
   * Direct execution fallback when BullMQ is bypassed or offline
   */
  async processDirectly(logId: string): Promise<void> {
    const log = await this.prisma.emailDeliveryLog.findUnique({
      where: { id: logId },
    });
    if (!log) return;

    if (await this.shouldSuppressForOnlineUser(log.userId, log.templateKey, log.ticketId)) {
      await this.safeUpdateLog(logId, {
        status: 'SUPPRESSED',
        jobId: null,
        lastError: 'Recipient active online',
        nextRetryAt: null,
      });
      this.emitRealtimeUpdate({
        logId: log.id,
        ticketId: log.ticketId,
        status: 'SUPPRESSED',
        recipientEmail: log.recipientEmail,
        error: 'Recipient active online',
      });
      return;
    }

    const processingUpdated = await this.safeUpdateLog(logId, {
      status: 'PROCESSING',
      attemptsMade: log.attemptsMade + 1,
    });
    if (!processingUpdated) return;

    try {
      const threading = await this.getTicketThreadingContext(log.ticketId);
      const result = await this.mailService.sendMail({
        to: log.recipientEmail,
        subject: log.subject,
        text: log.text || '',
        html: log.html || undefined,
        headers: threading.headers,
        strictThrow: true,
      });

      await this.persistInitialEmailMessageId(
        log.ticketId,
        result.messageId,
        threading.hasInitialMessageId,
      );

      await this.safeUpdateLog(logId, {
        status: 'SENT',
        transport: result.transport,
        messageId: result.messageId || null,
        sentAt: new Date(),
        lastError: null,
      });

      this.emitRealtimeUpdate({
        logId: log.id,
        ticketId: log.ticketId,
        status: 'SENT',
        recipientEmail: log.recipientEmail,
      });
    } catch (err: any) {
      const { isRetryable, reason } = this.classifyEmailError(err);
      await this.safeUpdateLog(logId, {
        status: 'FAILED',
        isRetryable,
        lastError: reason,
      });

      if (!isRetryable && this.auditService) {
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
        isRetryable,
        recipientEmail: log.recipientEmail,
        error: reason,
      });
    }
  }

  /**
   * Replays failed retryable deliveries (e.g. on SMTP settings save or manual 'Retry All')
   */
  async replayFailedDeliveries(triggerReason = 'MANUAL_TRIGGER'): Promise<{ count: number }> {
    const since = new Date(Date.now() - 72 * 60 * 60 * 1000); // 72h window
    const failedLogs = await this.prisma.emailDeliveryLog.findMany({
      where: {
        status: 'FAILED',
        isRetryable: true,
        createdAt: { gte: since },
      },
      take: 200,
    });

    if (failedLogs.length === 0) {
      return { count: 0 };
    }

    this.logger.log(
      `Replaying ${failedLogs.length} failed email deliveries (Trigger: ${triggerReason})...`,
    );

    let replayed = 0;
    for (const item of failedLogs) {
      await this.prisma.emailDeliveryLog.update({
        where: { id: item.id },
        data: {
          status: 'QUEUED',
          attemptsMade: 0,
          lastError: null,
          nextRetryAt: null,
        },
      });

      if (this.emailQueue) {
        try {
          const job = await this.addJobWithTimeout(
            MAIL_QUEUE_JOB_NAME,
            { logId: item.id },
            {
              attempts: MAIL_QUEUE_CONFIG.MAX_ATTEMPTS,
              backoff: { type: 'exponential', delay: MAIL_QUEUE_CONFIG.BACKOFF_BASE_MS },
              removeOnComplete: 100,
              removeOnFail: 250,
            },
          );
          if (job) {
            if (job.id) {
              await this.prisma.emailDeliveryLog.update({
                where: { id: item.id },
                data: { jobId: String(job.id) },
              });
            }
          } else {
            await this.processDirectly(item.id);
          }
        } catch {
          await this.processDirectly(item.id);
        }
      } else {
        await this.processDirectly(item.id);
      }
      replayed++;
    }

    this.emitRealtimeUpdate({
      action: 'REPLAY_ALL',
      count: replayed,
    });

    return { count: replayed };
  }

  /**
   * Manually retries a single failed delivery
   */
  async retrySingleDelivery(logId: string) {
    const log = await this.prisma.emailDeliveryLog.findUnique({
      where: { id: logId },
    });
    if (!log) {
      throw new NotFoundException(`Email delivery record ${logId} not found`);
    }

    const updated = await this.prisma.emailDeliveryLog.update({
      where: { id: logId },
      data: {
        status: 'QUEUED',
        isRetryable: true,
        attemptsMade: 0,
        lastError: null,
        nextRetryAt: null,
      },
    });

    if (this.emailQueue) {
      try {
        const job = await this.addJobWithTimeout(
          MAIL_QUEUE_JOB_NAME,
          { logId: updated.id },
          {
            attempts: MAIL_QUEUE_CONFIG.MAX_ATTEMPTS,
            backoff: { type: 'exponential', delay: MAIL_QUEUE_CONFIG.BACKOFF_BASE_MS },
            removeOnComplete: 100,
            removeOnFail: 250,
          },
        );
        if (job) {
          if (job.id) {
            await this.prisma.emailDeliveryLog.update({
              where: { id: updated.id },
              data: { jobId: String(job.id) },
            });
          }
        } else {
          await this.processDirectly(updated.id);
        }
      } catch {
        await this.processDirectly(updated.id);
      }
    } else {
      await this.processDirectly(updated.id);
    }

    this.emitRealtimeUpdate({
      logId: updated.id,
      ticketId: updated.ticketId,
      status: 'QUEUED',
      recipientEmail: updated.recipientEmail,
    });

    return updated;
  }

  /**
   * Query outbox logs with counters for Admin Operational Console
   */
  async listDeliveryLogs(filter: EmailLogsFilterDto) {
    const limit = Math.min(Math.max(filter.limit || 20, 1), 100);
    const offset = Math.max(filter.offset || 0, 0);

    const where: any = {};
    if (filter.status && filter.status !== 'ALL') {
      if (filter.status === 'FAILED') {
        where.status = 'FAILED';
      } else if (filter.status === 'RETRYING') {
        where.status = { in: ['QUEUED', 'PROCESSING', 'RETRYING'] };
      } else {
        where.status = filter.status;
      }
    }

    if (filter.search?.trim()) {
      const search = filter.search.trim();
      where.OR = [
        { recipientEmail: { contains: search, mode: 'insensitive' } },
        { subject: { contains: search, mode: 'insensitive' } },
        { templateKey: { contains: search, mode: 'insensitive' } },
        { ticketId: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [
      items,
      total,
      sentCount,
      retryingCount,
      failedRetryableCount,
      failedPermanentCount,
      suppressedCount,
    ] = await Promise.all([
      this.prisma.emailDeliveryLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: offset,
        take: limit,
      }),
      this.prisma.emailDeliveryLog.count({ where }),
      this.prisma.emailDeliveryLog.count({ where: { status: 'SENT' } }),
      this.prisma.emailDeliveryLog.count({
        where: { status: { in: ['QUEUED', 'PROCESSING', 'RETRYING'] } },
      }),
      this.prisma.emailDeliveryLog.count({
        where: { status: 'FAILED', isRetryable: true },
      }),
      this.prisma.emailDeliveryLog.count({
        where: { status: 'FAILED', isRetryable: false },
      }),
      this.prisma.emailDeliveryLog.count({
        where: { status: 'SUPPRESSED' },
      }),
    ]);

    return {
      summary: {
        sentCount,
        retryingCount,
        failedRetryableCount,
        failedPermanentCount,
        totalFailedCount: failedRetryableCount + failedPermanentCount,
        suppressedCount,
      },
      items: items.map((item) => this.mapDeliveryLogItem(item)),
      total,
      limit,
      offset,
    };
  }

  /**
   * Returns a single email delivery record including full rendered HTML and text body.
   */
  async getDeliveryLogById(logId: string) {
    const log = await this.prisma.emailDeliveryLog.findUnique({
      where: { id: logId },
    });
    if (!log) {
      throw new NotFoundException(`Email delivery record ${logId} not found`);
    }
    return this.mapDeliveryLogItem(log);
  }

  /**
   * Query email deliveries for a specific ticket (Staff inspection)
   */
  async getTicketDeliveryLogs(ticketId: string) {
    const logs = await this.prisma.emailDeliveryLog.findMany({
      where: { ticketId },
      select: {
        id: true,
        ticketId: true,
        userId: true,
        recipientEmail: true,
        templateKey: true,
        subject: true,
        status: true,
        attemptsMade: true,
        maxAttempts: true,
        isRetryable: true,
        lastError: true,
        transport: true,
        messageId: true,
        nextRetryAt: true,
        sentAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    return logs.map((log) => this.mapDeliveryLogItem(log));
  }

  private mapDeliveryLogItem(log: any) {
    if (!log) return log;
    return {
      ...log,
      attempts: log.attemptsMade ?? log.attempts ?? 0,
      attemptsMade: log.attemptsMade ?? log.attempts ?? 0,
    };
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

  /**
   * Daily midnight cleanup: Prunes sent/suppressed logs after 7d and failed logs after 30d
   */
  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async pruneOldDeliveryLogs() {
    try {
      const auditSettings = await (this.prisma as any).auditSettings
        ?.findFirst?.({ where: { id: 'singleton' } })
        .catch(() => null);

      // If an admin explicitly configured Indefinite (null), respect it and skip pruning
      if (auditSettings && auditSettings.retentionDays === null) {
        return;
      }

      const retentionDays =
        auditSettings?.retentionDays && auditSettings.retentionDays > 0
          ? auditSettings.retentionDays
          : 7;

      const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
      const staleThreshold = new Date(
        Date.now() - Math.max(retentionDays, 30) * 24 * 60 * 60 * 1000,
      );

      const [prunedSent, prunedFailed] = await Promise.all([
        this.prisma.emailDeliveryLog.deleteMany({
          where: {
            status: { in: ['SENT', 'SUPPRESSED'] },
            createdAt: { lt: cutoff },
          },
        }),
        this.prisma.emailDeliveryLog.deleteMany({
          where: {
            status: { in: ['FAILED', 'QUEUED', 'PROCESSING', 'RETRYING'] },
            createdAt: { lt: staleThreshold },
          },
        }),
      ]);

      this.logger.log(
        `Pruned email outbox logs: ${prunedSent.count} sent (>${retentionDays}d), ${prunedFailed.count} failed/stale (>${Math.max(retentionDays, 30)}d).`,
      );
    } catch (err: any) {
      this.logger.error(`Failed to prune old delivery logs: ${err?.message}`);
    }
  }

  /**
   * Returns live BullMQ queue counts and PostgreSQL outbox summary for telemetry monitoring.
   */
  async getQueueHealth() {
    let redisConnected = false;
    let waiting = 0;
    let active = 0;
    let delayed = 0;
    let completed = 0;
    let failed = 0;

    if (this.emailQueue && typeof this.emailQueue.getJobCounts === 'function') {
      try {
        const counts = await Promise.race([
          this.emailQueue.getJobCounts('waiting', 'active', 'delayed', 'completed', 'failed'),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
        ]);
        if (counts) {
          redisConnected = true;
          waiting = counts.waiting ?? 0;
          active = counts.active ?? 0;
          delayed = counts.delayed ?? 0;
          completed = counts.completed ?? 0;
          failed = counts.failed ?? 0;
        }
      } catch {
        redisConnected = false;
      }
    }

    const [sentCount, retryingCount, failedCount, suppressedCount] = await Promise.all([
      this.prisma.emailDeliveryLog.count({ where: { status: 'SENT' } }).catch(() => 0),
      this.prisma.emailDeliveryLog
        .count({ where: { status: { in: ['QUEUED', 'PROCESSING', 'RETRYING'] } } })
        .catch(() => 0),
      this.prisma.emailDeliveryLog.count({ where: { status: 'FAILED' } }).catch(() => 0),
      this.prisma.emailDeliveryLog.count({ where: { status: 'SUPPRESSED' } }).catch(() => 0),
    ]);

    return {
      name: 'email-delivery',
      redisConnected,
      debounceWindowSeconds: 45,
      waiting,
      active,
      delayed,
      completed,
      failed,
      outbox: {
        sentCount,
        retryingCount,
        failedCount,
        suppressedCount,
      },
    };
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
