'use client';

import { useState, useMemo, useEffect, useRef } from 'react';
import { Card, CardContent } from '@ui/card';
import { Button } from '@ui/button';
import { Input } from '@ui/input';
import { Label } from '@ui/label';
import { Textarea } from '@ui/textarea';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Mail,
  Send,
  RotateCcw,
  Smartphone,
  Monitor,
  Sparkles,
  Info,
  Check,
  Palette,
} from 'lucide-react';
import { useSettingsControllerPreviewEmail } from '@api/endpoints/settings/settings';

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

interface TemplateMetadata {
  key: EmailTemplateKey;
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
      { name: 'timestamp', description: 'Current UTC timestamp', sample: new Date().toUTCString() },
      { name: 'smtpHost', description: 'Configured SMTP Host', sample: 'smtp.mailgun.org' },
      { name: 'smtpPort', description: 'Configured SMTP Port', sample: '587' },
    ],
  },
  VERIFICATION_CODE: {
    key: 'VERIFICATION_CODE',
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
};

const COLOR_PRESETS = [
  { label: 'Spruce Teal', hex: '#0f766e' },
  { label: 'Indigo Enterprise', hex: '#4f46e5' },
  { label: 'Cobalt Blue', hex: '#1d4ed8' },
  { label: 'Emerald Forest', hex: '#059669' },
  { label: 'Midnight Slate', hex: '#334155' },
];

export interface EmailTemplatesCustomizerProps {
  value?: Record<string, EmailTemplateConfig>;
  onChange: (updated: Record<string, EmailTemplateConfig>) => void;
  onSendTestForTemplate?: (templateKey: EmailTemplateKey) => Promise<void>;
  isSendingTest?: boolean;
}

export function EmailTemplatesCustomizer({
  value = {},
  onChange,
  onSendTestForTemplate,
  isSendingTest = false,
}: EmailTemplatesCustomizerProps) {
  const [selectedKey, setSelectedKey] = useState<EmailTemplateKey>('TEST_DELIVERY');
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [copiedVariable, setCopiedVariable] = useState<string | null>(null);

  // Keep a per-template cache of successfully compiled previews for instant, flicker-free rendering
  const [previewCache, setPreviewCache] = useState<
    Partial<Record<EmailTemplateKey, { subject: string; html: string }>>
  >({});

  // Suppress global mutation error toasts for preview compilation to avoid jarring toasts on keystroke/network interruptions
  const previewMutation = useSettingsControllerPreviewEmail({
    mutation: {
      meta: {
        suppressGlobalToast: true,
      },
      onSuccess: (data, variables) => {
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
  });

  const meta = TEMPLATE_METADATA[selectedKey];
  const currentConfig: EmailTemplateConfig = value[selectedKey] || {};

  const effectiveSubject = currentConfig.subject !== undefined ? currentConfig.subject : meta.defaultSubject;
  const effectiveHeadline = currentConfig.headline !== undefined ? currentConfig.headline : meta.defaultHeadline;
  const effectiveBody = currentConfig.body !== undefined ? currentConfig.body : meta.defaultBody;
  const effectiveAccentColor = currentConfig.accentColor || meta.defaultAccentColor;
  const effectiveFooterNote = currentConfig.footerNote !== undefined ? currentConfig.footerNote : meta.defaultFooterNote;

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
        value[selectedKey]?.footerNote !== undefined)
  );

  // Debounced preview trigger:
  // - Immediate on initial mount and when switching template tabs (0ms)
  // - Debounced by 350ms when editing text or picking colors to prevent server rate-limiting (429)
  const prevSelectedKeyRef = useRef<EmailTemplateKey>(selectedKey);
  const isInitialMountRef = useRef<boolean>(true);

  const currentPayload = useMemo(
    () => ({
      templateType: selectedKey,
      template: {
        subject: effectiveSubject,
        headline: effectiveHeadline,
        body: effectiveBody,
        accentColor: effectiveAccentColor,
        footerNote: effectiveFooterNote,
      },
    }),
    [
      selectedKey,
      effectiveSubject,
      effectiveHeadline,
      effectiveBody,
      effectiveAccentColor,
      effectiveFooterNote,
    ]
  );

  const { mutate } = previewMutation;

  useEffect(() => {
    if (isInitialMountRef.current) {
      isInitialMountRef.current = false;
      mutate({ data: currentPayload });
      return;
    }

    const isTabSwitch = prevSelectedKeyRef.current !== selectedKey;
    prevSelectedKeyRef.current = selectedKey;

    if (isTabSwitch) {
      mutate({ data: currentPayload });
      return;
    }

    const timer = setTimeout(() => {
      mutate({ data: currentPayload });
    }, 350);

    return () => clearTimeout(timer);
  }, [currentPayload, selectedKey, mutate]);

  // Determine active preview content (current mutation or fallback to cached preview)
  const cachedForCurrent = previewCache[selectedKey];
  const activePreviewData =
    previewMutation.data?.html &&
    (previewMutation.variables as { data?: { templateType?: string } } | undefined)?.data?.templateType === selectedKey
      ? previewMutation.data
      : cachedForCurrent;

  const displayHtml = activePreviewData?.html;
  const displaySubject = activePreviewData?.subject || effectiveSubject;

  const handleInsertVariable = (varName: string) => {
    const token = `{{${varName}}}`;
    handleFieldChange('body', (effectiveBody ? `${effectiveBody} ` : '') + token);
    setCopiedVariable(token);
    setTimeout(() => setCopiedVariable(null), 2000);
  };

  return (
    <div className="space-y-4">
      {/* Template Selector Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-spruce-200 dark:border-spruce-800 pb-3">
        <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-spruce-100/70 dark:bg-spruce-900/50 border border-spruce-200 dark:border-spruce-800">
          {(Object.keys(TEMPLATE_METADATA) as EmailTemplateKey[]).map((key) => {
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
                    ? 'bg-white dark:bg-spruce-800 text-spruce-950 dark:text-white shadow-sm'
                    : 'text-spruce-600 dark:text-spruce-400 hover:text-spruce-950 dark:hover:text-white'
                }`}
              >
                <span>{item.shortLabel}</span>
                {hasCustom && (
                  <span className="size-1.5 rounded-full bg-spruce-500 shrink-0" />
                )}
              </button>
            );
          })}
        </div>

        {/* Viewport switcher */}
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
            <Label htmlFor="tpl-subject" className="text-[11px] font-semibold text-spruce-800 dark:text-spruce-200">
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
            <Label htmlFor="tpl-headline" className="text-[11px] font-semibold text-spruce-800 dark:text-spruce-200">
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
              <Label htmlFor="tpl-body" className="text-[11px] font-semibold text-spruce-800 dark:text-spruce-200">
                Email Body Message
              </Label>
              <span className="text-[10px] text-spruce-400">Supports Handlebars &amp; HTML formatting</span>
            </div>
            <Textarea
              id="tpl-body"
              rows={4}
              value={effectiveBody}
              onChange={(e) => handleFieldChange('body', e.target.value)}
              placeholder={meta.defaultBody}
              className="text-xs font-mono leading-relaxed"
            />
          </div>

          {/* Dynamic Variable Chips */}
          <div className="space-y-1">
            <span className="text-[10px] font-medium text-spruce-500 dark:text-spruce-400 block">
              Dynamic Variable Tokens (click to insert):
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
                  const isSelected = effectiveAccentColor.toLowerCase() === p.hex.toLowerCase();
                  return (
                    <button
                      key={p.hex}
                      type="button"
                      title={p.label}
                      onClick={() => handleFieldChange('accentColor', p.hex)}
                      className={`size-6 rounded-full border-2 transition-transform cursor-pointer ${
                        isSelected ? 'scale-115 ring-2 ring-spruce-500 border-white' : 'border-transparent'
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
            <Label htmlFor="tpl-footer" className="text-[11px] font-semibold text-spruce-800 dark:text-spruce-200">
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
                    TicketSupport &lt;no-reply@company.com&gt;
                  </span>
                </div>
              </div>

              {/* Rendered HTML Container in Iframe */}
              <div className="p-2 bg-spruce-100/40 dark:bg-spruce-950 min-h-[460px] flex items-center justify-center relative">
                {displayHtml ? (
                  <iframe
                    srcDoc={displayHtml}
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
