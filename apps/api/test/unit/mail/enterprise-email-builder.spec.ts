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

  describe('Edge Cases & Defensive Fallbacks', () => {
    it('gracefully falls back to default template when custom template contains invalid Handlebars syntax', () => {
      // Unclosed Handlebars block or syntax error
      const output = EnterpriseEmailBuilder.render({
        templateKey: 'VERIFICATION_CODE',
        config: {
          subject: 'Broken {{#if unclosed}} tag',
          headline: 'Malformed {{#each broken}} headline',
          body: 'Hello {{fullName}}, your code is {{#each broken}}',
          footerNote: 'Unclosed {{token',
        },
        variables: {
          code: '999888',
        },
      });

      // Should not throw, but fall back to working default templates
      expect(output.subject).toContain('999888');
      expect(output.subject).toContain('verification code');
      expect(output.html).toContain('Verify your email address');
      expect(output.html).toContain('999888');
      expect(output.html).toContain('TicketSupport');
    });

    it('sanitizes and rejects malicious or invalid accentColor to prevent CSS injection', () => {
      const output = EnterpriseEmailBuilder.render({
        templateKey: 'TEST_DELIVERY',
        config: {
          accentColor: 'red; background-image: url("https://evil.com/leak"); color: blue;',
        },
        variables: {},
      });

      // Invalid color should fall back to default spruce hex (#0f766e)
      expect(output.html).not.toContain('evil.com');
      expect(output.html).toContain('#0f766e');
    });

    it('injects sensible fallback defaults when callers provide completely empty or null variables', () => {
      const output = EnterpriseEmailBuilder.render({
        templateKey: 'STAFF_INVITE',
        variables: {
          // Explicit null/empty values
          role: null,
          invitedBy: '',
          inviteUrl: undefined,
          inviteCode: null,
        },
      });

      // Should use fallbacks instead of printing empty whitespace or null/undefined
      expect(output.html).toContain('Staff Member');
      expect(output.html).toContain('TicketSupport Team');
      expect(output.text).toContain('Staff Member');
    });

    it('preserves user paragraphs and linebreaks even when custom body includes allowed HTML markup', () => {
      const output = EnterpriseEmailBuilder.render({
        templateKey: 'TEST_DELIVERY',
        config: {
          body: '<b>Diagnostic Note:</b>\n\nOutbound delivery is operational on all nodes.\nCheck dashboard for metrics.',
        },
        variables: {},
      });

      expect(output.html).toContain('<b>Diagnostic Note:</b>');
      expect(output.html).toContain('<p');
      expect(output.html).toContain('Outbound delivery is operational on all nodes.');
    });

    it('handles unicode, international characters, and emojis without corruption', () => {
      const output = EnterpriseEmailBuilder.render({
        templateKey: 'VERIFICATION_CODE',
        config: {
          headline: '認証コードを確認してください 🛡️',
          body: 'こんにちは {{fullName}} 様、認証コードはこちらです: {{code}} ✨',
        },
        variables: {
          fullName: '佐藤 健 (Ken Sato)',
          code: '883921',
        },
      });

      expect(output.html).toContain('認証コードを確認してください 🛡️');
      expect(output.html).toContain('佐藤 健 (Ken Sato)');
      expect(output.html).toContain('883921');
      expect(output.html).toContain('✨');
    });

    it('safely handles extremely long template bodies up to 8KB', () => {
      const longText = 'Corporate policy disclaimer text repeated. '.repeat(100);
      const output = EnterpriseEmailBuilder.render({
        templateKey: 'TEST_DELIVERY',
        config: {
          body: longText,
        },
        variables: {},
      });

      expect(output.html).toContain('Corporate policy disclaimer text repeated.');
      expect(output.html.length).toBeGreaterThan(longText.length);
    });
  });
});
