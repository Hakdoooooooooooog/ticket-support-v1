import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DiscordIntegrationService } from '../../../src/integrations/discord/discord-integration.service.js';
import { ConfigService } from '@nestjs/config';
import { SettingsService } from '../../../src/settings/settings.service.js';

describe('DiscordIntegrationService', () => {
  let service: DiscordIntegrationService;
  let configService: ConfigService;
  let settingsService: SettingsService;
  let originalFetch: typeof global.fetch;

  beforeEach(() => {
    originalFetch = global.fetch;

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

    service = new DiscordIntegrationService(configService, settingsService);
  });

  afterEach(() => {
    global.fetch = originalFetch;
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
    expect(body.embeds[0].fields.some((f: any) => f.value.includes('/admin?ticketId=ticket-99'))).toBe(true);
    expect(res).toEqual({ discordThreadId: 'msg-123' });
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
});
