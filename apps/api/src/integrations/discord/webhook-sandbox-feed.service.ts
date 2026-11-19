import { Injectable, Logger, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { RedisCacheService } from '../../common/cache/redis-cache.service.js';
import { CACHE_KEYS, CACHE_TTL_SECONDS } from '../../constants/cache.constants.js';
import { WEBHOOK_SANDBOX_MAX_ENTRIES } from '../../constants/queues.constants.js';

export interface WebhookSandboxEntry {
  id: string;
  ticketId: string | null;
  threadId: string | null;
  threadName: string | null;
  eventKind: string;
  title: string;
  description: string | null;
  color: number | null;
  fields: Array<{ name: string; value: string; inline?: boolean }>;
  footer: string | null;
  redactPii: boolean;
  suppressedNotifications: boolean;
  createdAt: string;
}

/**
 * Stores bounded virtual Discord webhook deliveries in Redis (with automatic
 * in-memory ring-buffer fallback) so demo evaluators can inspect live embeds,
 * thread grouping, and PII redaction without external HTTP calls.
 */
@Injectable()
export class WebhookSandboxFeedService {
  private readonly logger = new Logger(WebhookSandboxFeedService.name);
  private memoryEntries: WebhookSandboxEntry[] = [];

  constructor(@Optional() private readonly redisCache?: RedisCacheService) {}

  async recordPayload(params: {
    payload: Record<string, unknown>;
    ticketId?: string | null;
    threadId?: string | null;
    eventKind?: string;
    redactPii: boolean;
  }): Promise<WebhookSandboxEntry> {
    const embeds = Array.isArray(params.payload.embeds) ? params.payload.embeds : [];
    const primaryEmbed = (embeds[0] || {}) as {
      title?: string;
      description?: string;
      color?: number;
      fields?: Array<{ name?: string; value?: string; inline?: boolean }>;
      footer?: { text?: string };
    };

    const entry: WebhookSandboxEntry = {
      id: `wh-sbx-${randomUUID()}`,
      ticketId: params.ticketId ?? null,
      threadId:
        params.threadId ||
        (params.ticketId ? `sandbox-thread-${params.ticketId.slice(-6)}` : 'sandbox-general'),
      threadName:
        typeof params.payload.thread_name === 'string'
          ? params.payload.thread_name
          : null,
      eventKind: params.eventKind || 'webhook-event',
      title: String(primaryEmbed.title || 'Webhook Event'),
      description: primaryEmbed.description ? String(primaryEmbed.description) : null,
      color: typeof primaryEmbed.color === 'number' ? primaryEmbed.color : null,
      fields: Array.isArray(primaryEmbed.fields)
        ? primaryEmbed.fields.map((f) => ({
            name: String(f.name || ''),
            value: String(f.value || ''),
            ...(typeof f.inline === 'boolean' ? { inline: f.inline } : {}),
          }))
        : [],
      footer: primaryEmbed.footer?.text ? String(primaryEmbed.footer.text) : null,
      redactPii: params.redactPii,
      suppressedNotifications: params.payload.flags === 4096,
      createdAt: new Date().toISOString(),
    };

    const existing = await this.listEntries();
    const updated = [entry, ...existing].slice(0, WEBHOOK_SANDBOX_MAX_ENTRIES);
    this.memoryEntries = updated;

    if (this.redisCache) {
      await this.redisCache
        .setRaw(
          CACHE_KEYS.WEBHOOK_SANDBOX_FEED,
          JSON.stringify(updated),
          CACHE_TTL_SECONDS.WEBHOOK_SANDBOX_FEED,
        )
        .catch(() => undefined);
    }

    return entry;
  }

  async listEntries(): Promise<WebhookSandboxEntry[]> {
    if (this.redisCache) {
      try {
        const raw = await this.redisCache.getRaw(CACHE_KEYS.WEBHOOK_SANDBOX_FEED);
        if (raw) {
          const parsed = JSON.parse(raw) as WebhookSandboxEntry[];
          if (Array.isArray(parsed)) {
            this.memoryEntries = parsed.slice(0, WEBHOOK_SANDBOX_MAX_ENTRIES);
            return this.memoryEntries;
          }
        }
      } catch (err) {
        this.logger.warn(`Failed to parse sandbox webhook feed cache: ${String(err)}`);
      }
    }
    return this.memoryEntries;
  }

  async clear(): Promise<void> {
    this.memoryEntries = [];
    if (this.redisCache) {
      await this.redisCache.evict([CACHE_KEYS.WEBHOOK_SANDBOX_FEED]).catch(() => undefined);
    }
  }
}
