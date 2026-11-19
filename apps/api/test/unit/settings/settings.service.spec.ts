import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { SettingsService } from '../../../src/settings/settings.service.js';
import {
  encryptSettingSecret,
  decryptSettingSecret,
  isEncryptedSettingSecret,
} from '../../../src/settings/settings-crypto.util.js';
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
    process.env.JWT_SECRET ||= 'test-jwt-secret-key-min-32-chars-for-unit-tests';
    process.env.SETTINGS_ENCRYPTION_KEY ||=
      'test-settings-encryption-key-min-32-chars-for-unit-tests';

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
        turnstileSecretKey: expect.stringMatching(/^enc:v1:/),
      }),
    });
    const updateCallArg = vi.mocked(prisma.systemSettings.update).mock.calls[0]?.[0] as any;
    expect(updateCallArg.data.turnstileSecretKey).not.toBe('secret-key-123');
    expect(decryptSettingSecret(updateCallArg.data.turnstileSecretKey)).toBe('secret-key-123');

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

  describe('demo sandbox locks, telemetry & simulations', () => {
    const originalDemoMode = process.env.DEMO_MODE;

    afterEach(() => {
      if (originalDemoMode === undefined) delete process.env.DEMO_MODE;
      else process.env.DEMO_MODE = originalDemoMode;
    });

    it('blocks mutating external integration secrets/toggles when DEMO_MODE=true', async () => {
      process.env.DEMO_MODE = 'true';
      vi.mocked(prisma.systemSettings.upsert).mockResolvedValue({ ...mockSettings } as any);

      await expect(
        service.updateSettings(
          { sendgridApiKey: 'SG.malicious.override' },
          { email: 'admin@ticketsupport.local', role: 'ADMIN' },
        ),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.updateSettings(
          { smtpHost: 'smtp.attacker.example' },
          { email: 'admin@ticketsupport.local', role: 'ADMIN' },
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('aggregates queue, realtime, SLA window, and database counts in getSystemTelemetry()', async () => {
      process.env.DEMO_MODE = 'true';
      const mockPrismaTelemetry = {
        ...prisma,
        ticket: { count: vi.fn().mockResolvedValueOnce(15).mockResolvedValueOnce(9).mockResolvedValueOnce(2) },
        emailDeliveryLog: { count: vi.fn().mockResolvedValueOnce(8).mockResolvedValueOnce(3) },
        auditLog: { count: vi.fn().mockResolvedValue(12) },
        knowledgeArticle: {
          count: vi.fn().mockResolvedValue(10),
          aggregate: vi.fn().mockResolvedValue({ _sum: { deflectionCount: 221 } }),
        },
      } as unknown as PrismaService;

      const mockMailQueue = {
        getQueueHealth: vi.fn().mockResolvedValue({
          name: 'email-delivery',
          redisConnected: true,
          waiting: 0,
          active: 0,
          completed: 8,
          failed: 1,
          delayed: 0,
        }),
      };
      const mockGateway = {
        getRealtimeMetrics: vi.fn().mockReturnValue({
          connectedUsersCount: 2,
          activeTicketRoomsCount: 1,
          totalSocketConnections: 3,
          activeRooms: [{ ticketId: 't-1', viewerCount: 1 }],
        }),
      };
      const mockSla = {
        getCurrentWorkingWindowStatus: vi.fn().mockResolvedValue({
          timezone: 'Asia/Manila',
          calendarName: 'Philippines Standard',
          isOpen: true,
          nextWindowStart: null,
        }),
      };

      const telemetrySvc = new SettingsService(
        mockPrismaTelemetry,
        auditService,
        mailService,
        mockMailQueue as any,
        undefined,
        mockGateway as any,
        undefined,
        undefined,
        mockSla as any,
      );

      const telemetry = await telemetrySvc.getSystemTelemetry();
      expect(telemetry.demoModeEnabled).toBe(true);
      expect(telemetry.mailQueue.enabled).toBe(true);
      expect(telemetry.realtime.connectedUsersCount).toBe(2);
      expect(telemetry.slaWindow.timezone).toBe('Asia/Manila');
      expect(telemetry.database.tickets).toBe(15);
      expect(telemetry.database.totalDeflections).toBe(221);
    });

    it('simulates AGENT_COLLISION on an open ticket when DEMO_MODE=true', async () => {
      process.env.DEMO_MODE = 'true';
      const mockPrismaSim = {
        ticket: {
          findFirst: vi.fn().mockResolvedValue({
            id: 'tkt-demo-1',
            title: 'Production payment webhook returning 401',
          }),
        },
      } as unknown as PrismaService;
      const mockGatewaySim = {
        simulateAgentCollision: vi.fn().mockReturnValue({
          ticketId: 'tkt-demo-1',
          viewerName: 'Marco Santos (Infra Specialist)',
          ttlSeconds: 20,
        }),
      };

      const simSvc = new SettingsService(
        mockPrismaSim,
        auditService,
        mailService,
        undefined,
        undefined,
        mockGatewaySim as any,
      );

      const res = await simSvc.simulateDemoEvent(
        { type: 'AGENT_COLLISION' },
        { id: 'u-1', email: 'agent@ticketsupport.local', role: 'AGENT' },
      );
      expect(res.simulated).toBe('AGENT_COLLISION');
      expect(res.ticketId).toBe('tkt-demo-1');
      expect(mockGatewaySim.simulateAgentCollision).toHaveBeenCalledTimes(1);
    });

    it('clears simulated collisions and broadcasts reset events during RESET_DEMO', async () => {
      process.env.DEMO_MODE = 'true';
      const mockGatewayReset = {
        clearSimulatedCollisions: vi.fn(),
      };
      const mockRealtimeReset = {
        emit: vi.fn(),
      };

      const resetSvc = new SettingsService(
        prisma,
        auditService,
        mailService,
        undefined,
        undefined,
        mockGatewayReset as any,
        mockRealtimeReset as any,
      );
      const execSpy = vi
        .spyOn(resetSvc as any, 'executeSeedResetScript')
        .mockResolvedValue(undefined);

      const res = await resetSvc.simulateDemoEvent(
        { type: 'RESET_DEMO' },
        { id: 'u-admin', email: 'admin@ticketsupport.local', role: 'ADMIN' },
      );

      expect(execSpy).toHaveBeenCalledTimes(1);
      expect(res.simulated).toBe('RESET_DEMO');
      expect(mockGatewayReset.clearSimulatedCollisions).toHaveBeenCalledTimes(1);
      expect(mockRealtimeReset.emit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'TICKET_UPDATED',
          payload: expect.objectContaining({ reason: 'DEMO_RESET' }),
        }),
      );
      expect(mockRealtimeReset.emit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'EMAIL_DELIVERY_UPDATED',
          payload: expect.objectContaining({ reason: 'DEMO_RESET' }),
        }),
      );
      expect(mockRealtimeReset.emit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'INCIDENT_BANNER_CHANGED',
          payload: expect.objectContaining({ reason: 'DEMO_RESET' }),
        }),
      );
      expect(auditService.record).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({ action: 'DEMO_SHOWCASE_RESET' }),
      );
    });

    it('sweepStaleDemoData removes expired visitor records and emits sweep broadcast', async () => {
      process.env.DEMO_MODE = 'true';
      process.env.DEMO_SWEEP_TTL_MINUTES = '30';

      const mockPrismaSweep = {
        ticket: {
          deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
          count: vi.fn().mockResolvedValue(15),
          findFirst: vi.fn(),
        },
        comment: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
        auditLog: {
          findFirst: vi
            .fn()
            .mockResolvedValue({ createdAt: new Date(Date.now() - 2 * 3_600_000) }),
        },
        emailDeliveryLog: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
        knowledgeArticle: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
        cannedResponse: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
        incidentBanner: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
        invite: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
        stagedRegistration: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
        user: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      } as unknown as PrismaService;

      const mockGatewaySweep = {
        clearSimulatedCollisions: vi.fn(),
      };
      const mockRealtimeSweep = {
        emit: vi.fn(),
      };

      const sweepSvc = new SettingsService(
        mockPrismaSweep,
        auditService,
        mailService,
        undefined,
        undefined,
        mockGatewaySweep as any,
        mockRealtimeSweep as any,
      );

      const result = await sweepSvc.sweepStaleDemoData();
      delete process.env.DEMO_SWEEP_TTL_MINUTES;

      expect(result).toEqual({
        swept: true,
        deletedCount: 5,
        baselineRestored: false,
      });
      expect(mockPrismaSweep.ticket.deleteMany).toHaveBeenCalledTimes(1);
      expect(mockPrismaSweep.comment.deleteMany).toHaveBeenCalledTimes(1);
      expect(mockPrismaSweep.emailDeliveryLog.deleteMany).toHaveBeenCalledTimes(1);
      expect(mockPrismaSweep.cannedResponse.deleteMany).toHaveBeenCalledTimes(1);
      expect(mockGatewaySweep.clearSimulatedCollisions).toHaveBeenCalledTimes(1);
      expect(mockRealtimeSweep.emit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'TICKET_UPDATED',
          payload: expect.objectContaining({ reason: 'DEMO_SWEEP' }),
        }),
      );
    });

    it('sweepStaleDemoData does nothing when DEMO_MODE=false', async () => {
      process.env.DEMO_MODE = 'false';
      const result = await service.sweepStaleDemoData();
      expect(result).toEqual({
        swept: false,
        deletedCount: 0,
        baselineRestored: false,
      });
    });
  });

  describe('AES-256-GCM at-rest encryption for integration secrets', () => {
    it('encrypts and decrypts secrets with unique random IVs per invocation', () => {
      const firstCipher = encryptSettingSecret('SG.my_super_secret_key_123');
      const secondCipher = encryptSettingSecret('SG.my_super_secret_key_123');

      expect(isEncryptedSettingSecret(firstCipher)).toBe(true);
      expect(isEncryptedSettingSecret(secondCipher)).toBe(true);
      expect(firstCipher).not.toBe(secondCipher);
      expect(firstCipher).not.toContain('SG.my_super_secret_key_123');
      expect(decryptSettingSecret(firstCipher)).toBe('SG.my_super_secret_key_123');
      expect(decryptSettingSecret(secondCipher)).toBe('SG.my_super_secret_key_123');
    });

    it('encrypts all integration secrets before persisting via prisma.systemSettings.update', async () => {
      const mockDiscord = {
        validateWebhookUrl: vi.fn().mockResolvedValue({ valid: true, channelId: '987654321098765432' }),
        sendTestWebhook: vi.fn(),
      };
      const encSvc = new SettingsService(prisma, auditService, mailService, undefined, mockDiscord as any);

      vi.mocked(prisma.systemSettings.update).mockImplementation((async ({ data }: any) => ({
        ...mockSettings,
        ...data,
        updatedAt: new Date(),
        createdAt: new Date(),
      })) as any);

      const res = await encSvc.updateSettings(
        {
          turnstileSecretKey: '0x4AAAAAA_turnstile_secret',
          smtpPass: 'smtp-app-password-xyz',
          sendgridApiKey: 'SG.sendgrid_secret_key.abc',
          discordEnabled: true,
          discordWebhookUrl: 'https://discord.com/api/webhooks/123456789012345678/webhook-secret-token',
        },
        { id: 'admin-1', email: 'admin@example.com', role: 'ADMIN' },
      );

      const persistedData = vi.mocked(prisma.systemSettings.update).mock.calls[0]?.[0]?.data as Record<string, any>;
      expect(persistedData.turnstileSecretKey).toMatch(/^enc:v1:/);
      expect(persistedData.smtpPass).toMatch(/^enc:v1:/);
      expect(persistedData.sendgridApiKey).toMatch(/^enc:v1:/);
      expect(persistedData.discordWebhookUrl).toMatch(/^enc:v1:/);

      expect(persistedData.turnstileSecretKey).not.toContain('0x4AAAAAA_turnstile_secret');
      expect(persistedData.smtpPass).not.toContain('smtp-app-password-xyz');
      expect(persistedData.sendgridApiKey).not.toContain('SG.sendgrid_secret_key.abc');
      expect(persistedData.discordWebhookUrl).not.toContain('webhook-secret-token');

      expect(decryptSettingSecret(persistedData.turnstileSecretKey)).toBe('0x4AAAAAA_turnstile_secret');
      expect(decryptSettingSecret(persistedData.smtpPass)).toBe('smtp-app-password-xyz');
      expect(decryptSettingSecret(persistedData.sendgridApiKey)).toBe('SG.sendgrid_secret_key.abc');
      expect(decryptSettingSecret(persistedData.discordWebhookUrl)).toBe(
        'https://discord.com/api/webhooks/123456789012345678/webhook-secret-token',
      );

      expect((res as any).turnstileSecretKey).toBeUndefined();
      expect((res as any).smtpPass).toBeUndefined();
      expect((res as any).sendgridApiKey).toBeUndefined();
      expect(res.hasTurnstileSecretKey).toBe(true);
      expect(res.hasSmtpPass).toBe(true);
      expect(res.hasSendgridApiKey).toBe(true);
      expect(res.hasDiscordWebhookUrl).toBe(true);
      expect(res.discordWebhookUrlPreview).toBe(
        'https://discord.com/api/webhooks/123456789012345678/••••••••••••',
      );
    });

    it('transparently decrypts stored ciphertexts in getRawSettings without leaking in getPublicSettings', async () => {
      const encryptedRow = {
        ...mockSettings,
        turnstileSecretKey: encryptSettingSecret('0x4AAAAAA_stored_secret'),
        smtpPass: encryptSettingSecret('stored-smtp-pass'),
        sendgridApiKey: encryptSettingSecret('SG.stored_key.xyz'),
        discordWebhookUrl: encryptSettingSecret(
          'https://discord.com/api/webhooks/123456789012345678/stored-token',
        ),
      };
      vi.mocked(prisma.systemSettings.upsert).mockResolvedValue(encryptedRow as any);

      const raw = await service.getRawSettings();
      expect(raw.turnstileSecretKey).toBe('0x4AAAAAA_stored_secret');
      expect(raw.smtpPass).toBe('stored-smtp-pass');
      expect(raw.sendgridApiKey).toBe('SG.stored_key.xyz');
      expect(raw.discordWebhookUrl).toBe(
        'https://discord.com/api/webhooks/123456789012345678/stored-token',
      );

      const pub = await service.getPublicSettings();
      expect((pub as any).turnstileSecretKey).toBeUndefined();
      expect((pub as any).smtpPass).toBeUndefined();
      expect((pub as any).sendgridApiKey).toBeUndefined();
      expect(pub.discordWebhookUrl).toBeNull();
      expect(pub.discordWebhookUrlPreview).toBe(
        'https://discord.com/api/webhooks/123456789012345678/••••••••••••',
      );
    });

    it('auto-upgrades legacy plaintext secret columns to AES-256-GCM ciphertext via upgradeLegacyPlaintextSecrets()', async () => {
      (prisma.systemSettings as any).findUnique = vi.fn().mockResolvedValue({
        ...mockSettings,
        smtpPass: 'legacy-unencrypted-smtp-password',
        turnstileSecretKey: encryptSettingSecret('already-encrypted-secret'),
      });
      vi.mocked(prisma.systemSettings.update).mockResolvedValue({} as any);

      const upgraded = await service.upgradeLegacyPlaintextSecrets();
      expect(upgraded).toBe(1);

      const persistedData = vi.mocked(prisma.systemSettings.update).mock.calls[0]?.[0]?.data as Record<string, any>;
      expect(persistedData.smtpPass).toMatch(/^enc:v1:/);
      expect(persistedData.turnstileSecretKey).toBeUndefined();
      expect(decryptSettingSecret(persistedData.smtpPass)).toBe('legacy-unencrypted-smtp-password');
    });

    it('requires mandatory SETTINGS_ENCRYPTION_KEY (>=32 chars) with no fallback to JWT_SECRET or NEXT_PUBLIC_ATTACHMENT_KEY', () => {
      const originalKey = process.env.SETTINGS_ENCRYPTION_KEY;
      const originalJwt = process.env.JWT_SECRET;
      const originalAttach = process.env.NEXT_PUBLIC_ATTACHMENT_KEY;

      try {
        process.env.JWT_SECRET = 'fallback-jwt-secret-should-not-be-used-32chars';
        process.env.NEXT_PUBLIC_ATTACHMENT_KEY = 'fallback-attach-key-should-not-be-used-32';

        delete process.env.SETTINGS_ENCRYPTION_KEY;
        expect(() => encryptSettingSecret('secret-value')).toThrow(
          'SETTINGS_ENCRYPTION_KEY environment variable is required and must be at least 32 characters',
        );

        process.env.SETTINGS_ENCRYPTION_KEY = 'too-short-key';
        expect(() => encryptSettingSecret('secret-value')).toThrow(
          'SETTINGS_ENCRYPTION_KEY environment variable is required and must be at least 32 characters',
        );
      } finally {
        if (originalKey === undefined) delete process.env.SETTINGS_ENCRYPTION_KEY;
        else process.env.SETTINGS_ENCRYPTION_KEY = originalKey;

        if (originalJwt === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = originalJwt;

        if (originalAttach === undefined) delete process.env.NEXT_PUBLIC_ATTACHMENT_KEY;
        else process.env.NEXT_PUBLIC_ATTACHMENT_KEY = originalAttach;
      }
    });
  });
});
