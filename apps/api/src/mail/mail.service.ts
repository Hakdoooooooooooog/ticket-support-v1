import { Injectable, Logger, BadRequestException, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { PrismaService } from '../database/prisma.service.js';
import {
  EmailTemplateKey,
  EmailTemplatesDictionary,
} from './templates/email-template.types.js';
import { EnterpriseEmailBuilder } from './templates/enterprise-email-builder.js';
import { decryptSystemSettingsRow } from '../settings/settings-crypto.util.js';
import { isDemoSandboxEnforced } from '../common/utils/demo.util.js';
import { DEMO_DEFAULT_MAIL_TRANSPORTS } from '../constants/sandbox.constants.js';
import { MAIL_TRANSPORT_DEFAULTS, SINGLETON_RECORD_ID } from '../constants/system.constants.js';

export interface EmailDeliveryResult {
  delivered: boolean;
  transport: 'smtp' | 'sendgrid-api' | 'console-fallback' | 'demo-sandbox';
  messageId?: string;
}

export interface EmailAttachmentInput {
  filename: string;
  content?: Buffer | string;
  size?: number;
  contentType?: string;
  downloadUrl?: string;
}

export interface SendMailOptions {
  to: string;
  subject: string;
  text: string;
  html?: string;
  templateId?: string | null;
  dynamicTemplateData?: Record<string, unknown>;
  strictThrow?: boolean;
  headers?: Record<string, string>;
  isAutomated?: boolean;
  attachments?: EmailAttachmentInput[];
}

export interface SmtpConfigSnapshot {
  emailProvider: 'smtp' | 'sendgrid';
  sendgridApiKey: string | null;
  sendgridVerifyTemplateId: string | null;
  sendgridResetTemplateId: string | null;
  sendgridInviteTemplateId: string | null;
  emailTemplates: EmailTemplatesDictionary | null;
  smtpEnabled: boolean;
  host: string | null;
  port: number;
  user: string | null;
  pass: string | null;
  from: string;
}

@Injectable()
export class MailService implements OnModuleDestroy {
  private readonly logger = new Logger(MailService.name);

  // Short-lived 10s config cache to prevent DB query thrashing on high-throughput bursts
  private cachedConfig: SmtpConfigSnapshot | null = null;
  private configCacheExpiry = 0;
  private inFlightConfigPromise: Promise<SmtpConfigSnapshot> | null = null;

  // Connection pooling cache for Nodemailer transporters
  private transporterCache = new Map<string, Transporter>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {}

  onModuleDestroy(): void {
    this.closeCachedTransporters();
  }

  private closeCachedTransporters(): void {
    for (const transporter of this.transporterCache.values()) {
      try {
        if (typeof transporter.close === 'function') {
          transporter.close();
        }
      } catch {
        // Ignore close errors during shutdown/invalidation
      }
    }
    this.transporterCache.clear();
  }

  invalidateConfigCache(): void {
    this.cachedConfig = null;
    this.configCacheExpiry = 0;
    this.inFlightConfigPromise = null;
    this.closeCachedTransporters();
  }

  async getSmtpConfig(): Promise<SmtpConfigSnapshot> {
    const now = Date.now();
    if (this.cachedConfig && this.configCacheExpiry > now) {
      return this.cachedConfig;
    }

    if (this.inFlightConfigPromise) {
      return this.inFlightConfigPromise;
    }

    this.inFlightConfigPromise = this.fetchSmtpConfig();
    try {
      return await this.inFlightConfigPromise;
    } finally {
      this.inFlightConfigPromise = null;
    }
  }

  private async fetchSmtpConfig(): Promise<SmtpConfigSnapshot> {
    const now = Date.now();
    let settings: any = null;
    try {
      if (typeof this.prisma?.systemSettings?.findUnique === 'function') {
        settings = decryptSystemSettingsRow(
          await this.prisma.systemSettings.findUnique({
            where: { id: SINGLETON_RECORD_ID },
          }),
        );
      }
    } catch {
      // Ignore fallback when settings table not initialized
    }

    const emailProvider: 'smtp' | 'sendgrid' =
      settings?.emailProvider === 'sendgrid' ? 'sendgrid' : 'smtp';

    const sendgridApiKey =
      settings?.sendgridApiKey ||
      this.configService.get<string>('SENDGRID_API_KEY') ||
      process.env.SENDGRID_API_KEY ||
      null;

    const sendgridVerifyTemplateId = settings?.sendgridVerifyTemplateId?.trim() || null;
    const sendgridResetTemplateId = settings?.sendgridResetTemplateId?.trim() || null;
    const sendgridInviteTemplateId = settings?.sendgridInviteTemplateId?.trim() || null;
    const emailTemplates = (settings?.emailTemplates as EmailTemplatesDictionary) || null;

    const host =
      settings?.smtpHost ||
      this.configService.get<string>('SMTP_HOST') ||
      process.env.SMTP_HOST;
    const port =
      settings?.smtpPort ||
      Number(this.configService.get<string>('SMTP_PORT')) ||
      Number(process.env.SMTP_PORT) ||
      MAIL_TRANSPORT_DEFAULTS.DEFAULT_SMTP_PORT;
    const user =
      settings?.smtpUser ||
      this.configService.get<string>('SMTP_USER') ||
      process.env.SMTP_USER;
    const pass =
      settings?.smtpPass ||
      this.configService.get<string>('SMTP_PASS') ||
      process.env.SMTP_PASS;
    const from =
      settings?.smtpFrom ||
      this.configService.get<string>('SMTP_FROM') ||
      process.env.SMTP_FROM ||
      MAIL_TRANSPORT_DEFAULTS.FALLBACK_FROM;

    const config: SmtpConfigSnapshot = {
      emailProvider,
      sendgridApiKey: sendgridApiKey?.trim() || null,
      sendgridVerifyTemplateId,
      sendgridResetTemplateId,
      sendgridInviteTemplateId,
      emailTemplates,
      smtpEnabled: settings?.smtpEnabled ?? true,
      host: host?.trim() || null,
      port,
      user: user?.trim() || null,
      pass: pass?.trim() || null,
      from: from?.trim() || MAIL_TRANSPORT_DEFAULTS.FALLBACK_FROM,
    };

    this.cachedConfig = config;
    this.configCacheExpiry = now + MAIL_TRANSPORT_DEFAULTS.CONFIG_CACHE_TTL_MS;
    return config;
  }

  private isBlockedIpAddress(ip: string): boolean {
    const normalized = ip.toLowerCase().trim();
    const mappedIpv4 = normalized.startsWith('::ffff:') ? normalized.slice(7) : null;
    const v4 = mappedIpv4 || (isIP(normalized) === 4 ? normalized : null);

    if (v4) {
      const parts = v4.split('.').map(Number);
      if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
      const [a, b] = parts;
      if (a === 0 || a === 10 || a === 127) return true;
      if (a === 169 && b === 254) return true;
      if (a === 172 && b !== undefined && b >= 16 && b <= 31) return true;
      if (a === 192 && b === 168) return true;
      if (a === 100 && b !== undefined && b >= 64 && b <= 127) return true;
      return false;
    }

    if (isIP(normalized) === 6) {
      if (normalized === '::1' || normalized === '::') return true;
      const firstHextet = normalized.split(':')[0] || '';
      if (/^f[cd]/i.test(firstHextet)) return true; // ULA fc00::/7
      if (/^fe[89ab]/i.test(firstHextet)) return true; // Link-local fe80::/10
      return false;
    }

    return false;
  }

  /**
   * SSRF Protection: Blocks private networks, cloud metadata endpoints, and loopbacks in production,
   * including DNS resolution checks to prevent DNS-rebinding bypasses.
   */
  async assertSafeSmtpHost(host: string): Promise<void> {
    if (process.env.NODE_ENV !== 'production') return;
    const lower = host.toLowerCase().trim();
    if (
      !lower ||
      lower === 'localhost' ||
      lower.endsWith('.local') ||
      lower.endsWith('.internal') ||
      this.isBlockedIpAddress(lower)
    ) {
      throw new BadRequestException(
        `Configured SMTP host (${host}) is blocked in production to protect internal network infrastructure.`,
      );
    }

    if (isIP(lower) === 0) {
      try {
        const resolved = await lookup(lower, { all: true });
        if (resolved.some((entry) => this.isBlockedIpAddress(entry.address))) {
          throw new BadRequestException(
            `Configured SMTP host (${host}) resolves to an internal address and is blocked in production.`,
          );
        }
      } catch (err) {
        if (err instanceof BadRequestException) throw err;
        // DNS failure will be handled cleanly by transport dialer
      }
    }
  }

  /**
   * Parses RFC-5322 "Display Name <email@domain.com>" or raw "email@domain.com".
   * Strips CRLF characters to prevent header injection.
   */
  parseSenderAddress(rawFrom: string): { email: string; name?: string } {
    const cleanFrom = rawFrom.replace(/[\r\n]+/g, '').trim();
    const bracketMatch = cleanFrom.match(/^(.*?)<([^<>]+)>$/);
    if (bracketMatch) {
      const name = bracketMatch[1].trim().replace(/^["']|["']$/g, '');
      const email = bracketMatch[2].trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new BadRequestException(
          `Sender Address (From) contains an invalid email: "${email}". Use format "TicketSupport <verified@yourdomain.com>".`,
        );
      }
      return name ? { email, name } : { email };
    }

    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanFrom)) {
      return { email: cleanFrom };
    }

    throw new BadRequestException(
      `Sender Address (From) must include a valid email address (e.g. "TicketSupport <no-reply@yourdomain.com>"), received: "${cleanFrom}".`,
    );
  }

  getFrontendUrl(): string {
    const url =
      this.configService.get<string>('FRONTEND_URL')?.trim() ||
      process.env.FRONTEND_URL?.trim();
    if (!url) {
      throw new Error('FRONTEND_URL environment variable is required and not configured');
    }
    return url.replace(/\/$/, '');
  }

  private getTransporter(config: SmtpConfigSnapshot): Transporter {
    const key = `${config.host}:${config.port}:${config.user || ''}:${config.pass || ''}`;
    let transporter = this.transporterCache.get(key);
    if (!transporter) {
      if (this.transporterCache.size >= MAIL_TRANSPORT_DEFAULTS.TRANSPORTER_CACHE_MAX) {
        const oldestKey = this.transporterCache.keys().next().value;
        if (oldestKey) {
          const evicted = this.transporterCache.get(oldestKey);
          try {
            evicted?.close?.();
          } catch {
            // Ignore close error
          }
          this.transporterCache.delete(oldestKey);
        }
      }
      transporter = nodemailer.createTransport({
        host: config.host!,
        port: config.port,
        secure: config.port === MAIL_TRANSPORT_DEFAULTS.SMTPS_PORT,
        auth: config.user
          ? {
              user: config.user,
              pass: config.pass || '',
            }
          : undefined,
        connectionTimeout: MAIL_TRANSPORT_DEFAULTS.CONNECTION_TIMEOUT_MS,
        greetingTimeout: MAIL_TRANSPORT_DEFAULTS.GREETING_TIMEOUT_MS,
        socketTimeout: MAIL_TRANSPORT_DEFAULTS.SOCKET_TIMEOUT_MS,
      });
      this.transporterCache.set(key, transporter);
    }
    return transporter;
  }

  private escapeHtml(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  private sanitizeHttpUrl(rawUrl: string, fallbackUrl: string): string {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.toString();
      }
    } catch {
      // Fall back to safe portal URL
    }
    return fallbackUrl;
  }

  private static readonly MAX_RAW_ATTACHMENT_BYTES = 5 * 1024 * 1024;

  private buildMailHeaders(options: SendMailOptions): Record<string, string> {
    const baseHeaders: Record<string, string> =
      options.isAutomated === false
        ? {}
        : {
            'Auto-Submitted': 'auto-generated',
            'X-Auto-Response-Suppress': 'OOF, AutoReply',
            Precedence: 'bulk',
          };

    const merged = { ...baseHeaders, ...options.headers };
    const sanitized: Record<string, string> = {};
    for (const [k, v] of Object.entries(merged)) {
      if (typeof v === 'string' && v.trim()) {
        sanitized[k] = v.replace(/[\r\n]+/g, ' ').trim();
      }
    }
    return sanitized;
  }

  private prepareAttachmentsAndBody(options: SendMailOptions): {
    text: string;
    html?: string;
    attachments?: Array<{ filename: string; content?: Buffer | string; contentType?: string }>;
  } {
    if (!options.attachments || options.attachments.length === 0) {
      return { text: options.text, html: options.html };
    }

    const kept: Array<{ filename: string; content?: Buffer | string; contentType?: string }> = [];
    const strippedNotes: Array<{ filename: string; url: string }> = [];
    const portalBase = this.getFrontendUrl();

    for (const att of options.attachments) {
      const byteSize =
        typeof att.size === 'number'
          ? att.size
          : typeof att.content === 'string'
            ? Buffer.byteLength(att.content)
            : Buffer.isBuffer(att.content)
              ? att.content.length
              : 0;

      if (byteSize > MailService.MAX_RAW_ATTACHMENT_BYTES) {
        strippedNotes.push({
          filename: att.filename,
          url: att.downloadUrl || `${portalBase}/portal`,
        });
      } else {
        kept.push({
          filename: att.filename,
          content: att.content,
          contentType: att.contentType,
        });
      }
    }

    if (strippedNotes.length === 0) {
      return {
        text: options.text,
        html: options.html,
        attachments: kept,
      };
    }

    const textNotice =
      '\n\n---\nLarge attachments (> 5MB) are available via the TicketSupport portal:\n' +
      strippedNotes.map((item) => `- ${item.filename}: ${item.url}`).join('\n');

    const htmlNotice =
      '<hr style="margin:16px 0;border:none;border-top:1px solid #e2e8f0;" />' +
      '<p style="font-size:12px;color:#475569;">Large attachments (&gt; 5MB) are available via the TicketSupport portal:</p>' +
      '<ul style="font-size:12px;color:#0f766e;">' +
      strippedNotes
        .map((item) => {
          const safeUrl = this.escapeHtml(this.sanitizeHttpUrl(item.url, `${portalBase}/portal`));
          const safeName = this.escapeHtml(item.filename);
          return `<li><a href="${safeUrl}">${safeName}</a></li>`;
        })
        .join('') +
      '</ul>';

    return {
      text: `${options.text}${textNotice}`,
      html: options.html ? `${options.html}${htmlNotice}` : undefined,
      attachments: kept.length > 0 ? kept : undefined,
    };
  }

  private async sendViaSendGridApi(
    options: SendMailOptions,
    config: SmtpConfigSnapshot,
  ): Promise<EmailDeliveryResult> {
    if (!config.sendgridApiKey) {
      if (options.strictThrow) {
        throw new BadRequestException(
          'SendGrid API Key is not configured. Please enter your SG.xxx API Key in Operational Settings.',
        );
      }
      return this.logConsoleFallback(options, 'SENDGRID API KEY NOT CONFIGURED');
    }

    const sender = this.parseSenderAddress(config.from);
    const activeTemplateId = options.templateId?.trim() || null;
    const headers = this.buildMailHeaders(options);
    const prepared = this.prepareAttachmentsAndBody(options);

    const payload: Record<string, unknown> = {
      from: sender.name
        ? { email: sender.email, name: sender.name }
        : { email: sender.email },
      personalizations: [
        {
          to: [{ email: options.to.replace(/[\r\n]+/g, '').trim() }],
          ...(activeTemplateId && options.dynamicTemplateData
            ? { dynamic_template_data: options.dynamicTemplateData }
            : {}),
        },
      ],
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
    };

    if (activeTemplateId) {
      payload.template_id = activeTemplateId;
    } else {
      payload.subject = options.subject.replace(/[\r\n]+/g, ' ').trim();
      payload.content = [
        { type: 'text/plain', value: prepared.text },
        ...(prepared.html ? [{ type: 'text/html', value: prepared.html }] : []),
      ];
    }

    try {
      const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.sendgridApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000),
      });

      if (!response.ok) {
        let errorDetail = `HTTP ${response.status}`;
        try {
          const errJson = (await response.json()) as {
            errors?: Array<{ message?: string; field?: string }>;
          };
          if (Array.isArray(errJson?.errors) && errJson.errors.length > 0) {
            errorDetail = errJson.errors
              .map((e) => (e.field ? `${e.message} (field: ${e.field})` : e.message))
              .join('; ');
          }
        } catch {
          // Ignore non-JSON body
        }

        throw new BadRequestException(`SendGrid delivery failed: ${errorDetail}`);
      }

      const messageId = response.headers?.get?.('x-message-id') || undefined;

      return {
        delivered: true,
        transport: 'sendgrid-api',
        messageId,
      };
    } catch (err: any) {
      this.logger.error(`Failed to send email via SendGrid Web API v3: ${err.message}`);
      if (options.strictThrow || process.env.NODE_ENV === 'production') {
        if (!options.strictThrow) {
          throw new BadRequestException(
            'Email delivery service is currently unavailable. Please try again later.',
          );
        }
        if (err instanceof BadRequestException) {
          throw err;
        }
        throw new BadRequestException(`SendGrid delivery error: ${err.message}`);
      }
      return this.logConsoleFallback(options, 'DEV EMAIL FALLBACK ON SENDGRID ERROR');
    }
  }

  private logConsoleFallback(
    options: SendMailOptions,
    headerLabel: string,
  ): EmailDeliveryResult {
    this.logger.log(
      `\n============================================================\n` +
        `[${headerLabel}]\n` +
        `To: ${options.to}\n` +
        `Subject: ${options.subject}\n` +
        `Message:\n${options.text}\n` +
        `============================================================\n`,
    );
    return { delivered: true, transport: 'console-fallback' };
  }

  async sendMail(options: SendMailOptions): Promise<EmailDeliveryResult> {
    // Hard sandbox isolation: never issue external SMTP or SendGrid requests in Demo Mode
    if (isDemoSandboxEnforced()) {
      return {
        delivered: true,
        transport: DEMO_DEFAULT_MAIL_TRANSPORTS.SANDBOX,
        messageId: `<sandbox-${randomUUID()}@ticketsupport.local>`,
      };
    }

    // Safety guard: Never dispatch external network emails to dummy/test recipients
    const cleanTo = options.to.replace(/[\r\n]+/g, '').trim();
    const isDummyOrTestRecipient =
      /^(e2e\.|test\.|dummy\.)/i.test(cleanTo) ||
      /@(example\.(com|org|net)|test\.local|ticketsupport\.local|\w+\.test|\w+\.example|\w+\.invalid|localhost)$/i.test(
        cleanTo,
      );
    if (isDummyOrTestRecipient) {
      return this.logConsoleFallback(
        options,
        `DUMMY/TEST RECIPIENT (${cleanTo}) - NETWORK DISPATCH PREVENTED`,
      );
    }

    const config = await this.getSmtpConfig();

    if (!config.smtpEnabled) {
      if (options.strictThrow) {
        throw new BadRequestException(
          'Outbound email delivery is currently disabled in Operational System Settings. Enable it before testing delivery.',
        );
      }
      return this.logConsoleFallback(
        options,
        'OUTBOUND EMAIL DELIVERY DISABLED (Operational Setting: smtpEnabled=false)',
      );
    }

    if (config.emailProvider === 'sendgrid') {
      return this.sendViaSendGridApi(options, config);
    }

    if (!config.host) {
      return this.logConsoleFallback(options, 'DEV EMAIL LOG - SMTP NOT CONFIGURED');
    }

    await this.assertSafeSmtpHost(config.host);
    this.parseSenderAddress(config.from);

    try {
      const transporter = this.getTransporter(config);
      const cleanSubject = options.subject.replace(/[\r\n]+/g, ' ').trim();
      const headers = this.buildMailHeaders(options);
      const prepared = this.prepareAttachmentsAndBody(options);

      const info = await transporter.sendMail({
        from: config.from,
        to: cleanTo,
        subject: cleanSubject,
        text: prepared.text,
        html: prepared.html || prepared.text,
        ...(Object.keys(headers).length > 0 ? { headers } : {}),
        ...(prepared.attachments?.length ? { attachments: prepared.attachments } : {}),
      });

      return {
        delivered: true,
        transport: 'smtp',
        messageId: info.messageId,
      };
    } catch (err: any) {
      this.logger.error(`Failed to send email via SMTP (${config.host}): ${err.message}`);
      // Invalidate cached transporter on failure so socket resets
      const key = `${config.host}:${config.port}:${config.user || ''}:${config.pass || ''}`;
      this.transporterCache.delete(key);

      if (options.strictThrow || process.env.NODE_ENV === 'production') {
        if (!options.strictThrow) {
          throw new BadRequestException(
            'Email delivery service is currently unavailable. Please try again later.',
          );
        }
        const errorDetail = err.response || err.message;
        const ex = new BadRequestException(
          `SMTP delivery failed (${config.host}:${config.port}): ${errorDetail}`,
        );
        (ex as any).responseCode = err.responseCode;
        (ex as any).code = err.code;
        (ex as any).response = err.response;
        throw ex;
      }
      this.logger.warn(`Fallback to console email log for: ${cleanTo}`);
      return this.logConsoleFallback(options, 'DEV EMAIL FALLBACK ON SMTP ERROR');
    }
  }

  async sendVerificationCodeEmail(
    to: string,
    fullName: string,
    code: string,
  ): Promise<EmailDeliveryResult> {
    const config = await this.getSmtpConfig();
    const templateConfig = config.emailTemplates?.['VERIFICATION_CODE'];

    const rendered = EnterpriseEmailBuilder.render({
      templateKey: 'VERIFICATION_CODE',
      config: templateConfig,
      variables: {
        appName: 'TicketSupport',
        fullName: fullName || 'there',
        code,
        expiresInMinutes: 15,
      },
    });

    return this.sendMail({
      to,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      templateId: config.sendgridVerifyTemplateId,
      dynamicTemplateData: {
        fullName: fullName || 'there',
        code,
        expiresInMinutes: 15,
        appName: 'TicketSupport',
      },
    });
  }

  async sendPasswordResetCodeEmail(
    to: string,
    fullName: string,
    code: string,
  ): Promise<EmailDeliveryResult> {
    const config = await this.getSmtpConfig();
    const templateConfig = config.emailTemplates?.['PASSWORD_RESET'];

    const rendered = EnterpriseEmailBuilder.render({
      templateKey: 'PASSWORD_RESET',
      config: templateConfig,
      variables: {
        appName: 'TicketSupport',
        fullName: fullName || 'there',
        code,
        expiresInMinutes: 15,
      },
    });

    return this.sendMail({
      to,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      templateId: config.sendgridResetTemplateId,
      dynamicTemplateData: {
        fullName: fullName || 'there',
        code,
        expiresInMinutes: 15,
        appName: 'TicketSupport',
      },
    });
  }

  async sendStaffInviteEmail(
    to: string,
    role: string,
    inviteCode: string,
    invitedBy: string,
  ): Promise<EmailDeliveryResult> {
    const config = await this.getSmtpConfig();
    const frontendUrl = this.getFrontendUrl();
    const inviteUrl = `${frontendUrl}/?invite=${inviteCode}`;
    const roleLabel = role === 'ADMIN' ? 'Administrator' : 'IT Support Engineer';

    const templateConfig = config.emailTemplates?.['STAFF_INVITE'];

    const rendered = EnterpriseEmailBuilder.render({
      templateKey: 'STAFF_INVITE',
      config: templateConfig,
      variables: {
        appName: 'TicketSupport',
        role: roleLabel,
        inviteCode,
        inviteUrl,
        invitedBy,
        expiresInDays: 7,
      },
    });

    return this.sendMail({
      to,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      templateId: config.sendgridInviteTemplateId,
      dynamicTemplateData: {
        role: roleLabel,
        inviteCode,
        inviteUrl,
        invitedBy,
        expiresInDays: 7,
        appName: 'TicketSupport',
      },
    });
  }

  async sendTestEmail(
    to: string,
    triggeredByEmail: string,
    templateKey: EmailTemplateKey = 'TEST_DELIVERY',
  ): Promise<EmailDeliveryResult> {
    const config = await this.getSmtpConfig();
    const templateConfig = config.emailTemplates?.[templateKey];

    const frontendUrl = this.getFrontendUrl();
    const sampleInviteCode = 'TEST-INV-7719';
    const sampleInviteUrl = `${frontendUrl}/?invite=${sampleInviteCode}`;

    const variables: Record<string, unknown> = {
      appName: 'TicketSupport',
      fullName: 'Administrator',
      recipientName: 'Administrator',
      code: '829410',
      expiresInMinutes: 15,
      expiresInDays: 7,
      role: 'IT Support Engineer',
      inviteCode: sampleInviteCode,
      inviteUrl: sampleInviteUrl,
      invitedBy: triggeredByEmail,
      triggeredBy: triggeredByEmail,
      timestamp: new Date().toUTCString(),
      smtpHost: config.host || 'smtp.company.com',
      smtpPort: config.port || 587,
      ticketId: 'TCK-2048',
      ticketTitle: 'System Diagnostic Verification Ticket',
      ticketStatus: 'IN_PROGRESS',
      ticketPriority: 'HIGH',
      ticketDepartment: 'Infrastructure Operations',
      actorName: 'Diagnostic Agent',
      messageSnippet: 'This is an automated diagnostic test verification message.',
      ticketUrl: `${frontendUrl}/admin`,
      slaDeadline: 'Within target parameters',
    };

    const rendered = EnterpriseEmailBuilder.render({
      templateKey,
      config: templateConfig,
      variables,
    });

    return this.sendMail({
      to,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      strictThrow: true,
    });
  }

  async renderAndSendLifecycleEmail(params: {
    to: string;
    templateKey: EmailTemplateKey;
    variables: Record<string, unknown>;
    strictThrow?: boolean;
  }): Promise<EmailDeliveryResult> {
    const config = await this.getSmtpConfig();
    const templateConfig = config.emailTemplates?.[params.templateKey];

    const rendered = EnterpriseEmailBuilder.render({
      templateKey: params.templateKey,
      config: templateConfig,
      variables: params.variables,
    });

    return this.sendMail({
      to: params.to,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      strictThrow: params.strictThrow,
    });
  }
}
