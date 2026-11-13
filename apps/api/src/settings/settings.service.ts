import { Injectable, BadRequestException, Logger, Optional, Inject, forwardRef } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { MailService } from '../mail/mail.service.js';
import { MailQueueService, EmailLogsFilterDto } from '../mail/mail-queue.service.js';
import { DiscordIntegrationService } from '../integrations/discord/discord-integration.service.js';
import {
  UpdateOperationalSettingsDto,
  TestEmailDto,
  TestDiscordDto,
  TestDiscordResponseDto,
  PreviewEmailDto,
  PreviewEmailResponseDto,
} from './dto/settings.dto.js';
import {
  EmailTemplatesDictionary,
  EmailTemplateKey,
  TEMPLATE_DEFINITIONS,
} from '../mail/templates/email-template.types.js';
import { EnterpriseEmailBuilder } from '../mail/templates/enterprise-email-builder.js';
import { getAdminActorEmail } from '../common/utils/actor.util.js';

export interface SanitizedOperationalSettings {
  id: string;
  maxActiveTicketsPerAgent: number;
  autoAssignEnabled: boolean;
  offHoursSlaDeferralEnabled: boolean;
  autoEscalateOnBreachEnabled: boolean;
  discordEnabled: boolean;
  discordWebhookUrl: string | null;
  discordWebhookUrlPreview: string | null;
  hasDiscordWebhookUrl: boolean;
  discordChannelId: string | null;
  discordRedactPii: boolean;
  turnstileEnabled: boolean;
  turnstileSiteKey: string | null;
  hasTurnstileSecretKey: boolean;
  smtpEnabled: boolean;
  smtpHost: string | null;
  smtpPort: number | null;
  smtpUser: string | null;
  hasSmtpPass: boolean;
  smtpFrom: string | null;
  emailProvider: 'smtp' | 'sendgrid';
  hasSendgridApiKey: boolean;
  sendgridVerifyTemplateId: string | null;
  sendgridResetTemplateId: string | null;
  sendgridInviteTemplateId: string | null;
  emailTemplates?: EmailTemplatesDictionary | null;
  updatedAt: string;
  createdAt: string;
}

const DEFAULT_SETTINGS = {
  id: 'singleton',
  maxActiveTicketsPerAgent: 5,
  autoAssignEnabled: true,
  offHoursSlaDeferralEnabled: true,
  autoEscalateOnBreachEnabled: true,
  discordEnabled: false,
  discordWebhookUrl: null,
  discordChannelId: null,
  discordRedactPii: false,
  turnstileEnabled: false,
  turnstileSiteKey: null,
  turnstileSecretKey: null,
  smtpEnabled: true,
  smtpHost: null,
  smtpPort: 587,
  smtpUser: null,
  smtpPass: null,
  smtpFrom: null,
  emailProvider: 'smtp',
  sendgridApiKey: null,
  sendgridVerifyTemplateId: null,
  sendgridResetTemplateId: null,
  sendgridInviteTemplateId: null,
};

@Injectable()
export class SettingsService {
  private readonly logger = new Logger(SettingsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly mailService: MailService,
    @Optional() private readonly mailQueueService?: MailQueueService,
    @Optional()
    @Inject(forwardRef(() => DiscordIntegrationService))
    private readonly discordService?: DiscordIntegrationService,
  ) {}

  /**
   * Internal retrieval of raw settings including secrets for backend operations.
   */
  async getRawSettings() {
    return this.prisma.systemSettings.upsert({
      where: { id: 'singleton' },
      update: {},
      create: DEFAULT_SETTINGS,
    });
  }

  /**
   * Public security configuration for the login, register, and forgot password pages.
   */
  async getPublicSecurityConfig(): Promise<{
    turnstileEnabled: boolean;
    turnstileSiteKey: string | null;
  }> {
    const raw = await this.getRawSettings();
    const siteKey =
      raw.turnstileSiteKey || process.env.TURNSTILE_SITE_KEY || null;

    return {
      turnstileEnabled: Boolean(raw.turnstileEnabled && siteKey),
      turnstileSiteKey: siteKey,
    };
  }

  /**
   * Returns sanitized operational settings for the Admin Console, never leaking raw secret keys.
   */
  async getSettings(): Promise<SanitizedOperationalSettings> {
    const raw = await this.getRawSettings();
    return this.sanitizeSettings(raw);
  }

  async getPublicSettings(): Promise<SanitizedOperationalSettings> {
    const settings = await this.getSettings();
    return this.redactPublicSettings(settings);
  }

  private maskDiscordWebhookUrl(url?: string | null): string | null {
    const trimmed = url?.trim();
    if (!trimmed) return null;
    const match = trimmed.match(/^(https:\/\/(?:discord|discordapp)\.com\/api\/webhooks\/\d+)\/[^/?#]+/);
    if (match) {
      return `${match[1]}/••••••••••••`;
    }
    return `${trimmed.slice(0, 36)}••••••••••••`;
  }

  redactPublicSettings(
    settings: SanitizedOperationalSettings,
  ): SanitizedOperationalSettings {
    const effectiveUrl =
      settings.discordWebhookUrl || process.env.DISCORD_WEBHOOK_URL || null;
    return {
      ...settings,
      discordWebhookUrl: null,
      discordWebhookUrlPreview: this.maskDiscordWebhookUrl(effectiveUrl),
      hasDiscordWebhookUrl: Boolean(effectiveUrl),
    };
  }

  private sanitizeSettings(raw: any): SanitizedOperationalSettings {
    const effectiveSiteKey =
      raw.turnstileSiteKey || process.env.TURNSTILE_SITE_KEY || null;
    const effectiveSecretKey =
      raw.turnstileSecretKey || process.env.TURNSTILE_SECRET_KEY || null;
    const effectiveSmtpPass =
      raw.smtpPass || process.env.SMTP_PASS || null;
    const effectiveSendgridApiKey =
      raw.sendgridApiKey || process.env.SENDGRID_API_KEY || null;

    return {
      id: raw.id,
      maxActiveTicketsPerAgent: raw.maxActiveTicketsPerAgent,
      autoAssignEnabled: raw.autoAssignEnabled,
      offHoursSlaDeferralEnabled: raw.offHoursSlaDeferralEnabled,
      autoEscalateOnBreachEnabled: raw.autoEscalateOnBreachEnabled,
      discordEnabled: raw.discordEnabled,
      discordWebhookUrl: raw.discordWebhookUrl,
      discordWebhookUrlPreview: this.maskDiscordWebhookUrl(
        raw.discordWebhookUrl || process.env.DISCORD_WEBHOOK_URL,
      ),
      hasDiscordWebhookUrl: Boolean(
        raw.discordWebhookUrl || process.env.DISCORD_WEBHOOK_URL,
      ),
      discordChannelId: raw.discordChannelId ?? null,
      discordRedactPii: raw.discordRedactPii,
      turnstileEnabled: raw.turnstileEnabled,
      turnstileSiteKey: effectiveSiteKey,
      hasTurnstileSecretKey: Boolean(effectiveSecretKey),
      smtpEnabled: raw.smtpEnabled ?? true,
      smtpHost: raw.smtpHost || process.env.SMTP_HOST || null,
      smtpPort: raw.smtpPort ?? (process.env.SMTP_PORT ? Number(process.env.SMTP_PORT) : 587),
      smtpUser: raw.smtpUser || process.env.SMTP_USER || null,
      hasSmtpPass: Boolean(effectiveSmtpPass),
      smtpFrom: raw.smtpFrom || process.env.SMTP_FROM || 'TicketSupport <no-reply@ticketsupport.local>',
      emailProvider: raw.emailProvider === 'sendgrid' ? 'sendgrid' : 'smtp',
      hasSendgridApiKey: Boolean(effectiveSendgridApiKey),
      sendgridVerifyTemplateId: raw.sendgridVerifyTemplateId || null,
      sendgridResetTemplateId: raw.sendgridResetTemplateId || null,
      sendgridInviteTemplateId: raw.sendgridInviteTemplateId || null,
      emailTemplates: (raw.emailTemplates as EmailTemplatesDictionary) || null,
      updatedAt: raw.updatedAt instanceof Date ? raw.updatedAt.toISOString() : new Date().toISOString(),
      createdAt: raw.createdAt instanceof Date ? raw.createdAt.toISOString() : new Date().toISOString(),
    };
  }

  async updateSettings(
    dto: UpdateOperationalSettingsDto,
    actor: { id?: string; email: string; role: 'ADMIN' | 'AGENT' | 'CUSTOMER'; ip?: string },
  ): Promise<SanitizedOperationalSettings> {
    const current = await this.getRawSettings();

    // Lockout Prevention Guard: Cannot enable Turnstile without both site key and secret key configured
    const targetTurnstileEnabled =
      dto.turnstileEnabled !== undefined
        ? dto.turnstileEnabled
        : current.turnstileEnabled;

    if (targetTurnstileEnabled) {
      const candidateSiteKey =
        dto.turnstileSiteKey !== undefined
          ? dto.turnstileSiteKey
          : current.turnstileSiteKey || process.env.TURNSTILE_SITE_KEY;
      const candidateSecretKey =
        dto.turnstileSecretKey !== undefined
          ? dto.turnstileSecretKey
          : current.turnstileSecretKey || process.env.TURNSTILE_SECRET_KEY;

      if (!candidateSiteKey || !candidateSiteKey.trim() || !candidateSecretKey || !candidateSecretKey.trim()) {
        throw new BadRequestException(
          'Both Turnstile Site Key and Secret Key must be configured before enabling Cloudflare Turnstile protection.',
        );
      }
    }

    const updateData: Record<string, unknown> = {};

    if (dto.maxActiveTicketsPerAgent !== undefined) {
      updateData.maxActiveTicketsPerAgent = dto.maxActiveTicketsPerAgent;
    }
    if (dto.autoAssignEnabled !== undefined) {
      updateData.autoAssignEnabled = dto.autoAssignEnabled;
    }
    if (dto.offHoursSlaDeferralEnabled !== undefined) {
      updateData.offHoursSlaDeferralEnabled = dto.offHoursSlaDeferralEnabled;
    }
    if (dto.autoEscalateOnBreachEnabled !== undefined) {
      updateData.autoEscalateOnBreachEnabled = dto.autoEscalateOnBreachEnabled;
    }
    if (dto.discordEnabled !== undefined) {
      updateData.discordEnabled = dto.discordEnabled;
    }
    if (dto.discordWebhookUrl !== undefined && dto.discordWebhookUrl !== '') {
      updateData.discordWebhookUrl = dto.discordWebhookUrl;
    }
    if (dto.discordChannelId !== undefined) {
      updateData.discordChannelId = dto.discordChannelId;
    }
    if (dto.discordRedactPii !== undefined) {
      updateData.discordRedactPii = dto.discordRedactPii;
    }

    const effectiveDiscordEnabled =
      dto.discordEnabled !== undefined ? dto.discordEnabled : current.discordEnabled;
    const effectiveDiscordUrl = (
      dto.discordWebhookUrl !== undefined ? dto.discordWebhookUrl : current.discordWebhookUrl
    )?.trim();
    const effectiveDiscordChannelId = (
      dto.discordChannelId !== undefined ? dto.discordChannelId : current.discordChannelId
    )?.trim() || null;

    const discordEnablingNow =
      dto.discordEnabled === true && !current.discordEnabled;
    const discordUrlChanged =
      dto.discordWebhookUrl !== undefined &&
      (dto.discordWebhookUrl?.trim() || null) !==
        (current.discordWebhookUrl?.trim() || null);
    const discordChannelChanged =
      dto.discordChannelId !== undefined &&
      (dto.discordChannelId?.trim() || null) !==
        (current.discordChannelId?.trim() || null);

    if (effectiveDiscordEnabled && !effectiveDiscordUrl) {
      throw new BadRequestException(
        'Discord Webhook URL is required when enabling Discord integration.',
      );
    }

    if (
      effectiveDiscordEnabled &&
      (discordEnablingNow || discordUrlChanged || discordChannelChanged) &&
      effectiveDiscordUrl &&
      this.discordService
    ) {
      const validation = await this.discordService.validateWebhookUrl(
        effectiveDiscordUrl,
        effectiveDiscordChannelId,
      );
      if (!validation.valid) {
        throw new BadRequestException(
          validation.reason || 'Invalid Discord webhook URL.',
        );
      }
      if (
        !effectiveDiscordChannelId &&
        validation.channelId &&
        /^\d{17,20}$/.test(validation.channelId)
      ) {
        updateData.discordChannelId = validation.channelId;
      }
    }
    if (dto.turnstileEnabled !== undefined) {
      updateData.turnstileEnabled = dto.turnstileEnabled;
    }
    if (dto.turnstileSiteKey !== undefined) {
      updateData.turnstileSiteKey = dto.turnstileSiteKey;
    }
    // Write-only preservation: only update secret if explicitly supplied
    if (dto.turnstileSecretKey !== undefined && dto.turnstileSecretKey !== '') {
      updateData.turnstileSecretKey = dto.turnstileSecretKey;
    }
    if (dto.smtpEnabled !== undefined) {
      updateData.smtpEnabled = dto.smtpEnabled;
    }
    if (dto.smtpHost !== undefined) {
      updateData.smtpHost = dto.smtpHost;
    }
    if (dto.smtpPort !== undefined) {
      updateData.smtpPort = dto.smtpPort;
    }
    if (dto.smtpUser !== undefined) {
      updateData.smtpUser = dto.smtpUser;
    }
    // Write-only preservation: only update password if explicitly supplied
    if (dto.smtpPass !== undefined && dto.smtpPass !== '') {
      updateData.smtpPass = dto.smtpPass;
    }
    if (dto.smtpFrom !== undefined) {
      updateData.smtpFrom = dto.smtpFrom;
    }
    if (dto.emailProvider !== undefined) {
      updateData.emailProvider = 'smtp'; // SendGrid Web API selector is coming soon
    }
    // Write-only preservation: only update SendGrid API key if explicitly supplied
    if (dto.sendgridApiKey !== undefined && dto.sendgridApiKey !== '') {
      updateData.sendgridApiKey = dto.sendgridApiKey;
    }
    if (dto.sendgridVerifyTemplateId !== undefined) {
      updateData.sendgridVerifyTemplateId = dto.sendgridVerifyTemplateId;
    }
    if (dto.sendgridResetTemplateId !== undefined) {
      updateData.sendgridResetTemplateId = dto.sendgridResetTemplateId;
    }
    if (dto.sendgridInviteTemplateId !== undefined) {
      updateData.sendgridInviteTemplateId = dto.sendgridInviteTemplateId;
    }
    if (dto.emailTemplates !== undefined) {
      updateData.emailTemplates = dto.emailTemplates ?? Prisma.JsonNull;
    }

    const updated = await this.prisma.systemSettings.update({
      where: { id: 'singleton' },
      data: updateData,
    });

    // Standardized Audit Diff Formatting
    const changedFields: Record<string, { from: unknown; to: unknown }> = {};
    for (const key of Object.keys(updateData)) {
      const prevVal = (current as any)[key];
      const nextVal = (updated as any)[key];
      if (prevVal !== nextVal) {
        if (
          key === 'turnstileSecretKey' ||
          key === 'smtpPass' ||
          key === 'sendgridApiKey' ||
          key === 'discordWebhookUrl'
        ) {
          changedFields[key] = { from: '[REDACTED]', to: '[REDACTED]' };
        } else if (key === 'emailTemplates') {
          changedFields[key] = {
            from: prevVal ? Object.keys(prevVal) : null,
            to: nextVal ? Object.keys(nextVal) : null,
          };
        } else {
          changedFields[key] = { from: prevVal, to: nextVal };
        }
      }
    }

    if (Object.keys(changedFields).length > 0) {
      await this.auditService.record(this.prisma, {
        actorId: actor.id || null,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'SYSTEM_SETTINGS_UPDATED',
        entityType: 'SETTINGS',
        entityId: 'singleton',
        summary: `Operational system settings updated (${Object.keys(changedFields).join(', ')})`,
        changes: changedFields,
        ip: actor.ip || null,
      });
    }

    // Invalidate mail configuration cache
    this.mailService?.invalidateConfigCache?.();

    // Self-healing recovery: if outbound email credentials/host were updated and delivery is active,
    // automatically replay recent failed deliveries in the background.
    const hasEmailConfigChanges = Boolean(
      changedFields.smtpHost ||
      changedFields.smtpPort ||
      changedFields.smtpUser ||
      changedFields.smtpPass ||
      changedFields.smtpFrom ||
      changedFields.sendgridApiKey ||
      changedFields.emailProvider ||
      (changedFields.smtpEnabled && updated.smtpEnabled)
    );

    if (hasEmailConfigChanges && updated.smtpEnabled && this.mailQueueService) {
      this.mailQueueService.replayFailedDeliveries('AUTO_CONFIG_RECOVERY').catch((err) => {
        this.logger.warn(`Failed to trigger auto-replay on settings update: ${err?.message}`);
      });
    }

    return this.sanitizeSettings(updated);
  }

  async sendTestEmail(
    dto: TestEmailDto,
    actor: { email: string },
  ): Promise<{ message: string; transport: string; recipient: string; templateType: string }> {
    const targetEmail = dto.toEmail || actor.email;
    const templateType = dto.templateType || 'TEST_DELIVERY';
    const result = await this.mailService.sendTestEmail(targetEmail, actor.email, templateType);

    // Self-healing: on verified test email, replay failed retryable queue
    if (this.mailQueueService) {
      this.mailQueueService.replayFailedDeliveries('TEST_EMAIL_VERIFIED').catch((err) => {
        this.logger.warn(`Failed to replay queue on test email success: ${err?.message}`);
      });
    }

    return {
      message: `Test email (${templateType}) dispatched to ${targetEmail} via ${result.transport}.`,
      transport: result.transport,
      recipient: targetEmail,
      templateType,
    };
  }

  async sendTestDiscord(
    dto: TestDiscordDto,
    _actor: { email: string },
  ): Promise<TestDiscordResponseDto> {
    if (!this.discordService) {
      throw new BadRequestException('Discord integration service is not available');
    }
    const targetUrl =
      dto.webhookUrl?.trim() ||
      (await this.getSettings()).discordWebhookUrl ||
      process.env.DISCORD_WEBHOOK_URL ||
      null;
    if (!targetUrl) {
      throw new BadRequestException('Discord Webhook URL is required to run a test.');
    }
    return this.discordService.sendTestWebhook(targetUrl, dto.channelId);
  }

  async listEmailLogs(filter: EmailLogsFilterDto) {
    if (!this.mailQueueService) {
      return {
        summary: {
          sentCount: 0,
          retryingCount: 0,
          failedRetryableCount: 0,
          failedPermanentCount: 0,
          totalFailedCount: 0,
          suppressedCount: 0,
        },
        items: [],
        total: 0,
        limit: filter.limit || 20,
        offset: filter.offset || 0,
      };
    }
    return this.mailQueueService.listDeliveryLogs(filter);
  }

  async retryAllFailedEmails() {
    if (!this.mailQueueService) {
      return { count: 0 };
    }
    return this.mailQueueService.replayFailedDeliveries('ADMIN_MANUAL_RETRY_ALL');
  }

  async retrySingleEmail(logId: string) {
    if (!this.mailQueueService) {
      throw new BadRequestException('Email queue service is not available');
    }
    return this.mailQueueService.retrySingleDelivery(logId);
  }

  previewEmail(dto: PreviewEmailDto): PreviewEmailResponseDto {
    const templateKey = dto.templateType as EmailTemplateKey;
    const def = TEMPLATE_DEFINITIONS[templateKey];
    const actorEmail = dto.actorEmail || getAdminActorEmail();
    const sampleVariables: Record<string, unknown> = {
      appName: 'TicketSupport',
      timestamp: new Date().toUTCString(),
      smtpHost: 'smtp.mailgun.org',
      smtpPort: 587,
      actorEmail,
      actorName: actorEmail.split('@')[0],
      triggeredBy: actorEmail,
      ...dto.variables,
    };

    if (def?.availableVariables) {
      for (const item of def.availableVariables) {
        if (sampleVariables[item.name] === undefined) {
          sampleVariables[item.name] = item.sampleValue;
        }
      }
    }

    const rendered = EnterpriseEmailBuilder.render({
      templateKey,
      config: dto.template,
      variables: sampleVariables,
    });

    return {
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
    };
  }
}
