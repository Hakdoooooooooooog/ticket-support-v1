import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { operationalSettingsFormSchema } from '../src/components/admin/admin-operational-settings';
import { TEMPLATE_METADATA } from '../src/components/admin/email-templates-customizer';

describe('Operational Settings & Email Templates Form Schemas', () => {
  it('validates operational settings form values with emailTemplates map', () => {
    const validPayload = {
      maxActiveTicketsPerAgent: 8,
      maxActiveTicketsPerCustomer: 5,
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

  it('provides all 12 core transactional and lifecycle email template metadata definitions', () => {
    const templateKeys = Object.keys(TEMPLATE_METADATA);
    expect(templateKeys).toHaveLength(12);
    expect(templateKeys).toContain('TEST_DELIVERY');
    expect(templateKeys).toContain('VERIFICATION_CODE');
    expect(templateKeys).toContain('PASSWORD_RESET');
    expect(templateKeys).toContain('STAFF_INVITE');
    expect(templateKeys).toContain('TICKET_CREATED');
    expect(templateKeys).toContain('TICKET_ASSIGNED');
    expect(templateKeys).toContain('TICKET_STATUS_CHANGED');
    expect(templateKeys).toContain('TICKET_NOTE_POSTED');
    expect(templateKeys).toContain('TICKET_FOLLOW_UP_REQUESTED');
    expect(templateKeys).toContain('TICKET_CUSTOMER_AMENDED');
    expect(templateKeys).toContain('SLA_WARNING');
    expect(templateKeys).toContain('SLA_BREACHED');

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
      maxActiveTicketsPerCustomer: 5,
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

  it('supports custom template overrides for all supported transactional email keys', () => {
    const customEmailTemplates = {
      TEST_DELIVERY: {
        subject: 'Custom Subject',
        headline: 'Custom Headline',
        body: 'Custom Body {{timestamp}}',
        accentColor: '#1d4ed8',
        footerNote: 'Custom Footer',
      },
      VERIFICATION_CODE: {
        subject: 'Your OTP Code: {{code}}',
        headline: 'Confirm Email',
        body: 'Enter {{code}} within {{expiresInMinutes}}m',
        accentColor: '#059669',
        footerNote: 'Security notice',
      },
    };

    const parsed = operationalSettingsFormSchema.safeParse({
      maxActiveTicketsPerAgent: 5,
      maxActiveTicketsPerCustomer: 5,
      autoAssignEnabled: true,
      offHoursSlaDeferralEnabled: true,
      autoEscalateOnBreachEnabled: true,
      discordEnabled: false,
      discordWebhookUrl: '',
      discordRedactPii: false,
      turnstileEnabled: false,
      turnstileSiteKey: '',
      turnstileSecretKey: '',
      smtpEnabled: true,
      emailProvider: 'smtp' as const,
      smtpHost: 'smtp.gmail.com',
      smtpPort: 587,
      smtpUser: 'test@example.com',
      smtpPass: '',
      smtpFrom: 'Test <test@example.com>',
      sendgridApiKey: '',
      sendgridVerifyTemplateId: '',
      sendgridResetTemplateId: '',
      sendgridInviteTemplateId: '',
      emailTemplates: customEmailTemplates,
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.emailTemplates?.['TEST_DELIVERY']?.subject).toBe('Custom Subject');
      expect(parsed.data.emailTemplates?.['VERIFICATION_CODE']?.accentColor).toBe('#059669');
    }
  });

  it('wires Multi-Message Digest preview, Suppressed Outbox KPI/filter, and TicketDetailDrawer queued/suppressed pills', () => {
    const customizerSrc = readFileSync(
      resolve(__dirname, '../src/components/admin/email-templates-customizer.tsx'),
      'utf8',
    );
    expect(customizerSrc).toContain('Multi-Message Digest');
    expect(customizerSrc).toContain('DIGEST_PREVIEW_SNIPPETS');
    expect(customizerSrc).toContain('bundledCount: 3');

    const outboxSrc = readFileSync(
      resolve(__dirname, '../src/components/admin/email-delivery-outbox.tsx'),
      'utf8',
    );
    expect(outboxSrc).toContain('summary.suppressedCount ?? 0');
    expect(outboxSrc).toContain("id: 'SUPPRESSED'");

    const drawerSrc = readFileSync(
      resolve(__dirname, '../src/components/tickets/ticket-detail-drawer.tsx'),
      'utf8',
    );
    expect(drawerSrc).toContain('Email Queued');
    expect(drawerSrc).toContain('Email Suppressed');
  });
});
