import Handlebars from 'handlebars';
import sanitizeHtml from 'sanitize-html';
import juice from 'juice';
import {
  EmailTemplateKey,
  EmailTemplateConfig,
  TEMPLATE_DEFINITIONS,
  TemplateDefinition,
} from './email-template.types.js';

export interface RenderEmailParams {
  templateKey: EmailTemplateKey;
  config?: EmailTemplateConfig | null;
  variables: Record<string, unknown>;
}

export interface RenderedEmailOutput {
  subject: string;
  html: string;
  text: string;
}

export class EnterpriseEmailBuilder {
  /**
   * Safe HTML Sanitizer configuration for email bodies.
   * Restricts tags, schemes, and inline CSS styles to prevent injection or tracking.
   */
  private static sanitizeBodyHtml(rawHtml: string): string {
    return sanitizeHtml(rawHtml, {
      allowedTags: [
        'p',
        'b',
        'i',
        'strong',
        'em',
        'a',
        'span',
        'div',
        'br',
        'hr',
        'ul',
        'ol',
        'li',
        'code',
        'pre',
        'table',
        'tbody',
        'tr',
        'td',
        'th',
        'h1',
        'h2',
        'h3',
        'h4',
      ],
      allowedAttributes: {
        a: ['href', 'title', 'target', 'rel'],
        '*': ['style', 'class'],
      },
      allowedStyles: {
        '*': {
          color: [/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, /^rgb\(/, /^rgba\(/],
          'background-color': [/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, /^rgb\(/, /^rgba\(/],
          'font-weight': [/^\d+$/, /^bold$/, /^normal$/],
          'font-style': [/^italic$/, /^normal$/],
          'text-decoration': [/^underline$/, /^none$/, /^line-through$/],
          'text-align': [/^left$/, /^center$/, /^right$/, /^justify$/],
          'line-height': [/^\d+(\.\d+)?(px|em|rem|%)?$/],
          'font-size': [/^\d+(px|em|rem|pt)?$/],
          margin: [/^[-\d\s\w.%]+$/],
          padding: [/^[-\d\s\w.%]+$/],
          border: [/^[-\d\s\w.%#]+$/],
          'border-radius': [/^\d+(px|em|rem|%)?$/],
        },
      },
      allowedSchemes: ['http', 'https', 'mailto'],
      transformTags: {
        a: (tagName, attribs) => ({
          tagName: 'a',
          attribs: {
            ...attribs,
            target: '_blank',
            rel: 'noopener noreferrer',
            style: `color: #0f766e; text-decoration: underline; ${attribs.style || ''}`,
          },
        }),
      },
    });
  }

  /**
   * Helper to convert plain text with linebreaks to styled HTML paragraphs, or sanitize HTML.
   */
  private static formatTextToHtml(text: string): string {
    if (!text) return '';
    const hasHtmlTags = /<[a-z][\s\S]*>/i.test(text);
    if (hasHtmlTags) {
      const sanitized = this.sanitizeBodyHtml(text);
      if (!/<(p|div|table|ul|ol|h[1-6]|blockquote)\b/i.test(sanitized)) {
        return sanitized
          .split(/\n{2,}/)
          .map((p) => `<p style="margin: 0 0 12px 0; line-height: 1.6;">${p.replace(/\n/g, '<br/>')}</p>`)
          .join('');
      }
      return sanitized;
    }
    return text
      .split(/\n{2,}/)
      .map((paragraph) => `<p style="margin: 0 0 12px 0; line-height: 1.6;">${paragraph.replace(/\n/g, '<br/>')}</p>`)
      .join('');
  }

  /**
   * Safe Handlebars compiler helper that gracefully falls back to default template on syntax error.
   */
  private static safeCompile(
    templateStr: string,
    fallbackStr: string,
    context: Record<string, unknown>,
    noEscape = false,
  ): string {
    try {
      const template = Handlebars.compile(templateStr, { noEscape });
      return template(context).trim();
    } catch {
      try {
        const fallback = Handlebars.compile(fallbackStr, { noEscape });
        return fallback(context).trim();
      } catch {
        return fallbackStr;
      }
    }
  }

  /**
   * Renders a fully-styled, responsive, enterprise email.
   */
  public static render(params: RenderEmailParams): RenderedEmailOutput {
    const { templateKey, config, variables } = params;
    const def: TemplateDefinition =
      TEMPLATE_DEFINITIONS[templateKey] || TEMPLATE_DEFINITIONS.TEST_DELIVERY;

    // Merge template configuration with defaults
    const bundledCount = Number(variables?.bundledCount || 0);
    const isBundled = Number.isFinite(bundledCount) && bundledCount > 1;
    const bundledOverrides = isBundled
      ? this.getBundledDefaults(templateKey)
      : null;

    const effectiveSubjectTpl =
      typeof config?.subject === 'string' && config.subject.trim()
        ? config.subject.trim()
        : bundledOverrides?.subject || def.defaultSubject;
    const effectiveHeadlineTpl =
      typeof config?.headline === 'string' && config.headline.trim()
        ? config.headline.trim()
        : bundledOverrides?.headline || def.defaultHeadline;
    const effectiveBodyTpl =
      typeof config?.body === 'string' && config.body.trim()
        ? config.body.trim()
        : def.defaultBody;
    const effectiveFooterNoteTpl =
      typeof config?.footerNote === 'string' && config.footerNote.trim()
        ? config.footerNote.trim()
        : def.defaultFooterNote;

    const rawAccent = typeof config?.accentColor === 'string' ? config.accentColor.trim() : '';
    const effectiveAccentColor = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(rawAccent)
      ? rawAccent
      : def.defaultAccentColor;

    const defaultVariables: Record<string, unknown> = {
      appName: 'TicketSupport',
      timestamp: new Date().toUTCString(),
      fullName: 'Valued User',
      recipientName: 'Valued User',
      code: '------',
      expiresInMinutes: 15,
      role: 'Staff Member',
      inviteUrl: '#',
      inviteCode: 'N/A',
      invitedBy: 'TicketSupport Team',
      expiresInDays: 7,
      smtpHost: 'Active Mail Transport',
      smtpPort: 587,
      triggeredBy: String(process.env.ADMIN_ACTOR_EMAIL || process.env.ACTOR_EMAIL || 'admin@ticketsupport.local'),
      ticketId: 'TCK-1001',
      ticketTitle: 'Support Request',
      ticketStatus: 'OPEN',
      ticketPriority: 'MEDIUM',
      ticketDepartment: 'Technical Support',
      actorName: 'Support Team',
      messageSnippet: 'Your request has been received.',
      ticketUrl: 'http://localhost:3000/portal',
      slaDeadline: 'Within SLA window',
    };

    const context: Record<string, unknown> = { ...defaultVariables };
    for (const [k, v] of Object.entries(variables || {})) {
      if (v !== undefined && v !== null && v !== '') {
        context[k] = v;
      }
    }

    // 1. Compile Subject (noEscape = true to prevent &amp;#x27; in email subject header, strip CRLF)
    const renderedSubject = this.safeCompile(
      effectiveSubjectTpl,
      def.defaultSubject,
      context,
      true,
    ).replace(/[\r\n]+/g, ' ').trim();

    // 2. Compile Headline (escaped by Handlebars)
    const renderedHeadline = this.safeCompile(effectiveHeadlineTpl, def.defaultHeadline, context, false);

    // 3. Compile Body (with chronological digest list when multiple messages are bundled)
    const bundledSnippets = Array.isArray(context.bundledSnippets)
      ? context.bundledSnippets.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      : [];
    const hasCustomBody = typeof config?.body === 'string' && config.body.trim().length > 0;

    let interpolatedBody = this.safeCompile(effectiveBodyTpl, def.defaultBody, context, false);
    let formattedBodyHtml = this.formatTextToHtml(interpolatedBody);

    if (isBundled && bundledSnippets.length > 1 && !hasCustomBody) {
      const digest = this.renderBundledDigestBody(
        templateKey,
        context,
        bundledSnippets,
        Number(context.bundledOmittedCount || 0),
        effectiveAccentColor,
      );
      interpolatedBody = digest.text;
      formattedBodyHtml = digest.html;
    }

    // 4. Compile Footer Note
    const renderedFooterNote = this.safeCompile(effectiveFooterNoteTpl, def.defaultFooterNote, context, false);

    // 5. Render feature block
    const featureBlock = this.renderFeatureBlock(templateKey, context, effectiveAccentColor);

    // 6. Category badge label
    const badgeLabel = this.getBadgeLabel(templateKey);

    // 7. Assemble Master Layout
    const rawHtml = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="x-apple-disable-message-reformatting">
  <title>${Handlebars.escapeExpression(renderedSubject)}</title>
  <style>
    body, table, td, p, a, li, blockquote {
      -webkit-text-size-adjust: 100%;
      -ms-text-size-adjust: 100%;
    }
    table, td {
      mso-table-lspace: 0pt;
      mso-table-rspace: 0pt;
    }
    img {
      -ms-interpolation-mode: bicubic;
      border: 0;
      outline: none;
      text-decoration: none;
    }
    @media only screen and (max-width: 620px) {
      .outer-table {
        padding: 12px 6px !important;
      }
      .email-container {
        width: 100% !important;
        max-width: 100% !important;
        border-radius: 10px !important;
      }
      .email-header {
        padding: 18px 16px !important;
      }
      .email-header-table, .email-header-table tbody, .email-header-table tr {
        display: block !important;
        width: 100% !important;
      }
      .email-header-brand-td {
        display: block !important;
        width: 100% !important;
        text-align: left !important;
      }
      .email-header-badge-td {
        display: block !important;
        width: 100% !important;
        text-align: left !important;
        padding-top: 10px !important;
      }
      .email-content {
        padding: 22px 16px 18px 16px !important;
      }
      .email-feature-table td {
        display: block !important;
        width: 100% !important;
        padding: 2px 0 !important;
      }
      .email-otp-code {
        font-size: 28px !important;
        letter-spacing: 5px !important;
      }
      .email-footer {
        padding: 18px 16px !important;
      }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b;">
  <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" class="outer-table" style="background-color: #f1f5f9; width: 100%; margin: 0; padding: 32px 12px;">
    <tr>
      <td align="center" valign="top">
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" class="email-container" style="max-width: 580px; width: 100%; background-color: #ffffff; border-radius: 14px; overflow: hidden; box-shadow: 0 4px 16px rgba(15, 23, 42, 0.08); border: 1px solid #e2e8f0;">
          
          <tr>
            <td class="email-header" style="background: linear-gradient(135deg, #042f2e 0%, ${effectiveAccentColor} 100%); padding: 26px 32px; text-align: left;">
              <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" class="email-header-table">
                <tr>
                  <td class="email-header-brand-td" valign="middle">
                    <div style="font-size: 21px; font-weight: 800; letter-spacing: -0.4px; color: #ffffff; display: inline-block;">
                      Ticket<span style="color: #2dd4bf;">Support</span>
                    </div>
                    <div style="font-size: 11px; font-weight: 500; color: rgba(255, 255, 255, 0.75); letter-spacing: 0.3px; margin-top: 2px;">
                      Enterprise IT Service Desk
                    </div>
                  </td>
                  <td class="email-header-badge-td" align="right" valign="middle">
                    <span style="display: inline-block; background-color: rgba(255, 255, 255, 0.16); border: 1px solid rgba(255, 255, 255, 0.28); color: #ffffff; font-size: 10px; font-weight: 700; letter-spacing: 0.6px; text-transform: uppercase; padding: 4px 10px; border-radius: 9999px; white-space: nowrap;">
                      ${Handlebars.escapeExpression(badgeLabel)}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td class="email-content" style="padding: 32px 32px 24px 32px; background-color: #ffffff;">
              <h1 style="margin: 0 0 16px 0; font-size: 20px; font-weight: 700; color: #0f172a; line-height: 1.3; letter-spacing: -0.3px;">
                ${renderedHeadline}
              </h1>
              
              <div style="font-size: 14px; line-height: 22px; color: #334155; margin-bottom: 22px;">
                ${formattedBodyHtml}
              </div>

              ${featureBlock}

              ${this.getSecurityAdviceHtml(templateKey, effectiveAccentColor)}
            </td>
          </tr>

          <tr>
            <td class="email-footer" style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 20px 32px; text-align: center;">
              <p style="margin: 0 0 6px 0; font-size: 12px; font-weight: 600; color: #475569;">
                ${renderedFooterNote}
              </p>
              <p style="margin: 0; font-size: 11px; line-height: 16px; color: #94a3b8;">
                This is an automated operational notification dispatched by TicketSupport IT Service Desk.<br/>
                Please do not reply directly to this email as incoming responses are unmonitored.
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
    `;

    const inlinedHtml = juice(rawHtml, {
      applyStyleTags: true,
      removeStyleTags: false,
      preserveMediaQueries: true,
    });

    const textOutput = `
${renderedSubject}
============================================================
${renderedHeadline}

${interpolatedBody}

${this.renderFeaturePlainText(templateKey, context)}

------------------------------------------------------------
${renderedFooterNote}
TicketSupport Enterprise IT Helpdesk Platform
    `.trim();

    return {
      subject: renderedSubject,
      html: inlinedHtml,
      text: textOutput,
    };
  }

  private static getBundledDefaults(
    templateKey: EmailTemplateKey,
  ): { subject: string; headline: string } | null {
    switch (templateKey) {
      case 'TICKET_NOTE_POSTED':
        return {
          subject: '[{{ticketId}}] {{bundledCount}} New Replies: {{ticketTitle}}',
          headline: '{{bundledCount}} New Messages from {{actorName}}',
        };
      case 'TICKET_CUSTOMER_AMENDED':
        return {
          subject: '[{{ticketId}}] {{bundledCount}} Customer Follow-Ups: {{ticketTitle}}',
          headline: '{{bundledCount}} Customer Updates on Ticket #{{ticketId}}',
        };
      case 'TICKET_STATUS_CHANGED':
        return {
          subject: '[{{ticketId}}] {{bundledCount}} Status Updates: {{ticketStatus}}',
          headline: '{{bundledCount}} Updates — Current Status: {{ticketStatus}}',
        };
      case 'TICKET_ASSIGNED':
        return {
          subject: '[{{ticketId}}] {{bundledCount}} Assignment Updates: {{ticketTitle}}',
          headline: '{{bundledCount}} Assignment Updates',
        };
      case 'TICKET_FOLLOW_UP_REQUESTED':
        return {
          subject: '[{{ticketId}}] {{bundledCount}} Follow-Up Requests',
          headline: '{{bundledCount}} Action Requests on Ticket #{{ticketId}}',
        };
      default:
        return null;
    }
  }

  private static renderBundledDigestBody(
    templateKey: EmailTemplateKey,
    context: Record<string, unknown>,
    snippets: string[],
    omittedCount: number,
    accentColor = '#0f766e',
  ): { html: string; text: string } {
    const recipient = String(context.recipientName || 'there');
    const ticketId = String(context.ticketId || '');
    const count = Number(context.bundledCount || snippets.length);

    let introText = `${count} updates were recorded on ticket #${ticketId}:`;
    if (templateKey === 'TICKET_NOTE_POSTED') {
      introText = `The following ${count} replies were posted on ticket #${ticketId}:`;
    } else if (templateKey === 'TICKET_CUSTOMER_AMENDED') {
      introText = `The customer submitted ${count} follow-up updates on ticket #${ticketId}:`;
    } else if (templateKey === 'TICKET_STATUS_CHANGED') {
      introText = `${count} status updates were recorded on ticket #${ticketId} (current status: ${String(context.ticketStatus || 'OPEN')}):`;
    } else if (templateKey === 'TICKET_ASSIGNED') {
      introText = `${count} assignment updates were recorded on ticket #${ticketId}:`;
    } else if (templateKey === 'TICKET_FOLLOW_UP_REQUESTED') {
      introText = `Support posted ${count} follow-up requests on ticket #${ticketId}:`;
    }

    const htmlItems = snippets
      .map(
        (snippet, idx) =>
          `<li style="margin: 0 0 8px 0; padding: 10px 12px; background-color: #f8fafc; border-left: 3px solid ${accentColor}; border-radius: 6px; color: #1e293b; font-size: 13px; line-height: 1.5;"><span style="color: ${accentColor}; font-weight: 700; margin-right: 6px;">#${idx + 1}</span>${Handlebars.escapeExpression(snippet)}</li>`,
      )
      .join('');

    const omittedHtml =
      omittedCount > 0
        ? `<p style="margin: 8px 0 0 0; font-size: 12px; color: #64748b;">+ ${omittedCount} earlier ${omittedCount === 1 ? 'message' : 'messages'} in the portal thread.</p>`
        : '';

    const html =
      `<p style="margin: 0 0 12px 0; line-height: 1.6;">Hello ${Handlebars.escapeExpression(recipient)},</p>` +
      `<p style="margin: 0 0 12px 0; line-height: 1.6;">${Handlebars.escapeExpression(introText)}</p>` +
      `<ul style="margin: 0 0 12px 0; padding: 0; list-style: none;">${htmlItems}</ul>` +
      omittedHtml;

    const textLines = snippets.map((snippet, idx) => `${idx + 1}. ${snippet}`).join('\n');
    const omittedText =
      omittedCount > 0
        ? `\n(+ ${omittedCount} earlier ${omittedCount === 1 ? 'message' : 'messages'} in the portal thread)`
        : '';

    const text = `Hello ${recipient},\n\n${introText}\n\n${textLines}${omittedText}`;
    return { html, text };
  }

  private static getBadgeLabel(templateKey: EmailTemplateKey): string {
    switch (templateKey) {
      case 'TEST_DELIVERY':
        return 'System Diagnostics';
      case 'VERIFICATION_CODE':
        return 'Security Verification';
      case 'PASSWORD_RESET':
        return 'Credential Reset';
      case 'STAFF_INVITE':
        return 'Staff Access Invitation';
      case 'TICKET_CREATED':
        return 'Ticket Confirmation';
      case 'TICKET_ASSIGNED':
        return 'Ticket Assignment';
      case 'TICKET_STATUS_CHANGED':
        return 'Ticket Status';
      case 'TICKET_NOTE_POSTED':
        return 'Ticket Update';
      case 'TICKET_FOLLOW_UP_REQUESTED':
        return 'Action Required';
      case 'TICKET_CUSTOMER_AMENDED':
        return 'Customer Amendment';
      case 'SLA_WARNING':
        return 'SLA Risk';
      case 'SLA_BREACHED':
        return 'SLA Breach';
      default:
        return 'Notification';
    }
  }

  private static renderFeatureBlock(
    templateKey: EmailTemplateKey,
    context: Record<string, unknown>,
    accentColor: string,
  ): string {
    switch (templateKey) {
      case 'VERIFICATION_CODE': {
        const code = String(context.code || '------');
        const expiresInMinutes = context.expiresInMinutes || 15;
        return `
          <div style="background-color: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 10px; padding: 20px; text-align: center; margin: 20px 0;">
            <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; color: #166534; margin-bottom: 8px;">
              Your 6-Digit One-Time Code
            </div>
            <div class="email-otp-code" style="font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 34px; font-weight: 800; letter-spacing: 8px; color: #15803d; line-height: 1;">
              ${Handlebars.escapeExpression(code)}
            </div>
            <div style="font-size: 12px; font-weight: 500; color: #16a34a; margin-top: 10px;">
              Expires in ${expiresInMinutes} minutes &bull; Single-use verification
            </div>
          </div>
        `;
      }

      case 'PASSWORD_RESET': {
        const code = String(context.code || '------');
        const expiresInMinutes = context.expiresInMinutes || 15;
        return `
          <div style="background-color: #eff6ff; border: 1px solid #bfdbfe; border-radius: 10px; padding: 20px; text-align: center; margin: 20px 0;">
            <div style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; color: #1e40af; margin-bottom: 8px;">
              Your Password Reset Security Code
            </div>
            <div class="email-otp-code" style="font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 34px; font-weight: 800; letter-spacing: 8px; color: #1d4ed8; line-height: 1;">
              ${Handlebars.escapeExpression(code)}
            </div>
            <div style="font-size: 12px; font-weight: 500; color: #2563eb; margin-top: 10px;">
              Expires in ${expiresInMinutes} minutes &bull; Authorized request only
            </div>
          </div>
        `;
      }

      case 'STAFF_INVITE': {
        const inviteUrl = String(context.inviteUrl || '#');
        const inviteCode = String(context.inviteCode || 'N/A');
        const role = String(context.role || 'Staff Member');
        return `
          <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 22px; text-align: center; margin: 20px 0;">
            <div style="font-size: 12px; color: #64748b; margin-bottom: 16px;">
              Assigned Staff Role: <strong style="color: #0f172a;">${Handlebars.escapeExpression(role)}</strong>
            </div>
            <a href="${Handlebars.escapeExpression(inviteUrl)}" style="background-color: ${accentColor}; color: #ffffff; padding: 13px 30px; font-size: 14px; font-weight: 600; text-decoration: none; border-radius: 8px; display: inline-block; box-shadow: 0 2px 4px rgba(15, 23, 42, 0.1);">
              Accept Invitation &rarr;
            </a>
            <div style="margin-top: 16px; font-size: 12px; color: #64748b;">
              Invitation Code: <code style="background-color: #e2e8f0; padding: 3px 8px; border-radius: 4px; font-family: monospace; font-size: 12px; font-weight: 600; color: #0f172a;">${Handlebars.escapeExpression(inviteCode)}</code>
            </div>
            <div style="margin-top: 10px; font-size: 11px; color: #94a3b8; word-break: break-all;">
              Or copy: <a href="${Handlebars.escapeExpression(inviteUrl)}" style="color: ${accentColor}; text-decoration: underline;">${Handlebars.escapeExpression(inviteUrl)}</a>
            </div>
          </div>
        `;
      }

      case 'TEST_DELIVERY': {
        const triggeredBy = String(context.triggeredBy || process.env.ADMIN_ACTOR_EMAIL || process.env.ACTOR_EMAIL || 'admin@ticketsupport.local');
        const timestamp = String(context.timestamp || new Date().toUTCString());
        const smtpHost = String(context.smtpHost || 'Active Mail Transport');
        const smtpPort = String(context.smtpPort || '587');
        return `
          <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 18px 20px; margin: 20px 0;">
            <div style="display: flex; align-items: center; margin-bottom: 12px;">
              <span style="display: inline-block; width: 8px; height: 8px; background-color: #10b981; border-radius: 50%; margin-right: 8px;"></span>
              <strong style="font-size: 12px; color: #047857; text-transform: uppercase; letter-spacing: 0.5px;">SMTP Connection Verified</strong>
            </div>
            <table role="presentation" width="100%" border="0" cellpadding="4" cellspacing="0" class="email-feature-table" style="font-size: 12px; color: #475569;">
              <tr>
                <td style="color: #64748b; width: 35%;"><strong>Server Host:</strong></td>
                <td style="color: #0f172a; font-family: monospace;">${Handlebars.escapeExpression(smtpHost)}:${Handlebars.escapeExpression(smtpPort)}</td>
              </tr>
              <tr>
                <td style="color: #64748b;"><strong>Initiated By:</strong></td>
                <td style="color: #0f172a; font-family: monospace;">${Handlebars.escapeExpression(triggeredBy)}</td>
              </tr>
              <tr>
                <td style="color: #64748b;"><strong>Delivered At:</strong></td>
                <td style="color: #0f172a;">${Handlebars.escapeExpression(timestamp)}</td>
              </tr>
              <tr>
                <td style="color: #64748b;"><strong>Status:</strong></td>
                <td style="color: #059669; font-weight: 600;">250 OK (Connected)</td>
              </tr>
            </table>
          </div>
        `;
      }

      // Shared Ticket Lifecycle Feature Block
      default: {
        const ticketId = String(context.ticketId || 'TCK-1001');
        const ticketTitle = String(context.ticketTitle || 'Support Ticket');
        const ticketStatus = String(context.ticketStatus || 'OPEN');
        const ticketPriority = String(context.ticketPriority || 'MEDIUM');
        const ticketDepartment = String(context.ticketDepartment || 'Technical Support');
        const ticketUrl = String(context.ticketUrl || '#');
        const actorName = String(context.actorName || 'Support Team');

        return `
          <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 20px; margin: 20px 0;">
            <div style="border-bottom: 1px solid #e2e8f0; padding-bottom: 12px; margin-bottom: 12px;">
              <span style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.6px; color: #64748b;">Ticket Reference</span>
              <div style="font-size: 16px; font-weight: 700; color: #0f172a; margin-top: 2px;">
                #${Handlebars.escapeExpression(ticketId)} &bull; ${Handlebars.escapeExpression(ticketTitle)}
              </div>
            </div>
            <table role="presentation" width="100%" border="0" cellpadding="4" cellspacing="0" class="email-feature-table" style="font-size: 12px; color: #475569;">
              <tr>
                <td style="color: #64748b; width: 35%;"><strong>Status:</strong></td>
                <td style="color: #0f172a; font-weight: 600;">${Handlebars.escapeExpression(ticketStatus)}</td>
              </tr>
              <tr>
                <td style="color: #64748b;"><strong>Priority:</strong></td>
                <td style="color: #0f172a;">${Handlebars.escapeExpression(ticketPriority)}</td>
              </tr>
              <tr>
                <td style="color: #64748b;"><strong>Department:</strong></td>
                <td style="color: #0f172a;">${Handlebars.escapeExpression(ticketDepartment)}</td>
              </tr>
              <tr>
                <td style="color: #64748b;"><strong>Updated By:</strong></td>
                <td style="color: #0f172a;">${Handlebars.escapeExpression(actorName)}</td>
              </tr>
            </table>
            <div style="margin-top: 18px; text-align: center;">
              <a href="${Handlebars.escapeExpression(ticketUrl)}" style="background-color: ${accentColor}; color: #ffffff; padding: 11px 26px; font-size: 13px; font-weight: 600; text-decoration: none; border-radius: 7px; display: inline-block;">
                View Ticket in Portal &rarr;
              </a>
            </div>
          </div>
        `;
      }
    }
  }

  private static getSecurityAdviceHtml(
    templateKey: EmailTemplateKey,
    accentColor: string,
  ): string {
    switch (templateKey) {
      case 'VERIFICATION_CODE':
      case 'PASSWORD_RESET':
        return `
          <div style="margin-top: 24px; padding: 12px 14px; background-color: #f8fafc; border-left: 3px solid ${accentColor}; border-radius: 0 6px 6px 0; font-size: 12px; line-height: 18px; color: #64748b;">
            <strong>Security Notice:</strong> TicketSupport staff will never ask for your security code or password. If you did not initiate this request, your account credentials may be compromised.
          </div>
        `;
      case 'STAFF_INVITE':
        return `
          <div style="margin-top: 24px; padding: 12px 14px; background-color: #f8fafc; border-left: 3px solid ${accentColor}; border-radius: 0 6px 6px 0; font-size: 12px; line-height: 18px; color: #64748b;">
            <strong>Access Notice:</strong> This invitation grants privileged staff console access. Please activate your account promptly before the link expires.
          </div>
        `;
      case 'TEST_DELIVERY':
        return `
          <div style="margin-top: 24px; padding: 12px 14px; background-color: #f8fafc; border-left: 3px solid ${accentColor}; border-radius: 0 6px 6px 0; font-size: 12px; line-height: 18px; color: #64748b;">
            <strong>Note:</strong> Outbound email service is verified and ready for production notifications.
          </div>
        `;
      default:
        return `
          <div style="margin-top: 24px; padding: 12px 14px; background-color: #f8fafc; border-left: 3px solid ${accentColor}; border-radius: 0 6px 6px 0; font-size: 12px; line-height: 18px; color: #64748b;">
            <strong>Service Desk Notice:</strong> Manage your notification preferences anytime from your Account Settings in the service portal.
          </div>
        `;
    }
  }

  private static renderFeaturePlainText(
    templateKey: EmailTemplateKey,
    context: Record<string, unknown>,
  ): string {
    switch (templateKey) {
      case 'VERIFICATION_CODE':
        return `Your 6-digit verification code is: ${context.code}\nExpires in ${context.expiresInMinutes || 15} minutes.`;
      case 'PASSWORD_RESET':
        return `Your password reset code is: ${context.code}\nExpires in ${context.expiresInMinutes || 15} minutes.`;
      case 'STAFF_INVITE':
        return `Role: ${context.role}\nInvitation URL: ${context.inviteUrl}\nInvitation Code: ${context.inviteCode}`;
      case 'TEST_DELIVERY':
        return `Triggered By: ${context.triggeredBy}\nTimestamp: ${context.timestamp}\nStatus: 250 OK (Operational)`;
      default:
        return `Ticket ID: ${context.ticketId}\nStatus: ${context.ticketStatus}\nPriority: ${context.ticketPriority}\nLink: ${context.ticketUrl}`;
    }
  }
}
