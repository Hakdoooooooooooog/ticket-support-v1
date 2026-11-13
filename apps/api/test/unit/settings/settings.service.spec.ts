import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { SettingsService } from '../../../src/settings/settings.service.js';
import { updateOperationalSettingsSchema } from '../../../src/settings/dto/settings.dto.js';
import { PrismaService } from '../../../src/database/prisma.service.js';
import { AuditService } from '../../../src/audit/audit.service.js';
import { MailService } from '../../../src/mail/mail.service.js';

describe('SettingsService', () => {
  let service: SettingsService;
  let prisma: PrismaService;
  let auditService: AuditService;
  let mailService: MailService;

  const mockSettings = {
    id: 'singleton',
    maxActiveTicketsPerAgent: 5,
    autoAssignEnabled: true,
    offHoursSlaDeferralEnabled: true,
    autoEscalateOnBreachEnabled: true,
    discordEnabled: false,
    discordWebhookUrl: null,
    discordRedactPii: false,
    turnstileEnabled: false,
    turnstileSiteKey: null,
    turnstileSecretKey: null,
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
    updatedAt: new Date('2026-11-06T00:00:00.000Z'),
    createdAt: new Date('2026-11-06T00:00:00.000Z'),
  };

  beforeEach(() => {
    prisma = {
      systemSettings: {
        upsert: vi.fn().mockResolvedValue({ ...mockSettings }),
        update: vi.fn(),
      },
    } as unknown as PrismaService;

    auditService = {
      record: vi.fn().mockResolvedValue({ id: 'audit-1' }),
    } as unknown as AuditService;

    mailService = {
      sendTestEmail: vi.fn().mockResolvedValue({ success: true, transport: 'console-preview' }),
      invalidateConfigCache: vi.fn(),
    } as unknown as MailService;

    service = new SettingsService(prisma, auditService, mailService);
  });

  it('retrieves singleton settings via upsert and sanitizes secrets', async () => {
    const rawWithSecrets = {
      ...mockSettings,
      turnstileSecretKey: '0x4AAAAAAsecret',
      smtpPass: 'supersecretpass',
    };
    vi.mocked(prisma.systemSettings.upsert).mockResolvedValue(rawWithSecrets as any);

    const result = await service.getSettings();
    expect(prisma.systemSettings.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'singleton' } }),
    );
    expect(result.maxActiveTicketsPerAgent).toBe(5);
    expect((result as any).turnstileSecretKey).toBeUndefined();
    expect((result as any).smtpPass).toBeUndefined();
    expect(result.hasTurnstileSecretKey).toBe(true);
    expect(result.hasSmtpPass).toBe(true);
  });

  it('provides public security configuration without leaking secrets', async () => {
    vi.mocked(prisma.systemSettings.upsert).mockResolvedValue({
      ...mockSettings,
      turnstileEnabled: true,
      turnstileSiteKey: '0x4AAAAAAtestsitekey',
      turnstileSecretKey: '0x4AAAAAAsecret',
    } as any);

    const config = await service.getPublicSecurityConfig();
    expect(config.turnstileEnabled).toBe(true);
    expect(config.turnstileSiteKey).toBe('0x4AAAAAAtestsitekey');
    expect((config as any).turnstileSecretKey).toBeUndefined();
  });

  it('blocks enabling Turnstile if site key or secret key is missing (lockout prevention guard)', async () => {
    await expect(
      service.updateSettings(
        { turnstileEnabled: true, turnstileSiteKey: '', turnstileSecretKey: '' },
        { id: 'admin-1', email: 'admin@example.com', role: 'ADMIN' },
      ),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.systemSettings.update).not.toHaveBeenCalled();
  });

  it('updates settings, redacts secrets in audit diff, and logs SYSTEM_SETTINGS_UPDATED', async () => {
    const updatedMock = {
      ...mockSettings,
      maxActiveTicketsPerAgent: 8,
      turnstileEnabled: true,
      turnstileSiteKey: 'site-key-123',
      turnstileSecretKey: 'secret-key-123',
    };
    vi.mocked(prisma.systemSettings.update).mockResolvedValue(updatedMock as any);

    const result = await service.updateSettings(
      {
        maxActiveTicketsPerAgent: 8,
        turnstileEnabled: true,
        turnstileSiteKey: 'site-key-123',
        turnstileSecretKey: 'secret-key-123',
      },
      { id: 'admin-1', email: 'admin@example.com', role: 'ADMIN', ip: '127.0.0.1' },
    );

    expect(prisma.systemSettings.update).toHaveBeenCalledWith({
      where: { id: 'singleton' },
      data: expect.objectContaining({
        maxActiveTicketsPerAgent: 8,
        turnstileEnabled: true,
        turnstileSiteKey: 'site-key-123',
        turnstileSecretKey: 'secret-key-123',
      }),
    });

    expect(auditService.record).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        action: 'SYSTEM_SETTINGS_UPDATED',
        actorEmail: 'admin@example.com',
        entityId: 'singleton',
        changes: expect.objectContaining({
          turnstileSecretKey: { from: '[REDACTED]', to: '[REDACTED]' },
          maxActiveTicketsPerAgent: { from: 5, to: 8 },
        }),
      }),
    );

    expect(result.maxActiveTicketsPerAgent).toBe(8);
    expect(result.hasTurnstileSecretKey).toBe(true);
  });

  it('preserves existing secrets when empty string or undefined is passed', async () => {
    const currentWithSecrets = {
      ...mockSettings,
      turnstileSiteKey: 'site-123',
      turnstileSecretKey: 'keep-this-secret',
    };
    vi.mocked(prisma.systemSettings.upsert).mockResolvedValue(currentWithSecrets as any);
    vi.mocked(prisma.systemSettings.update).mockResolvedValue({
      ...currentWithSecrets,
      maxActiveTicketsPerAgent: 10,
    } as any);

    await service.updateSettings(
      { maxActiveTicketsPerAgent: 10, turnstileSecretKey: '' },
      { id: 'admin-1', email: 'admin@example.com', role: 'ADMIN' },
    );

    expect(prisma.systemSettings.update).toHaveBeenCalledWith({
      where: { id: 'singleton' },
      data: {
        maxActiveTicketsPerAgent: 10,
      },
    });
  });

  it('dispatches test email to specified recipient or fallback to actor email', async () => {
    const res = await service.sendTestEmail(
      { toEmail: 'test@recipient.com', templateType: 'TEST_DELIVERY' },
      { email: 'admin@example.com' },
    );

    expect(mailService.sendTestEmail).toHaveBeenCalledWith(
      'test@recipient.com',
      'admin@example.com',
      'TEST_DELIVERY',
    );
    expect(res.recipient).toBe('test@recipient.com');
    expect(res.transport).toBe('console-preview');
    expect(res.templateType).toBe('TEST_DELIVERY');
  });

  it('generates email preview with sample interpolated variables', () => {
    const preview = service.previewEmail({
      templateType: 'VERIFICATION_CODE',
      template: {
        subject: 'Custom Code: {{code}} for {{appName}}',
        headline: 'Welcome {{fullName}}!',
        body: 'Your secret code is {{code}}.',
      },
    });

    expect(preview.subject).toContain('Custom Code: 482910 for TicketSupport');
    expect(preview.html).toContain('Welcome Alex Rivera!');
    expect(preview.html).toContain('Your secret code is 482910.');
    expect(preview.text).toContain('Custom Code: 482910');
  });

  it('persists customized emailTemplates and logs diff in audit log', async () => {
    const customTemplates = {
      VERIFICATION_CODE: {
        subject: 'Your code is {{code}}',
        headline: 'Verify Now',
        body: 'Please verify with {{code}}',
      },
    };

    vi.mocked(prisma.systemSettings.update).mockResolvedValue({
      ...mockSettings,
      emailTemplates: customTemplates,
    } as any);

    const result = await service.updateSettings(
      { emailTemplates: customTemplates as any },
      { id: 'admin-1', email: 'admin@example.com', role: 'ADMIN' },
    );

    expect(prisma.systemSettings.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          emailTemplates: customTemplates,
        }),
      }),
    );
    expect(result.emailTemplates).toEqual(customTemplates);
  });

  it('updates SendGrid provider, template IDs, redacts sendgridApiKey in audit diff, and never leaks raw key', async () => {
    const updatedSendgrid = {
      ...mockSettings,
      emailProvider: 'sendgrid',
      sendgridApiKey: 'SG.secret_api_key',
      sendgridVerifyTemplateId: 'd-verify123',
      sendgridResetTemplateId: 'd-reset456',
      sendgridInviteTemplateId: 'd-invite789',
    };
    vi.mocked(prisma.systemSettings.update).mockResolvedValue(updatedSendgrid as any);

    const result = await service.updateSettings(
      {
        emailProvider: 'sendgrid',
        sendgridApiKey: 'SG.secret_api_key',
        sendgridVerifyTemplateId: 'd-verify123',
        sendgridResetTemplateId: 'd-reset456',
        sendgridInviteTemplateId: 'd-invite789',
      } as any,
      { id: 'admin-1', email: 'admin@example.com', role: 'ADMIN' },
    );

    expect((result as any).sendgridApiKey).toBeUndefined();
    expect(result.hasSendgridApiKey).toBe(true);
    expect(result.emailProvider).toBe('sendgrid');
    expect(result.sendgridVerifyTemplateId).toBe('d-verify123');
    expect(result.sendgridResetTemplateId).toBe('d-reset456');
    expect(result.sendgridInviteTemplateId).toBe('d-invite789');

    expect(auditService.record).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({
        changes: expect.objectContaining({
          sendgridApiKey: { from: '[REDACTED]', to: '[REDACTED]' },
          emailProvider: { from: 'smtp', to: 'sendgrid' },
        }),
      }),
    );
  });

  describe('updateOperationalSettingsSchema validation', () => {
    it('accepts empty emailTemplates dictionary ({}) when modifying turnstile and smtp settings', () => {
      const payload = {
        maxActiveTicketsPerAgent: 5,
        autoAssignEnabled: true,
        offHoursSlaDeferralEnabled: true,
        autoEscalateOnBreachEnabled: true,
        discordEnabled: false,
        discordWebhookUrl: null,
        discordRedactPii: false,
        turnstileEnabled: true,
        turnstileSiteKey: '1x00000000000000000000AA',
        emailProvider: 'smtp',
        smtpHost: 'smtp.gmail.com',
        smtpPort: 587,
        smtpUser: 'user@example.com',
        smtpFrom: 'user@example.com',
        sendgridVerifyTemplateId: null,
        sendgridResetTemplateId: null,
        sendgridInviteTemplateId: null,
        emailTemplates: {},
      };

      const parsed = updateOperationalSettingsSchema.parse(payload);
      expect(parsed.turnstileEnabled).toBe(true);
      expect(parsed.emailTemplates).toEqual({});
    });

    it('accepts partial emailTemplates dictionary and preserves custom templates', () => {
      const payload = {
        emailTemplates: {
          TEST_DELIVERY: {
            subject: 'Custom Subject',
            accentColor: '#0f766e',
          },
        },
      };

      const parsed = updateOperationalSettingsSchema.parse(payload);
      expect(parsed.emailTemplates?.TEST_DELIVERY?.subject).toBe('Custom Subject');
    });

    it('accepts null or undefined emailTemplates', () => {
      expect(updateOperationalSettingsSchema.parse({ emailTemplates: null }).emailTemplates).toBeNull();
      expect(updateOperationalSettingsSchema.parse({}).emailTemplates).toBeUndefined();
    });

    it('rejects invalid Handlebars syntax in email template configurations', () => {
      const invalidPayload = {
        emailTemplates: {
          VERIFICATION_CODE: {
            body: 'Hello {{fullName}}, code is {{#if unclosed}}',
          },
        },
      };

      const result = updateOperationalSettingsSchema.safeParse(invalidPayload);
      expect(result.success).toBe(false);
      if (!result.success) {
        const bodyError = result.error.issues.find((i) => i.path.includes('body'));
        expect(bodyError).toBeDefined();
        expect(bodyError?.message).toContain('Invalid Handlebars syntax in body');
      }
    });

    it('rejects invalid accentColor formats (non-hex values)', () => {
      const invalidColorPayload = {
        emailTemplates: {
          PASSWORD_RESET: {
            accentColor: 'rgb(255,0,0)',
          },
        },
      };

      const result = updateOperationalSettingsSchema.safeParse(invalidColorPayload);
      expect(result.success).toBe(false);
      if (!result.success) {
        const colorError = result.error.issues.find((i) => i.path.includes('accentColor'));
        expect(colorError).toBeDefined();
        expect(colorError?.message).toContain('Must be a valid hex color code');
      }
    });
  });

  describe('Discord webhook settings', () => {
    it('allows enabling Discord when webhook URL is valid', async () => {
      const mockDiscord = {
        validateWebhookUrl: vi.fn().mockResolvedValue({ valid: true, webhookName: 'Support' }),
        sendTestWebhook: vi.fn(),
      };
      const prismaAny = prisma as any;
      const svcWithDiscord = new SettingsService(
        prisma,
        auditService,
        mailService,
        undefined,
        mockDiscord as any,
      );

      prismaAny.systemSettings.upsert.mockResolvedValue({
        id: 'singleton',
        maxActiveTicketsPerAgent: 5,
        autoAssignEnabled: true,
        offHoursSlaDeferralEnabled: true,
        autoEscalateOnBreachEnabled: true,
        discordEnabled: false,
        discordWebhookUrl: null,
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
        emailTemplates: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      prismaAny.systemSettings.update.mockResolvedValue({
        id: 'singleton',
        maxActiveTicketsPerAgent: 5,
        autoAssignEnabled: true,
        offHoursSlaDeferralEnabled: true,
        autoEscalateOnBreachEnabled: true,
        discordEnabled: true,
        discordWebhookUrl: 'https://discord.com/api/webhooks/123/xyz',
        discordRedactPii: true,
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
        emailTemplates: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const res = await svcWithDiscord.updateSettings(
        {
          discordEnabled: true,
          discordWebhookUrl: 'https://discord.com/api/webhooks/123/xyz',
          discordRedactPii: true,
        },
        { email: 'admin@company.com', role: 'ADMIN' },
      );

      expect(mockDiscord.validateWebhookUrl).toHaveBeenCalledWith(
        'https://discord.com/api/webhooks/123/xyz',
        null,
      );
      expect(res.discordEnabled).toBe(true);
      expect(res.discordRedactPii).toBe(true);
    });

    it('rejects enabling Discord when webhook URL validation fails', async () => {
      const mockDiscord = {
        validateWebhookUrl: vi.fn().mockResolvedValue({ valid: false, reason: 'Invalid Discord webhook URL.' }),
      };
      const prismaAny = prisma as any;
      const svcWithDiscord = new SettingsService(
        prisma,
        auditService,
        mailService,
        undefined,
        mockDiscord as any,
      );

      prismaAny.systemSettings.upsert.mockResolvedValue({
        id: 'singleton',
        discordEnabled: false,
        discordWebhookUrl: null,
      });

      await expect(
        svcWithDiscord.updateSettings(
          {
            discordEnabled: true,
            discordWebhookUrl: 'https://discord.com/api/webhooks/123/bad',
          },
          { email: 'admin@company.com', role: 'ADMIN' },
        ),
      ).rejects.toThrow('Invalid Discord webhook URL.');
    });
  });
});
