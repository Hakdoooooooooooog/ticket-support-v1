import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DiscordIntegrationService } from '../../../src/integrations/discord/discord-integration.service.js';
import { ConfigService } from '@nestjs/config';
import { SettingsService } from '../../../src/settings/settings.service.js';

describe('DiscordIntegrationService', () => {
  let service: DiscordIntegrationService;
  let configService: ConfigService;
  let settingsService: SettingsService;
  let mockPrisma: any;
  let originalFetch: typeof global.fetch;
  let originalMockMode: string | undefined;

  beforeEach(() => {
    originalFetch = global.fetch;
    originalMockMode = process.env.DISCORD_MOCK_MODE;
    delete process.env.DISCORD_MOCK_MODE;

    configService = {
      get: vi.fn((key: string) => {
        if (key === 'FRONTEND_URL') return 'http://localhost:3000';
        return undefined;
      }),
    } as unknown as ConfigService;

    settingsService = {
      getSettings: vi.fn().mockResolvedValue({
        discordEnabled: true,
        discordWebhookUrl: 'https://discord.com/api/webhooks/123/xyz',
        discordRedactPii: false,
      }),
    } as unknown as SettingsService;

    mockPrisma = {
      ticket: {
        findUnique: vi.fn().mockResolvedValue({ discordThreadId: null }),
        update: vi.fn().mockResolvedValue({}),
      },
    };

    service = new DiscordIntegrationService(configService, settingsService, mockPrisma);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    if (originalMockMode === undefined) {
      delete process.env.DISCORD_MOCK_MODE;
    } else {
      process.env.DISCORD_MOCK_MODE = originalMockMode;
    }
  });

  it('no-ops when discord integration is disabled', async () => {
    vi.mocked(settingsService.getSettings).mockResolvedValue({
      discordEnabled: false,
      discordWebhookUrl: null,
      discordRedactPii: false,
    } as any);

    global.fetch = vi.fn();

    const res = await service.notifyTicketCreated({
      id: 'ticket-1',
      title: 'Server down',
      status: 'OPEN',
      priority: 'URGENT',
      department: 'TECHNICAL_SUPPORT',
    });

    expect(res).toBeNull();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('sends rich embed with deep links on ticket creation', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({ id: 'msg-123', channel_id: 'chan-123' }),
    });
    global.fetch = mockFetch;

    const res = await service.notifyTicketCreated({
      id: 'ticket-99',
      title: 'Database connection failed',
      description: 'The replica went offline',
      status: 'OPEN',
      priority: 'URGENT',
      department: 'TECHNICAL_SUPPORT',
      creatorEmail: 'user@example.com',
      creatorName: 'John Doe',
      assigneeName: 'Agent Smith',
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = mockFetch.mock.calls[0];
    expect(calledUrl).toContain('https://discord.com/api/webhooks/123/xyz?wait=true');

    const body = JSON.parse(calledInit.body);
    expect(body.embeds[0].title).toBe('[Ticket #ket-99] Database connection failed');
    expect(body.embeds[0].color).toBe(0xef4444); // Urgent red
    expect(body.allowed_mentions).toEqual({ parse: [] });
    expect(body.flags).toBeUndefined();
    expect(body.thread_name.length).toBeLessThanOrEqual(100);
    expect(body.embeds[0].fields.some((f: any) => f.value.includes('/admin?ticketId=ticket-99'))).toBe(true);
    expect(res).toEqual({ discordThreadId: 'chan-123' });
    expect(mockPrisma.ticket.update).toHaveBeenCalledWith({
      where: { id: 'ticket-99' },
      data: { discordThreadId: 'chan-123' },
    });
  });

  it('masks PII in Discord embeds when discordRedactPii is enabled', async () => {
    vi.mocked(settingsService.getSettings).mockResolvedValue({
      discordEnabled: true,
      discordWebhookUrl: 'https://discord.com/api/webhooks/123/xyz',
      discordRedactPii: true,
    } as any);

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({ id: 'msg-123', channel_id: 'chan-123' }),
    });
    global.fetch = mockFetch;

    await service.notifyTicketCreated({
      id: 'ticket-99',
      title: 'Billing question',
      status: 'OPEN',
      priority: 'LOW',
      department: 'GENERAL',
      creatorEmail: 'alice@company.com',
      creatorName: 'Alice Walker',
      assigneeName: 'Bob Builder',
    });

    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    const requesterField = body.embeds[0].fields.find((f: any) => f.name === 'Requester');
    expect(requesterField.value).toContain('a***@company.com');
    expect(requesterField.value).toContain('A***');
  });

  it('retries request once on 429 Too Many Requests', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: new Headers({ 'retry-after': '0.01' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: vi.fn().mockResolvedValue({ id: 'msg-retry' }),
      });

    global.fetch = mockFetch;

    await service.notifyTicketResolved({
      id: 'ticket-1',
      title: 'Issue fixed',
      status: 'RESOLVED',
      priority: 'MEDIUM',
      department: 'TECHNICAL_SUPPORT',
    });

    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('validates webhook URL via GET and accepts type === 1', async () => {
    const invalid = await service.validateWebhookUrl('https://example.com/hook');
    expect(invalid.valid).toBe(false);

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({ type: 1, channel_id: 'ch-1', name: 'Support Hook' }),
    });
    const valid = await service.validateWebhookUrl('https://discord.com/api/webhooks/123/xyz');
    expect(valid).toEqual({
      valid: true,
      type: 1,
      channelId: 'ch-1',
      webhookName: 'Support Hook',
    });

    const mismatch = await service.validateWebhookUrl(
      'https://discord.com/api/webhooks/123/xyz',
      '999999999999999999',
    );
    expect(mismatch.valid).toBe(false);
    expect(mismatch.reason).toContain('does not match configured Target Channel ID');

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({ type: 2 }),
    });
    const wrongType = await service.validateWebhookUrl('https://discord.com/api/webhooks/123/xyz');
    expect(wrongType.valid).toBe(false);
  });

  it('falls back to flat message on 400 when webhook channel is not a Forum channel', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 400 })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: vi.fn().mockResolvedValue({ id: 'msg-flat', channel_id: 'chan-text' }),
      });
    global.fetch = mockFetch;

    const res = await service.notifyTicketCreated({
      id: 'ticket-flat',
      title: 'Text channel fallback',
      status: 'OPEN',
      priority: 'LOW',
      department: 'GENERAL',
    });

    expect(mockFetch).toHaveBeenCalledTimes(2);
    const secondBody = JSON.parse(mockFetch.mock.calls[1][1].body);
    expect(secondBody.thread_name).toBeUndefined();
    expect(secondBody.flags).toBe(4096); // SUPPRESS_NOTIFICATIONS for LOW priority
    expect(res).toBeNull();
  });

  it('clears stale discordThreadId on 404 and re-posts without thread_id', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 404 })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: vi.fn().mockResolvedValue({ id: 'msg-reposted' }),
      });
    global.fetch = mockFetch;

    await service.notifyTicketAssigned(
      {
        id: 'ticket-stale',
        title: 'Stale thread',
        status: 'IN_PROGRESS',
        priority: 'MEDIUM',
        department: 'GENERAL',
        discordThreadId: 'deleted-thread-999',
        assigneeName: 'Agent Jane',
      },
      'Admin User',
    );

    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls[0][0]).toContain('thread_id=deleted-thread-999');
    expect(mockFetch.mock.calls[1][0]).not.toContain('thread_id=');
    expect(mockPrisma.ticket.update).toHaveBeenCalledWith({
      where: { id: 'ticket-stale' },
      data: { discordThreadId: null },
    });
  });

  it('skips network fetch in DISCORD_MOCK_MODE=true', async () => {
    process.env.DISCORD_MOCK_MODE = 'true';
    const mockFetch = vi.fn();
    global.fetch = mockFetch;

    const res = await service.sendTestWebhook('https://discord.com/api/webhooks/123/xyz');
    expect(mockFetch).not.toHaveBeenCalled();
    expect(res.mocked).toBe(true);
    expect(res.success).toBe(true);
  });

  it('debounces and coalesces rapid comment bursts in BullMQ queue', async () => {
    const existingRemove = vi.fn().mockResolvedValue(undefined);
    const mockQueue = {
      getJob: vi
        .fn()
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          getState: vi.fn().mockResolvedValue('delayed'),
          remove: existingRemove,
          data: {
            kind: 'ticket-comment',
            authorName: 'Jane Doe',
            snippet: 'First message',
            bundledMessages: [{ authorName: 'Jane Doe', snippet: 'First message', attachmentName: null }],
            totalCount: 1,
          },
        }),
      add: vi.fn().mockResolvedValue({ id: 'discord-comment-ticket-burst-customer' }),
    };

    const queuedService = new DiscordIntegrationService(
      configService,
      settingsService,
      mockPrisma,
      mockQueue as any,
    );

    const ticket = {
      id: 'ticket-burst',
      title: 'Burst Ticket',
      status: 'OPEN',
      priority: 'HIGH',
      department: 'TECHNICAL_SUPPORT',
    };

    await queuedService.notifyTicketComment({
      ticket,
      authorName: 'Jane Doe',
      authorRole: 'CUSTOMER',
      snippet: 'First message',
      isInternal: false,
    });

    await queuedService.notifyTicketComment({
      ticket,
      authorName: 'Jane Doe',
      authorRole: 'CUSTOMER',
      snippet: 'Second message',
      isInternal: false,
    });

    expect(existingRemove).toHaveBeenCalledTimes(1);
    expect(mockQueue.add).toHaveBeenLastCalledWith(
      'ticket-comment',
      expect.objectContaining({
        totalCount: 2,
        bundledMessages: [
          expect.objectContaining({ authorName: 'Jane Doe', snippet: 'First message' }),
          expect.objectContaining({ authorName: 'Jane Doe', snippet: 'Second message' }),
        ],
      }),
      expect.objectContaining({
        jobId: 'discord-comment-ticket-burst-customer',
        delay: 10_000,
      }),
    );
  });

  it('renders a multi-message digest embed when bundledMessages has multiple replies', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({ id: 'msg-digest' }),
    });
    global.fetch = mockFetch;

    await service.processJob({
      kind: 'ticket-comment',
      ticket: {
        id: 'ticket-burst',
        title: 'Burst Ticket',
        status: 'OPEN',
        priority: 'HIGH',
        department: 'TECHNICAL_SUPPORT',
        discordThreadId: 'thread-123',
      },
      authorName: 'Jane Doe',
      authorRole: 'CUSTOMER',
      snippet: 'Msg 7',
      isInternal: false,
      totalCount: 7,
      bundledMessages: [
        { authorName: 'Jane Doe', snippet: 'Msg 3' },
        { authorName: 'Jane Doe', snippet: 'Msg 4' },
        { authorName: 'Jane Doe', snippet: 'Msg 5' },
        { authorName: 'Jane Doe', snippet: 'Msg 6' },
        { authorName: 'Jane Doe', snippet: 'Msg 7' },
      ],
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.embeds[0].title).toBe('💬 [Ticket #-burst] 7 Customer Replies');
    expect(body.embeds[0].description).toContain('_+2 earlier message(s)_');
    expect(body.embeds[0].description).toContain('• **Jane Doe**: Msg 7');
  });

  it('posts sla-alert inside existing thread when ticket has discordThreadId in DB', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({ id: 'msg-sla-thread' }),
    });
    global.fetch = mockFetch;

    (mockPrisma.ticket.findUnique as any).mockResolvedValueOnce({
      discordThreadId: 'thread-existing-999',
    });

    await service.processJob({
      kind: 'sla-alert',
      alert: {
        ticketId: 'ticket-999999',
        ticketTitle: 'Payment gateway timeout',
        priority: 'URGENT',
        department: 'TECHNICAL_SUPPORT',
        type: 'SLA_WARNING',
        targetType: 'Resolution',
        dueAt: '2026-11-14T12:00:00.000Z',
      },
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, requestInit] = mockFetch.mock.calls[0];
    expect(url).toContain('thread_id=thread-existing-999');
    const body = JSON.parse(requestInit.body);
    expect(body.thread_name).toBeUndefined();
    expect(body.embeds[0].title).toContain('SLA WARNING');
  });

  it('includes thread_name on sla-alert when discordThreadId is missing', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({ id: 'msg-sla' }),
    });
    global.fetch = mockFetch;

    await service.processJob({
      kind: 'sla-alert',
      alert: {
        ticketId: 'ticket-123456',
        ticketTitle: 'Checkout outage',
        priority: 'HIGH',
        department: 'TECHNICAL_SUPPORT',
        type: 'SLA_BREACHED',
        targetType: 'First Response',
        dueAt: '2026-11-14T12:00:00.000Z',
        discordThreadId: null,
      },
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const body = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(body.thread_name).toBe('[Ticket #123456] Checkout outage');
  });

  it('retries with thread_name when Discord returns 400 code 220001 for forum webhooks', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 400,
        headers: { get: () => null },
        text: vi
          .fn()
          .mockResolvedValue(
            '{"message": "Webhooks posted to forum channels must have a thread_name or thread_id", "code": 220001}',
          ),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: vi.fn().mockResolvedValue({ id: 'msg-forum-retry' }),
      });
    global.fetch = mockFetch;

    await (service as any).sendWebhookPayload(
      'https://discord.com/api/webhooks/123/abc',
      { embeds: [{ title: 'Forum Fallback Test' }] },
      null,
    );

    expect(mockFetch).toHaveBeenCalledTimes(2);
    const firstBody = JSON.parse(mockFetch.mock.calls[0][1].body);
    const retryBody = JSON.parse(mockFetch.mock.calls[1][1].body);
    expect(firstBody.thread_name).toBeUndefined();
    expect(retryBody.thread_name).toBe('Forum Fallback Test');
  });
});
