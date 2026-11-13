import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ConfigService } from '@nestjs/config';
import {
  DiscordIntegrationService,
  DiscordRateLimitError,
} from '../../../src/integrations/discord/discord-integration.service.js';
import { DiscordDeliveryProcessor } from '../../../src/integrations/discord/discord-delivery.processor.js';

describe('DiscordIntegrationService & Processor Edge Cases', () => {
  let configService: ConfigService;
  let settingsService: {
    getSettings: ReturnType<typeof vi.fn>;
  };
  let mockPrisma: any;
  let originalFetch: typeof global.fetch;
  let originalMockMode: string | undefined;
  let originalEnvWebhook: string | undefined;

  beforeEach(() => {
    originalFetch = global.fetch;
    originalMockMode = process.env.DISCORD_MOCK_MODE;
    originalEnvWebhook = process.env.DISCORD_WEBHOOK_URL;
    delete process.env.DISCORD_MOCK_MODE;
    delete process.env.DISCORD_WEBHOOK_URL;

    configService = {
      get: vi.fn((key: string) => {
        if (key === 'FRONTEND_URL') return 'https://support.example.com/';
        return undefined;
      }),
    } as unknown as ConfigService;

    settingsService = {
      getSettings: vi.fn().mockResolvedValue({
        discordEnabled: true,
        discordWebhookUrl: 'https://discord.com/api/webhooks/123456789012345678/live-token',
        discordChannelId: '987654321098765432',
        discordRedactPii: false,
      }),
    };

    mockPrisma = {
      ticket: {
        findUnique: vi.fn().mockResolvedValue({ discordThreadId: null }),
        update: vi.fn().mockResolvedValue({}),
      },
    };
  });

  afterEach(() => {
    global.fetch = originalFetch;
    if (originalMockMode === undefined) delete process.env.DISCORD_MOCK_MODE;
    else process.env.DISCORD_MOCK_MODE = originalMockMode;
    if (originalEnvWebhook === undefined) delete process.env.DISCORD_WEBHOOK_URL;
    else process.env.DISCORD_WEBHOOK_URL = originalEnvWebhook;
  });

  describe('Webhook URL & Channel ID Validation', () => {
    it('rejects non-Discord hosts, HTTP URLs, and non-200 or network failures', async () => {
      const service = new DiscordIntegrationService(configService, settingsService as any, mockPrisma);

      expect((await service.validateWebhookUrl('http://discord.com/api/webhooks/123/abc')).valid).toBe(false);
      expect((await service.validateWebhookUrl('https://evil.com/api/webhooks/123/abc')).valid).toBe(false);

      global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 404 });
      const notFound = await service.validateWebhookUrl('https://discord.com/api/webhooks/123/abc');
      expect(notFound.valid).toBe(false);
      expect(notFound.reason).toContain('HTTP 404');

      global.fetch = vi.fn().mockRejectedValue(
        Object.assign(new Error('fetch failed'), { cause: { code: 'ENOTFOUND' } }),
      );
      const netErr = await service.validateWebhookUrl('https://discord.com/api/webhooks/123/abc');
      expect(netErr.valid).toBe(false);
      expect(netErr.reason).toContain('ENOTFOUND');
    });

    it('accepts legacy discordapp.com webhooks and rejects non-Incoming webhook types', async () => {
      const service = new DiscordIntegrationService(configService, settingsService as any, mockPrisma);

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: vi.fn().mockResolvedValue({ type: 1, channel_id: '987654321098765432', name: 'Triage' }),
      });
      const legacy = await service.validateWebhookUrl(
        'https://discordapp.com/api/webhooks/123456789012345678/abc',
        '987654321098765432',
      );
      expect(legacy.valid).toBe(true);
      expect(legacy.webhookName).toBe('Triage');

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: vi.fn().mockResolvedValue({ type: 3, channel_id: '987654321098765432' }),
      });
      const appHook = await service.validateWebhookUrl('https://discord.com/api/webhooks/123/abc');
      expect(appHook.valid).toBe(false);
      expect(appHook.reason).toContain('type 1');
    });

    it('blocks sendTestWebhook when expected channelId mismatches Discord channel_id', async () => {
      const service = new DiscordIntegrationService(configService, settingsService as any, mockPrisma);

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: vi.fn().mockResolvedValue({ type: 1, channel_id: '111111111111111111', name: 'Wrong' }),
      });

      const res = await service.sendTestWebhook(
        'https://discord.com/api/webhooks/123456789012345678/abc',
        '987654321098765432',
      );
      expect(res.success).toBe(false);
      expect(res.message).toContain('does not match configured Target Channel ID');
      expect(global.fetch).toHaveBeenCalledTimes(1); // Only GET, never POST
    });

    it('treats dummy 000000000000000000 webhook URLs as mock mode without network calls', async () => {
      const service = new DiscordIntegrationService(configService, settingsService as any, mockPrisma);
      global.fetch = vi.fn();

      const res = await service.sendTestWebhook(
        'https://discord.com/api/webhooks/000000000000000000/mock-token',
      );
      expect(global.fetch).not.toHaveBeenCalled();
      expect(res.success).toBe(true);
      expect(res.mocked).toBe(true);
    });
  });

  describe('Forum Threading, Fallbacks, & Concrete Embed Content', () => {
    it('truncates thread_name to <= 100 chars and includes Status + Quick Links on creation', async () => {
      const service = new DiscordIntegrationService(configService, settingsService as any, mockPrisma);
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: vi.fn().mockResolvedValue({ id: 'msg-1', channel_id: 'thread-555' }),
      });

      const longTitle = 'A'.repeat(180);
      const res = await service.notifyTicketCreated({
        id: 'ticket-abc123',
        title: longTitle,
        description: 'B'.repeat(500),
        status: 'OPEN',
        priority: 'HIGH',
        department: 'INFRASTRUCTURE',
        creatorEmail: 'jane@acme.com',
        creatorName: 'Jane Doe',
        assigneeName: null,
      });

      expect(res).toEqual({ discordThreadId: 'thread-555' });
      const [url, init] = (global.fetch as any).mock.calls[0];
      expect(url).toContain('wait=true');
      const body = JSON.parse(init.body);
      expect(body.thread_name.length).toBeLessThanOrEqual(100);
      expect(body.flags).toBeUndefined(); // HIGH priority should NOT suppress notifications
      expect(body.allowed_mentions).toEqual({ parse: [] });
      expect(body.embeds[0].fields.some((f: any) => f.name === 'Status' && f.value === 'OPEN')).toBe(true);
      expect(
        body.embeds[0].fields.some(
          (f: any) =>
            f.name === 'Quick Links' &&
            f.value.includes('https://support.example.com/admin?ticketId=ticket-abc123') &&
            f.value.includes('https://support.example.com/portal?ticketId=ticket-abc123'),
        ),
      ).toBe(true);
    });

    it('reuses persisted discordThreadId across assignment, status change, internal note, and resolution', async () => {
      const service = new DiscordIntegrationService(configService, settingsService as any, mockPrisma);
      mockPrisma.ticket.findUnique.mockResolvedValue({ discordThreadId: 'thread-777' });
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: vi.fn().mockResolvedValue({ id: 'msg-reply', channel_id: 'thread-777' }),
      });

      const baseTicket = {
        id: 'ticket-777',
        title: 'VPN Gateway Timeout',
        status: 'IN_PROGRESS',
        priority: 'MEDIUM',
        department: 'NETWORKING',
        assigneeName: 'Alex Agent',
      };

      await service.notifyTicketAssigned(baseTicket, 'Admin User');
      await service.notifyTicketStatusChanged(baseTicket, 'OPEN', 'IN_PROGRESS', 'Alex Agent');
      await service.notifyInternalNote(baseTicket, 'Alex Agent', 'Checking firewall logs for @everyone');
      await service.notifyTicketResolved({ ...baseTicket, status: 'RESOLVED' }, { fullName: 'Alex Agent' });

      expect(global.fetch).toHaveBeenCalledTimes(4);
      for (const [calledUrl, init] of (global.fetch as any).mock.calls) {
        expect(calledUrl).toContain('thread_id=thread-777');
        expect(calledUrl).toContain('wait=true');
        const body = JSON.parse(init.body);
        expect(body.allowed_mentions).toEqual({ parse: [] });
        expect(body.thread_name).toBeUndefined();
      }

      // Routine MEDIUM priority suppresses push notifications on assignment, status, and internal note
      expect(JSON.parse((global.fetch as any).mock.calls[0][1].body).flags).toBe(4096);
      expect(JSON.parse((global.fetch as any).mock.calls[1][1].body).flags).toBe(4096);
      expect(JSON.parse((global.fetch as any).mock.calls[2][1].body).flags).toBe(4096);

      // Assignment, status, and internal note embeds carry concrete fields and deep links
      const assignEmbed = JSON.parse((global.fetch as any).mock.calls[0][1].body).embeds[0];
      expect(assignEmbed.fields.some((f: any) => f.name === 'Assignee' && f.value === 'Alex Agent')).toBe(true);
      expect(assignEmbed.fields.some((f: any) => f.name === 'Quick Link')).toBe(true);

      const statusEmbed = JSON.parse((global.fetch as any).mock.calls[1][1].body).embeds[0];
      expect(statusEmbed.fields.some((f: any) => f.name === 'Transition' && f.value === 'OPEN → IN_PROGRESS')).toBe(true);

      const noteEmbed = JSON.parse((global.fetch as any).mock.calls[2][1].body).embeds[0];
      expect(noteEmbed.fields.some((f: any) => f.name === 'Author' && f.value === 'Alex Agent')).toBe(true);
      expect(noteEmbed.footer.text).toContain('Internal Note');
    });

    it('creates a Forum thread on legacy tickets missing discordThreadId and persists it', async () => {
      const service = new DiscordIntegrationService(configService, settingsService as any, mockPrisma);
      mockPrisma.ticket.findUnique.mockResolvedValue({ discordThreadId: null });
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: vi.fn().mockResolvedValue({ id: 'msg-new', channel_id: 'thread-legacy-99' }),
      });

      await service.notifyTicketAssigned(
        {
          id: 'ticket-legacy',
          title: 'Legacy Ticket Without Thread',
          status: 'IN_PROGRESS',
          priority: 'HIGH',
          department: 'GENERAL',
          assigneeName: 'Sam Engineer',
        },
        'Admin',
      );

      const [calledUrl, init] = (global.fetch as any).mock.calls[0];
      expect(calledUrl).not.toContain('thread_id=');
      const body = JSON.parse(init.body);
      expect(body.thread_name).toBe('[Ticket #legacy] Legacy Ticket Without Thread');
      expect(mockPrisma.ticket.update).toHaveBeenCalledWith({
        where: { id: 'ticket-legacy' },
        data: { discordThreadId: 'thread-legacy-99' },
      });
    });

    it('recovers from deleted/locked thread (404) by clearing stale ID, recreating thread, and saving new ID', async () => {
      const service = new DiscordIntegrationService(configService, settingsService as any, mockPrisma);
      global.fetch = vi
        .fn()
        .mockResolvedValueOnce({ ok: false, status: 404, text: vi.fn().mockResolvedValue('Unknown Channel') })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: vi.fn().mockResolvedValue({ id: 'msg-rebuilt', channel_id: 'thread-rebuilt-22' }),
        });

      await service.notifyTicketStatusChanged(
        {
          id: 'ticket-recover',
          title: 'Deleted Thread Recovery',
          status: 'IN_PROGRESS',
          priority: 'URGENT',
          department: 'INFRASTRUCTURE',
          discordThreadId: 'thread-deleted-11',
        },
        'OPEN',
        'IN_PROGRESS',
        'Admin',
      );

      expect(mockPrisma.ticket.update).toHaveBeenNthCalledWith(1, {
        where: { id: 'ticket-recover' },
        data: { discordThreadId: null },
      });
      expect(mockPrisma.ticket.update).toHaveBeenNthCalledWith(2, {
        where: { id: 'ticket-recover' },
        data: { discordThreadId: 'thread-rebuilt-22' },
      });
    });
  });

  describe('PII Redaction & Secret Scrubbing', () => {
    it('masks emails, phone numbers, and bearer/sk tokens when discordRedactPii is true', async () => {
      settingsService.getSettings.mockResolvedValue({
        discordEnabled: true,
        discordWebhookUrl: 'https://discord.com/api/webhooks/123456789012345678/live-token',
        discordRedactPii: true,
      });
      const service = new DiscordIntegrationService(configService, settingsService as any, mockPrisma);
      mockPrisma.ticket.findUnique.mockResolvedValue({ discordThreadId: 'thread-pii' });
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: vi.fn().mockResolvedValue({ id: 'msg-pii', channel_id: 'thread-pii' }),
      });

      await service.notifyInternalNote(
        {
          id: 'ticket-pii',
          title: 'Auth issue',
          status: 'IN_PROGRESS',
          priority: 'HIGH',
          department: 'SECURITY',
        },
        'Taylor Swift',
        'User alice@company.com called +1-555-867-5309 with token sk-secret123456789012345',
      );

      const body = JSON.parse((global.fetch as any).mock.calls[0][1].body);
      const desc = body.embeds[0].description;
      expect(desc).not.toContain('alice@company.com');
      expect(desc).not.toContain('sk-secret123456789012345');
      expect(desc).toContain('[REDACTED_EMAIL]');
      expect(desc).toContain('[REDACTED_TOKEN]');
      expect(desc).toContain('[REDACTED_PHONE]');
      // Staff author name should remain unmasked
      expect(body.embeds[0].fields.some((f: any) => f.name === 'Author' && f.value === 'Taylor Swift')).toBe(true);
    });

    it('masks customer authorName on customer replies and escapes markdown in assignment embeds', async () => {
      settingsService.getSettings.mockResolvedValue({
        discordEnabled: true,
        discordWebhookUrl: 'https://discord.com/api/webhooks/123456789012345678/live-token',
        discordRedactPii: true,
      });
      const service = new DiscordIntegrationService(configService, settingsService as any, mockPrisma);
      mockPrisma.ticket.findUnique.mockResolvedValue({ discordThreadId: 'thread-reply' });
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: vi.fn().mockResolvedValue({ id: 'msg-reply', channel_id: 'thread-reply' }),
      });

      await service.notifyTicketComment({
        ticket: {
          id: 'ticket-reply',
          title: 'Printer offline',
          status: 'OPEN',
          priority: 'LOW',
          department: 'GENERAL',
        },
        authorName: 'Alice Walker',
        authorRole: 'CUSTOMER',
        snippet: 'Uploaded log file',
        isInternal: false,
        attachmentName: 'printer-error.log',
      });

      const replyEmbed = JSON.parse((global.fetch as any).mock.calls[0][1].body).embeds[0];
      expect(replyEmbed.title).toContain('Customer Reply');
      expect(replyEmbed.fields.some((f: any) => f.name === 'Author' && f.value.includes('A***'))).toBe(true);
      expect(replyEmbed.fields.some((f: any) => f.name === 'Attachment' && f.value.includes('printer-error.log'))).toBe(true);

      await service.notifyTicketAssigned(
        {
          id: 'ticket-reply',
          title: 'Printer *offline*',
          status: 'IN_PROGRESS',
          priority: 'MEDIUM',
          department: 'GENERAL',
          assigneeName: 'Chloe Morales (Tier 2)',
        },
        'Alex Rivera (Admin)',
      );

      const assignEmbed = JSON.parse((global.fetch as any).mock.calls[1][1].body).embeds[0];
      expect(assignEmbed.description).toContain('**Chloe Morales (Tier 2)**');
      expect(assignEmbed.description).toContain('**Alex Rivera (Admin)**');
      expect(assignEmbed.description).toContain('**Printer \\*offline\\***');
    });
  });

  describe('BullMQ Queue Fallback & Rate-Limit Delaying', () => {
    it('falls back to direct delivery if BullMQ queue.add fails (e.g. Redis unavailable)', async () => {
      const failingQueue = {
        add: vi.fn().mockRejectedValue(new Error('Redis connection closed')),
      };
      const service = new DiscordIntegrationService(
        configService,
        settingsService as any,
        mockPrisma,
        failingQueue as any,
      );

      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: vi.fn().mockResolvedValue({ id: 'msg-fallback', channel_id: 'thread-fallback' }),
      });

      await service.notifySlaAlert({
        ticketId: 'ticket-sla-1',
        ticketTitle: 'Mail Server Down',
        priority: 'URGENT',
        department: 'INFRASTRUCTURE',
        type: 'SLA_BREACHED',
        targetType: 'First Response',
        dueAt: new Date('2026-11-13T12:00:00Z'),
        assigneeName: 'OnCall Engineer',
      });

      expect(failingQueue.add).toHaveBeenCalledTimes(1);
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it('delays BullMQ job via moveToDelayed when Discord returns 429 inside worker', async () => {
      const service = new DiscordIntegrationService(configService, settingsService as any, mockPrisma);
      const processor = new DiscordDeliveryProcessor(service);

      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        json: vi.fn().mockResolvedValue({ retry_after: 1.5 }),
        headers: new Headers(),
      });

      const moveToDelayed = vi.fn().mockResolvedValue(undefined);
      const job = {
        id: 'job-429',
        data: {
          kind: 'ticket-created',
          ticket: {
            id: 'ticket-429',
            title: 'Rate Limited Ticket',
            status: 'OPEN',
            priority: 'HIGH',
            department: 'GENERAL',
          },
        },
        moveToDelayed,
      } as any;

      await processor.process(job, 'lock-token-1');
      expect(moveToDelayed).toHaveBeenCalledTimes(1);
      expect(moveToDelayed.mock.calls[0][1]).toBe('lock-token-1');
    });

    it('throws DiscordRateLimitError in throwOnRateLimit mode', async () => {
      const service = new DiscordIntegrationService(configService, settingsService as any, mockPrisma);
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        json: vi.fn().mockResolvedValue({ retry_after: 2 }),
        headers: new Headers(),
      });

      await expect(
        service.processJob(
          {
            kind: 'ticket-created',
            ticket: {
              id: 'ticket-rl',
              title: 'RL',
              status: 'OPEN',
              priority: 'HIGH',
              department: 'GENERAL',
            },
          },
          { throwOnRateLimit: true },
        ),
      ).rejects.toBeInstanceOf(DiscordRateLimitError);
    });
  });
});
