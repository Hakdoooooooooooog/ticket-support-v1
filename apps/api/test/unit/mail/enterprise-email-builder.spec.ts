import { describe, it, expect } from 'vitest';
import { EnterpriseEmailBuilder } from '../../../src/mail/templates/enterprise-email-builder.js';

describe('EnterpriseEmailBuilder (Handlebars, sanitize-html, juice)', () => {
  it('renders default enterprise templates without slop layout and with brand banner', () => {
    const output = EnterpriseEmailBuilder.render({
      templateKey: 'TEST_DELIVERY',
      variables: {
        triggeredBy: 'admin@company.com',
        timestamp: 'Fri, 06 Nov 2026 15:00:00 GMT',
        smtpHost: 'smtp.mailgun.org',
        smtpPort: 587,
      },
    });

    expect(output.subject).toBe('TicketSupport SMTP Test Email');
    expect(output.html).toContain('TicketSupport');
    expect(output.html).toContain('Enterprise IT Service Desk');
    expect(output.html).toContain('Email Delivery Test Successful');
    expect(output.html).toContain('admin@company.com');
    expect(output.html).toContain('smtp.mailgun.org:587');
    expect(output.html).toContain('250 OK');
    expect(output.text).toContain('TicketSupport SMTP Test Email');
  });

  it('safely escapes HTML in variables to prevent XSS / HTML injection', () => {
    const output = EnterpriseEmailBuilder.render({
      templateKey: 'VERIFICATION_CODE',
      variables: {
        fullName: '<script>alert("xss")</script>Alex',
        code: '123456',
      },
    });

    expect(output.html).not.toContain('<script>');
    expect(output.html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;Alex');
    expect(output.html).toContain('123456');
  });

  it('sanitizes malicious markup in custom body configurations', () => {
    const output = EnterpriseEmailBuilder.render({
      templateKey: 'PASSWORD_RESET',
      config: {
        body: 'Click <a href="javascript:steal()">here</a> or <script>bad()</script><b>valid bold</b>',
      },
      variables: {
        code: '654321',
      },
    });

    expect(output.html).not.toContain('<script>');
    expect(output.html).not.toContain('javascript:steal()');
    expect(output.html).toContain('<b>valid bold</b>');
    expect(output.html).toContain('654321');
  });

  it('inlines CSS styles into HTML attributes via juice for bulletproof email rendering', () => {
    const output = EnterpriseEmailBuilder.render({
      templateKey: 'STAFF_INVITE',
      variables: {
        role: 'Administrator',
        inviteUrl: 'https://support.company.com/?invite=XYZ',
        inviteCode: 'XYZ',
        invitedBy: 'Super Admin',
      },
    });

    // Verify juice converted classes or inline styles
    expect(output.html).toContain('style="');
    expect(output.html).toContain('background-color:');
    expect(output.html).toContain('Accept Invitation &rarr;');
  });
});
