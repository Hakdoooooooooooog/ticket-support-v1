import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ConfigService } from '@nestjs/config';
import {
  formatNetworkError,
  isTransientConnectionError,
} from '../../../src/common/utils/error.util.js';
import { StartupTaskRegistry } from '../../../src/common/services/startup-task-registry.service.js';
import { MailService } from '../../../src/mail/mail.service.js';
import { DiscordIntegrationService } from '../../../src/integrations/discord/discord-integration.service.js';
import { WebhookSandboxFeedService } from '../../../src/integrations/discord/webhook-sandbox-feed.service.js';
import { RedisIoAdapter } from '../../../src/realtime/redis-io.adapter.js';

describe('Startup Resilience & Virtual Sandbox Isolation', () => {
  let originalDemoMode: string | undefined;
  let originalFetch: typeof global.fetch;

  beforeEach(() => {
    originalDemoMode = process.env.DEMO_MODE;
    originalFetch = global.fetch;
  });

  afterEach(() => {
    if (originalDemoMode === undefined) delete process.env.DEMO_MODE;
    else process.env.DEMO_MODE = originalDemoMode;
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('unwraps AggregateError into concise single-line diagnostic text', () => {
    const inner = Object.assign(new Error(''), {
      code: 'ECONNREFUSED',
      address: '127.0.0.1',
      port: 6379,
    });
    const agg = new AggregateError([inner], '');
    expect(formatNetworkError(agg)).toBe('ECONNREFUSED 127.0.0.1 6379');
    expect(isTransientConnectionError(agg)).toBe(true);
  });

  it('self-heals deferred startup tasks once database becomes reachable', async () => {
    const registry = new StartupTaskRegistry();
    let attempts = 0;

    registry.register('seed-test', async () => {
      attempts += 1;
      if (attempts === 1) {
        const err = Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), {
          code: 'ECONNREFUSED',
        });
        throw err;
      }
    });

    const firstPass = await registry.runPendingTasks();
    expect(firstPass).toBe(false);
    expect(attempts).toBe(1);

    const secondPass = await registry.runPendingTasks();
    expect(secondPass).toBe(true);
    expect(attempts).toBe(2);

    registry.onModuleDestroy();
  });

  it('isolates MailService in DEMO_MODE=true without opening external transports even when strictThrow is true', async () => {
    process.env.DEMO_MODE = 'true';
    const mockPrisma = { systemSettings: { findUnique: vi.fn() } } as any;
    const mockConfig = { get: vi.fn() } as unknown as ConfigService;
    const mailService = new MailService(mockPrisma, mockConfig);

    const result = await mailService.sendMail({
      to: 'external.user@gmail.com',
      subject: 'Test',
      text: 'Hello',
      strictThrow: true,
    });

    expect(result.delivered).toBe(true);
    expect(result.transport).toBe('demo-sandbox');
    expect(result.messageId).toMatch(/^<sandbox-.*@ticketsupport\.local>$/);
  });

  it('records Discord payloads in WebhookSandboxFeedService with live PII redaction in DEMO_MODE=true without fetch calls', async () => {
    process.env.DEMO_MODE = 'true';
    const fetchSpy = vi.fn();
    global.fetch = fetchSpy;

    const feed = new WebhookSandboxFeedService();
    const mockSettings = {
      getSettings: vi.fn().mockResolvedValue({
        discordEnabled: false,
        discordWebhookUrl: null,
        discordRedactPii: true,
      }),
    };
    const mockConfig = {
      get: vi.fn((k: string) => (k === 'FRONTEND_URL' ? 'http://localhost:3000' : undefined)),
    } as unknown as ConfigService;

    const discord = new DiscordIntegrationService(
      mockConfig,
      mockSettings as any,
      undefined,
      undefined,
      feed,
    );

    const testResult = await discord.sendTestWebhook();
    expect(testResult.success).toBe(true);
    expect(testResult.mocked).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();

    const entries = await feed.listEntries();
    expect(entries).toHaveLength(1);
    expect(entries[0]!.redactPii).toBe(true);
    expect(entries[0]!.description).toContain('[REDACTED_EMAIL]');
  });

  it('guards RedisIoAdapter subClient unsubscribe calls when stream is closed during shutdown', async () => {
    const adapter = new RedisIoAdapter({} as any);
    const mockSubClient = {
      status: 'end',
      punsubscribe: vi
        .fn()
        .mockRejectedValue(
          new Error("Stream isn't writeable and enableOfflineQueue options is false"),
        ),
      unsubscribe: vi
        .fn()
        .mockRejectedValue(
          new Error("Stream isn't writeable and enableOfflineQueue options is false"),
        ),
      disconnect: vi.fn(),
      quit: vi.fn(),
    };

    (adapter as any).guardSubClientUnsubscribe(mockSubClient);
    (adapter as any).subClient = mockSubClient;

    // Fire-and-forget calls made by @socket.io/redis-adapter RedisAdapter.close()
    await expect(mockSubClient.punsubscribe('socket.io#*')).resolves.toBe(0);
    await expect(mockSubClient.unsubscribe(['req', 'res'])).resolves.toBe(0);

    const mockServer = {
      close: (cb?: () => void) => cb?.(),
    } as any;

    await expect(adapter.close(mockServer)).resolves.toBeUndefined();
    expect(mockSubClient.disconnect).toHaveBeenCalledWith(false);
  });
});
