import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  Logger,
  Optional,
  Inject,
  forwardRef,
  OnModuleInit,
} from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { Cron } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { existsSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { PrismaService } from '../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { MailService } from '../mail/mail.service.js';
import { MailQueueService, EmailLogsFilterDto } from '../mail/mail-queue.service.js';
import { DiscordIntegrationService } from '../integrations/discord/discord-integration.service.js';
import { WebhookSandboxFeedService } from '../integrations/discord/webhook-sandbox-feed.service.js';
import type { SlaService } from '../sla/sla.service.js';
import { RealtimeGateway } from '../realtime/realtime.gateway.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import {
  isDemoModeEnabled,
  isDemoSandboxEnforced,
  enforceDemoTicketFifoCap,
  getDemoMaxTotalTickets,
  DEMO_BASELINE_TICKET_TITLES,
  DEMO_BASELINE_KB_SLUGS,
  DEMO_BASELINE_BANNER_TITLE,
  getDemoSweepTtlMs,
} from '../common/utils/demo.util.js';
import { formatNetworkError } from '../common/utils/error.util.js';
import { isS3Configured } from '../common/utils/env.util.js';
import {
  DEMO_ADVISORY_LOCK_ID,
  DEMO_DEFAULT_MAIL_TRANSPORTS,
  DEMO_RESET_COOLDOWN_MS,
  DEMO_SEED_TIMEOUT_MS,
} from '../constants/sandbox.constants.js';
import { DEFAULT_SYSTEM_SETTINGS, SINGLETON_RECORD_ID } from '../constants/system.constants.js';
import { randomUUID } from 'node:crypto';
import {
  UpdateOperationalSettingsDto,
  TestEmailDto,
  TestDiscordDto,
  TestDiscordResponseDto,
  PreviewEmailDto,
  PreviewEmailResponseDto,
  SystemTelemetryResponseDto,
  SimulateDemoEventDto,
  SimulateDemoEventResponseDto,
} from './dto/settings.dto.js';
import {
  EmailTemplatesDictionary,
  EmailTemplateKey,
  TEMPLATE_DEFINITIONS,
} from '../mail/templates/email-template.types.js';
import { EnterpriseEmailBuilder } from '../mail/templates/enterprise-email-builder.js';
import { getAdminActorEmail } from '../common/utils/actor.util.js';
import {
  encryptSettingSecret,
  decryptSystemSettingsRow,
  isEncryptedSettingSecret,
  SECRET_SETTING_FIELDS,
} from './settings-crypto.util.js';

export interface SanitizedOperationalSettings {
  id: string;
  maxActiveTicketsPerAgent: number;
  maxActiveTicketsPerCustomer: number;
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

const DEFAULT_SETTINGS = DEFAULT_SYSTEM_SETTINGS;

const execFileAsync = promisify(execFile);

@Injectable()
export class SettingsService implements OnModuleInit {
  private readonly logger = new Logger(SettingsService.name);
  private lastDemoResetAt = 0;
  private isResettingDemo = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly mailService: MailService,
    @Optional() private readonly mailQueueService?: MailQueueService,
    @Optional()
    @Inject(forwardRef(() => DiscordIntegrationService))
    private readonly discordService?: DiscordIntegrationService,
    @Optional() private readonly realtimeGateway?: RealtimeGateway,
    @Optional() private readonly realtimeService?: RealtimeService,
    @Optional() private readonly moduleRef?: ModuleRef,
    @Optional() @Inject('SLA_SERVICE') private readonly slaServiceOverride?: SlaService,
    @Optional() private readonly webhookSandboxFeed?: WebhookSandboxFeedService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.upgradeLegacyPlaintextSecrets().catch(() => {});
  }

  /**
   * Ensures any legacy unencrypted integration secrets in system_settings are
   * upgraded to AES-256-GCM ciphertext (`enc:v1:...`) at rest.
   */
  async upgradeLegacyPlaintextSecrets(): Promise<number> {
    if (
      typeof this.prisma?.systemSettings?.findUnique !== 'function' ||
      typeof this.prisma?.systemSettings?.update !== 'function'
    ) {
      return 0;
    }

    const row = await this.prisma.systemSettings.findUnique({
      where: { id: SINGLETON_RECORD_ID },
    });
    if (!row || typeof row !== 'object') {
      return 0;
    }

    const updates: Record<string, string | null> = {};
    const rowRecord = row as unknown as Record<string, unknown>;
    for (const secretField of SECRET_SETTING_FIELDS) {
      const storedValue = rowRecord[secretField];
      if (
        typeof storedValue === 'string' &&
        storedValue.trim().length > 0 &&
        !isEncryptedSettingSecret(storedValue.trim())
      ) {
        updates[secretField] = encryptSettingSecret(storedValue);
      }
    }

    const upgradedCount = Object.keys(updates).length;
    if (upgradedCount > 0) {
      await this.prisma.systemSettings.update({
        where: { id: SINGLETON_RECORD_ID },
        data: updates,
      });
    }
    return upgradedCount;
  }

  private async resolveSlaService(): Promise<SlaService | undefined> {
    if (this.slaServiceOverride) {
      return this.slaServiceOverride;
    }
    if (!this.moduleRef) {
      return undefined;
    }
    try {
      const { SlaService: SlaServiceClass } = await import('../sla/sla.service.js');
      return this.moduleRef.get(SlaServiceClass, { strict: false });
    } catch {
      return undefined;
    }
  }

  /**
   * Internal retrieval of raw settings including secrets for backend operations.
   */
  async getRawSettings() {
    const row = await this.prisma.systemSettings.upsert({
      where: { id: SINGLETON_RECORD_ID },
      update: {},
      create: DEFAULT_SETTINGS,
    });
    return decryptSystemSettingsRow(row);
  }

  /**
   * Public security configuration for the login, register, and forgot password pages.
   */
  async getPublicSecurityConfig(): Promise<{
    turnstileEnabled: boolean;
    turnstileSiteKey: string | null;
    uploadsEnabled: boolean;
    demoModeEnabled: boolean;
  }> {
    const demoModeEnabled = isDemoModeEnabled();
    try {
      const raw = await this.getRawSettings();
      const siteKey =
        raw.turnstileSiteKey || process.env.TURNSTILE_SITE_KEY || null;

      return {
        turnstileEnabled: Boolean(raw.turnstileEnabled && siteKey),
        turnstileSiteKey: siteKey,
        uploadsEnabled: isS3Configured(),
        demoModeEnabled,
      };
    } catch {
      return {
        turnstileEnabled: false,
        turnstileSiteKey: null,
        uploadsEnabled: isS3Configured(),
        demoModeEnabled,
      };
    }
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
    if (isDemoSandboxEnforced()) {
      return {
        ...settings,
        discordWebhookUrl: null,
        discordWebhookUrlPreview: null,
        hasDiscordWebhookUrl: false,
      };
    }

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
    const demoSandbox = isDemoSandboxEnforced();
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
      maxActiveTicketsPerCustomer: raw.maxActiveTicketsPerCustomer ?? 5,
      autoAssignEnabled: raw.autoAssignEnabled,
      offHoursSlaDeferralEnabled: raw.offHoursSlaDeferralEnabled,
      autoEscalateOnBreachEnabled: raw.autoEscalateOnBreachEnabled,
      discordEnabled: demoSandbox ? false : raw.discordEnabled,
      discordWebhookUrl: demoSandbox ? null : raw.discordWebhookUrl,
      discordWebhookUrlPreview: demoSandbox
        ? null
        : this.maskDiscordWebhookUrl(
            raw.discordWebhookUrl || process.env.DISCORD_WEBHOOK_URL,
          ),
      hasDiscordWebhookUrl: demoSandbox
        ? false
        : Boolean(raw.discordWebhookUrl || process.env.DISCORD_WEBHOOK_URL),
      discordChannelId: demoSandbox ? null : (raw.discordChannelId ?? null),
      discordRedactPii: raw.discordRedactPii,
      turnstileEnabled: demoSandbox ? false : raw.turnstileEnabled,
      turnstileSiteKey: demoSandbox ? null : effectiveSiteKey,
      hasTurnstileSecretKey: demoSandbox ? false : Boolean(effectiveSecretKey),
      smtpEnabled: demoSandbox ? false : (raw.smtpEnabled ?? true),
      smtpHost: demoSandbox
        ? 'smtp.demo-sandbox.local'
        : raw.smtpHost || process.env.SMTP_HOST || null,
      smtpPort: demoSandbox
        ? 587
        : (raw.smtpPort ?? (process.env.SMTP_PORT ? Number(process.env.SMTP_PORT) : 587)),
      smtpUser: demoSandbox
        ? 'sandbox-relay@ticketsupport.local'
        : raw.smtpUser || process.env.SMTP_USER || null,
      hasSmtpPass: demoSandbox ? true : Boolean(effectiveSmtpPass),
      smtpFrom: demoSandbox
        ? 'TicketSupport Sandbox <no-reply@ticketsupport.local>'
        : raw.smtpFrom ||
          process.env.SMTP_FROM ||
          'TicketSupport <no-reply@ticketsupport.local>',
      emailProvider: demoSandbox
        ? 'smtp'
        : raw.emailProvider === 'sendgrid'
          ? 'sendgrid'
          : 'smtp',
      hasSendgridApiKey: demoSandbox ? false : Boolean(effectiveSendgridApiKey),
      sendgridVerifyTemplateId: demoSandbox
        ? null
        : raw.sendgridVerifyTemplateId || null,
      sendgridResetTemplateId: demoSandbox
        ? null
        : raw.sendgridResetTemplateId || null,
      sendgridInviteTemplateId: demoSandbox
        ? null
        : raw.sendgridInviteTemplateId || null,
      emailTemplates: (raw.emailTemplates as EmailTemplatesDictionary) || null,
      updatedAt:
        raw.updatedAt instanceof Date
          ? raw.updatedAt.toISOString()
          : new Date().toISOString(),
      createdAt:
        raw.createdAt instanceof Date
          ? raw.createdAt.toISOString()
          : new Date().toISOString(),
    };
  }

  /**
   * Prevents visitors in public Demo Mode from overwriting external SMTP, SendGrid,
   * Turnstile, or Discord credentials/toggles (which could lock out all showcase users).
   */
  private assertDemoIntegrationCredentialsUnlocked(
    dto: UpdateOperationalSettingsDto,
    current: any,
  ): void {
    if (!isDemoSandboxEnforced()) {
      return;
    }

    const norm = (val?: string | null) => val?.trim() || null;
    const sanitized = this.sanitizeSettings(current);

    const differsFromBoth = (
      incoming: string | null | undefined,
      rawVal: string | null | undefined,
      sanitizedVal: string | null | undefined,
    ) => {
      if (incoming === undefined) return false;
      const normalizedIncoming = norm(incoming);
      return (
        normalizedIncoming !== norm(rawVal) &&
        normalizedIncoming !== norm(sanitizedVal)
      );
    };

    const isMutatingLockedField =
      Boolean(dto.turnstileSecretKey?.trim()) ||
      Boolean(dto.smtpPass?.trim()) ||
      Boolean(dto.sendgridApiKey?.trim()) ||
      (dto.turnstileEnabled !== undefined &&
        dto.turnstileEnabled !== current.turnstileEnabled &&
        dto.turnstileEnabled !== sanitized.turnstileEnabled) ||
      differsFromBoth(
        dto.turnstileSiteKey,
        current.turnstileSiteKey,
        sanitized.turnstileSiteKey,
      ) ||
      (dto.smtpEnabled !== undefined &&
        dto.smtpEnabled !== current.smtpEnabled &&
        dto.smtpEnabled !== sanitized.smtpEnabled) ||
      differsFromBoth(dto.smtpHost, current.smtpHost, sanitized.smtpHost) ||
      (dto.smtpPort !== undefined &&
        dto.smtpPort !== current.smtpPort &&
        dto.smtpPort !== sanitized.smtpPort) ||
      differsFromBoth(dto.smtpUser, current.smtpUser, sanitized.smtpUser) ||
      differsFromBoth(dto.smtpFrom, current.smtpFrom, sanitized.smtpFrom) ||
      (dto.discordEnabled !== undefined &&
        dto.discordEnabled !== current.discordEnabled &&
        dto.discordEnabled !== sanitized.discordEnabled) ||
      (dto.discordWebhookUrl !== undefined &&
        Boolean(dto.discordWebhookUrl?.trim()) &&
        norm(dto.discordWebhookUrl) !== norm(current.discordWebhookUrl)) ||
      differsFromBoth(
        dto.discordChannelId,
        current.discordChannelId,
        sanitized.discordChannelId,
      );

    if (isMutatingLockedField) {
      throw new ForbiddenException(
        'External integration credentials are locked in public Demo Mode to prevent sandbox lockout.',
      );
    }
  }

  async updateSettings(
    dto: UpdateOperationalSettingsDto,
    actor: { id?: string; email: string; role: 'ADMIN' | 'AGENT' | 'CUSTOMER'; ip?: string },
  ): Promise<SanitizedOperationalSettings> {
    const current = await this.getRawSettings();
    this.assertDemoIntegrationCredentialsUnlocked(dto, current);

    const demoSandbox = isDemoSandboxEnforced();

    // Lockout Prevention Guard: Cannot enable Turnstile without both site key and secret key configured
    if (!demoSandbox) {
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
    }

    const updateData: Record<string, unknown> = {};

    if (dto.maxActiveTicketsPerAgent !== undefined) {
      updateData.maxActiveTicketsPerAgent = dto.maxActiveTicketsPerAgent;
    }
    if (dto.maxActiveTicketsPerCustomer !== undefined) {
      updateData.maxActiveTicketsPerCustomer = dto.maxActiveTicketsPerCustomer;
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
    if (dto.discordRedactPii !== undefined) {
      updateData.discordRedactPii = dto.discordRedactPii;
    }

    if (!demoSandbox) {
      if (dto.discordEnabled !== undefined) {
        updateData.discordEnabled = dto.discordEnabled;
      }
      if (typeof dto.discordWebhookUrl === 'string' && dto.discordWebhookUrl.trim().length > 0) {
        updateData.discordWebhookUrl = dto.discordWebhookUrl;
      }
      if (dto.discordChannelId !== undefined) {
        updateData.discordChannelId = dto.discordChannelId;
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
      // Write-only preservation: only update secret if a non-empty string is explicitly supplied
      if (typeof dto.turnstileSecretKey === 'string' && dto.turnstileSecretKey.trim().length > 0) {
        updateData.turnstileSecretKey = dto.turnstileSecretKey;
      }
      if (dto.smtpEnabled !== undefined) {
        updateData.smtpEnabled = dto.smtpEnabled;
      }
      if (dto.smtpHost !== undefined) {
        if (typeof dto.smtpHost === 'string' && dto.smtpHost.trim().length > 0) {
          await this.mailService.assertSafeSmtpHost(dto.smtpHost.trim());
        }
        updateData.smtpHost = dto.smtpHost;
      }
      if (dto.smtpPort !== undefined) {
        updateData.smtpPort = dto.smtpPort;
      }
      if (dto.smtpUser !== undefined) {
        updateData.smtpUser = dto.smtpUser;
      }
      // Write-only preservation: only update password if explicitly supplied
      if (typeof dto.smtpPass === 'string' && dto.smtpPass.trim().length > 0) {
        updateData.smtpPass = dto.smtpPass;
      }
      if (dto.smtpFrom !== undefined) {
        updateData.smtpFrom = dto.smtpFrom;
      }
      if (dto.emailProvider !== undefined) {
        updateData.emailProvider = 'smtp'; // SendGrid Web API selector is coming soon
      }
      // Write-only preservation: only update SendGrid API key if explicitly supplied
      if (typeof dto.sendgridApiKey === 'string' && dto.sendgridApiKey.trim().length > 0) {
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
    }
    if (dto.emailTemplates !== undefined) {
      updateData.emailTemplates = dto.emailTemplates ?? Prisma.JsonNull;
    }

    const dbUpdateData: Record<string, unknown> = { ...updateData };
    for (const secretField of SECRET_SETTING_FIELDS) {
      if (typeof dbUpdateData[secretField] === 'string') {
        dbUpdateData[secretField] = encryptSettingSecret(dbUpdateData[secretField] as string);
      }
    }

    const rawUpdated = await this.prisma.systemSettings.update({
      where: { id: 'singleton' },
      data: dbUpdateData,
    });
    const updated = decryptSystemSettingsRow(rawUpdated);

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
  ): Promise<{
    message: string;
    transport: string;
    recipient: string;
    templateType: string;
    mode: 'live' | 'sandbox';
    logId?: string | null;
  }> {
    const targetEmail = dto.toEmail || actor.email;
    const templateType = (dto.templateType || 'TEST_DELIVERY') as EmailTemplateKey;

    if (isDemoSandboxEnforced()) {
      const rawSettings = await this.getRawSettings();
      const emailTemplates = (rawSettings.emailTemplates as Record<string, any> | null) || null;
      const rendered = EnterpriseEmailBuilder.render({
        templateKey: templateType,
        config: emailTemplates?.[templateType],
        variables: {
          appName: 'TicketSupport',
          timestamp: new Date().toUTCString(),
          smtpHost: 'smtp.demo-sandbox.local',
          smtpPort: 587,
          actorEmail: actor.email,
          actorName: actor.email.split('@')[0],
          triggeredBy: actor.email,
          ticketId: 'DEMO-TEST',
          ticketTitle: 'Sandbox Integration Verification',
          ticketUrl: `${this.mailService.getFrontendUrl()}/admin`,
          portalUrl: `${this.mailService.getFrontendUrl()}/portal`,
          fullName: actor.email.split('@')[0],
          code: '482910',
          inviteCode: 'SANDBOX-INVITE',
          invitedBy: actor.email,
        },
      });

      const messageId = `<sandbox-${randomUUID()}@ticketsupport.local>`;
      const createdLog = await this.prisma.emailDeliveryLog.create({
        data: {
          recipientEmail: targetEmail,
          templateKey: templateType,
          subject: rendered.subject,
          html: rendered.html,
          text: rendered.text,
          status: 'SENT',
          isRetryable: false,
          transport: DEMO_DEFAULT_MAIL_TRANSPORTS.SANDBOX,
          messageId,
          attemptsMade: 1,
          maxAttempts: 1,
          sentAt: new Date(),
        },
      });

      this.realtimeService?.emit({
        type: 'EMAIL_DELIVERY_UPDATED',
        recipientRoles: ['ADMIN'],
        payload: {
          logId: createdLog.id,
          status: 'SENT',
          recipientEmail: targetEmail,
        },
      });

      return {
        message: `Sandbox email (${templateType}) rendered to Outbox for ${targetEmail}.`,
        transport: DEMO_DEFAULT_MAIL_TRANSPORTS.SANDBOX,
        recipient: targetEmail,
        templateType,
        mode: 'sandbox',
        logId: createdLog.id,
      };
    }

    const result = await this.mailService.sendTestEmail(targetEmail, actor.email, templateType);

    if (this.mailQueueService) {
      this.mailQueueService.replayFailedDeliveries('TEST_EMAIL_VERIFIED').catch((err) => {
        this.logger.warn(`Failed to replay queue on test email success: ${formatNetworkError(err)}`);
      });
    }

    return {
      message: `Test email (${templateType}) dispatched to ${targetEmail} via ${result.transport}.`,
      transport: result.transport,
      recipient: targetEmail,
      templateType,
      mode: 'live',
      logId: null,
    };
  }

  async sendTestDiscord(
    dto: TestDiscordDto,
    _actor: { email: string },
  ): Promise<TestDiscordResponseDto> {
    if (!this.discordService) {
      throw new BadRequestException('Discord integration service is not available');
    }

    if (isDemoSandboxEnforced()) {
      const result = await this.discordService.sendTestWebhook();
      return {
        ...result,
        mode: 'sandbox',
      };
    }

    const targetUrl =
      dto.webhookUrl?.trim() ||
      (await this.getSettings()).discordWebhookUrl ||
      process.env.DISCORD_WEBHOOK_URL ||
      null;
    if (!targetUrl) {
      throw new BadRequestException('Discord Webhook URL is required to run a test.');
    }
    const result = await this.discordService.sendTestWebhook(targetUrl, dto.channelId);
    return {
      ...result,
      mode: 'live',
    };
  }

  async getEmailLogDetail(logId: string) {
    if (!this.mailQueueService) {
      throw new BadRequestException('Email outbox service is not available');
    }
    const log = await this.mailQueueService.getDeliveryLogById(logId);
    return {
      id: log.id,
      jobId: log.jobId ?? null,
      ticketId: log.ticketId ?? null,
      recipientEmail: log.recipientEmail,
      templateKey: log.templateKey,
      subject: log.subject,
      html: log.html ?? null,
      text: log.text ?? null,
      status: log.status,
      isRetryable: Boolean(log.isRetryable),
      transport: log.transport ?? null,
      messageId: log.messageId ?? null,
      attemptsMade: log.attemptsMade ?? 0,
      maxAttempts: log.maxAttempts ?? 5,
      lastError: log.lastError ?? null,
      sentAt: log.sentAt instanceof Date ? log.sentAt.toISOString() : (log.sentAt ?? null),
      createdAt:
        log.createdAt instanceof Date
          ? log.createdAt.toISOString()
          : String(log.createdAt || new Date().toISOString()),
      updatedAt:
        log.updatedAt instanceof Date
          ? log.updatedAt.toISOString()
          : String(log.updatedAt || new Date().toISOString()),
    };
  }

  async getDiscordSandboxFeed() {
    const raw = await this.getRawSettings().catch(() => null);
    const entries = this.webhookSandboxFeed
      ? await this.webhookSandboxFeed.listEntries()
      : [];
    return {
      demoModeEnabled: isDemoModeEnabled(),
      redactPii: Boolean(raw?.discordRedactPii),
      entries,
    };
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

  /**
   * Returns live operational telemetry (BullMQ queue counts, Socket.IO presence,
   * SLA business-hours window, and core database counts).
   */
  async getSystemTelemetry(): Promise<SystemTelemetryResponseDto> {
    const slaService = await this.resolveSlaService();
    const [
      queueHealth,
      slaWindow,
      tickets,
      openTickets,
      breachedTickets,
      emailLogs,
      suppressedEmails,
      auditLogs,
      kbArticles,
      kbAgg,
    ] = await Promise.all([
      this.mailQueueService
        ? this.mailQueueService.getQueueHealth()
        : Promise.resolve({
            name: 'email-delivery',
            redisConnected: false,
            waiting: 0,
            active: 0,
            completed: 0,
            failed: 0,
            delayed: 0,
          }),
      slaService
        ? slaService.getCurrentWorkingWindowStatus()
        : Promise.resolve({
            timezone: 'Asia/Manila',
            calendarName: 'Philippines Standard',
            isOpen: true,
            nextWindowStart: null,
          }),
      this.prisma.ticket.count().catch(() => 0),
      this.prisma.ticket
        .count({ where: { status: { in: ['OPEN', 'IN_PROGRESS', 'NEEDS_INFO'] } } })
        .catch(() => 0),
      this.prisma.ticket
        .count({
          where: {
            OR: [
              { firstResponseBreachedAt: { not: null } },
              { resolutionBreachedAt: { not: null } },
            ],
          },
        })
        .catch(() => 0),
      this.prisma.emailDeliveryLog.count().catch(() => 0),
      this.prisma.emailDeliveryLog.count({ where: { status: 'SUPPRESSED' } }).catch(() => 0),
      this.prisma.auditLog.count().catch(() => 0),
      this.prisma.knowledgeArticle.count({ where: { status: 'PUBLISHED' } }).catch(() => 0),
      this.prisma.knowledgeArticle
        .aggregate({ _sum: { deflectionCount: true } })
        .catch(() => ({ _sum: { deflectionCount: 0 } })),
    ]);

    const realtime = this.realtimeGateway
      ? this.realtimeGateway.getRealtimeMetrics()
      : {
          connectedUsersCount: 0,
          activeTicketRoomsCount: 0,
          totalSocketConnections: 0,
          activeRooms: [],
        };

    return {
      demoModeEnabled: isDemoModeEnabled(),
      maxDemoTickets: getDemoMaxTotalTickets(),
      generatedAt: new Date().toISOString(),
      mailQueue: {
        enabled: queueHealth.redisConnected,
        queueName: queueHealth.name,
        waiting: queueHealth.waiting,
        active: queueHealth.active,
        completed: queueHealth.completed,
        failed: queueHealth.failed,
        delayed: queueHealth.delayed,
      },
      realtime,
      slaWindow,
      database: {
        tickets,
        openTickets,
        breachedTickets,
        emailLogs,
        suppressedEmails,
        auditLogs,
        kbArticles,
        totalDeflections: kbAgg?._sum?.deflectionCount || 0,
      },
    };
  }

  /**
   * Executes live interactive demo events (agent collision, SLA sweep, bounce suppression,
   * urgent ticket spike, or idempotent showcase baseline reset).
   */
  async simulateDemoEvent(
    dto: SimulateDemoEventDto,
    actor: { id?: string; email: string; role: 'ADMIN' | 'AGENT' | 'CUSTOMER'; fullName?: string; ip?: string },
  ): Promise<SimulateDemoEventResponseDto> {
    if (!isDemoModeEnabled()) {
      throw new ForbiddenException('Interactive demo simulations are disabled');
    }

    switch (dto.type) {
      case 'AGENT_COLLISION':
        return this.runAgentCollisionSimulation(dto.ticketId, actor);
      case 'SLA_SWEEP':
        return this.runSlaSweepSimulation(actor);
      case 'EMAIL_SUPPRESSED':
        return this.runEmailSuppressedSimulation(actor);
      case 'URGENT_TICKET':
        return this.runUrgentTicketSimulation(actor);
      case 'RESET_DEMO':
        if (actor.role !== 'ADMIN') {
          throw new ForbiddenException(
            'Showcase database reset is restricted to administrators.',
          );
        }
        return this.runDemoResetSimulation(actor);
    }
  }

  private async runAgentCollisionSimulation(
    requestedTicketId: string | undefined,
    actor: { id?: string; email: string; role: string },
  ): Promise<SimulateDemoEventResponseDto> {
    let targetTicket = requestedTicketId
      ? await this.prisma.ticket.findUnique({ where: { id: requestedTicketId } })
      : null;

    if (!targetTicket) {
      if (actor.role === 'AGENT' && actor.id) {
        targetTicket = await this.prisma.ticket.findFirst({
          where: {
            status: { in: ['OPEN', 'IN_PROGRESS', 'NEEDS_INFO'] },
            OR: [{ assigneeId: actor.id }, { assigneeId: null }],
          },
          orderBy: { createdAt: 'desc' },
        });
      }

      if (!targetTicket) {
        targetTicket = await this.prisma.ticket.findFirst({
          where: { status: { in: ['OPEN', 'IN_PROGRESS', 'NEEDS_INFO'] } },
          orderBy: { createdAt: 'desc' },
        });
      }
    }

    if (!targetTicket) {
      throw new BadRequestException('No active ticket available to simulate collision');
    }

    const simulatedPeer =
      actor.email.toLowerCase() === 'marco@ticketsupport.local'
        ? {
            userId: 'sim-agent-sam',
            email: 'agent@ticketsupport.local',
            fullName: 'Sam Chen (Senior Support Engineer)',
            role: 'AGENT' as const,
          }
        : {
            userId: 'sim-agent-marco',
            email: 'marco@ticketsupport.local',
            fullName: 'Marco Santos (Infra Specialist)',
            role: 'AGENT' as const,
          };

    const result = this.realtimeGateway
      ? this.realtimeGateway.simulateAgentCollision(targetTicket.id, simulatedPeer)
      : { ticketId: targetTicket.id, viewerName: simulatedPeer.fullName, ttlSeconds: 20 };

    return {
      simulated: 'AGENT_COLLISION',
      message: `Live presence active: ${result.viewerName} is viewing "${targetTicket.title.slice(0, 44)}" for ${result.ttlSeconds}s.`,
      ticketId: result.ticketId,
      emailLogId: null,
    };
  }

  private async runSlaSweepSimulation(actor: {
    id?: string;
    email: string;
    role: 'ADMIN' | 'AGENT' | 'CUSTOMER';
    ip?: string;
  }): Promise<SimulateDemoEventResponseDto> {
    const slaService = await this.resolveSlaService();
    if (slaService) {
      await slaService.sweepSlaDeadlines();
    }

    const sampleTicket = await this.prisma.ticket
      .findFirst({ where: { status: { in: ['OPEN', 'IN_PROGRESS'] } }, orderBy: { createdAt: 'desc' } })
      .catch(() => null);

    if (this.realtimeService) {
      this.realtimeService.emit({
        type: 'TICKET_UPDATED',
        recipientRoles: ['ADMIN', 'AGENT'],
        payload: {
          ticketId: sampleTicket?.id || 'sla-sweep',
          simulated: true,
          reason: 'SLA_SWEEP',
        },
      });
    }

    await this.auditService
      .record(this.prisma, {
        actorId: actor.id || null,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'SLA_SWEEP_SIMULATED',
        entityType: 'SYSTEM',
        entityId: 'sla-monitor',
        summary: 'Triggered manual SLA warning/breach evaluation sweep from Demo Showcase',
        ip: actor.ip || null,
      })
      .catch(() => {});

    return {
      simulated: 'SLA_SWEEP',
      message: 'Executed live SLA deadline sweep and broadcast ticket sync updates.',
      ticketId: sampleTicket?.id || null,
      emailLogId: null,
    };
  }

  private async runEmailSuppressedSimulation(actor: {
    id?: string;
    email: string;
    role: 'ADMIN' | 'AGENT' | 'CUSTOMER';
    ip?: string;
  }): Promise<SimulateDemoEventResponseDto> {
    const sampleTicket = await this.prisma.ticket
      .findFirst({ orderBy: { createdAt: 'desc' } })
      .catch(() => null);

    const log = await this.prisma.emailDeliveryLog.create({
      data: {
        jobId: `sim-suppressed-${Date.now()}`,
        ticketId: sampleTicket?.id || null,
        recipientEmail: `bounced-${Date.now().toString().slice(-4)}@invalid-corp.test`,
        templateKey: 'TICKET_CREATED',
        subject: '[Demo Suppression] Automated Bounce Guard Protection',
        text: 'Outbound delivery halted prior to relay dispatch due to prior hard bounce.',
        status: 'SUPPRESSED',
        isRetryable: false,
        transport: 'suppression-guard',
        attemptsMade: 1,
        maxAttempts: 5,
        lastError: 'SMTP 550 5.1.1 Permanent hard bounce suppression active (simulated)',
      },
    });

    await this.auditService
      .record(this.prisma, {
        actorId: actor.id || null,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'email.delivery.suppressed_bounce',
        entityType: 'EMAIL_DELIVERY',
        entityId: log.id,
        summary: `Suppressed outbound email to ${log.recipientEmail} (simulated bounce guard)`,
        ip: actor.ip || null,
      })
      .catch(() => {});

    if (this.realtimeService) {
      this.realtimeService.emit({
        type: 'EMAIL_DELIVERY_UPDATED',
        recipientRoles: ['ADMIN', 'AGENT'],
        payload: { logId: log.id, status: 'SUPPRESSED' },
      });
    }

    return {
      simulated: 'EMAIL_SUPPRESSED',
      message: `Recorded SUPPRESSED bounce log for ${log.recipientEmail} and logged immutable audit event.`,
      ticketId: sampleTicket?.id || null,
      emailLogId: log.id,
    };
  }

  private async runUrgentTicketSimulation(actor: {
    id?: string;
    email: string;
    role: 'ADMIN' | 'AGENT' | 'CUSTOMER';
    ip?: string;
  }): Promise<SimulateDemoEventResponseDto> {
    const requester =
      (await this.prisma.user.findUnique({ where: { email: 'david@ticketsupport.local' } })) ||
      (await this.prisma.user.findUnique({ where: { email: 'customer@ticketsupport.local' } }));
    const sam = await this.prisma.user.findUnique({
      where: { email: 'agent@ticketsupport.local' },
    });

    const creatorId = requester?.id || actor.id;
    if (!creatorId) {
      throw new BadRequestException('No showcase requester account available');
    }

    const assigneeId = actor.role === 'AGENT' && actor.id ? actor.id : sam?.id || null;
    const now = new Date();
    const firstResponseDueAt = new Date(now.getTime() + 30 * 60_000);
    const resolutionDueAt = new Date(now.getTime() + 240 * 60_000);

    const created = await this.prisma.ticket.create({
      data: {
        title: `URGENT Production Webhook HMAC Failures (${now.toISOString().slice(11, 16)} UTC)`,
        description:
          'Simulated urgent incident: Multiple payment webhook retries failing signature validation on eu-west edge.',
        status: 'OPEN',
        priority: 'URGENT',
        department: 'TECHNICAL_SUPPORT',
        creatorId,
        assigneeId,
        firstResponseDueAt,
        resolutionDueAt,
        autoEscalated: true,
        escalationReason: '24/7 Urgent priority routing engaged during live demo simulation',
      },
    });

    await enforceDemoTicketFifoCap(this.prisma, created.id);

    if (this.realtimeService) {
      this.realtimeService.emit({
        type: 'TICKET_CREATED',
        recipientRoles: ['ADMIN', 'AGENT'],
        recipientUserIds: [creatorId],
        payload: {
          id: created.id,
          title: created.title,
          status: created.status,
          priority: created.priority,
          department: created.department,
          assigneeId: created.assigneeId,
        },
      });
    }

    await this.auditService
      .record(this.prisma, {
        actorId: actor.id || null,
        actorEmail: actor.email,
        actorRole: actor.role,
        action: 'TICKET_SIMULATED',
        entityType: 'TICKET',
        entityId: created.id,
        summary: `Simulated URGENT ticket spike "${created.title}" with 30m 24/7 SLA`,
        ip: actor.ip || null,
      })
      .catch(() => {});

    return {
      simulated: 'URGENT_TICKET',
      message: `Dispatched live URGENT ticket "${created.title.slice(0, 46)}" with 30m first-response SLA.`,
      ticketId: created.id,
      emailLogId: null,
    };
  }

  private resolveSeedScriptPath(): string | null {
    const currentDir = dirname(fileURLToPath(import.meta.url));
    const candidates = [
      resolve(process.cwd(), 'scripts/seed-local-users.mjs'),
      resolve(process.cwd(), 'apps/api/scripts/seed-local-users.mjs'),
      resolve(currentDir, '../../../scripts/seed-local-users.mjs'),
    ];
    return candidates.find((p) => existsSync(p)) || null;
  }

  private async executeSeedResetScript(): Promise<void> {
    const scriptPath = this.resolveSeedScriptPath();
    if (!scriptPath) {
      throw new BadRequestException('Showcase reset is currently unavailable.');
    }

    const runReset = () =>
      execFileAsync('node', [scriptPath, '--reset-visitors'], {
        env: process.env,
        timeout: DEMO_SEED_TIMEOUT_MS,
      });

    if (typeof this.prisma.withAdvisoryLock === 'function') {
      const { acquired } = await this.prisma.withAdvisoryLock(
        DEMO_ADVISORY_LOCK_ID,
        runReset,
      );
      if (!acquired) {
        throw new BadRequestException(
          'A showcase baseline reset is currently running on another instance.',
        );
      }
      return;
    }

    await runReset();
  }

  private broadcastDemoResetEvents(reason: 'DEMO_RESET' | 'DEMO_SWEEP'): void {
    this.realtimeGateway?.clearSimulatedCollisions?.();
    if (!this.realtimeService) return;

    const resetAt = new Date().toISOString();
    this.realtimeService.emit({
      type: 'TICKET_UPDATED',
      recipientRoles: ['ADMIN', 'AGENT', 'CUSTOMER'],
      payload: { reason, resetAt },
    });
    this.realtimeService.emit({
      type: 'EMAIL_DELIVERY_UPDATED',
      recipientRoles: ['ADMIN', 'AGENT'],
      payload: { reason, resetAt },
    });
    this.realtimeService.emit({
      type: 'INCIDENT_BANNER_CHANGED',
      recipientRoles: ['ADMIN', 'AGENT', 'CUSTOMER'],
      payload: { reason, resetAt },
    });
  }

  private async runDemoResetSimulation(actor: {
    id?: string;
    email: string;
    role: 'ADMIN' | 'AGENT' | 'CUSTOMER';
    ip?: string;
  }): Promise<SimulateDemoEventResponseDto> {
    if (this.isResettingDemo) {
      throw new BadRequestException(
        'A showcase baseline reset is already in progress. Please wait a moment.',
      );
    }

    const now = Date.now();
    if (now - this.lastDemoResetAt < DEMO_RESET_COOLDOWN_MS) {
      const remaining = Math.ceil((DEMO_RESET_COOLDOWN_MS - (now - this.lastDemoResetAt)) / 1000);
      throw new BadRequestException(
        `Showcase reset cooldown active. Please wait ${remaining}s before resetting again.`,
      );
    }

    this.isResettingDemo = true;
    try {
      await this.executeSeedResetScript();
      await this.webhookSandboxFeed?.clear();
      this.lastDemoResetAt = Date.now();

      this.broadcastDemoResetEvents('DEMO_RESET');

      await this.auditService
        .record(this.prisma, {
          actorId: actor.id || null,
          actorEmail: actor.email,
          actorRole: actor.role,
          action: 'DEMO_SHOWCASE_RESET',
          entityType: 'SYSTEM',
          entityId: 'showcase-baseline',
          summary: 'Restored showcase database to clean 15-ticket live baseline',
          ip: actor.ip || null,
        })
        .catch(() => {});

      return {
        simulated: 'RESET_DEMO',
        message: 'Restored showcase database to pristine 15-ticket live baseline.',
        ticketId: null,
        emailLogId: null,
      };
    } finally {
      this.isResettingDemo = false;
    }
  }

  /**
   * Background sweeper that removes aged visitor/simulated demo records after the
   * configured TTL (default 30 minutes) and heals missing baseline showcase tickets.
   */
  @Cron('*/15 * * * *')
  async sweepStaleDemoData(): Promise<{
    swept: boolean;
    deletedCount: number;
    baselineRestored: boolean;
  }> {
    if (
      !isDemoSandboxEnforced() ||
      this.isResettingDemo ||
      typeof this.prisma?.ticket?.deleteMany !== 'function'
    ) {
      return { swept: false, deletedCount: 0, baselineRestored: false };
    }

    const ttlMs = getDemoSweepTtlMs();
    const cutoff = new Date(Date.now() - ttlMs);
    const baselineTitles = Array.from(DEMO_BASELINE_TICKET_TITLES);
    const baselineSlugs = Array.from(DEMO_BASELINE_KB_SLUGS);
    let deletedCount = 0;
    let baselineRestored = false;

    const countResult = (res: unknown): number =>
      res && typeof res === 'object' && 'count' in res && typeof (res as any).count === 'number'
        ? (res as any).count
        : 0;

    try {
      const deletedTickets = await this.prisma.ticket.deleteMany({
        where: {
          title: { notIn: baselineTitles },
          createdAt: { lt: cutoff },
        },
      });
      deletedCount += countResult(deletedTickets);

      // Remove visitor comments posted on baseline tickets after the latest baseline seed/reset
      if (
        typeof this.prisma.comment?.deleteMany === 'function' &&
        typeof this.prisma.auditLog?.findFirst === 'function'
      ) {
        const lastBaselineSeed = await this.prisma.auditLog
          .findFirst({
            where: { action: { in: ['USER_DEMO_SEEDED', 'DEMO_SHOWCASE_RESET'] } },
            orderBy: { createdAt: 'desc' },
            select: { createdAt: true },
          })
          .catch(() => null);

        if (lastBaselineSeed?.createdAt && lastBaselineSeed.createdAt < cutoff) {
          const deletedComments = await this.prisma.comment.deleteMany({
            where: {
              createdAt: {
                gt: lastBaselineSeed.createdAt,
                lt: cutoff,
              },
              ticket: { title: { in: baselineTitles } },
            },
          });
          deletedCount += countResult(deletedComments);
        }
      }

      if (typeof this.prisma.emailDeliveryLog?.deleteMany === 'function') {
        const deletedLogs = await this.prisma.emailDeliveryLog.deleteMany({
          where: {
            OR: [
              { jobId: null },
              { NOT: { jobId: { startsWith: 'demo-mail-' } } },
            ],
            createdAt: { lt: cutoff },
          },
        });
        deletedCount += countResult(deletedLogs);
      }

      if (typeof this.prisma.knowledgeArticle?.deleteMany === 'function') {
        const deletedArticles = await this.prisma.knowledgeArticle.deleteMany({
          where: {
            slug: { notIn: baselineSlugs },
            createdAt: { lt: cutoff },
          },
        });
        deletedCount += countResult(deletedArticles);
      }

      if (typeof this.prisma.cannedResponse?.deleteMany === 'function') {
        const deletedMacros = await this.prisma.cannedResponse.deleteMany({
          where: {
            createdById: { not: null },
            createdAt: { lt: cutoff },
          },
        });
        deletedCount += countResult(deletedMacros);
      }

      if (typeof this.prisma.incidentBanner?.deleteMany === 'function') {
        const deletedBanners = await this.prisma.incidentBanner.deleteMany({
          where: {
            title: { not: DEMO_BASELINE_BANNER_TITLE },
            createdAt: { lt: cutoff },
          },
        });
        deletedCount += countResult(deletedBanners);
      }

      if (typeof this.prisma.invite?.deleteMany === 'function') {
        const deletedInvites = await this.prisma.invite.deleteMany({
          where: { createdAt: { lt: cutoff } },
        });
        deletedCount += countResult(deletedInvites);
      }

      if (typeof this.prisma.stagedRegistration?.deleteMany === 'function') {
        const deletedStaged = await this.prisma.stagedRegistration.deleteMany({
          where: { createdAt: { lt: cutoff } },
        });
        deletedCount += countResult(deletedStaged);
      }

      // Heal missing baseline showcase tickets if sandbox has been idle past TTL
      if (
        typeof this.prisma.ticket?.count === 'function' &&
        typeof this.prisma.ticket?.findFirst === 'function'
      ) {
        const baselineCount = await this.prisma.ticket.count({
          where: { title: { in: baselineTitles } },
        });
        const unratedResolvedCount = await this.prisma.ticket.count({
          where: {
            creator: { email: 'customer@ticketsupport.local' },
            status: 'RESOLVED',
            csatRating: null,
          },
        });
        if (
          (baselineCount < baselineTitles.length || unratedResolvedCount === 0) &&
          this.resolveSeedScriptPath()
        ) {
          const recentActivity = await this.prisma.ticket.findFirst({
            where: { updatedAt: { gte: cutoff } },
            select: { id: true },
          });
          if (!recentActivity) {
            this.isResettingDemo = true;
            try {
              await this.executeSeedResetScript();
              baselineRestored = true;
            } finally {
              this.isResettingDemo = false;
            }
          }
        }
      }

      if (deletedCount > 0 || baselineRestored) {
        this.broadcastDemoResetEvents('DEMO_SWEEP');
        this.logger.log(
          `Demo sweeper removed ${deletedCount} stale record(s)${baselineRestored ? ' and restored missing baseline showcase data' : ''}.`,
        );
      }

      return {
        swept: deletedCount > 0 || baselineRestored,
        deletedCount,
        baselineRestored,
      };
    } catch (err) {
      this.logger.warn(
        `Demo sweeper encountered an error: ${err instanceof Error ? err.message : String(err)}`,
      );
      return { swept: false, deletedCount, baselineRestored };
    }
  }
}
