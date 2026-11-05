import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SettingsService } from '../../settings/settings.service.js';
import { maskEmail, maskName } from '../../common/interceptors/pii-logging.interceptor.js';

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
}

export interface DiscordSlaAlertContext {
  ticketId: string;
  ticketTitle: string;
  priority: string;
  department: string;
  type: 'SLA_WARNING' | 'SLA_BREACHED';
  targetType: 'First Response' | 'Resolution';
  dueAt: Date;
  assigneeName?: string | null;
}

@Injectable()
export class DiscordIntegrationService {
  private readonly logger = new Logger(DiscordIntegrationService.name);

  constructor(
    private readonly configService: ConfigService,
    @Optional() private readonly settingsService?: SettingsService,
  ) {}

  private getFrontendUrl(): string {
    return (
      this.configService.get<string>('FRONTEND_URL') ||
      process.env.FRONTEND_URL ||
      'http://localhost:3000'
    ).replace(/\/$/, '');
  }

  private async getActiveConfig() {
    if (!this.settingsService) {
      return {
        enabled: Boolean(process.env.DISCORD_WEBHOOK_URL),
        webhookUrl: process.env.DISCORD_WEBHOOK_URL || null,
        redactPii: false,
      };
    }
    const settings = await this.settingsService.getSettings();
    return {
      enabled: settings.discordEnabled && Boolean(settings.discordWebhookUrl),
      webhookUrl: settings.discordWebhookUrl,
      redactPii: settings.discordRedactPii,
    };
  }

  private sanitizeText(text: string, redact: boolean, isName = false): string {
    if (!redact) return text;
    if (isName) return maskName(text);
    return text;
  }

  private sanitizeEmail(email: string, redact: boolean): string {
    if (!redact) return email;
    return maskEmail(email);
  }

  private getPriorityColor(priority: string): number {
    switch (priority) {
      case 'URGENT':
        return 0xef4444; // Red
      case 'HIGH':
        return 0xf97316; // Orange
      case 'MEDIUM':
        return 0x3b82f6; // Blue
      case 'LOW':
      default:
        return 0x6b7280; // Gray
    }
  }

  async sendWebhook(
    payload: Record<string, unknown>,
    threadId?: string | null,
  ): Promise<any> {
    const config = await this.getActiveConfig();
    if (!config.enabled || !config.webhookUrl) {
      return null;
    }

    let url = config.webhookUrl;
    const urlObj = new URL(url);
    urlObj.searchParams.set('wait', 'true');
    if (threadId) {
      urlObj.searchParams.set('thread_id', threadId);
    }

    try {
      let res = await fetch(urlObj.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (res.status === 429) {
        const retryAfter = res.headers.get('retry-after');
        const waitMs = retryAfter ? parseFloat(retryAfter) * 1000 : 2000;
        this.logger.warn(`Discord rate limited (429). Retrying after ${waitMs}ms`);
        await new Promise((r) => setTimeout(r, waitMs));

        res = await fetch(urlObj.toString(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      }

      if (!res.ok) {
        const errorText = await res.text();
        this.logger.error(`Discord webhook failed with status ${res.status}: ${errorText}`);
        return null;
      }

      return await res.json();
    } catch (err) {
      this.logger.error(`Failed to dispatch Discord webhook: ${err}`);
      return null;
    }
  }

  async notifyTicketCreated(
    ticket: DiscordTicketContext,
  ): Promise<{ discordThreadId?: string } | null> {
    const config = await this.getActiveConfig();
    if (!config.enabled || !config.webhookUrl) return null;

    const frontendUrl = this.getFrontendUrl();
    const adminUrl = `${frontendUrl}/admin?ticketId=${ticket.id}`;
    const portalUrl = `${frontendUrl}/portal?ticketId=${ticket.id}`;

    const creatorDisplay = ticket.creatorName
      ? `${this.sanitizeText(ticket.creatorName, config.redactPii, true)} (${this.sanitizeEmail(ticket.creatorEmail || '', config.redactPii)})`
      : this.sanitizeEmail(ticket.creatorEmail || 'Customer', config.redactPii);

    const assigneeDisplay = ticket.assigneeName
      ? this.sanitizeText(ticket.assigneeName, config.redactPii, true)
      : 'Unassigned (Triage Queue)';

    const embed = {
      title: `[Ticket #${ticket.id.slice(-6)}] ${ticket.title}`,
      description: ticket.description
        ? ticket.description.length > 280
          ? `${ticket.description.slice(0, 277)}...`
          : ticket.description
        : 'No description provided.',
      color: this.getPriorityColor(ticket.priority),
      fields: [
        { name: 'Priority', value: ticket.priority, inline: true },
        { name: 'Department', value: ticket.department, inline: true },
        { name: 'Assignee', value: assigneeDisplay, inline: true },
        { name: 'Requester', value: creatorDisplay, inline: false },
        {
          name: 'Quick Links',
          value: `[Open in Admin Portal ↗](${adminUrl}) • [Open in Customer Portal ↗](${portalUrl})`,
          inline: false,
        },
      ],
      footer: {
        text: 'TicketSupport Incident & Dispatch Bot',
      },
      timestamp: new Date().toISOString(),
    };

    const payload = {
      username: 'TicketSupport System',
      embeds: [embed],
    };

    const result = await this.sendWebhook(payload, ticket.discordThreadId);
    if (result && result.channel_id && result.id) {
      return { discordThreadId: result.id };
    }
    return null;
  }

  async notifyTicketResolved(
    ticket: DiscordTicketContext,
    resolvedBy?: { fullName?: string; email?: string },
  ): Promise<void> {
    const config = await this.getActiveConfig();
    if (!config.enabled || !config.webhookUrl) return;

    const frontendUrl = this.getFrontendUrl();
    const adminUrl = `${frontendUrl}/admin?ticketId=${ticket.id}`;
    const portalUrl = `${frontendUrl}/portal?ticketId=${ticket.id}`;

    const resolverDisplay = resolvedBy?.fullName
      ? this.sanitizeText(resolvedBy.fullName, config.redactPii, true)
      : 'Support Team';

    const embed = {
      title: `✅ [Ticket #${ticket.id.slice(-6)}] Resolved: ${ticket.title}`,
      color: 0x10b981, // Emerald Green
      fields: [
        { name: 'Status', value: 'RESOLVED', inline: true },
        { name: 'Priority', value: ticket.priority, inline: true },
        { name: 'Resolved By', value: resolverDisplay, inline: true },
        {
          name: 'Quick Links',
          value: `[View Resolution in Admin ↗](${adminUrl}) • [View in Customer Portal ↗](${portalUrl})`,
          inline: false,
        },
      ],
      footer: {
        text: 'TicketSupport Incident & Dispatch Bot',
      },
      timestamp: new Date().toISOString(),
    };

    await this.sendWebhook(
      {
        username: 'TicketSupport System',
        embeds: [embed],
      },
      ticket.discordThreadId,
    );
  }

  async notifySlaAlert(alert: DiscordSlaAlertContext): Promise<void> {
    const config = await this.getActiveConfig();
    if (!config.enabled || !config.webhookUrl) return;

    const frontendUrl = this.getFrontendUrl();
    const adminUrl = `${frontendUrl}/admin?ticketId=${alert.ticketId}`;
    const isBreach = alert.type === 'SLA_BREACHED';

    const embed = {
      title: isBreach
        ? `🚨 [SLA BREACH] Ticket #${alert.ticketId.slice(-6)} - ${alert.targetType}`
        : `⚠️ [SLA WARNING] Ticket #${alert.ticketId.slice(-6)} - 75% Elapsed`,
      description: `Ticket: **${alert.ticketTitle}**\nThe ${alert.targetType} target deadline is ${isBreach ? 'breached' : 'approaching'}.`,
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
      footer: {
        text: 'TicketSupport SLA Monitoring Engine',
      },
      timestamp: new Date().toISOString(),
    };

    await this.sendWebhook({
      username: 'TicketSupport SLA Bot',
      embeds: [embed],
    });
  }
}
