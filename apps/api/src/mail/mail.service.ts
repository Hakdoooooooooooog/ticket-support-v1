import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { PrismaService } from '../database/prisma.service.js';

export interface EmailDeliveryResult {
  delivered: boolean;
  transport: 'smtp' | 'sendgrid-api' | 'console-fallback';
  messageId?: string;
}

export interface SendMailOptions {
  to: string;
  subject: string;
  text: string;
  html?: string;
  templateId?: string | null;
  dynamicTemplateData?: Record<string, unknown>;
  strictThrow?: boolean;
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {}

  private async getSmtpConfig() {
    let settings: any = null;
    try {
      if (typeof this.prisma?.systemSettings?.findUnique === 'function') {
        settings = await this.prisma.systemSettings.findUnique({
          where: { id: 'singleton' },
        });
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

    const host =
      settings?.smtpHost ||
      this.configService.get<string>('SMTP_HOST') ||
      process.env.SMTP_HOST;
    const port =
      settings?.smtpPort ||
      Number(this.configService.get<string>('SMTP_PORT')) ||
      Number(process.env.SMTP_PORT) ||
      587;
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
      'TicketSupport <no-reply@ticketsupport.local>';

    return {
      emailProvider,
      sendgridApiKey: sendgridApiKey?.trim() || null,
      sendgridVerifyTemplateId,
      sendgridResetTemplateId,
      sendgridInviteTemplateId,
      host: host?.trim() || null,
      port,
      user: user?.trim() || null,
      pass: pass?.trim() || null,
      from: from?.trim() || 'TicketSupport <no-reply@ticketsupport.local>',
    };
  }

  /**
   * Parses RFC-5322 "Display Name <email@domain.com>" or raw "email@domain.com".
   * Throws BadRequestException if no valid email address is present.
   */
  parseSenderAddress(rawFrom: string): { email: string; name?: string } {
    const trimmed = rawFrom.trim();
    const bracketMatch = trimmed.match(/^(.*?)<([^<>]+)>$/);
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

    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      return { email: trimmed };
    }

    throw new BadRequestException(
      `Sender Address (From) must include a valid email address (e.g. "TicketSupport <no-reply@yourdomain.com>"), received: "${trimmed}".`,
    );
  }

  private getFrontendUrl(): string {
    return (
      this.configService.get<string>('FRONTEND_URL') ||
      process.env.FRONTEND_URL ||
      'http://localhost:3000'
    ).replace(/\/$/, '');
  }

  private async sendViaSendGridApi(
    options: SendMailOptions,
    config: Awaited<ReturnType<typeof this.getSmtpConfig>>,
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

    const payload: Record<string, unknown> = {
      from: sender.name
        ? { email: sender.email, name: sender.name }
        : { email: sender.email },
      personalizations: [
        {
          to: [{ email: options.to }],
          ...(activeTemplateId && options.dynamicTemplateData
            ? { dynamic_template_data: options.dynamicTemplateData }
            : {}),
        },
      ],
    };

    if (activeTemplateId) {
      payload.template_id = activeTemplateId;
    } else {
      payload.subject = options.subject;
      payload.content = [
        { type: 'text/plain', value: options.text },
        ...(options.html ? [{ type: 'text/html', value: options.html }] : []),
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

      const messageId =
        response.headers?.get?.('x-message-id') || undefined;

      return {
        delivered: true,
        transport: 'sendgrid-api',
        messageId,
      };
    } catch (err: any) {
      this.logger.error(`Failed to send email via SendGrid Web API v3: ${err.message}`);
      if (options.strictThrow || process.env.NODE_ENV === 'production') {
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
    const config = await this.getSmtpConfig();

    if (config.emailProvider === 'sendgrid') {
      return this.sendViaSendGridApi(options, config);
    }

    if (!config.host) {
      return this.logConsoleFallback(options, 'DEV EMAIL LOG - SMTP NOT CONFIGURED');
    }

    // Validate From address format before sending over SMTP
    this.parseSenderAddress(config.from);

    try {
      const transporter: Transporter = nodemailer.createTransport({
        host: config.host,
        port: config.port,
        secure: config.port === 465,
        auth: config.user
          ? {
              user: config.user,
              pass: config.pass || '',
            }
          : undefined,
      });

      const info = await transporter.sendMail({
        from: config.from,
        to: options.to,
        subject: options.subject,
        text: options.text,
        html: options.html || options.text,
      });

      return {
        delivered: true,
        transport: 'smtp',
        messageId: info.messageId,
      };
    } catch (err: any) {
      this.logger.error(`Failed to send email via SMTP (${config.host}): ${err.message}`);
      if (options.strictThrow || process.env.NODE_ENV === 'production') {
        throw new BadRequestException(
          `SMTP delivery failed (${config.host}:${config.port}): ${err.message}`,
        );
      }
      this.logger.warn(`Fallback to console email log for: ${options.to}`);
      return this.logConsoleFallback(options, 'DEV EMAIL FALLBACK ON SMTP ERROR');
    }
  }

  async sendVerificationCodeEmail(
    to: string,
    fullName: string,
    code: string,
  ): Promise<EmailDeliveryResult> {
    const config = await this.getSmtpConfig();
    const subject = `${code} is your TicketSupport verification code`;
    const text =
      `Hello ${fullName || 'there'},\n\n` +
      `Your 6-digit email verification code is: ${code}\n\n` +
      `This code will expire in 15 minutes. Enter it in the TicketSupport verification screen to complete your registration and activate your account.\n\n` +
      `If you did not request this account, please ignore this email.\n\n` +
      `Best regards,\nThe TicketSupport Team`;

    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #1e293b; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px;">
        <h2 style="color: #0f172a; margin-top: 0;">Verify your email address</h2>
        <p>Hello <strong>${fullName || 'there'}</strong>,</p>
        <p>Thank you for signing up for TicketSupport. Please enter the following 6-digit verification code to activate your account:</p>
        <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 16px; text-align: center; margin: 24px 0;">
          <span style="font-family: monospace; font-size: 32px; font-weight: bold; letter-spacing: 6px; color: #15803d;">${code}</span>
        </div>
        <p style="font-size: 13px; color: #64748b;">This verification code expires in 15 minutes. If you did not create a TicketSupport account, you can safely ignore this email.</p>
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
        <p style="font-size: 12px; color: #94a3b8; margin: 0;">TicketSupport &middot; Enterprise IT Helpdesk Platform</p>
      </div>
    `;

    return this.sendMail({
      to,
      subject,
      text,
      html,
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
    const subject = `${code} is your TicketSupport password reset code`;
    const text =
      `Hello ${fullName || 'there'},\n\n` +
      `We received a request to reset your TicketSupport password.\n\n` +
      `Your 6-digit reset code is: ${code}\n\n` +
      `This code will expire in 15 minutes. Enter this code along with your new password to complete the reset process.\n\n` +
      `If you did not request a password reset, please ensure your account credentials are safe.\n\n` +
      `Best regards,\nThe TicketSupport Team`;

    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #1e293b; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px;">
        <h2 style="color: #0f172a; margin-top: 0;">Password Reset Request</h2>
        <p>Hello <strong>${fullName || 'there'}</strong>,</p>
        <p>We received a request to reset your TicketSupport password. Enter the 6-digit code below to set a new password:</p>
        <div style="background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; padding: 16px; text-align: center; margin: 24px 0;">
          <span style="font-family: monospace; font-size: 32px; font-weight: bold; letter-spacing: 6px; color: #1d4ed8;">${code}</span>
        </div>
        <p style="font-size: 13px; color: #64748b;">This reset code expires in 15 minutes. If you did not request this reset, your account is secure and you may discard this email.</p>
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
        <p style="font-size: 12px; color: #94a3b8; margin: 0;">TicketSupport &middot; Enterprise IT Helpdesk Platform</p>
      </div>
    `;

    return this.sendMail({
      to,
      subject,
      text,
      html,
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
    const subject = `You've been invited to join TicketSupport as ${roleLabel}`;

    const text =
      `Hello,\n\n` +
      `${invitedBy} has invited you to join the TicketSupport IT staff as a ${roleLabel}.\n\n` +
      `To accept this invitation and activate your staff account, open the link below:\n` +
      `${inviteUrl}\n\n` +
      `Your invitation code is: ${inviteCode}\n` +
      `This invitation will expire in 7 days.\n\n` +
      `Best regards,\nThe TicketSupport Team`;

    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #1e293b; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px;">
        <h2 style="color: #0f172a; margin-top: 0;">You're invited to join TicketSupport</h2>
        <p><strong>${invitedBy}</strong> has invited you to join the team as an <strong>${roleLabel}</strong>.</p>
        <p>Click the button below to register and claim your staff access:</p>
        <div style="text-align: center; margin: 28px 0;">
          <a href="${inviteUrl}" style="background: #0f172a; color: #ffffff; padding: 12px 24px; font-size: 14px; font-weight: 600; text-decoration: none; border-radius: 8px; display: inline-block;">Accept Invitation &rarr;</a>
        </div>
        <p style="font-size: 12px; color: #64748b;">Or copy this link into your browser: <br/><a href="${inviteUrl}" style="color: #2563eb; word-break: break-all;">${inviteUrl}</a></p>
        <p style="font-size: 12px; color: #64748b;">Invitation code: <code style="background: #f1f5f9; padding: 2px 6px; border-radius: 4px;">${inviteCode}</code> (Expires in 7 days)</p>
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
        <p style="font-size: 12px; color: #94a3b8; margin: 0;">TicketSupport &middot; Enterprise IT Helpdesk Platform</p>
      </div>
    `;

    return this.sendMail({
      to,
      subject,
      text,
      html,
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

  async sendTestEmail(to: string, triggeredByEmail: string): Promise<EmailDeliveryResult> {
    const subject = `TicketSupport SMTP Test Email`;
    const text =
      `Hello,\n\n` +
      `This is a test email sent from TicketSupport Operational Settings to verify that outbound email delivery is working properly.\n\n` +
      `Triggered by administrator: ${triggeredByEmail}\n` +
      `Timestamp: ${new Date().toUTCString()}\n\n` +
      `Best regards,\nThe TicketSupport Team`;

    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #1e293b; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px;">
        <h2 style="color: #0f172a; margin-top: 0;">Email Delivery Test Successful</h2>
        <p>This email confirms that your TicketSupport outbound email settings are properly configured and operational.</p>
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; font-size: 13px; color: #475569; margin: 20px 0;">
          <p style="margin: 0 0 6px 0;"><strong>Triggered by:</strong> ${triggeredByEmail}</p>
          <p style="margin: 0;"><strong>Delivered at:</strong> ${new Date().toUTCString()}</p>
        </div>
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
        <p style="font-size: 12px; color: #94a3b8; margin: 0;">TicketSupport &middot; Enterprise IT Helpdesk Platform</p>
      </div>
    `;

    return this.sendMail({ to, subject, text, html, strictThrow: true });
  }
}
