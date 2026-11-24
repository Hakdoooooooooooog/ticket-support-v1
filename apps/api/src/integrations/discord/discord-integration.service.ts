import { Inject, Injectable, Logger, OnModuleInit, Optional, forwardRef } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { PrismaService } from '../../database/prisma.service.js';
import { maskEmail, maskName } from '../../common/interceptors/pii-logging.interceptor.js';
import { decryptSettingSecret } from '../../settings/settings-crypto.util.js';
import { SettingsService } from '../../settings/settings.service.js';
import { RealtimeService } from '../../realtime/realtime.service.js';
import { WebhookSandboxFeedService } from './webhook-sandbox-feed.service.js';
import { isDemoSandboxEnforced } from '../../common/utils/demo.util.js';
import {
  createThrottledErrorNotifier,
  formatNetworkError,
  isTransientConnectionError,
  reportDependencyOutage,
} from '../../common/utils/error.util.js';
import {
  DISCORD_PRIORITY_COLORS,
  DISCORD_QUEUE_CONFIG,
  DISCORD_WEBHOOK_URL_REGEX,
  QUEUE_NAMES,
} from '../../constants/queues.constants.js';
import { SINGLETON_RECORD_ID } from '../../constants/system.constants.js';

export interface DiscordTicketContext {
  id: string;
  title: string;
  description?: string;
  status: string;
  priority: string;
  department: string;
  creatorEmail?: string;
  creatorName?: string;
  assigneeName?: string | null;
  discordThreadId?: string | null;
  attachmentName?: string | null;
}

export interface DiscordSlaAlertContext {
  ticketId: string;
  ticketTitle: string;
  priority: string;
  department: string;
  type: 'SLA_WARNING' | 'SLA_BREACHED';
  targetType: 'First Response' | 'Resolution';
  dueAt: Date | string;
  assigneeName?: string | null;
  discordThreadId?: string | null;
  attachmentName?: string | null;
}

export interface DiscordBundledMessage {
  authorName: string;
  snippet: string;
  attachmentName?: string | null;
}

export type DiscordJobPayload =
  | { kind: 'ticket-created'; ticket: DiscordTicketContext }
  | { kind: 'ticket-assigned'; ticket: DiscordTicketContext; actorName?: string }
  | {
      kind: 'ticket-status';
      ticket: DiscordTicketContext;
      oldStatus: string;
      newStatus: string;
      actorName?: string;
    }
  | {
      kind: 'ticket-resolved';
      ticket: DiscordTicketContext;
      resolvedBy?: { fullName?: string; email?: string };
    }
  | {
      kind: 'internal-note';
      ticket: DiscordTicketContext;
      authorName: string;
      snippet: string;
    }
  | {
      kind: 'ticket-comment';
      ticket: DiscordTicketContext;
      authorName: string;
      authorRole?: string;
      snippet: string;
      isInternal: boolean;
      attachmentName?: string | null;
      bundledMessages?: DiscordBundledMessage[];
      totalCount?: number;
    }
  | { kind: 'sla-alert'; alert: DiscordSlaAlertContext };

export class DiscordRateLimitError extends Error {
  constructor(public readonly retryAfterMs: number) {
    super(`Discord rate limited (429). Retry after ${retryAfterMs}ms`);
  }
}

export class DiscordThreadInvalidError extends Error {
  constructor(message: string) {
    super(message);
  }
}

const SUPPRESS_NOTIFICATIONS_FLAG = DISCORD_QUEUE_CONFIG.SUPPRESS_NOTIFICATIONS_FLAG;
const DISCORD_COMMENT_DEBOUNCE_MS = DISCORD_QUEUE_CONFIG.COMMENT_DEBOUNCE_MS;
const DISCORD_UPDATE_DEBOUNCE_MS = DISCORD_QUEUE_CONFIG.UPDATE_DEBOUNCE_MS;
const DISCORD_MAX_BUNDLED_MESSAGES = DISCORD_QUEUE_CONFIG.MAX_BUNDLED_MESSAGES;

@Injectable()
export class DiscordIntegrationService implements OnModuleInit {
  private readonly logger = new Logger(DiscordIntegrationService.name);
  private readonly logQueueErrorThrottled = createThrottledErrorNotifier(
    (msg) => this.logger.warn(msg),
    30_000,
  );

  constructor(
    private readonly configService: ConfigService,
    @Optional()
    @Inject(forwardRef(() => SettingsService))
    private readonly settingsService?: {
      getSettings: () => Promise<{
        discordEnabled: boolean;
        discordWebhookUrl: string | null;
        discordRedactPii: boolean;
      }>;
    },
    @Optional() private readonly prisma?: PrismaService,
    @Optional() @InjectQueue(QUEUE_NAMES.DISCORD_DELIVERY) private readonly discordQueue?: Queue,
    @Optional() private readonly webhookSandboxFeed?: WebhookSandboxFeedService,
    @Optional() private readonly realtimeService?: RealtimeService,
  ) {}

  onModuleInit(): void {
    if (this.discordQueue && typeof this.discordQueue.on === 'function') {
      this.discordQueue.on('error', (err) => {
        if (isTransientConnectionError(err)) {
          reportDependencyOutage(
            'redis',
            this.logger,
            'Redis unavailable; background queues, cache, and rate-limiter are running in fallback mode until recovery.',
          );
          return;
        }
        this.logQueueErrorThrottled(
          'discord-queue-error',
          `Discord delivery queue error (${formatNetworkError(err)}); direct fallback active.`,
        );
      });
    }
  }

  private async isQueueBrokerReady(): Promise<boolean> {
    if (!this.discordQueue) return false;
    if (typeof this.discordQueue.waitUntilReady !== 'function') {
      return true;
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const readyPromise = this.discordQueue.waitUntilReady().then(() => true);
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

  private async withQueueTimeout<T>(work: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('BullMQ discord queue timeout')),
          DISCORD_QUEUE_CONFIG.PRODUCER_TIMEOUT_MS,
        );
      });
      return await Promise.race([work, timeoutPromise]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private getFrontendUrl(): string {
    const url =
      this.configService.get<string>('FRONTEND_URL')?.trim() ||
      process.env.FRONTEND_URL?.trim();
    if (!url) {
      throw new Error('FRONTEND_URL environment variable is required and not configured');
    }
    return url.replace(/\/$/, '');
  }

  private isMockMode(webhookUrl?: string | null): boolean {
    if (process.env.NODE_ENV === 'production') {
      return false;
    }
    if (webhookUrl && /\/webhooks\/0{15,}\//.test(webhookUrl)) {
      return true;
    }
    return false;
  }

  async getActiveConfig() {
    if (isDemoSandboxEnforced()) {
      let redactPii = false;
      if (this.settingsService) {
        const settings = await this.settingsService.getSettings().catch(() => null);
        redactPii = Boolean(settings?.discordRedactPii);
      } else if (this.prisma?.systemSettings?.findUnique) {
        const row = await this.prisma.systemSettings
          .findUnique({
            where: { id: SINGLETON_RECORD_ID },
            select: { discordRedactPii: true },
          })
          .catch(() => null);
        redactPii = Boolean(row?.discordRedactPii);
      }
      return {
        enabled: true,
        webhookUrl: 'https://discord.com/api/webhooks/000000000000000000/sandbox-virtual-feed',
        redactPii,
      };
    }

    if (this.settingsService) {
      const settings = await this.settingsService.getSettings();
      const webhookUrl =
        decryptSettingSecret(settings.discordWebhookUrl) ||
        process.env.DISCORD_WEBHOOK_URL ||
        null;
      return {
        enabled: settings.discordEnabled && Boolean(webhookUrl),
        webhookUrl,
        redactPii: settings.discordRedactPii,
      };
    }
    if (this.prisma?.systemSettings?.findUnique) {
      const settings = await this.prisma.systemSettings
        .findUnique({
          where: { id: SINGLETON_RECORD_ID },
          select: {
            discordEnabled: true,
            discordWebhookUrl: true,
            discordRedactPii: true,
          },
        })
        .catch(() => null);
      if (settings) {
        const webhookUrl =
          decryptSettingSecret(settings.discordWebhookUrl) ||
          process.env.DISCORD_WEBHOOK_URL ||
          null;
        return {
          enabled: settings.discordEnabled && Boolean(webhookUrl),
          webhookUrl,
          redactPii: settings.discordRedactPii,
        };
      }
    }
    const envUrl = process.env.DISCORD_WEBHOOK_URL || null;
    return {
      enabled: Boolean(envUrl),
      webhookUrl: envUrl,
      redactPii: false,
    };
  }

  private truncate(text: string, maxLength: number): string {
    if (!text) return '';
    return text.length > maxLength ? `${text.slice(0, Math.max(0, maxLength - 3))}...` : text;
  }

  private escapeMarkdown(text: string): string {
    if (!text) return '';
    return text.replace(/([\\*_`~|])/g, '\\$1');
  }

  private scrubSensitive(text: string, redact: boolean): string {
    if (!text) return '';
    if (!redact) return text;
    return text
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]')
      .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
      .replace(/\b(?:sk|pk|ghp|xox[bp])-[A-Za-z0-9_-]{12,}/gi, '[REDACTED_TOKEN]')
      .replace(/(password|passwd|pwd|secret|token|api[_-]?key)\s*[:=]\s*\S+/gi, '$1=[REDACTED_SECRET]')
      .replace(/\b(?:\d[ -]*?){13,19}\b/g, '[REDACTED_CARD]')
      .replace(/\b(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g, '[REDACTED_PHONE]');
  }

  private sanitizeText(text: string, redact: boolean, isName = false): string {
    if (!redact) return text;
    if (isName) return maskName(text);
    return this.scrubSensitive(text, true);
  }

  private sanitizeEmail(email: string, redact: boolean): string {
    if (!redact) return email;
    return maskEmail(email);
  }

  private getPriorityColor(priority: string): number {
    return DISCORD_PRIORITY_COLORS[priority] ?? DISCORD_PRIORITY_COLORS.LOW;
  }

  private isRoutinePriority(priority: string): boolean {
    return priority === 'LOW' || priority === 'MEDIUM';
  }

  /**
   * Silently validates an Incoming Webhook URL using Discord's GET /webhooks/{id}/{token}
   */
  async validateWebhookUrl(
    webhookUrl: string,
    expectedChannelId?: string | null,
  ): Promise<{
    valid: boolean;
    type?: number;
    channelId?: string | null;
    webhookName?: string | null;
    reason?: string;
  }> {
    if (!DISCORD_WEBHOOK_URL_REGEX.test(webhookUrl.trim())) {
      return {
        valid: false,
        reason:
          'Discord webhook URL must match https://discord.com/api/webhooks/<id>/<token>',
      };
    }

    if (this.isMockMode(webhookUrl)) {
      return {
        valid: true,
        type: 1,
        channelId: expectedChannelId || 'mock-channel',
        webhookName: 'Mock Webhook',
      };
    }

    try {
      const res = await fetch(webhookUrl, {
        method: 'GET',
        headers: { 'User-Agent': 'TicketSupport-Webhook/1.0' },
        signal: AbortSignal.timeout(DISCORD_QUEUE_CONFIG.VERIFY_TIMEOUT_MS),
      });

      if (!res.ok) {
        return {
          valid: false,
          reason: `Discord returned HTTP ${res.status} when verifying webhook.`,
        };
      }

      const data = (await res.json()) as {
        type?: number;
        channel_id?: string | null;
        name?: string | null;
      };
      if (data.type !== 1) {
        return {
          valid: false,
          type: data.type,
          reason: 'Discord webhook must be an Incoming Webhook (type 1).',
        };
      }

      if (expectedChannelId && data.channel_id !== expectedChannelId) {
        return {
          valid: false,
          type: data.type,
          channelId: data.channel_id ?? null,
          webhookName: data.name ?? null,
          reason: `Webhook targets Discord channel ${data.channel_id || 'unknown'}, which does not match configured Target Channel ID ${expectedChannelId}.`,
        };
      }

      return {
        valid: true,
        type: data.type,
        channelId: data.channel_id ?? null,
        webhookName: data.name ?? null,
      };
    } catch (err: any) {
      const causeDetail = err?.cause?.code || err?.cause?.message || err?.message || String(err);
      this.logger.warn(`Discord webhook validation failed: ${causeDetail}`);
      return {
        valid: false,
        reason: `Unable to reach Discord webhook endpoint: ${causeDetail}`,
      };
    }
  }

  async sendTestWebhook(
    overrideWebhookUrl?: string | null,
    expectedChannelId?: string | null,
  ): Promise<{
    success: boolean;
    message: string;
    mocked: boolean;
    channelId?: string | null;
    webhookName?: string | null;
  }> {
    const config = await this.getActiveConfig();
    const frontendUrl = this.getFrontendUrl();

    if (isDemoSandboxEnforced()) {
      const requesterDisplay = `${this.sanitizeText('Jane Customer', config.redactPii, true)} (${this.sanitizeEmail('customer@ticketsupport.local', config.redactPii)})`;
      const sampleDescription = this.sanitizeText(
        'Test alert generated for customer@ticketsupport.local — verifies Forum thread routing, embed fields, and live PII redaction.',
        config.redactPii,
      );
      const result = await this.sendWebhookPayload(
        config.webhookUrl || 'https://discord.com/api/webhooks/000000000000000000/sandbox-virtual-feed',
        {
          username: 'TicketSupport System',
          thread_name: 'TicketSupport Webhook Sandbox Test',
          allowed_mentions: { parse: [] },
          embeds: [
            {
              title: 'TicketSupport Discord Integration Test',
              description: sampleDescription,
              color: 0x10b981,
              fields: [
                { name: 'Requester', value: requesterDisplay, inline: false },
                {
                  name: 'PII Redaction',
                  value: config.redactPii ? 'Enabled (masked)' : 'Disabled (cleartext)',
                  inline: true,
                },
                {
                  name: 'Portal Link',
                  value: `[Open Admin Console](${frontendUrl}/admin)`,
                  inline: true,
                },
              ],
              footer: { text: 'TicketSupport Virtual Webhook Feed' },
              timestamp: new Date().toISOString(),
            },
          ],
        },
        null,
        { eventKind: 'test-alert' },
      );

      return {
        success: true,
        message: 'Simulated Discord alert recorded in the Virtual Webhook Feed.',
        mocked: true,
        channelId: result?.channel_id || 'sandbox-general',
        webhookName: 'Virtual Webhook Sandbox',
      };
    }

    const targetUrl = overrideWebhookUrl?.trim() || config.webhookUrl;

    if (!targetUrl) {
      return {
        success: false,
        message: 'No Discord webhook URL is configured.',
        mocked: false,
      };
    }

    if (!DISCORD_WEBHOOK_URL_REGEX.test(targetUrl)) {
      return {
        success: false,
        message: 'Discord webhook URL must match https://discord.com/api/webhooks/<id>/<token>',
        mocked: false,
      };
    }

    let verifiedWebhookName: string | null = null;
    let verifiedChannelId: string | null = null;
    if (expectedChannelId && !this.isMockMode(targetUrl)) {
      const validation = await this.validateWebhookUrl(targetUrl, expectedChannelId);
      if (!validation.valid) {
        return {
          success: false,
          message: validation.reason || 'Discord webhook channel mismatch.',
          mocked: false,
          channelId: validation.channelId ?? null,
          webhookName: validation.webhookName ?? null,
        };
      }
      verifiedWebhookName = validation.webhookName ?? null;
      verifiedChannelId = validation.channelId ?? null;
    }

    const result = await this.sendWebhookPayload(
      targetUrl,
      {
        username: 'TicketSupport System',
        thread_name: 'TicketSupport Webhook Test',
        allowed_mentions: { parse: [] },
        embeds: [
          {
            title: '✅ TicketSupport Discord Integration Test',
            description:
              'Your Discord webhook is connected and ready to receive ticket alerts, thread updates, and SLA warnings.',
            color: 0x10b981,
            fields: [
              {
                name: 'Portal Link',
                value: `[Open Admin Console ↗](${frontendUrl}/admin)`,
                inline: false,
              },
            ],
            footer: { text: 'TicketSupport Incident & Dispatch Bot' },
            timestamp: new Date().toISOString(),
          },
        ],
      },
      null,
    );

    if (!result) {
      return {
        success: false,
        message: 'Discord webhook test failed. Check server logs and webhook URL.',
        mocked: false,
      };
    }

    return {
      success: true,
      message: result.__mocked
        ? 'Simulated Discord webhook test succeeded.'
        : verifiedChannelId
          ? `Test notification delivered to Discord channel ${verifiedChannelId}.`
          : 'Test notification delivered to Discord successfully.',
      mocked: Boolean(result.__mocked),
      channelId: verifiedChannelId || result.channel_id || null,
      webhookName: verifiedWebhookName,
    };
  }

  async sendWebhook(
    payload: Record<string, unknown>,
    threadId?: string | null,
  ): Promise<any> {
    const config = await this.getActiveConfig();
    if (!config.enabled || !config.webhookUrl) {
      return null;
    }
    return this.sendWebhookPayload(config.webhookUrl, payload, threadId);
  }

  private async sendWebhookPayload(
    webhookUrl: string,
    payload: Record<string, unknown>,
    threadId?: string | null,
    options?: {
      throwOnRateLimit?: boolean;
      throwOnThreadInvalid?: boolean;
      ticketId?: string | null;
      eventKind?: string;
    },
  ): Promise<any> {
    const safePayload: Record<string, unknown> = {
      allowed_mentions: { parse: [] },
      ...payload,
    };

    if (isDemoSandboxEnforced()) {
      const config = await this.getActiveConfig();
      const entry = this.webhookSandboxFeed
        ? await this.webhookSandboxFeed.recordPayload({
            payload: safePayload,
            ticketId: options?.ticketId ?? null,
            threadId,
            eventKind: options?.eventKind || 'ticket-event',
            redactPii: config.redactPii,
          })
        : null;

      if (entry && this.realtimeService) {
        this.realtimeService.emit({
          type: 'DISCORD_SANDBOX_UPDATED',
          recipientRoles: ['ADMIN'],
          payload: { entry },
        });
      }

      return {
        id: entry?.id || `sandbox-msg-${Date.now()}`,
        channel_id: entry?.threadId || threadId || `sandbox-thread-${Date.now()}`,
        __mocked: true,
        __sandboxed: true,
      };
    }

    if (this.isMockMode(webhookUrl)) {
      this.logger.log(
        `[DISCORD MOCK] ${threadId ? `thread=${threadId} ` : ''}payload=${JSON.stringify({
          title: (safePayload.embeds as any)?.[0]?.title,
          thread_name: safePayload.thread_name,
          flags: safePayload.flags,
        })}`,
      );
      return {
        id: `mock-msg-${Date.now()}`,
        channel_id: threadId || `mock-thread-${Date.now()}`,
        __mocked: true,
      };
    }

    if (!DISCORD_WEBHOOK_URL_REGEX.test(webhookUrl.trim())) {
      this.logger.warn('Rejected invalid Discord webhook URL format prior to dispatch.');
      return null;
    }

    const urlObj = new URL(webhookUrl);
    urlObj.searchParams.set('wait', 'true');
    if (threadId) {
      urlObj.searchParams.set('thread_id', threadId);
    }

    const doPost = async (bodyObj: Record<string, unknown>) =>
      fetch(urlObj.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyObj),
        signal: AbortSignal.timeout(8000),
      });

    try {
      let res = await doPost(safePayload);

      if (res.status === 429) {
        let waitMs = 2000;
        try {
          const rateBody = (await res.json()) as { retry_after?: number };
          if (typeof rateBody?.retry_after === 'number') {
            waitMs = Math.ceil(rateBody.retry_after * 1000);
          }
        } catch {
          const retryAfter = res.headers?.get?.('retry-after') || res.headers?.get?.('x-ratelimit-reset-after');
          if (retryAfter) {
            waitMs = Math.ceil(parseFloat(retryAfter) * 1000);
          }
        }

        if (options?.throwOnRateLimit) {
          throw new DiscordRateLimitError(waitMs);
        }

        this.logger.warn(`Discord rate limited (429). Retrying after ${waitMs}ms`);
        await new Promise((r) => setTimeout(r, waitMs));
        res = await doPost(safePayload);
      }

      // Fallback 1: if thread_name was rejected (400 on standard Text channel or mandatory tags), retry flat
      if (res.status === 400 && safePayload.thread_name) {
        this.logger.warn(
          'Discord rejected thread_name (likely a Text channel or Forum with mandatory tags). Falling back to flat channel message.',
        );
        const { thread_name: _ignored, ...flatPayload } = safePayload;
        res = await doPost(flatPayload);
        if (res.ok) {
          const data = await res.json();
          return { ...data, __flatFallback: true };
        }
      }

      // Fallback 2: if a Forum channel rejected a flat message without thread_name/thread_id (code 220001), retry with thread_name
      if (res.status === 400 && !threadId && !safePayload.thread_name) {
        const errText = typeof res.text === 'function' ? await res.text().catch(() => '') : '';
        if (errText.includes('220001') || errText.toLowerCase().includes('forum channels must have a thread_name')) {
          const fallbackTitle =
            typeof (safePayload.embeds as any)?.[0]?.title === 'string'
              ? (safePayload.embeds as any)[0].title
              : 'TicketSupport Alert';
          res = await doPost({
            ...safePayload,
            thread_name: this.truncate(fallbackTitle, 100),
          });
          if (res.ok) {
            return await res.json();
          }
        }
      }

      // Recoverable invalid/deleted/locked thread when replying with thread_id
      if (threadId && (res.status === 404 || res.status === 400) && options?.throwOnThreadInvalid) {
        const errText = typeof res.text === 'function' ? await res.text().catch(() => '') : '';
        throw new DiscordThreadInvalidError(`Discord thread ${threadId} invalid (${res.status}): ${errText}`);
      }

      if (!res.ok) {
        const errorText = typeof res.text === 'function' ? await res.text().catch(() => '') : '';
        this.logger.error(`Discord webhook failed with status ${res.status}: ${errorText}`);
        return null;
      }

      return await res.json();
    } catch (err) {
      if (err instanceof DiscordRateLimitError || err instanceof DiscordThreadInvalidError) {
        throw err;
      }
      this.logger.error(`Failed to dispatch Discord webhook: ${err}`);
      return null;
    }
  }

  private async enqueueOrDeliver(jobPayload: DiscordJobPayload, ticketId: string): Promise<void> {
    if (this.discordQueue && (await this.isQueueBrokerReady())) {
      try {
        const baseOpts = {
          attempts: DISCORD_QUEUE_CONFIG.MAX_ATTEMPTS,
          backoff: { type: 'exponential' as const, delay: DISCORD_QUEUE_CONFIG.BACKOFF_BASE_MS },
          removeOnComplete: { age: 3600, count: 200 },
          removeOnFail: { age: 86400, count: 500 },
        };

        if (jobPayload.kind === 'ticket-comment' || jobPayload.kind === 'internal-note') {
          const isInternal = jobPayload.kind === 'internal-note' ? true : jobPayload.isInternal;
          const authorRole = jobPayload.kind === 'internal-note' ? 'AGENT' : jobPayload.authorRole;
          const bucket = isInternal ? 'internal' : authorRole === 'CUSTOMER' ? 'customer' : 'staff';
          const dedupKey = `discord-comment-${ticketId}-${bucket}`;

          let mergedPayload: Extract<DiscordJobPayload, { kind: 'ticket-comment' }> = {
            kind: 'ticket-comment',
            ticket: jobPayload.ticket,
            authorName: jobPayload.authorName,
            authorRole,
            snippet: jobPayload.snippet,
            isInternal,
            attachmentName: jobPayload.kind === 'ticket-comment' ? jobPayload.attachmentName : null,
            bundledMessages: [
              {
                authorName: jobPayload.authorName,
                snippet: jobPayload.snippet,
                attachmentName: jobPayload.kind === 'ticket-comment' ? jobPayload.attachmentName : null,
              },
            ],
            totalCount: 1,
          };

          if (typeof this.discordQueue.getJob === 'function') {
            const existingJob = await this.withQueueTimeout(this.discordQueue.getJob(dedupKey));
            const state = existingJob && typeof existingJob.getState === 'function'
              ? await this.withQueueTimeout(existingJob.getState())
              : null;

            if (existingJob && (state === 'delayed' || state === 'waiting')) {
              const prevData = existingJob.data as Extract<DiscordJobPayload, { kind: 'ticket-comment' }>;
              const prevMessages: DiscordBundledMessage[] = prevData.bundledMessages?.length
                ? prevData.bundledMessages
                : [
                    {
                      authorName: prevData.authorName,
                      snippet: prevData.snippet,
                      attachmentName: prevData.attachmentName,
                    },
                  ];
              const combined = [...prevMessages, ...mergedPayload.bundledMessages!].slice(
                -DISCORD_MAX_BUNDLED_MESSAGES,
              );
              mergedPayload = {
                ...mergedPayload,
                bundledMessages: combined,
                totalCount: (prevData.totalCount ?? prevMessages.length) + 1,
              };
              if (typeof existingJob.remove === 'function') {
                await this.withQueueTimeout(existingJob.remove());
              }
            }
          }

          await this.withQueueTimeout(
            this.discordQueue.add(mergedPayload.kind, mergedPayload, {
              ...baseOpts,
              jobId: dedupKey,
              delay: DISCORD_COMMENT_DEBOUNCE_MS,
            }),
          );
          return;
        }

        if (jobPayload.kind === 'ticket-status' || jobPayload.kind === 'ticket-assigned') {
          const dedupKey = `discord-${jobPayload.kind}-${ticketId}`;
          if (typeof this.discordQueue.getJob === 'function') {
            const existingJob = await this.withQueueTimeout(this.discordQueue.getJob(dedupKey));
            const state = existingJob && typeof existingJob.getState === 'function'
              ? await this.withQueueTimeout(existingJob.getState())
              : null;
            if (existingJob && (state === 'delayed' || state === 'waiting') && typeof existingJob.remove === 'function') {
              await this.withQueueTimeout(existingJob.remove());
            }
          }

          await this.withQueueTimeout(
            this.discordQueue.add(jobPayload.kind, jobPayload, {
              ...baseOpts,
              jobId: dedupKey,
              delay: DISCORD_UPDATE_DEBOUNCE_MS,
            }),
          );
          return;
        }

        await this.withQueueTimeout(this.discordQueue.add(jobPayload.kind, jobPayload, baseOpts));
        return;
      } catch (err) {
        this.logger.warn(
          `Failed to enqueue Discord job (${ticketId}): ${formatNetworkError(err)}. Running directly.`,
        );
      }
    }
    await this.processJob(jobPayload, { throwOnRateLimit: false });
  }

  async processJob(
    payload: DiscordJobPayload,
    options?: { throwOnRateLimit?: boolean },
  ): Promise<{ discordThreadId?: string } | null> {
    switch (payload.kind) {
      case 'ticket-created':
        return this.deliverTicketCreated(payload.ticket, options);
      case 'ticket-assigned':
        await this.deliverTicketAssigned(payload.ticket, payload.actorName, options);
        return null;
      case 'ticket-status':
        await this.deliverTicketStatusChanged(
          payload.ticket,
          payload.oldStatus,
          payload.newStatus,
          payload.actorName,
          options,
        );
        return null;
      case 'ticket-resolved':
        await this.deliverTicketResolved(payload.ticket, payload.resolvedBy, options);
        return null;
      case 'internal-note':
        await this.deliverInternalNote(payload.ticket, payload.authorName, payload.snippet, options);
        return null;
      case 'ticket-comment':
        await this.deliverTicketComment(
          payload.ticket,
          payload.authorName,
          payload.authorRole,
          payload.snippet,
          payload.isInternal,
          payload.attachmentName,
          options,
          payload.bundledMessages,
          payload.totalCount,
        );
        return null;
      case 'sla-alert':
        await this.deliverSlaAlert(payload.alert, options);
        return null;
    }
  }

  async notifyTicketCreated(ticket: DiscordTicketContext): Promise<{ discordThreadId?: string } | null> {
    if (this.discordQueue) {
      await this.enqueueOrDeliver({ kind: 'ticket-created', ticket }, ticket.id);
      return null;
    }
    return this.deliverTicketCreated(ticket);
  }

  async notifyTicketAssigned(ticket: DiscordTicketContext, actorName?: string): Promise<void> {
    await this.enqueueOrDeliver({ kind: 'ticket-assigned', ticket, actorName }, ticket.id);
  }

  async notifyTicketStatusChanged(
    ticket: DiscordTicketContext,
    oldStatus: string,
    newStatus: string,
    actorName?: string,
  ): Promise<void> {
    await this.enqueueOrDeliver(
      { kind: 'ticket-status', ticket, oldStatus, newStatus, actorName },
      ticket.id,
    );
  }

  async notifyTicketResolved(
    ticket: DiscordTicketContext,
    resolvedBy?: { fullName?: string; email?: string },
  ): Promise<void> {
    await this.enqueueOrDeliver({ kind: 'ticket-resolved', ticket, resolvedBy }, ticket.id);
  }

  async notifyInternalNote(
    ticket: DiscordTicketContext,
    authorName: string,
    snippet: string,
  ): Promise<void> {
    await this.enqueueOrDeliver(
      { kind: 'internal-note', ticket, authorName, snippet },
      ticket.id,
    );
  }

  async notifyTicketComment(params: {
    ticket: DiscordTicketContext;
    authorName: string;
    authorRole?: string;
    snippet: string;
    isInternal: boolean;
    attachmentName?: string | null;
  }): Promise<void> {
    await this.enqueueOrDeliver(
      {
        kind: 'ticket-comment',
        ticket: params.ticket,
        authorName: params.authorName,
        authorRole: params.authorRole,
        snippet: params.snippet,
        isInternal: params.isInternal,
        attachmentName: params.attachmentName,
      },
      params.ticket.id,
    );
  }

  async notifySlaAlert(alert: DiscordSlaAlertContext): Promise<void> {
    await this.enqueueOrDeliver({ kind: 'sla-alert', alert }, alert.ticketId);
  }

  private async resolveLatestThreadId(ticket: DiscordTicketContext): Promise<string | null> {
    if (ticket.discordThreadId) return ticket.discordThreadId;
    if (!this.prisma?.ticket?.findUnique) return null;
    const row = await this.prisma.ticket
      .findUnique({
        where: { id: ticket.id },
        select: { discordThreadId: true },
      })
      .catch(() => null);
    return row?.discordThreadId ?? null;
  }

  private async postToTicketThread(
    ticket: DiscordTicketContext,
    payload: Record<string, unknown>,
    options?: { throwOnRateLimit?: boolean },
  ): Promise<void> {
    const config = await this.getActiveConfig();
    if (!config.enabled || !config.webhookUrl) return;

    const threadId = await this.resolveLatestThreadId(ticket);
    const shortId = ticket.id.slice(-6);
    const fallbackThreadName = this.truncate(`[Ticket #${shortId}] ${ticket.title}`, 100);
    const buildPayload = (tid: string | null) =>
      tid ? payload : { ...payload, thread_name: fallbackThreadName };

    const persistThreadIfCreated = async (res: any) => {
      if (res && res.channel_id && !res.__flatFallback && this.prisma?.ticket?.update) {
        await this.prisma.ticket
          .update({
            where: { id: ticket.id },
            data: { discordThreadId: String(res.channel_id) },
          })
          .catch(() => {});
      }
    };

    try {
      const res = await this.sendWebhookPayload(config.webhookUrl, buildPayload(threadId), threadId, {
        ...options,
        throwOnThreadInvalid: Boolean(threadId),
        ticketId: ticket.id,
        eventKind: 'ticket-update',
      });
      if (!threadId) {
        await persistThreadIfCreated(res);
      }
    } catch (err) {
      if (err instanceof DiscordThreadInvalidError) {
        this.logger.warn(`Clearing invalid discordThreadId for ticket ${ticket.id} and re-posting.`);
        if (this.prisma?.ticket?.update) {
          await this.prisma.ticket
            .update({
              where: { id: ticket.id },
              data: { discordThreadId: null },
            })
            .catch(() => {});
        }
        const repostRes = await this.sendWebhookPayload(
          config.webhookUrl,
          buildPayload(null),
          null,
          { ...options, ticketId: ticket.id, eventKind: 'ticket-update' },
        );
        await persistThreadIfCreated(repostRes);
        return;
      }
      throw err;
    }
  }

  async deliverTicketCreated(
    ticket: DiscordTicketContext,
    options?: { throwOnRateLimit?: boolean },
  ): Promise<{ discordThreadId?: string } | null> {
    const config = await this.getActiveConfig();
    if (!config.enabled || !config.webhookUrl) return null;

    const frontendUrl = this.getFrontendUrl();
    const adminUrl = `${frontendUrl}/admin?ticketId=${ticket.id}`;
    const portalUrl = `${frontendUrl}/portal?ticketId=${ticket.id}`;

    const creatorDisplay = ticket.creatorName
      ? `${this.sanitizeText(ticket.creatorName, config.redactPii, true)} (${this.sanitizeEmail(ticket.creatorEmail || '', config.redactPii)})`
      : this.sanitizeEmail(ticket.creatorEmail || 'Customer', config.redactPii);

    const assigneeDisplay = ticket.assigneeName || 'Unassigned (Triage Queue)';

    const shortId = ticket.id.slice(-6);
    const threadName = this.truncate(`[Ticket #${shortId}] ${ticket.title}`, 100);
    const description = ticket.description
      ? this.truncate(this.sanitizeText(ticket.description, config.redactPii), 280)
      : 'No description provided.';

    const fields = [
      { name: 'Status', value: ticket.status, inline: true },
      { name: 'Priority', value: ticket.priority, inline: true },
      { name: 'Department', value: ticket.department, inline: true },
      { name: 'Assignee', value: this.truncate(assigneeDisplay, 1024), inline: true },
      { name: 'Requester', value: this.truncate(creatorDisplay, 1024), inline: false },
      ...(ticket.attachmentName
        ? [
            {
              name: 'Attachment',
              value: `📎 ${this.truncate(this.sanitizeText(ticket.attachmentName, config.redactPii), 256)}`,
              inline: true,
            },
          ]
        : []),
      {
        name: 'Quick Links',
        value: `[Open in Admin Portal ↗](${adminUrl}) • [Open in Customer Portal ↗](${portalUrl})`,
        inline: false,
      },
    ];

    const embed = {
      title: this.truncate(`[Ticket #${shortId}] ${ticket.title}`, 256),
      description,
      color: this.getPriorityColor(ticket.priority),
      fields,
      footer: { text: 'TicketSupport Incident & Dispatch Bot' },
      timestamp: new Date().toISOString(),
    };

    const payload: Record<string, unknown> = {
      username: 'TicketSupport System',
      allowed_mentions: { parse: [] },
      embeds: [embed],
    };

    if (!ticket.discordThreadId) {
      payload.thread_name = threadName;
    }
    if (this.isRoutinePriority(ticket.priority)) {
      payload.flags = 4096;
    }

    const result = await this.sendWebhookPayload(
      config.webhookUrl,
      payload,
      ticket.discordThreadId,
      { ...options, ticketId: ticket.id, eventKind: 'ticket-created' },
    );

    if (result && result.channel_id && !result.__flatFallback) {
      const createdThreadId = String(result.channel_id);
      if (!ticket.discordThreadId && this.prisma?.ticket?.update) {
        await this.prisma.ticket
          .update({
            where: { id: ticket.id },
            data: { discordThreadId: createdThreadId },
          })
          .catch(() => {});
      }
      return { discordThreadId: createdThreadId };
    }

    return null;
  }

  private async deliverTicketAssigned(
    ticket: DiscordTicketContext,
    actorName?: string,
    options?: { throwOnRateLimit?: boolean },
  ): Promise<void> {
    const config = await this.getActiveConfig();
    if (!config.enabled || !config.webhookUrl) return;

    const assignee = ticket.assigneeName || 'Unassigned';
    const actor = actorName || 'System';
    const frontendUrl = this.getFrontendUrl();
    const adminUrl = `${frontendUrl}/admin?ticketId=${ticket.id}`;

    await this.postToTicketThread(
      ticket,
      {
        username: 'TicketSupport System',
        allowed_mentions: { parse: [] },
        ...(this.isRoutinePriority(ticket.priority) ? { flags: SUPPRESS_NOTIFICATIONS_FLAG } : {}),
        embeds: [
          {
            title: this.truncate(`👤 [Ticket #${ticket.id.slice(-6)}] Assignment Updated`, 256),
            description: `Ticket **${this.escapeMarkdown(this.truncate(ticket.title, 120))}** was assigned to **${this.escapeMarkdown(assignee)}** by **${this.escapeMarkdown(actor)}**.`,
            color: 0x3b82f6,
            fields: [
              { name: 'Assignee', value: this.truncate(assignee, 1024), inline: true },
              { name: 'Priority', value: ticket.priority, inline: true },
              { name: 'Department', value: ticket.department, inline: true },
              { name: 'Quick Link', value: `[Open in Admin Portal ↗](${adminUrl})`, inline: false },
            ],
            footer: { text: 'TicketSupport Incident & Dispatch Bot' },
            timestamp: new Date().toISOString(),
          },
        ],
      },
      options,
    );
  }

  private async deliverTicketStatusChanged(
    ticket: DiscordTicketContext,
    oldStatus: string,
    newStatus: string,
    actorName?: string,
    options?: { throwOnRateLimit?: boolean },
  ): Promise<void> {
    const config = await this.getActiveConfig();
    if (!config.enabled || !config.webhookUrl) return;

    const actor = actorName || 'System';
    const frontendUrl = this.getFrontendUrl();
    const adminUrl = `${frontendUrl}/admin?ticketId=${ticket.id}`;
    const portalUrl = `${frontendUrl}/portal?ticketId=${ticket.id}`;

    await this.postToTicketThread(
      ticket,
      {
        username: 'TicketSupport System',
        allowed_mentions: { parse: [] },
        ...(this.isRoutinePriority(ticket.priority) ? { flags: SUPPRESS_NOTIFICATIONS_FLAG } : {}),
        embeds: [
          {
            title: this.truncate(`🔄 [Ticket #${ticket.id.slice(-6)}] Status: ${oldStatus} → ${newStatus}`, 256),
            description: `Ticket **${this.escapeMarkdown(this.truncate(ticket.title, 120))}** transitioned from **${oldStatus}** to **${newStatus}**.`,
            color: this.getPriorityColor(ticket.priority),
            fields: [
              { name: 'Transition', value: `${oldStatus} → ${newStatus}`, inline: true },
              { name: 'Priority', value: ticket.priority, inline: true },
              { name: 'Updated By', value: this.truncate(actor, 1024), inline: true },
              {
                name: 'Quick Links',
                value: `[Open in Admin Portal ↗](${adminUrl}) • [Open in Customer Portal ↗](${portalUrl})`,
                inline: false,
              },
            ],
            footer: { text: 'TicketSupport Incident & Dispatch Bot' },
            timestamp: new Date().toISOString(),
          },
        ],
      },
      options,
    );
  }

  private async deliverTicketResolved(
    ticket: DiscordTicketContext,
    resolvedBy?: { fullName?: string; email?: string },
    options?: { throwOnRateLimit?: boolean },
  ): Promise<void> {
    const config = await this.getActiveConfig();
    if (!config.enabled || !config.webhookUrl) return;

    const frontendUrl = this.getFrontendUrl();
    const adminUrl = `${frontendUrl}/admin?ticketId=${ticket.id}`;
    const portalUrl = `${frontendUrl}/portal?ticketId=${ticket.id}`;

    const resolverDisplay = resolvedBy?.fullName || 'Support Team';

    const embed = {
      title: this.truncate(`✅ [Ticket #${ticket.id.slice(-6)}] Resolved: ${ticket.title}`, 256),
      color: 0x10b981,
      fields: [
        { name: 'Status', value: 'RESOLVED', inline: true },
        { name: 'Priority', value: ticket.priority, inline: true },
        { name: 'Resolved By', value: this.truncate(resolverDisplay, 1024), inline: true },
        {
          name: 'Quick Links',
          value: `[View Resolution in Admin ↗](${adminUrl}) • [View in Customer Portal ↗](${portalUrl})`,
          inline: false,
        },
      ],
      footer: { text: 'TicketSupport Incident & Dispatch Bot' },
      timestamp: new Date().toISOString(),
    };

    await this.postToTicketThread(
      ticket,
      {
        username: 'TicketSupport System',
        allowed_mentions: { parse: [] },
        embeds: [embed],
      },
      options,
    );
  }

  private async deliverInternalNote(
    ticket: DiscordTicketContext,
    authorName: string,
    snippet: string,
    options?: { throwOnRateLimit?: boolean },
  ): Promise<void> {
    await this.deliverTicketComment(ticket, authorName, 'AGENT', snippet, true, null, options);
  }

  private async deliverTicketComment(
    ticket: DiscordTicketContext,
    authorName: string,
    authorRole: string | undefined,
    snippet: string,
    isInternal: boolean,
    attachmentName?: string | null,
    options?: { throwOnRateLimit?: boolean },
    bundledMessages?: DiscordBundledMessage[],
    totalCount?: number,
  ): Promise<void> {
    const config = await this.getActiveConfig();
    if (!config.enabled || !config.webhookUrl) return;

    const isCustomer = authorRole === 'CUSTOMER';
    const safeAuthor = isCustomer
      ? this.sanitizeText(authorName, config.redactPii, true)
      : authorName;
    const effectiveCount = totalCount ?? bundledMessages?.length ?? 1;
    const isMulti = effectiveCount > 1 && bundledMessages && bundledMessages.length > 1;
    const safeSnippet = this.truncate(this.sanitizeText(snippet, config.redactPii), 1000);
    const frontendUrl = this.getFrontendUrl();
    const adminUrl = `${frontendUrl}/admin?ticketId=${ticket.id}`;

    const shortId = ticket.id.slice(-6);
    const title = isMulti
      ? isInternal
        ? `📝 [Ticket #${shortId}] ${effectiveCount} Internal Staff Notes`
        : isCustomer
          ? `💬 [Ticket #${shortId}] ${effectiveCount} Customer Replies`
          : `💬 [Ticket #${shortId}] ${effectiveCount} Support Replies`
      : isInternal
        ? `📝 [Ticket #${shortId}] Internal Staff Note`
        : isCustomer
          ? `💬 [Ticket #${shortId}] Customer Reply`
          : `💬 [Ticket #${shortId}] Support Reply`;

    let description = safeSnippet || (attachmentName ? '📎 Attachment uploaded.' : '');
    if (isMulti && bundledMessages) {
      const lines: string[] = [];
      if (effectiveCount > bundledMessages.length) {
        lines.push(`_+${effectiveCount - bundledMessages.length} earlier message(s)_`);
      }
      for (const msg of bundledMessages) {
        const msgAuthor = isCustomer
          ? this.sanitizeText(msg.authorName, config.redactPii, true)
          : msg.authorName;
        const msgText = this.truncate(this.sanitizeText(msg.snippet, config.redactPii), 240);
        const body = msgText || (msg.attachmentName ? '📎 Attachment uploaded.' : '');
        lines.push(`• **${msgAuthor}**: ${body}`);
      }
      description = this.truncate(lines.join('\n'), 3500);
    }

    await this.postToTicketThread(
      ticket,
      {
        username: 'TicketSupport System',
        allowed_mentions: { parse: [] },
        ...(this.isRoutinePriority(ticket.priority) ? { flags: SUPPRESS_NOTIFICATIONS_FLAG } : {}),
        embeds: [
          {
            title: this.truncate(title, 256),
            description,
            color: isInternal ? 0x8b5cf6 : isCustomer ? 0xf59e0b : 0x0ea5e9,
            fields: [
              { name: 'Author', value: this.truncate(safeAuthor, 1024), inline: true },
              { name: 'Status', value: ticket.status, inline: true },
              { name: 'Priority', value: ticket.priority, inline: true },
              ...(attachmentName
                ? [
                    {
                      name: 'Attachment',
                      value: `📎 ${this.truncate(this.sanitizeText(attachmentName, config.redactPii), 256)}`,
                      inline: true,
                    },
                  ]
                : []),
              { name: 'Quick Link', value: `[Open in Admin Portal ↗](${adminUrl})`, inline: false },
            ],
            footer: {
              text: isInternal
                ? 'Internal Note (Not visible to customer)'
                : isCustomer
                  ? 'Customer Portal Reply'
                  : 'Public Staff Reply',
            },
            timestamp: new Date().toISOString(),
          },
        ],
      },
      options,
    );
  }

  private async deliverSlaAlert(
    alert: DiscordSlaAlertContext,
    options?: { throwOnRateLimit?: boolean },
  ): Promise<void> {
    const config = await this.getActiveConfig();
    if (!config.enabled || !config.webhookUrl) return;

    const frontendUrl = this.getFrontendUrl();
    const adminUrl = `${frontendUrl}/admin?ticketId=${alert.ticketId}`;
    const isBreach = alert.type === 'SLA_BREACHED';

    const embed = {
      title: this.truncate(
        isBreach
          ? `🚨 [SLA BREACH] Ticket #${alert.ticketId.slice(-6)} - ${alert.targetType}`
          : `⚠️ [SLA WARNING] Ticket #${alert.ticketId.slice(-6)} - 75% Elapsed`,
        256,
      ),
      description: this.truncate(
        `Ticket: **${alert.ticketTitle}**\nThe ${alert.targetType} target deadline is ${isBreach ? 'breached' : 'approaching'}.`,
        4096,
      ),
      color: isBreach ? 0xef4444 : 0xf97316,
      fields: [
        { name: 'Priority', value: alert.priority, inline: true },
        { name: 'Department', value: alert.department, inline: true },
        {
          name: 'Assignee',
          value: alert.assigneeName
            ? this.sanitizeText(alert.assigneeName, config.redactPii, true)
            : 'Unassigned (Triage Queue)',
          inline: true,
        },
        {
          name: 'Deadline',
          value: new Date(alert.dueAt).toUTCString(),
          inline: false,
        },
        {
          name: 'Action',
          value: `[Take Immediate Action in Admin Portal ↗](${adminUrl})`,
          inline: false,
        },
      ],
      footer: { text: 'TicketSupport SLA Monitoring Engine' },
      timestamp: new Date().toISOString(),
    };

    const flags =
      !isBreach && this.isRoutinePriority(alert.priority) ? SUPPRESS_NOTIFICATIONS_FLAG : undefined;

    const slaPayload: Record<string, unknown> = {
      username: 'TicketSupport SLA Bot',
      allowed_mentions: { parse: [] },
      ...(flags ? { flags } : {}),
      embeds: [embed],
    };

    const ticketContext: DiscordTicketContext = {
      id: alert.ticketId,
      title: alert.ticketTitle,
      priority: alert.priority,
      department: alert.department,
      status: 'OPEN',
      discordThreadId: alert.discordThreadId,
      assigneeName: alert.assigneeName,
    };

    await this.postToTicketThread(ticketContext, slaPayload, options);
  }
}
