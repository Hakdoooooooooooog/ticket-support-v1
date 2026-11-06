import { z } from 'zod';
import Handlebars from 'handlebars';

export type EmailTemplateKey =
  | 'TEST_DELIVERY'
  | 'VERIFICATION_CODE'
  | 'PASSWORD_RESET'
  | 'STAFF_INVITE';

export interface EmailTemplateConfig {
  subject?: string;
  headline?: string;
  body?: string;
  accentColor?: string;
  footerNote?: string;
}

export type EmailTemplatesDictionary = Partial<
  Record<EmailTemplateKey, EmailTemplateConfig>
>;

export interface TemplateDefinition {
  key: EmailTemplateKey;
  name: string;
  description: string;
  defaultSubject: string;
  defaultHeadline: string;
  defaultBody: string;
  defaultAccentColor: string;
  defaultFooterNote: string;
  availableVariables: Array<{
    name: string;
    description: string;
    sampleValue: string;
  }>;
}

export const TEMPLATE_DEFINITIONS: Record<EmailTemplateKey, TemplateDefinition> = {
  TEST_DELIVERY: {
    key: 'TEST_DELIVERY',
    name: 'SMTP Outbound Delivery Test',
    description: 'Verification email dispatched from the Admin Operational Settings console.',
    defaultSubject: 'TicketSupport SMTP Test Email',
    defaultHeadline: 'Email Delivery Test Successful',
    defaultBody:
      'This email confirms that your TicketSupport outbound email settings are properly configured and operational.',
    defaultAccentColor: '#0f766e',
    defaultFooterNote: 'TicketSupport • Enterprise IT Helpdesk Platform',
    availableVariables: [
      { name: 'appName', description: 'Application display name', sampleValue: 'TicketSupport' },
      { name: 'triggeredBy', description: 'Admin email who dispatched the test', sampleValue: 'admin@company.com' },
      { name: 'timestamp', description: 'Dispatch timestamp (UTC)', sampleValue: new Date().toUTCString() },
      { name: 'smtpHost', description: 'Active SMTP Host', sampleValue: 'smtp.mailgun.org' },
      { name: 'smtpPort', description: 'Active SMTP Port', sampleValue: '587' },
    ],
  },
  VERIFICATION_CODE: {
    key: 'VERIFICATION_CODE',
    name: 'Customer Email Verification OTP',
    description: 'Sent during registration or email verification with a 6-digit one-time passcode.',
    defaultSubject: '{{code}} is your TicketSupport verification code',
    defaultHeadline: 'Verify your email address',
    defaultBody:
      'Hello {{fullName}},\n\nThank you for signing up for {{appName}}. Please enter the following 6-digit verification code to activate your account and access your service portal:',
    defaultAccentColor: '#0f766e',
    defaultFooterNote:
      'This verification code expires in 15 minutes. If you did not create a TicketSupport account, you can safely ignore this email.',
    availableVariables: [
      { name: 'appName', description: 'Application display name', sampleValue: 'TicketSupport' },
      { name: 'fullName', description: 'Recipient customer name', sampleValue: 'Alex Rivera' },
      { name: 'code', description: '6-digit numeric OTP code', sampleValue: '482910' },
      { name: 'expiresInMinutes', description: 'Expiration minutes', sampleValue: '15' },
    ],
  },
  PASSWORD_RESET: {
    key: 'PASSWORD_RESET',
    name: 'Password Reset Request',
    description: 'Sent when a customer or staff member requests to reset their password.',
    defaultSubject: '{{code}} is your TicketSupport password reset code',
    defaultHeadline: 'Password Reset Request',
    defaultBody:
      'Hello {{fullName}},\n\nWe received a request to reset your {{appName}} account password. Enter the 6-digit code below along with your new password to complete the reset process:',
    defaultAccentColor: '#1d4ed8',
    defaultFooterNote:
      'This reset code expires in 15 minutes. If you did not request this reset, your account is secure and you may discard this email.',
    availableVariables: [
      { name: 'appName', description: 'Application display name', sampleValue: 'TicketSupport' },
      { name: 'fullName', description: 'Recipient user name', sampleValue: 'Morgan Hayes' },
      { name: 'code', description: '6-digit numeric OTP code', sampleValue: '839201' },
      { name: 'expiresInMinutes', description: 'Expiration minutes', sampleValue: '15' },
    ],
  },
  STAFF_INVITE: {
    key: 'STAFF_INVITE',
    name: 'Staff Team Invitation',
    description: 'Sent when an administrator invites a new agent or administrator to the staff console.',
    defaultSubject: "You've been invited to join {{appName}} as {{role}}",
    defaultHeadline: "You're invited to join {{appName}}",
    defaultBody:
      '{{invitedBy}} has invited you to join the team as an {{role}}.\n\nClick the button below to register and claim your staff access credentials:',
    defaultAccentColor: '#0f766e',
    defaultFooterNote:
      'This invitation will expire in 7 days. If you were not expecting this invitation, please contact your IT administrator.',
    availableVariables: [
      { name: 'appName', description: 'Application display name', sampleValue: 'TicketSupport' },
      { name: 'role', description: 'Staff role title', sampleValue: 'IT Support Engineer' },
      { name: 'inviteCode', description: '7-day invitation alphanumeric code', sampleValue: 'INV-8823-HQ' },
      { name: 'inviteUrl', description: 'Direct registration URL with invite token', sampleValue: 'https://support.company.com/?invite=INV-8823-HQ' },
      { name: 'invitedBy', description: 'Full name or email of inviting administrator', sampleValue: 'Admin Lead' },
      { name: 'expiresInDays', description: 'Expiration days count', sampleValue: '7' },
    ],
  },
};

export function validateHandlebarsSyntax(templateStr?: string | null): string | null {
  if (!templateStr || typeof templateStr !== 'string') return null;
  try {
    const fn = Handlebars.compile(templateStr);
    fn({});
    return null;
  } catch (err: any) {
    return err?.message || 'Invalid Handlebars syntax';
  }
}

export const emailTemplateConfigSchema = z
  .object({
    subject: z.string().trim().max(255).optional(),
    headline: z.string().trim().max(255).optional(),
    body: z.string().trim().max(8000).optional(),
    accentColor: z
      .string()
      .trim()
      .regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'Must be a valid hex color code (e.g. #0f766e)')
      .optional(),
    footerNote: z.string().trim().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.subject) {
      const err = validateHandlebarsSyntax(data.subject);
      if (err) {
        ctx.addIssue({
          code: 'custom',
          path: ['subject'],
          message: `Invalid Handlebars syntax in subject: ${err}`,
        });
      }
    }
    if (data.headline) {
      const err = validateHandlebarsSyntax(data.headline);
      if (err) {
        ctx.addIssue({
          code: 'custom',
          path: ['headline'],
          message: `Invalid Handlebars syntax in headline: ${err}`,
        });
      }
    }
    if (data.body) {
      const err = validateHandlebarsSyntax(data.body);
      if (err) {
        ctx.addIssue({
          code: 'custom',
          path: ['body'],
          message: `Invalid Handlebars syntax in body: ${err}`,
        });
      }
    }
    if (data.footerNote) {
      const err = validateHandlebarsSyntax(data.footerNote);
      if (err) {
        ctx.addIssue({
          code: 'custom',
          path: ['footerNote'],
          message: `Invalid Handlebars syntax in footerNote: ${err}`,
        });
      }
    }
  });

export const emailTemplatesDictionarySchema = z
  .object({
    TEST_DELIVERY: emailTemplateConfigSchema.optional(),
    VERIFICATION_CODE: emailTemplateConfigSchema.optional(),
    PASSWORD_RESET: emailTemplateConfigSchema.optional(),
    STAFF_INVITE: emailTemplateConfigSchema.optional(),
  })
  .partial()
  .passthrough()
  .nullable()
  .optional();
