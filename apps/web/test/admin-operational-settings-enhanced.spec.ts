import { describe, it, expect } from 'vitest';
import { operationalSettingsFormSchema } from '../src/components/admin/admin-operational-settings';
import { TEMPLATE_METADATA } from '../src/components/admin/email-templates-customizer';

describe('Operational Settings & Email Templates Form Schemas', () => {
  it('validates operational settings form values with emailTemplates map', () => {
    const validPayload = {
      maxActiveTicketsPerAgent: 8,
      autoAssignEnabled: true,
      offHoursSlaDeferralEnabled: true,
      autoEscalateOnBreachEnabled: false,
      discordEnabled: true,
      discordWebhookUrl: 'https://discord.com/api/webhooks/1234/abcd',
      discordRedactPii: true,
      turnstileEnabled: false,
      turnstileSiteKey: '',
      turnstileSecretKey: '',
      smtpEnabled: true,
      emailProvider: 'smtp' as const,
      smtpHost: 'smtp.gmail.com',
      smtpPort: 587,
      smtpUser: 'support@company.com',
      smtpPass: '',
      smtpFrom: 'TicketSupport <no-reply@company.com>',
      sendgridApiKey: '',
      sendgridVerifyTemplateId: '',
      sendgridResetTemplateId: '',
      sendgridInviteTemplateId: '',
      emailTemplates: {
        TEST_DELIVERY: {
          subject: 'Custom Delivery Subject',
          headline: 'Custom Headline',
          body: 'Hello {{triggeredBy}} at {{timestamp}}',
          accentColor: '#0f766e',
          footerNote: 'Custom Footer Note',
        },
      },
    };

    const parsed = operationalSettingsFormSchema.safeParse(validPayload);
    expect(parsed.success).toBe(true);
  });

  it('provides all 4 core transactional email template metadata definitions', () => {
    const templateKeys = Object.keys(TEMPLATE_METADATA);
    expect(templateKeys).toContain('TEST_DELIVERY');
    expect(templateKeys).toContain('VERIFICATION_CODE');
    expect(templateKeys).toContain('PASSWORD_RESET');
    expect(templateKeys).toContain('STAFF_INVITE');

    for (const key of templateKeys as Array<keyof typeof TEMPLATE_METADATA>) {
      const item = TEMPLATE_METADATA[key];
      expect(item.defaultSubject.length).toBeGreaterThan(0);
      expect(item.defaultHeadline.length).toBeGreaterThan(0);
      expect(item.defaultBody.length).toBeGreaterThan(0);
      expect(item.defaultAccentColor).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(item.defaultFooterNote.length).toBeGreaterThan(0);
      expect(item.variables.length).toBeGreaterThan(0);
    }
  });

  it('conditionally requires turnstileSiteKey when turnstileEnabled is true', () => {
    const invalidPayload = {
      maxActiveTicketsPerAgent: 5,
      autoAssignEnabled: true,
      offHoursSlaDeferralEnabled: true,
      autoEscalateOnBreachEnabled: true,
      discordEnabled: false,
      discordWebhookUrl: '',
      discordRedactPii: false,
      turnstileEnabled: true,
      turnstileSiteKey: '',
      turnstileSecretKey: '',
      smtpEnabled: true,
      emailProvider: 'smtp' as const,
      smtpHost: '',
      smtpPort: 587,
      smtpUser: '',
      smtpPass: '',
      smtpFrom: '',
      sendgridApiKey: '',
      sendgridVerifyTemplateId: '',
      sendgridResetTemplateId: '',
      sendgridInviteTemplateId: '',
      emailTemplates: {},
    };

    const result = operationalSettingsFormSchema.safeParse(invalidPayload);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.path).toContain('turnstileSiteKey');
      expect(result.error.issues[0]?.message).toContain('Turnstile Site Key is required');
    }

    const validWithKey = {
      ...invalidPayload,
      turnstileSiteKey: '1x00000000000000000000AA',
    };
    expect(operationalSettingsFormSchema.safeParse(validWithKey).success).toBe(true);
  });
});
