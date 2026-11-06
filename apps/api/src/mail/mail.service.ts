import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { PrismaService } from '../database/prisma.service.js';

export interface EmailDeliveryResult {
  delivered: boolean;
  transport: 'smtp' | 'console-fallback';
  messageId?: string;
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

    const host = settings?.smtpHost || this.configService.get<string>('SMTP_HOST') || process.env.SMTP_HOST;
    const port = settings?.smtpPort || Number(this.configService.get<string>('SMTP_PORT')) || Number(process.env.SMTP_PORT) || 587;
    const user = settings?.smtpUser || this.configService.get<string>('SMTP_USER') || process.env.SMTP_USER;
    const pass = settings?.smtpPass || this.configService.get<string>('SMTP_PASS') || process.env.SMTP_PASS;
    const from =
      settings?.smtpFrom ||
      this.configService.get<string>('SMTP_FROM') ||
      process.env.SMTP_FROM ||
      'TicketSupport <no-reply@ticketsupport.local>';

    return {
      host: host?.trim() || null,
      port,
      user: user?.trim() || null,
      pass: pass?.trim() || null,
      from: from?.trim() || 'TicketSupport <no-reply@ticketsupport.local>',
    };
  }

  private getFrontendUrl(): string {
    return (
      this.configService.get<string>('FRONTEND_URL') ||
      process.env.FRONTEND_URL ||
      'http://localhost:3000'
    ).replace(/\/$/, '');
  }

  async sendMail(options: {
    to: string;
    subject: string;
    text: string;
    html?: string;
  }): Promise<EmailDeliveryResult> {
    const config = await this.getSmtpConfig();

    if (!config.host) {
      this.logger.log(
        `\n============================================================\n` +
          `[DEV EMAIL LOG - SMTP NOT CONFIGURED]\n` +
          `To: ${options.to}\n` +
          `Subject: ${options.subject}\n` +
          `Message:\n${options.text}\n` +
          `============================================================\n`,
      );
      return { delivered: true, transport: 'console-fallback' };
    }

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
      // In development / test, fallback to console log so developer workflow is never blocked
      if (process.env.NODE_ENV !== 'production') {
        this.logger.warn(`Fallback to console email log for: ${options.to}`);
        this.logger.log(
          `\n============================================================\n` +
            `[DEV EMAIL FALLBACK ON SMTP ERROR]\n` +
            `To: ${options.to}\n` +
            `Subject: ${options.subject}\n` +
            `Message:\n${options.text}\n` +
            `============================================================\n`,
        );
        return { delivered: true, transport: 'console-fallback' };
      }
      throw err;
    }
  }

  async sendVerificationCodeEmail(
    to: string,
    fullName: string,
    code: string,
  ): Promise<EmailDeliveryResult> {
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

    return this.sendMail({ to, subject, text, html });
  }

  async sendPasswordResetCodeEmail(
    to: string,
    fullName: string,
    code: string,
  ): Promise<EmailDeliveryResult> {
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

    return this.sendMail({ to, subject, text, html });
  }

  async sendStaffInviteEmail(
    to: string,
    role: string,
    inviteCode: string,
    invitedBy: string,
  ): Promise<EmailDeliveryResult> {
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

    return this.sendMail({ to, subject, text, html });
  }

  async sendTestEmail(to: string, triggeredByEmail: string): Promise<EmailDeliveryResult> {
    const subject = `TicketSupport SMTP Test Email`;
    const text =
      `Hello,\n\n` +
      `This is a test email sent from TicketSupport Operational Settings to verify that outbound SMTP delivery is working properly.\n\n` +
      `Triggered by administrator: ${triggeredByEmail}\n` +
      `Timestamp: ${new Date().toUTCString()}\n\n` +
      `Best regards,\nThe TicketSupport Team`;

    const html = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #1e293b; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px;">
        <h2 style="color: #0f172a; margin-top: 0;">SMTP Test Successful</h2>
        <p>This email confirms that your TicketSupport outbound email settings are properly configured and operational.</p>
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; font-size: 13px; color: #475569; margin: 20px 0;">
          <p style="margin: 0 0 6px 0;"><strong>Triggered by:</strong> ${triggeredByEmail}</p>
          <p style="margin: 0;"><strong>Delivered at:</strong> ${new Date().toUTCString()}</p>
        </div>
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
        <p style="font-size: 12px; color: #94a3b8; margin: 0;">TicketSupport &middot; Enterprise IT Helpdesk Platform</p>
      </div>
    `;

    return this.sendMail({ to, subject, text, html });
  }
}
