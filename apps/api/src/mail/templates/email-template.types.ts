import { z } from 'zod';
import Handlebars from 'handlebars';

export const ALL_EMAIL_TEMPLATE_KEYS = [
  'TEST_DELIVERY',
  'VERIFICATION_CODE',
  'PASSWORD_RESET',
  'STAFF_INVITE',
  'TICKET_CREATED',
  'TICKET_ASSIGNED',
  'TICKET_STATUS_CHANGED',
  'TICKET_NOTE_POSTED',
  'TICKET_FOLLOW_UP_REQUESTED',
  'TICKET_CUSTOMER_AMENDED',
  'SLA_WARNING',
  'SLA_BREACHED',
] as const;

export const emailTemplateKeySchema = z.enum(ALL_EMAIL_TEMPLATE_KEYS);

export type EmailTemplateKey = z.infer<typeof emailTemplateKeySchema>;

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

const COMMON_TICKET_VARIABLES = [
  { name: 'appName', description: 'Application display name', sampleValue: 'TicketSupport' },
  { name: 'recipientName', description: 'Recipient user name', sampleValue: 'Alex Rivera' },
  { name: 'ticketId', description: 'Short ticket identifier', sampleValue: 'TCK-1042' },
  { name: 'ticketTitle', description: 'Ticket summary or title', sampleValue: 'VPN connection failure on macOS' },
  { name: 'ticketStatus', description: 'Current ticket status', sampleValue: 'IN_PROGRESS' },
  { name: 'ticketPriority', description: 'Ticket priority level', sampleValue: 'HIGH' },
  { name: 'ticketDepartment', description: 'Assigned department', sampleValue: 'Technical Support' },
  { name: 'actorName', description: 'User or agent who triggered the update', sampleValue: 'Morgan Hayes' },
  { name: 'messageSnippet', description: 'Latest comment or amendment text', sampleValue: 'Please test the new profile.' },
  { name: 'ticketUrl', description: 'Direct URL to the ticket', sampleValue: 'http://localhost:3000/portal?ticket=TCK-1042' },
  { name: 'slaDeadline', description: 'Target SLA deadline date/time', sampleValue: 'In 45 minutes' },
];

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
  TICKET_CREATED: {
    key: 'TICKET_CREATED',
    name: 'Ticket Confirmation & Receipt',
    description: 'Dispatched to customer upon ticket creation with reference tracking details.',
    defaultSubject: '[{{ticketId}}] Ticket Created: {{ticketTitle}}',
    defaultHeadline: 'Ticket #{{ticketId}} Received',
    defaultBody:
      'Hello {{recipientName}},\n\nYour support ticket has been received and logged into our queue. A support engineer will review it shortly.',
    defaultAccentColor: '#0f766e',
    defaultFooterNote: 'You can view live updates or reply to this ticket by accessing your customer portal.',
    availableVariables: COMMON_TICKET_VARIABLES,
  },
  TICKET_ASSIGNED: {
    key: 'TICKET_ASSIGNED',
    name: 'Ticket Assigned Notification',
    description: 'Sent to assigned agent when a ticket is assigned or transferred.',
    defaultSubject: '[{{ticketId}}] Assigned to You: {{ticketTitle}}',
    defaultHeadline: 'Ticket Assigned to You',
    defaultBody:
      'Hello {{recipientName}},\n\nTicket #{{ticketId}} has been assigned to you by {{actorName}}.',
    defaultAccentColor: '#0f766e',
    defaultFooterNote: 'Please review the ticket priority and SLA deadlines in your staff console.',
    availableVariables: COMMON_TICKET_VARIABLES,
  },
  TICKET_STATUS_CHANGED: {
    key: 'TICKET_STATUS_CHANGED',
    name: 'Ticket Status Update',
    description: 'Sent when ticket status changes (e.g. In Progress, Resolved, Closed, Reopened).',
    defaultSubject: '[{{ticketId}}] Status Updated: {{ticketStatus}}',
    defaultHeadline: 'Status Changed to {{ticketStatus}}',
    defaultBody:
      'Hello {{recipientName}},\n\nThe status of ticket #{{ticketId}} has been updated to {{ticketStatus}} by {{actorName}}.',
    defaultAccentColor: '#0284c7',
    defaultFooterNote: 'If you have further questions or need additional assistance, you can reopen or update your ticket.',
    availableVariables: COMMON_TICKET_VARIABLES,
  },
  TICKET_NOTE_POSTED: {
    key: 'TICKET_NOTE_POSTED',
    name: 'New Comment / Staff Reply',
    description: 'Sent when a new reply or customer comment is posted on the ticket.',
    defaultSubject: '[{{ticketId}}] New Reply: {{ticketTitle}}',
    defaultHeadline: 'New Message from {{actorName}}',
    defaultBody:
      'Hello {{recipientName}},\n\nA new message was posted on ticket #{{ticketId}}:\n\n"{{messageSnippet}}"',
    defaultAccentColor: '#0f766e',
    defaultFooterNote: 'Sign in to the support portal to read the full conversation or respond.',
    availableVariables: COMMON_TICKET_VARIABLES,
  },
  TICKET_FOLLOW_UP_REQUESTED: {
    key: 'TICKET_FOLLOW_UP_REQUESTED',
    name: 'Follow-Up Information Requested',
    description: 'Sent when an agent requests more details or action from the customer.',
    defaultSubject: '[{{ticketId}}] Action Required: More Information Needed',
    defaultHeadline: 'Action Required on Ticket #{{ticketId}}',
    defaultBody:
      'Hello {{recipientName}},\n\nOur support team requires additional details to proceed with your ticket:\n\n"{{messageSnippet}}"',
    defaultAccentColor: '#d97706',
    defaultFooterNote: 'Please provide the requested information in the portal so we can resolve your issue promptly.',
    availableVariables: COMMON_TICKET_VARIABLES,
  },
  TICKET_CUSTOMER_AMENDED: {
    key: 'TICKET_CUSTOMER_AMENDED',
    name: 'Customer Follow-Up / Amendment',
    description: 'Sent to assigned agent when customer responds with follow-up details.',
    defaultSubject: '[{{ticketId}}] Customer Follow-Up Received: {{ticketTitle}}',
    defaultHeadline: 'Customer Responded to Ticket #{{ticketId}}',
    defaultBody:
      'Hello {{recipientName}},\n\nThe customer has provided additional details or amended ticket #{{ticketId}}:\n\n"{{messageSnippet}}"',
    defaultAccentColor: '#0f766e',
    defaultFooterNote: 'Review the updated details in your staff console.',
    availableVariables: COMMON_TICKET_VARIABLES,
  },
  SLA_WARNING: {
    key: 'SLA_WARNING',
    name: 'SLA Approaching Breach Warning',
    description: 'Dispatched to assigned agent and admins when an SLA reaches 75% elapsed time.',
    defaultSubject: '[URGENT] [{{ticketId}}] SLA Breach Warning: {{ticketTitle}}',
    defaultHeadline: 'SLA Warning: Breach Approaching',
    defaultBody:
      'Attention {{recipientName}},\n\nTicket #{{ticketId}} is approaching its SLA target deadline ({{slaDeadline}}). Immediate attention is recommended.',
    defaultAccentColor: '#d97706',
    defaultFooterNote: 'Review this ticket immediately to maintain compliance with SLA commitments.',
    availableVariables: COMMON_TICKET_VARIABLES,
  },
  SLA_BREACHED: {
    key: 'SLA_BREACHED',
    name: 'SLA Target Breached Alert',
    description: 'Dispatched when an SLA response or resolution deadline has passed.',
    defaultSubject: '[BREACH] [{{ticketId}}] SLA Target Breached: {{ticketTitle}}',
    defaultHeadline: 'SLA Breached: Ticket #{{ticketId}}',
    defaultBody:
      'Attention {{recipientName}},\n\nThe SLA target for ticket #{{ticketId}} has been breached. Target deadline was {{slaDeadline}}.',
    defaultAccentColor: '#e11d48',
    defaultFooterNote: 'This incident has been logged in operational audit records.',
    availableVariables: COMMON_TICKET_VARIABLES,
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
    body: z.string().trim().max(4000).optional(),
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
  .record(z.string(), emailTemplateConfigSchema)
  .nullable()
  .optional();
