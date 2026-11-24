import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ConfigService } from '@nestjs/config';
import {
  formatNetworkError,
  isTransientConnectionError,
  reportDependencyOutage,
  reportDependencyRecovery,
  resetDependencyOutageState,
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
    resetDependencyOutageState();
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

  it('strips multiline Prisma code frames and local file paths in formatNetworkError', () => {
    const prismaFrame = new Error(
      [
        'Invalid `this.prisma.auditSettings.upsert()` invocation in',
        'C:\\repo\\apps\\api\\src\\audit\\audit.service.ts:100:37',
        '',
        '   98 private async ensureSettingsRow(): Promise<void> {',
        '  → 100   await this.prisma.auditSettings.upsert();',
        'Can\'t reach database server at `localhost:5432`',
      ].join('\n'),
    );
    const formatted = formatNetworkError(prismaFrame);
    expect(formatted).not.toContain('\n');
    expect(formatted).not.toContain('audit.service.ts');
    expect(formatted).toContain("Can't reach database server");
    expect(isTransientConnectionError(prismaFrame)).toBe(true);
  });

  it('halts StartupTaskRegistry pass on first transient DB outage, deduplicates logs, and recovers once DB returns', async () => {
    const registry = new StartupTaskRegistry();
    const warnSpy = vi.spyOn((registry as any).logger, 'warn').mockImplementation(() => {});
    const logSpy = vi.spyOn((registry as any).logger, 'log').mockImplementation(() => {});
    const firstTask = vi.fn().mockRejectedValue(
      new Error('Invalid `this.prisma.auditSettings.upsert()` invocation\nCan\'t reach database server'),
    );
    const secondTask = vi.fn().mockResolvedValue(undefined);

    registry.register('first-task', firstTask);
    registry.register('second-task', secondTask);

    expect(await registry.runPendingTasks()).toBe(false);
    expect(firstTask).toHaveBeenCalledTimes(1);
    // Must break out of the pass immediately instead of flooding remaining queries
    expect(secondTask).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledTimes(1);

    // Subsequent failing pass while still down does not spam duplicate warnings
    expect(await registry.runPendingTasks()).toBe(false);
    expect(warnSpy).toHaveBeenCalledTimes(1);

    // Database recovers -> both tasks complete and recovery is logged once
    firstTask.mockResolvedValueOnce(undefined);
    expect(await registry.runPendingTasks()).toBe(true);
    expect(secondTask).toHaveBeenCalledTimes(1);
    expect(logSpy).toHaveBeenCalledTimes(1);

    registry.onModuleDestroy();
  });

  it('deduplicates process-wide dependency outage warnings and re-arms after recovery', () => {
    const warnA = vi.fn();
    const warnB = vi.fn();
    const logA = vi.fn();

    expect(reportDependencyOutage('redis', { warn: warnA }, 'Redis down')).toBe(true);
    expect(reportDependencyOutage('redis', { warn: warnB }, 'Redis down again')).toBe(false);
    expect(warnA).toHaveBeenCalledTimes(1);
    expect(warnB).not.toHaveBeenCalled();

    expect(reportDependencyRecovery('redis', { log: logA }, 'Redis restored')).toBe(true);
    expect(logA).toHaveBeenCalledTimes(1);

    expect(reportDependencyOutage('redis', { warn: warnB }, 'Redis down once more')).toBe(true);
    expect(warnB).toHaveBeenCalledTimes(1);
  });
});
