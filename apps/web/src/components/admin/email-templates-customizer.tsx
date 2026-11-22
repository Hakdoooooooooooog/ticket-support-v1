'use client';

import { useState, useMemo, useEffect, useRef } from 'react';
import { Card, CardContent } from '@ui/card';
import { Button } from '@ui/button';
import { Input } from '@ui/input';
import { Label } from '@ui/label';
import { Textarea } from '@ui/textarea';
import { TEXT_LIMITS } from '@constants/limits.constants';
import {
  Mail,
  Send,
  RotateCcw,
  Smartphone,
  Monitor,
  Sparkles,
  Check,
  Palette,
  Shield,
  LifeBuoy,
} from 'lucide-react';
import { useSettingsControllerPreviewEmail } from '@api/endpoints/settings/settings';

export type EmailTemplateKey =
  | 'TEST_DELIVERY'
  | 'VERIFICATION_CODE'
  | 'PASSWORD_RESET'
  | 'STAFF_INVITE'
  | 'TICKET_CREATED'
  | 'TICKET_ASSIGNED'
  | 'TICKET_STATUS_CHANGED'
  | 'TICKET_NOTE_POSTED'
  | 'TICKET_FOLLOW_UP_REQUESTED'
  | 'TICKET_CUSTOMER_AMENDED'
  | 'SLA_WARNING'
  | 'SLA_BREACHED';

export interface EmailTemplateConfig {
  subject?: string;
  headline?: string;
  body?: string;
  accentColor?: string;
  footerNote?: string;
}

interface TemplateMetadata {
  key: EmailTemplateKey;
  group: 'auth' | 'lifecycle';
  label: string;
  shortLabel: string;
  description: string;
  defaultSubject: string;
  defaultHeadline: string;
  defaultBody: string;
  defaultAccentColor: string;
  defaultFooterNote: string;
  variables: Array<{ name: string; description: string; sample: string }>;
}

export const TEMPLATE_METADATA: Record<EmailTemplateKey, TemplateMetadata> = {
  TEST_DELIVERY: {
    key: 'TEST_DELIVERY',
    group: 'auth',
    label: 'SMTP Diagnostic Test',
    shortLabel: 'Diagnostic Test',
    description: 'Verifies outbound SMTP connection and server credentials.',
    defaultSubject: 'TicketSupport SMTP Test Email',
    defaultHeadline: 'Email Delivery Test Successful',
    defaultBody:
      'This email confirms that TicketSupport outbound email settings are properly configured and operational.',
    defaultAccentColor: '#0f766e',
    defaultFooterNote: 'TicketSupport • Enterprise IT Helpdesk Platform',
    variables: [
      { name: 'appName', description: 'Application display name', sample: 'TicketSupport' },
      { name: 'triggeredBy', description: 'Administrator email who ran the test', sample: 'admin@company.com' },
      { name: 'timestamp', description: 'Current UTC timestamp', sample: 'Thu, 19 Nov 2026 12:00:00 GMT' },
      { name: 'smtpHost', description: 'Configured SMTP Host', sample: 'smtp.mailgun.org' },
      { name: 'smtpPort', description: 'Configured SMTP Port', sample: '587' },
    ],
  },
  VERIFICATION_CODE: {
    key: 'VERIFICATION_CODE',
    group: 'auth',
    label: 'Customer Verification OTP',
    shortLabel: 'Verification OTP',
    description: 'Dispatches 6-digit one-time code during customer registration or email verification.',
    defaultSubject: '{{code}} is your TicketSupport verification code',
    defaultHeadline: 'Verify your email address',
    defaultBody:
      'Hello {{fullName}},\n\nThank you for signing up for {{appName}}. Please enter the following 6-digit verification code to activate your account and access your service portal:',
    defaultAccentColor: '#0f766e',
    defaultFooterNote:
      'This verification code expires in 15 minutes. If you did not create a TicketSupport account, you can safely ignore this email.',
    variables: [
      { name: 'appName', description: 'Application display name', sample: 'TicketSupport' },
      { name: 'fullName', description: 'Recipient customer name', sample: 'Alex Rivera' },
      { name: 'code', description: '6-digit one-time passcode', sample: '482910' },
      { name: 'expiresInMinutes', description: 'Expiration minutes', sample: '15' },
    ],
  },
  PASSWORD_RESET: {
    key: 'PASSWORD_RESET',
    group: 'auth',
    label: 'Password Reset Security Code',
    shortLabel: 'Password Reset',
    description: 'Dispatches 6-digit security code for account password reset.',
    defaultSubject: '{{code}} is your TicketSupport password reset code',
    defaultHeadline: 'Password Reset Request',
    defaultBody:
      'Hello {{fullName}},\n\nWe received a request to reset your {{appName}} account password. Enter the 6-digit code below along with your new password to complete the reset process:',
    defaultAccentColor: '#1d4ed8',
    defaultFooterNote:
      'This reset code expires in 15 minutes. If you did not request this reset, your account is secure and you may discard this email.',
    variables: [
      { name: 'appName', description: 'Application display name', sample: 'TicketSupport' },
      { name: 'fullName', description: 'Recipient user name', sample: 'Morgan Hayes' },
      { name: 'code', description: '6-digit one-time passcode', sample: '839201' },
      { name: 'expiresInMinutes', description: 'Expiration minutes', sample: '15' },
    ],
  },
  STAFF_INVITE: {
    key: 'STAFF_INVITE',
    group: 'auth',
    label: 'Staff Team Invitation',
    shortLabel: 'Staff Invitation',
    description: 'Invites an administrator or support engineer to the team portal.',
    defaultSubject: "You've been invited to join {{appName}} as {{role}}",
    defaultHeadline: "You're invited to join {{appName}}",
    defaultBody:
      '{{invitedBy}} has invited you to join the team as an {{role}}.\n\nClick the button below to register and claim your staff access credentials:',
    defaultAccentColor: '#0f766e',
    defaultFooterNote:
      'This invitation will expire in 7 days. If you were not expecting this invitation, please contact your IT administrator.',
    variables: [
      { name: 'appName', description: 'Application display name', sample: 'TicketSupport' },
      { name: 'role', description: 'Staff role title', sample: 'IT Support Engineer' },
      { name: 'inviteCode', description: 'Invitation token code', sample: 'INV-8823-HQ' },
      { name: 'inviteUrl', description: 'Activation URL', sample: 'https://support.company.com/?invite=INV-8823-HQ' },
      { name: 'invitedBy', description: 'Inviter admin name/email', sample: 'Admin Lead' },
      { name: 'expiresInDays', description: 'Expiration duration (days)', sample: '7' },
    ],
  },
  TICKET_CREATED: {
    key: 'TICKET_CREATED',
    group: 'lifecycle',
    label: 'Ticket Created Confirmation',
    shortLabel: 'Ticket Created',
    description: 'Notifies customers and administrators when a new ticket is opened.',
    defaultSubject: '[#{{ticketId}}] Ticket Created: {{ticketTitle}}',
    defaultHeadline: 'Support Ticket Received',
    defaultBody:
      'Hello {{recipientName}},\n\nYour support request has been logged into our queue. Our engineering team is currently reviewing your issue details.',
    defaultAccentColor: '#0f766e',
    defaultFooterNote:
      'You can reply directly or update this ticket from your customer portal dashboard.',
    variables: [
      { name: 'recipientName', description: 'Recipient user name', sample: 'Alex Rivera' },
      { name: 'ticketId', description: 'Short ticket ID', sample: 'TCK-4819' },
      { name: 'ticketTitle', description: 'Ticket summary title', sample: 'VPN Connection Timeout' },
      { name: 'ticketStatus', description: 'Current status', sample: 'OPEN' },
      { name: 'ticketPriority', description: 'Priority level', sample: 'HIGH' },
      { name: 'ticketDepartment', description: 'Assigned department', sample: 'IT Infrastructure' },
      { name: 'ticketUrl', description: 'Direct ticket URL', sample: 'https://support.company.com/portal' },
      { name: 'messageSnippet', description: 'Initial ticket description', sample: 'Unable to connect to internal VPN cluster.' },
      { name: 'slaDeadline', description: 'SLA target response date', sample: 'Today at 5:00 PM UTC' },
    ],
  },
  TICKET_ASSIGNED: {
    key: 'TICKET_ASSIGNED',
    group: 'lifecycle',
    label: 'Ticket Assignment Notice',
    shortLabel: 'Ticket Assigned',
    description: 'Notifies an IT engineer or customer when a ticket is assigned to a specialist.',
    defaultSubject: '[#{{ticketId}}] Ticket Assigned to {{actorName}}: {{ticketTitle}}',
    defaultHeadline: 'Specialist Assigned to Your Ticket',
    defaultBody:
      'Hello {{recipientName}},\n\n{{actorName}} has been assigned as the primary support engineer on this ticket.',
    defaultAccentColor: '#4f46e5',
    defaultFooterNote:
      'You can monitor progress or communicate with your engineer through the ticket portal.',
    variables: [
      { name: 'recipientName', description: 'Recipient user name', sample: 'Alex Rivera' },
      { name: 'actorName', description: 'Assigned engineer name', sample: 'Sarah Jenkins (Senior Systems)' },
      { name: 'ticketId', description: 'Short ticket ID', sample: 'TCK-4819' },
      { name: 'ticketTitle', description: 'Ticket summary title', sample: 'VPN Connection Timeout' },
      { name: 'ticketStatus', description: 'Current status', sample: 'IN_PROGRESS' },
      { name: 'ticketPriority', description: 'Priority level', sample: 'HIGH' },
      { name: 'ticketDepartment', description: 'Assigned department', sample: 'IT Infrastructure' },
      { name: 'ticketUrl', description: 'Direct ticket URL', sample: 'https://support.company.com/portal' },
    ],
  },
  TICKET_STATUS_CHANGED: {
    key: 'TICKET_STATUS_CHANGED',
    group: 'lifecycle',
    label: 'Status Transition Update',
    shortLabel: 'Status Changed',
    description: 'Alerts customer when a ticket advances, is resolved, or reopened.',
    defaultSubject: '[#{{ticketId}}] Status Updated to {{ticketStatus}}: {{ticketTitle}}',
    defaultHeadline: 'Ticket Status Updated',
    defaultBody:
      'Hello {{recipientName}},\n\nThe status of your support ticket has transitioned to {{ticketStatus}}.',
    defaultAccentColor: '#059669',
    defaultFooterNote:
      'If you believe this ticket was closed in error, you can reopen it directly from your dashboard.',
    variables: [
      { name: 'recipientName', description: 'Recipient user name', sample: 'Alex Rivera' },
      { name: 'ticketId', description: 'Short ticket ID', sample: 'TCK-4819' },
      { name: 'ticketTitle', description: 'Ticket summary title', sample: 'VPN Connection Timeout' },
      { name: 'ticketStatus', description: 'New ticket status', sample: 'RESOLVED' },
      { name: 'ticketPriority', description: 'Priority level', sample: 'HIGH' },
      { name: 'ticketDepartment', description: 'Assigned department', sample: 'IT Infrastructure' },
      { name: 'ticketUrl', description: 'Direct ticket URL', sample: 'https://support.company.com/portal' },
      { name: 'messageSnippet', description: 'Resolution explanation note', sample: 'Firewall policy was refreshed; reconnect now operational.' },
    ],
  },
  TICKET_NOTE_POSTED: {
    key: 'TICKET_NOTE_POSTED',
    group: 'lifecycle',
    label: 'Resolution Note / Comment Posted',
    shortLabel: 'Note Posted',
    description: 'Dispatched when support staff posts a public update or note on the ticket.',
    defaultSubject: '[#{{ticketId}}] New Note from {{actorName}}: {{ticketTitle}}',
    defaultHeadline: 'New Note Posted on Your Ticket',
    defaultBody:
      'Hello {{recipientName}},\n\n{{actorName}} added an update to your ticket:',
    defaultAccentColor: '#0f766e',
    defaultFooterNote:
      'You can reply to this message directly in the support portal.',
    variables: [
      { name: 'recipientName', description: 'Recipient user name', sample: 'Alex Rivera' },
      { name: 'actorName', description: 'Note author name', sample: 'IT Support' },
      { name: 'ticketId', description: 'Short ticket ID', sample: 'TCK-4819' },
      { name: 'ticketTitle', description: 'Ticket summary title', sample: 'VPN Connection Timeout' },
      { name: 'ticketStatus', description: 'Current status', sample: 'IN_PROGRESS' },
      { name: 'ticketPriority', description: 'Priority level', sample: 'HIGH' },
      { name: 'ticketUrl', description: 'Direct ticket URL', sample: 'https://support.company.com/portal' },
      { name: 'messageSnippet', description: 'Comment excerpt', sample: 'We investigated the certificate issue and have pushed an updated tunnel config.' },
    ],
  },
  TICKET_FOLLOW_UP_REQUESTED: {
    key: 'TICKET_FOLLOW_UP_REQUESTED',
    group: 'lifecycle',
    label: 'Follow-Up Info Requested',
    shortLabel: 'Follow-Up Info',
    description: 'Dispatches when support staff needs customer diagnostics or additional context.',
    defaultSubject: '[Action Required] [#{{ticketId}}] Info Needed: {{ticketTitle}}',
    defaultHeadline: 'Additional Details Needed',
    defaultBody:
      'Hello {{recipientName}},\n\nOur team needs additional details from you to continue investigating your support request:',
    defaultAccentColor: '#d97706',
    defaultFooterNote:
      'Please submit your response through your ticket portal so we can proceed with diagnosis.',
    variables: [
      { name: 'recipientName', description: 'Recipient user name', sample: 'Alex Rivera' },
      { name: 'actorName', description: 'Requesting engineer name', sample: 'Support Specialist' },
      { name: 'ticketId', description: 'Short ticket ID', sample: 'TCK-4819' },
      { name: 'ticketTitle', description: 'Ticket summary title', sample: 'VPN Connection Timeout' },
      { name: 'ticketUrl', description: 'Direct ticket URL', sample: 'https://support.company.com/portal' },
      { name: 'messageSnippet', description: 'Follow-up question prompt', sample: 'Could you please confirm if this occurs on wired ethernet as well?' },
    ],
  },
  TICKET_CUSTOMER_AMENDED: {
    key: 'TICKET_CUSTOMER_AMENDED',
    group: 'lifecycle',
    label: 'Customer Amendment / Reply',
    shortLabel: 'Customer Reply',
    description: 'Notifies assigned engineers when the customer uploads amendments or replies.',
    defaultSubject: '[#{{ticketId}}] Customer Replied: {{ticketTitle}}',
    defaultHeadline: 'Customer Response Received',
    defaultBody:
      'Hello {{recipientName}},\n\n{{actorName}} provided follow-up details or attachments for ticket #{{ticketId}}.',
    defaultAccentColor: '#2563eb',
    defaultFooterNote:
      'Review the customer response and update ticket status accordingly.',
    variables: [
      { name: 'recipientName', description: 'Recipient staff name', sample: 'IT Support Team' },
      { name: 'actorName', description: 'Customer full name', sample: 'Jordan Lee' },
      { name: 'ticketId', description: 'Short ticket ID', sample: 'TCK-4819' },
      { name: 'ticketTitle', description: 'Ticket summary title', sample: 'VPN Connection Timeout' },
      { name: 'ticketUrl', description: 'Staff ticket URL', sample: 'https://support.company.com/admin' },
      { name: 'messageSnippet', description: 'Customer amendment message', sample: 'Uploaded requested traceroute log and screenshots.' },
    ],
  },
  SLA_WARNING: {
    key: 'SLA_WARNING',
    group: 'lifecycle',
    label: 'SLA Deadline Warning',
    shortLabel: 'SLA Warning',
    description: 'Proactive warning dispatched when ticket SLA deadline is nearing expiration.',
    defaultSubject: '[SLA WARNING] [#{{ticketId}}] Approaching Deadline: {{ticketTitle}}',
    defaultHeadline: 'SLA Deadline Imminent',
    defaultBody:
      'Attention {{recipientName}},\n\nTicket #{{ticketId}} has consumed over 75% of its allocated SLA time window without resolution.',
    defaultAccentColor: '#d97706',
    defaultFooterNote:
      'Please prioritize this ticket to avoid SLA breach penalties.',
    variables: [
      { name: 'recipientName', description: 'Assigned engineer / admin name', sample: 'Assigned Engineer' },
      { name: 'ticketId', description: 'Short ticket ID', sample: 'TCK-4819' },
      { name: 'ticketTitle', description: 'Ticket summary title', sample: 'VPN Connection Timeout' },
      { name: 'ticketPriority', description: 'Priority level', sample: 'HIGH' },
      { name: 'ticketDepartment', description: 'Department', sample: 'IT Infrastructure' },
      { name: 'ticketUrl', description: 'Staff ticket URL', sample: 'https://support.company.com/admin' },
      { name: 'slaDeadline', description: 'Expected breach timestamp', sample: 'In 32 minutes (11:45 AM UTC)' },
    ],
  },
  SLA_BREACHED: {
    key: 'SLA_BREACHED',
    group: 'lifecycle',
    label: 'SLA Breach Incident Alert',
    shortLabel: 'SLA Breach',
    description: 'High-severity alert dispatched when ticket response or resolution SLA has lapsed.',
    defaultSubject: '[SLA BREACHED] [#{{ticketId}}] Deadline Exceeded: {{ticketTitle}}',
    defaultHeadline: 'SLA Commitment Breached',
    defaultBody:
      'Urgent: Ticket #{{ticketId}} has exceeded its guaranteed response or resolution timeline.',
    defaultAccentColor: '#dc2626',
    defaultFooterNote:
      'An SLA breach incident has been logged in the audit trail.',
    variables: [
      { name: 'recipientName', description: 'Assigned engineer / admin name', sample: 'IT Operations Team' },
      { name: 'ticketId', description: 'Short ticket ID', sample: 'TCK-4819' },
      { name: 'ticketTitle', description: 'Ticket summary title', sample: 'VPN Connection Timeout' },
      { name: 'ticketPriority', description: 'Priority level', sample: 'URGENT' },
      { name: 'ticketDepartment', description: 'Department', sample: 'IT Infrastructure' },
      { name: 'ticketUrl', description: 'Staff ticket URL', sample: 'https://support.company.com/admin' },
      { name: 'slaDeadline', description: 'Breached deadline timestamp', sample: 'Breached at 10:15 AM UTC' },
    ],
  },
};

const COLOR_PRESETS = [
  { label: 'Spruce Teal', hex: '#0f766e' },
  { label: 'Indigo Enterprise', hex: '#4f46e5' },
  { label: 'Cobalt Blue', hex: '#1d4ed8' },
  { label: 'Emerald Forest', hex: '#059669' },
  { label: 'Amber Warning', hex: '#d97706' },
  { label: 'Rose Incident', hex: '#dc2626' },
  { label: 'Midnight Slate', hex: '#334155' },
];

const DIGEST_PREVIEW_SNIPPETS: Partial<Record<EmailTemplateKey, string[]>> = {
  TICKET_NOTE_POSTED: [
    'Morgan Hayes: "Investigating the VPN profile issue now."',
    'Morgan Hayes: "Updated gateway certificate and pushed new config."',
    'Morgan Hayes: "Please reconnect and confirm if resolved."',
  ],
  TICKET_CUSTOMER_AMENDED: [
    'Jane Doe: "Attached the macOS diagnostic logs."',
    'Jane Doe: "Issue happens only on corporate Wi-Fi."',
    'Jane Doe: "Confirmed the new profile connects cleanly now."',
  ],
  TICKET_STATUS_CHANGED: [
    'Status changed from OPEN to IN_PROGRESS by Morgan Hayes.',
    'Priority updated to HIGH by Morgan Hayes.',
    'Status changed from IN_PROGRESS to RESOLVED by Morgan Hayes.',
  ],
  TICKET_ASSIGNED: [
    'Ticket assigned to Sam Chen by Alex Rivera.',
    'Ticket reassigned to Morgan Hayes by Alex Rivera.',
    'Assignment confirmed with HIGH priority SLA.',
  ],
  TICKET_FOLLOW_UP_REQUESTED: [
    'Morgan Hayes: "Please share your macOS version."',
    'Morgan Hayes: "Please attach the VPN client log file."',
    'Morgan Hayes: "Let us know if the issue persists after reboot."',
  ],
};

const DEBOUNCED_DIGEST_TEMPLATES = new Set<EmailTemplateKey>([
  'TICKET_ASSIGNED',
  'TICKET_STATUS_CHANGED',
  'TICKET_NOTE_POSTED',
  'TICKET_FOLLOW_UP_REQUESTED',
  'TICKET_CUSTOMER_AMENDED',
]);

export interface EmailTemplatesCustomizerProps {
  value?: Record<string, EmailTemplateConfig>;
  onChange: (updated: Record<string, EmailTemplateConfig>) => void;
  onSendTestForTemplate?: (templateKey: EmailTemplateKey) => Promise<void>;
  isSendingTest?: boolean;
  senderAddress?: string;
  actorEmail?: string;
  isActive?: boolean;
}

export function EmailTemplatesCustomizer({
  value = {},
  onChange,
  onSendTestForTemplate,
  isSendingTest = false,
  senderAddress,
  actorEmail,
  isActive = true,
}: EmailTemplatesCustomizerProps) {
  const [activeGroup, setActiveGroup] = useState<'auth' | 'lifecycle'>('auth');
  const [selectedKey, setSelectedKey] = useState<EmailTemplateKey>('TEST_DELIVERY');
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [previewMode, setPreviewMode] = useState<'single' | 'digest'>('single');
  const [copiedVariable, setCopiedVariable] = useState<string | null>(null);

  const supportsDigestPreview = DEBOUNCED_DIGEST_TEMPLATES.has(selectedKey);
  const isDigestPreview = supportsDigestPreview && previewMode === 'digest';

  const bodyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const requestSeqRef = useRef<number>(0);

  // Keep a per-template cache of successfully compiled previews for instant, flicker-free rendering
  const [previewCache, setPreviewCache] = useState<
    Partial<Record<EmailTemplateKey, { subject: string; html: string }>>
  >({});

  const meta = TEMPLATE_METADATA[selectedKey];
  const currentConfig: EmailTemplateConfig = value[selectedKey] || {};

  const effectiveSubject =
    currentConfig.subject !== undefined ? currentConfig.subject : meta.defaultSubject;
  const effectiveHeadline =
    currentConfig.headline !== undefined ? currentConfig.headline : meta.defaultHeadline;
  const effectiveBody =
    currentConfig.body !== undefined ? currentConfig.body : meta.defaultBody;
  const effectiveAccentColor = currentConfig.accentColor || meta.defaultAccentColor;
  const effectiveFooterNote =
    currentConfig.footerNote !== undefined ? currentConfig.footerNote : meta.defaultFooterNote;

  const currentPayload = useMemo(
    () => ({
      templateType: selectedKey,
      actorEmail: actorEmail || undefined,
      template: isDigestPreview
        ? {
            ...(currentConfig.subject !== undefined ? { subject: currentConfig.subject } : {}),
            ...(currentConfig.headline !== undefined ? { headline: currentConfig.headline } : {}),
            ...(currentConfig.body !== undefined ? { body: currentConfig.body } : {}),
            accentColor: effectiveAccentColor,
            ...(currentConfig.footerNote !== undefined ? { footerNote: currentConfig.footerNote } : {}),
          }
        : {
            subject: effectiveSubject,
            headline: effectiveHeadline,
            body: effectiveBody,
            accentColor: effectiveAccentColor,
            footerNote: effectiveFooterNote,
          },
      ...(isDigestPreview
        ? {
            variables: {
              bundledCount: 3,
              bundledOmittedCount: 0,
              bundledSnippets:
                DIGEST_PREVIEW_SNIPPETS[selectedKey] ||
                DIGEST_PREVIEW_SNIPPETS.TICKET_NOTE_POSTED,
            },
          }
        : {}),
    }),
    [
      selectedKey,
      actorEmail,
      isDigestPreview,
      currentConfig.subject,
      currentConfig.headline,
      currentConfig.body,
      currentConfig.footerNote,
      effectiveSubject,
      effectiveHeadline,
      effectiveBody,
      effectiveAccentColor,
      effectiveFooterNote,
    ],
  );

  // Suppress global mutation error toasts for preview compilation
  const previewMutation = useSettingsControllerPreviewEmail({
    mutation: {
      meta: {
        suppressGlobalToast: true,
      },
    },
  });

  const { mutate } = previewMutation;

  // Debounced preview compilation with monotonic sequence number to avoid out-of-order race conditions
  const prevSelectedKeyRef = useRef<EmailTemplateKey>(selectedKey);
  const prevPreviewModeRef = useRef<'single' | 'digest'>(previewMode);
  const isInitialMountRef = useRef<boolean>(true);

  useEffect(() => {
    if (!isActive) {
      return;
    }

    const seq = ++requestSeqRef.current;

    const triggerPreview = () => {
      mutate(
        { data: currentPayload },
        {
          onSuccess: (data, variables) => {
            if (seq !== requestSeqRef.current) {
              return; // Discard stale debounced response
            }
            if (data?.html && variables?.data?.templateType) {
              const tKey = variables.data.templateType as EmailTemplateKey;
              setPreviewCache((prev) => ({
                ...prev,
                [tKey]: {
                  subject: data.subject,
                  html: data.html,
                },
              }));
            }
          },
        },
      );
    };

    if (isInitialMountRef.current) {
      isInitialMountRef.current = false;
      triggerPreview();
      return;
    }

    const isTabSwitch = prevSelectedKeyRef.current !== selectedKey;
    const isModeSwitch = prevPreviewModeRef.current !== previewMode;
    prevSelectedKeyRef.current = selectedKey;
    prevPreviewModeRef.current = previewMode;

    if (isTabSwitch || isModeSwitch) {
      triggerPreview();
      return;
    }

    const timer = setTimeout(() => {
      triggerPreview();
    }, 300);

    return () => clearTimeout(timer);
  }, [currentPayload, selectedKey, previewMode, isActive, mutate]);

  const handleFieldChange = (field: keyof EmailTemplateConfig, val: string) => {
    const updatedForSelected: EmailTemplateConfig = {
      ...currentConfig,
      [field]: val,
    };
    onChange({
      ...value,
      [selectedKey]: updatedForSelected,
    });
  };

  const handleResetToDefault = () => {
    const nextMap = { ...value };
    delete nextMap[selectedKey];
    onChange(nextMap);
  };

  const isCustomized = Boolean(
    value[selectedKey] &&
      (value[selectedKey]?.subject !== undefined ||
        value[selectedKey]?.headline !== undefined ||
        value[selectedKey]?.body !== undefined ||
        value[selectedKey]?.accentColor !== undefined ||
        value[selectedKey]?.footerNote !== undefined),
  );

  const cachedForCurrent = previewCache[selectedKey];
  const activePreviewData =
    previewMutation.data?.html &&
    (previewMutation.variables as { data?: { templateType?: string } } | undefined)?.data
      ?.templateType === selectedKey
      ? previewMutation.data
      : cachedForCurrent;

  const displayHtml = activePreviewData?.html;
  const displaySubject = activePreviewData?.subject || effectiveSubject;

  // Insert variable chip at exact cursor position in the body textarea
  const handleInsertVariable = (varName: string) => {
    const token = `{{${varName}}}`;
    const textarea = bodyTextareaRef.current;
    if (textarea) {
      const start = textarea.selectionStart ?? effectiveBody.length;
      const end = textarea.selectionEnd ?? effectiveBody.length;
      const newText =
        effectiveBody.substring(0, start) + token + effectiveBody.substring(end);
      handleFieldChange('body', newText);
      setTimeout(() => {
        textarea.focus();
        textarea.setSelectionRange(start + token.length, start + token.length);
      }, 0);
    } else {
      handleFieldChange('body', (effectiveBody ? `${effectiveBody} ` : '') + token);
    }
    setCopiedVariable(token);
    setTimeout(() => setCopiedVariable(null), 2000);
  };

  const currentGroupKeys = useMemo(
    () =>
      (Object.keys(TEMPLATE_METADATA) as EmailTemplateKey[]).filter(
        (k) => TEMPLATE_METADATA[k].group === activeGroup,
      ),
    [activeGroup],
  );

  return (
    <div className="space-y-4">
      {/* Category Group Switcher (Auth vs Lifecycle) */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-spruce-200 dark:border-spruce-800 pb-3">
        <div className="flex items-center gap-2">
          <div className="flex rounded-xl bg-spruce-100 dark:bg-spruce-900/70 p-1 border border-spruce-200 dark:border-spruce-800">
            <button
              type="button"
              onClick={() => {
                setActiveGroup('auth');
                setSelectedKey('TEST_DELIVERY');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                activeGroup === 'auth'
                  ? 'bg-white dark:bg-spruce-800 text-spruce-950 dark:text-white shadow-xs'
                  : 'text-spruce-600 dark:text-spruce-400 hover:text-spruce-950 dark:hover:text-white'
              }`}
            >
              <Shield className="size-3.5 text-spruce-600" />
              <span>Auth &amp; System (4)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveGroup('lifecycle');
                setSelectedKey('TICKET_CREATED');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
                activeGroup === 'lifecycle'
                  ? 'bg-white dark:bg-spruce-800 text-spruce-950 dark:text-white shadow-xs'
                  : 'text-spruce-600 dark:text-spruce-400 hover:text-spruce-950 dark:hover:text-white'
              }`}
            >
              <LifeBuoy className="size-3.5 text-spruce-600" />
              <span>Ticket Lifecycle (8)</span>
            </button>
          </div>
        </div>

        {/* Preview mode & viewport switchers */}
        <div className="flex items-center gap-2">
          {supportsDigestPreview && (
            <div className="flex items-center gap-1 p-1 rounded-lg bg-spruce-100 dark:bg-spruce-900 border border-spruce-200 dark:border-spruce-800">
              <button
                type="button"
                onClick={() => setPreviewMode('single')}
                className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                  previewMode === 'single'
                    ? 'bg-white dark:bg-spruce-800 text-spruce-950 dark:text-white shadow-xs'
                    : 'text-spruce-500 hover:text-spruce-900 dark:hover:text-white'
                }`}
              >
                Single
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('digest')}
                className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                  previewMode === 'digest'
                    ? 'bg-white dark:bg-spruce-800 text-spruce-950 dark:text-white shadow-xs'
                    : 'text-spruce-500 hover:text-spruce-900 dark:hover:text-white'
                }`}
              >
                Multi-Message Digest
              </button>
            </div>
          )}

          <div className="flex items-center gap-1 p-1 rounded-lg bg-spruce-100 dark:bg-spruce-900 border border-spruce-200 dark:border-spruce-800">
          <button
            type="button"
            title="Desktop View (580px)"
            onClick={() => setPreviewViewport('desktop')}
            className={`p-1 rounded text-xs transition-colors cursor-pointer ${
              previewViewport === 'desktop'
                ? 'bg-white dark:bg-spruce-800 text-spruce-950 dark:text-white shadow-xs'
                : 'text-spruce-500 hover:text-spruce-900 dark:hover:text-white'
            }`}
          >
            <Monitor className="size-3.5" />
          </button>
          <button
            type="button"
            title="Mobile View (360px)"
            onClick={() => setPreviewViewport('mobile')}
            className={`p-1 rounded text-xs transition-colors cursor-pointer ${
              previewViewport === 'mobile'
                ? 'bg-white dark:bg-spruce-800 text-spruce-950 dark:text-white shadow-xs'
                : 'text-spruce-500 hover:text-spruce-900 dark:hover:text-white'
            }`}
          >
            <Smartphone className="size-3.5" />
          </button>
        </div>
        </div>
      </div>

      {/* Template Selector Sub-tabs */}
      <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-spruce-100/70 dark:bg-spruce-900/50 border border-spruce-200 dark:border-spruce-800">
        {currentGroupKeys.map((key) => {
          const item = TEMPLATE_METADATA[key];
          const isActive = selectedKey === key;
          const hasCustom = Boolean(value[key]);
          return (
            <button
              key={key}
              type="button"
              onClick={() => setSelectedKey(key)}
              className={`py-1 px-2.5 rounded-lg text-xs font-medium transition-all cursor-pointer flex items-center gap-1.5 ${
                isActive
                  ? 'bg-white dark:bg-spruce-800 text-spruce-950 dark:text-white shadow-xs'
                  : 'text-spruce-600 dark:text-spruce-400 hover:text-spruce-950 dark:hover:text-white'
              }`}
            >
              <span>{item.shortLabel}</span>
              {hasCustom && <span className="size-1.5 rounded-full bg-spruce-500 shrink-0" />}
            </button>
          );
        })}
      </div>

      {/* Editor & Preview Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: Editor Controls (5 cols) */}
        <div className="lg:col-span-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-xs font-semibold text-spruce-900 dark:text-spruce-100">
                {meta.label}
              </h4>
              <p className="text-[10px] text-spruce-500 dark:text-spruce-400 mt-0.5">
                {meta.description}
              </p>
            </div>

            {isCustomized ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleResetToDefault}
                className="text-[11px] h-6 px-2 text-spruce-600 dark:text-spruce-400 hover:text-rose-600 dark:hover:text-rose-400 flex items-center gap-1"
              >
                <RotateCcw className="size-3" />
                <span>Reset</span>
              </Button>
            ) : null}
          </div>

          {/* Subject Field */}
          <div className="space-y-1">
            <Label
              htmlFor="tpl-subject"
              className="text-[11px] font-semibold text-spruce-800 dark:text-spruce-200"
            >
              Email Subject
            </Label>
            <Input
              id="tpl-subject"
              type="text"
              value={effectiveSubject}
              onChange={(e) => handleFieldChange('subject', e.target.value)}
              placeholder={meta.defaultSubject}
              className="h-8 text-xs font-mono"
            />
          </div>

          {/* Headline Field */}
          <div className="space-y-1">
            <Label
              htmlFor="tpl-headline"
              className="text-[11px] font-semibold text-spruce-800 dark:text-spruce-200"
            >
              Main Heading
            </Label>
            <Input
              id="tpl-headline"
              type="text"
              value={effectiveHeadline}
              onChange={(e) => handleFieldChange('headline', e.target.value)}
              placeholder={meta.defaultHeadline}
              className="h-8 text-xs"
            />
          </div>

          {/* Message Body Field */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <Label
                htmlFor="tpl-body"
                className="text-[11px] font-semibold text-spruce-800 dark:text-spruce-200"
              >
                Email Body Message
              </Label>
              <span className="text-[10px] text-spruce-400">
                Supports Handlebars &amp; HTML formatting
              </span>
            </div>
            <Textarea
              ref={bodyTextareaRef}
              id="tpl-body"
              rows={4}
              maxLength={TEXT_LIMITS.EMAIL_TEMPLATE_BODY_MAX}
              value={effectiveBody}
              onChange={(e) => handleFieldChange('body', e.target.value)}
              placeholder={meta.defaultBody}
              className="text-xs font-mono leading-relaxed"
            />
          </div>

          {/* Dynamic Variable Chips */}
          <div className="space-y-1">
            <span className="text-[10px] font-medium text-spruce-500 dark:text-spruce-400 block">
              Dynamic Variable Tokens (click to insert at cursor):
            </span>
            <div className="flex flex-wrap gap-1">
              {meta.variables.map((v) => (
                <button
                  key={v.name}
                  type="button"
                  onClick={() => handleInsertVariable(v.name)}
                  title={`${v.description} (e.g. ${v.sample})`}
                  className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-spruce-100 hover:bg-spruce-200 dark:bg-spruce-800 dark:hover:bg-spruce-700 text-spruce-800 dark:text-spruce-200 border border-spruce-200 dark:border-spruce-700 transition-colors cursor-pointer"
                >
                  {`{{${v.name}}}`}
                </button>
              ))}
            </div>
            {copiedVariable && (
              <p className="text-[10px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1 mt-0.5">
                <Check className="size-3" /> Inserted {copiedVariable}
              </p>
            )}
          </div>

          {/* Accent Color Preset Selector */}
          <div className="space-y-1 pt-1">
            <Label className="text-[11px] font-semibold text-spruce-800 dark:text-spruce-200 flex items-center gap-1.5">
              <Palette className="size-3 text-spruce-600" />
              <span>Brand Theme Accent Color</span>
            </Label>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5">
                {COLOR_PRESETS.map((p) => {
                  const isSelected =
                    effectiveAccentColor.toLowerCase() === p.hex.toLowerCase();
                  return (
                    <button
                      key={p.hex}
                      type="button"
                      title={p.label}
                      onClick={() => handleFieldChange('accentColor', p.hex)}
                      className={`size-6 rounded-full border-2 transition-transform cursor-pointer ${
                        isSelected
                          ? 'scale-115 ring-2 ring-spruce-500 border-white'
                          : 'border-transparent'
                      }`}
                      style={{ backgroundColor: p.hex }}
                    />
                  );
                })}
              </div>
              <Input
                type="text"
                value={effectiveAccentColor}
                onChange={(e) => handleFieldChange('accentColor', e.target.value)}
                placeholder="#0f766e"
                className="h-7 w-24 text-[11px] font-mono"
              />
            </div>
          </div>

          {/* Footer Note Field */}
          <div className="space-y-1">
            <Label
              htmlFor="tpl-footer"
              className="text-[11px] font-semibold text-spruce-800 dark:text-spruce-200"
            >
              Footer Disclaimer &amp; Notes
            </Label>
            <Input
              id="tpl-footer"
              type="text"
              value={effectiveFooterNote}
              onChange={(e) => handleFieldChange('footerNote', e.target.value)}
              placeholder={meta.defaultFooterNote}
              className="h-7 text-xs"
            />
          </div>

          {/* Action: Send Test for this specific template */}
          {onSendTestForTemplate && (
            <div className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSendingTest}
                onClick={() => onSendTestForTemplate(selectedKey)}
                className="w-full text-xs h-8 flex items-center justify-center gap-1.5 text-spruce-700 dark:text-spruce-300"
              >
                <Send className="size-3.5 text-spruce-600" />
                <span>
                  {isSendingTest
                    ? 'Dispatching Test Email...'
                    : selectedKey === 'TEST_DELIVERY'
                    ? 'Send SMTP Diagnostic Test to My Inbox'
                    : `Send Sample ${meta.shortLabel} to My Inbox`}
                </span>
              </Button>
            </div>
          )}
        </div>

        {/* Right Column: Live In-App Preview (7 cols) */}
        <div className="lg:col-span-7 flex flex-col items-center">
          <div
            className={`w-full transition-all duration-300 ${
              previewViewport === 'mobile' ? 'max-w-[400px]' : 'max-w-full'
            }`}
          >
            {/* Email Client Mockup Window */}
            <div className="rounded-xl border border-spruce-300 dark:border-spruce-700 bg-white dark:bg-spruce-950 shadow-md overflow-hidden">
              {/* Window Title Bar */}
              <div className="px-3.5 py-2 bg-spruce-100/80 dark:bg-spruce-900/80 border-b border-spruce-200 dark:border-spruce-800 flex items-center justify-between text-[11px] text-spruce-600 dark:text-spruce-400 font-mono">
                <div className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-rose-400 inline-block" />
                  <span className="size-2.5 rounded-full bg-amber-400 inline-block" />
                  <span className="size-2.5 rounded-full bg-emerald-400 inline-block" />
                  <span className="ml-2 font-sans font-medium text-spruce-800 dark:text-spruce-200 text-[11px]">
                    Email Inbox Live Preview
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {previewMutation.isPending && (
                    <span className="inline-flex items-center gap-1 text-[10px] text-spruce-600 dark:text-spruce-300 font-sans">
                      <Sparkles className="size-3 animate-pulse text-spruce-500" />
                      <span>Compiling...</span>
                    </span>
                  )}
                  <span className="text-[10px] text-spruce-500 uppercase">
                    {previewViewport} view
                  </span>
                </div>
              </div>

              {/* Email Envelope Header */}
              <div className="px-4 py-2.5 border-b border-spruce-100 dark:border-spruce-800 text-[11px] space-y-1 bg-spruce-50/50 dark:bg-spruce-900/30">
                <div className="flex gap-2">
                  <span className="font-semibold text-spruce-500 w-14 shrink-0">Subject:</span>
                  <span className="font-semibold text-spruce-900 dark:text-spruce-100 truncate">
                    {displaySubject}
                  </span>
                </div>
                <div className="flex gap-2 text-spruce-500 text-[10px]">
                  <span className="w-14 shrink-0">From:</span>
                  <span className="text-spruce-700 dark:text-spruce-300">
                    {senderAddress || 'TicketSupport <no-reply@company.com>'}
                  </span>
                </div>
              </div>

              {/* Rendered HTML Container in Iframe */}
              <div className="p-2 bg-spruce-100/40 dark:bg-spruce-950 min-h-[460px] flex items-center justify-center relative">
                {displayHtml ? (
                  <iframe
                    srcDoc={displayHtml}
                    sandbox=""
                    title="Email Inbox Live Preview"
                    className="w-full h-[620px] border-0 rounded-lg bg-white shadow-xs"
                  />
                ) : previewMutation.isPending ? (
                  <div className="flex flex-col items-center justify-center h-64 text-spruce-500 text-xs gap-2">
                    <Sparkles className="size-5 animate-pulse text-spruce-600" />
                    <span>Compiling email preview...</span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center h-64 text-spruce-500 text-xs gap-2">
                    <Mail className="size-6 text-spruce-400" />
                    <span>Preview will render here automatically.</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
