"use client";

import { useState, useEffect, useMemo } from "react";
import dynamic from "next/dynamic";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@ui/card";
import { Button } from "@ui/button";
import { Input } from "@ui/input";
import { Label } from "@ui/label";
import { ContextualLoader } from "@ui/contextual-loader";
import { AnimatePresence, motion } from "framer-motion";
import {
  Sliders,
  Bell,
  Clock,
  ShieldAlert,
  Save,
  CheckCircle,
  AlertCircle,
  ShieldCheck,
  Mail,
  Send,
  Loader2,
  Palette,
  Server,
  RotateCcw,
  Share2,
  Info,
  Lock,
} from "lucide-react";
import { useSandboxMode, recordSandboxChecklistStep } from "@lib/demo-showcase";
import {
  useSettingsControllerGetOperationalSettings,
  useSettingsControllerUpdateOperationalSettings,
  useSettingsControllerSendTestEmail,
  useSettingsControllerSendTestDiscord,
  getSettingsControllerGetOperationalSettingsQueryKey,
} from "@api/endpoints/settings/settings";
import { toast } from "@store/toast.store";
import { formatRelativeTime } from "@lib/helpers";
import type { EmailTemplateKey } from "./email-templates-customizer";

const EmailTemplatesCustomizer = dynamic(
  () =>
    import("./email-templates-customizer").then(
      (m) => m.EmailTemplatesCustomizer,
    ),
  { ssr: false },
);

const EmailPreviewDialog = dynamic(
  () => import("./email-preview-dialog").then((m) => m.EmailPreviewDialog),
  { ssr: false },
);

const WebhookSandboxPanel = dynamic(
  () => import("./webhook-sandbox-panel").then((m) => m.WebhookSandboxPanel),
  { ssr: false },
);

export const operationalSettingsFormSchema = z
  .object({
    maxActiveTicketsPerAgent: z.number().int().min(1).max(50),
    autoAssignEnabled: z.boolean(),
    offHoursSlaDeferralEnabled: z.boolean(),
    autoEscalateOnBreachEnabled: z.boolean(),
    discordEnabled: z.boolean(),
    discordWebhookUrl: z.string().optional(),
    discordChannelId: z
      .string()
      .trim()
      .refine(
        (val) => !val || /^\d{17,20}$/.test(val),
        "Discord Channel ID must be a 17-20 digit snowflake ID",
      )
      .optional(),
    discordRedactPii: z.boolean(),
    turnstileEnabled: z.boolean(),
    turnstileSiteKey: z.string().optional(),
    turnstileSecretKey: z.string().optional(),
    smtpEnabled: z.boolean(),
    emailProvider: z.enum(["smtp", "sendgrid"]),
    smtpHost: z.string().optional(),
    smtpPort: z.number().int().min(1).max(65535),
    smtpUser: z.string().optional(),
    smtpPass: z.string().optional(),
    smtpFrom: z.string().optional(),
    sendgridApiKey: z.string().optional(),
    sendgridVerifyTemplateId: z.string().optional(),
    sendgridResetTemplateId: z.string().optional(),
    sendgridInviteTemplateId: z.string().optional(),
    emailTemplates: z.record(z.string(), z.any()).optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.turnstileEnabled &&
      (!data.turnstileSiteKey || !data.turnstileSiteKey.trim())
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["turnstileSiteKey"],
        message:
          "Turnstile Site Key is required when bot challenge gate is enabled.",
      });
    }
  });

export type OperationalSettingsFormValues = z.infer<
  typeof operationalSettingsFormSchema
>;

const testEmailSchema = z.object({
  toEmail: z.string().trim(),
  templateType: z
    .enum([
      "TEST_DELIVERY",
      "VERIFICATION_CODE",
      "PASSWORD_RESET",
      "STAFF_INVITE",
    ])
    .optional(),
});

type TestEmailFormValues = z.infer<typeof testEmailSchema>;

export function AdminOperationalSettings() {
  const { isSandboxEnabled: isDemoMode } = useSandboxMode();
  const queryClient = useQueryClient();
  const { data: rawSettings, isLoading } =
    useSettingsControllerGetOperationalSettings();
  const updateSettingsMutation =
    useSettingsControllerUpdateOperationalSettings();
  const sendTestEmailMutation = useSettingsControllerSendTestEmail();
  const sendTestDiscordMutation = useSettingsControllerSendTestDiscord();

  const [hasDiscordWebhookUrl, setHasDiscordWebhookUrl] = useState(false);
  const [discordWebhookUrlPreview, setDiscordWebhookUrlPreview] = useState<string | null>(null);
  const [hasTurnstileSecretKey, setHasTurnstileSecretKey] = useState(false);
  const [hasSmtpPass, setHasSmtpPass] = useState(false);
  const [hasSendgridApiKey, setHasSendgridApiKey] = useState(false);
  const [isTestEmailOpen, setIsTestEmailOpen] = useState(false);
  const [previewEmailLogId, setPreviewEmailLogId] = useState<string | null>(null);
  const [showSendgridTemplates, setShowSendgridTemplates] = useState(false);
  const [activeCategoryTab, setActiveCategoryTab] = useState<
    "operational" | "integrations" | "templates"
  >("operational");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const param = new URLSearchParams(window.location.search).get(
      "settingsTab",
    );
    if (
      param === "operational" ||
      param === "integrations" ||
      param === "templates"
    ) {
      setActiveCategoryTab(param);
    }
  }, []);
  const [smtpSubTab, setSmtpSubTab] = useState<"server" | "templates">(
    "server",
  );
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [isSavedRecently, setIsSavedRecently] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors, isDirty, dirtyFields },
  } = useForm<OperationalSettingsFormValues>({
    resolver: zodResolver(operationalSettingsFormSchema),
    defaultValues: {
      maxActiveTicketsPerAgent: 5,
      autoAssignEnabled: true,
      offHoursSlaDeferralEnabled: true,
      autoEscalateOnBreachEnabled: true,
      discordEnabled: false,
      discordWebhookUrl: "",
      discordChannelId: "",
      discordRedactPii: false,
      turnstileEnabled: false,
      turnstileSiteKey: "",
      turnstileSecretKey: "",
      smtpEnabled: true,
      emailProvider: "smtp",
      smtpHost: "",
      smtpPort: 587,
      smtpUser: "",
      smtpPass: "",
      smtpFrom: "",
      sendgridApiKey: "",
      sendgridVerifyTemplateId: "",
      sendgridResetTemplateId: "",
      sendgridInviteTemplateId: "",
      emailTemplates: {},
    },
  });

  const testEmailForm = useForm<TestEmailFormValues>({
    resolver: zodResolver(testEmailSchema),
    defaultValues: { toEmail: "", templateType: "TEST_DELIVERY" },
  });

  useEffect(() => {
    if (rawSettings) {
      const s = rawSettings as any;
      reset({
        maxActiveTicketsPerAgent: s.maxActiveTicketsPerAgent ?? 5,
        autoAssignEnabled: s.autoAssignEnabled ?? true,
        offHoursSlaDeferralEnabled: s.offHoursSlaDeferralEnabled ?? true,
        autoEscalateOnBreachEnabled: s.autoEscalateOnBreachEnabled ?? true,
        discordEnabled: s.discordEnabled ?? false,
        discordWebhookUrl: "",
        discordChannelId: s.discordChannelId ?? "",
        discordRedactPii: s.discordRedactPii ?? false,
        turnstileEnabled: s.turnstileEnabled ?? false,
        turnstileSiteKey: s.turnstileSiteKey ?? "",
        turnstileSecretKey: "",
        smtpEnabled: s.smtpEnabled ?? true,
        emailProvider: s.emailProvider === "sendgrid" ? "sendgrid" : "smtp",
        smtpHost: s.smtpHost ?? "",
        smtpPort: s.smtpPort ?? 587,
        smtpUser: s.smtpUser ?? "",
        smtpPass: "",
        smtpFrom: s.smtpFrom ?? "",
        sendgridApiKey: "",
        sendgridVerifyTemplateId: s.sendgridVerifyTemplateId ?? "",
        sendgridResetTemplateId: s.sendgridResetTemplateId ?? "",
        sendgridInviteTemplateId: s.sendgridInviteTemplateId ?? "",
        emailTemplates: s.emailTemplates ?? {},
      });
      setHasDiscordWebhookUrl(Boolean(s.hasDiscordWebhookUrl));
      setDiscordWebhookUrlPreview(s.discordWebhookUrlPreview ?? null);
      setHasTurnstileSecretKey(Boolean(s.hasTurnstileSecretKey));
      setHasSmtpPass(Boolean(s.hasSmtpPass));
      setHasSendgridApiKey(Boolean(s.hasSendgridApiKey));
      if (s.updatedAt) {
        setLastSavedAt(new Date(s.updatedAt));
      }
    }
  }, [rawSettings, reset]);

  const selectedProvider = watch("emailProvider") || "smtp";
  const isTurnstileEnabled = Boolean(watch("turnstileEnabled"));
  const isSmtpEnabled = Boolean(watch("smtpEnabled"));
  const isDiscordEnabled = Boolean(watch("discordEnabled"));
  const discordWebhookUrlValue = watch("discordWebhookUrl") || "";
  const discordChannelIdValue = watch("discordChannelId") || "";
  const emailTemplatesValue = watch("emailTemplates") || {};

  const handleSendTestDiscord = async () => {
    try {
      const trimmedUrl = discordWebhookUrlValue.trim();
      const trimmedChannelId = discordChannelIdValue.trim();
      const res = (await sendTestDiscordMutation.mutateAsync({
        data: {
          ...(trimmedUrl ? { webhookUrl: trimmedUrl } : {}),
          ...(trimmedChannelId ? { channelId: trimmedChannelId } : {}),
        },
      })) as any;
      if (!res?.success) {
        toast.error(res?.message || "Discord webhook test failed.");
        return;
      }
      if (!trimmedChannelId && res?.channelId && /^\d{17,20}$/.test(res.channelId)) {
        setValue("discordChannelId", res.channelId, { shouldDirty: true });
      }
      toast.success(
        res?.message || "Test message dispatched to Discord webhook.",
      );
    } catch (err: any) {
      const errMsg =
        err?.response?.data?.message ||
        err?.message ||
        "Failed to send test Discord webhook.";
      toast.error(errMsg);
    }
  };
  const dirtyCount = Object.keys(dirtyFields).length;

  // Card-level modified detection
  const isTurnstileDirty = Boolean(
    dirtyFields.turnstileEnabled ||
    dirtyFields.turnstileSiteKey ||
    dirtyFields.turnstileSecretKey,
  );
  const isSmtpDirty = Boolean(
    dirtyFields.smtpEnabled ||
    dirtyFields.smtpHost ||
    dirtyFields.smtpPort ||
    dirtyFields.smtpUser ||
    dirtyFields.smtpPass ||
    dirtyFields.smtpFrom ||
    dirtyFields.emailProvider ||
    dirtyFields.sendgridApiKey ||
    dirtyFields.sendgridVerifyTemplateId ||
    dirtyFields.sendgridResetTemplateId ||
    dirtyFields.sendgridInviteTemplateId ||
    dirtyFields.emailTemplates,
  );
  const isWorkloadDirty = Boolean(
    dirtyFields.maxActiveTicketsPerAgent || dirtyFields.autoAssignEnabled,
  );
  const isSlaDirty = Boolean(
    dirtyFields.offHoursSlaDeferralEnabled ||
    dirtyFields.autoEscalateOnBreachEnabled,
  );
  const isDiscordDirty = Boolean(
    dirtyFields.discordEnabled ||
    dirtyFields.discordWebhookUrl ||
    dirtyFields.discordChannelId ||
    dirtyFields.discordRedactPii,
  );

  const isIntegrationsDirty = Boolean(
    isSmtpDirty || isTurnstileDirty || isDiscordDirty,
  );
  const isOperationalDirty = Boolean(isWorkloadDirty || isSlaDirty);
  const isTemplatesDirty = Boolean(dirtyFields.emailTemplates);

  const handleDiscardChanges = () => {
    if (rawSettings) {
      const s = rawSettings as any;
      reset({
        maxActiveTicketsPerAgent: s.maxActiveTicketsPerAgent ?? 5,
        autoAssignEnabled: s.autoAssignEnabled ?? true,
        offHoursSlaDeferralEnabled: s.offHoursSlaDeferralEnabled ?? true,
        autoEscalateOnBreachEnabled: s.autoEscalateOnBreachEnabled ?? true,
        discordEnabled: s.discordEnabled ?? false,
        discordWebhookUrl: "",
        discordChannelId: s.discordChannelId ?? "",
        discordRedactPii: s.discordRedactPii ?? false,
        turnstileEnabled: s.turnstileEnabled ?? false,
        turnstileSiteKey: s.turnstileSiteKey ?? "",
        turnstileSecretKey: "",
        smtpEnabled: s.smtpEnabled ?? true,
        emailProvider: s.emailProvider === "sendgrid" ? "sendgrid" : "smtp",
        smtpHost: s.smtpHost ?? "",
        smtpPort: s.smtpPort ?? 587,
        smtpUser: s.smtpUser ?? "",
        smtpPass: "",
        smtpFrom: s.smtpFrom ?? "",
        sendgridApiKey: "",
        sendgridVerifyTemplateId: s.sendgridVerifyTemplateId ?? "",
        sendgridResetTemplateId: s.sendgridResetTemplateId ?? "",
        sendgridInviteTemplateId: s.sendgridInviteTemplateId ?? "",
        emailTemplates: s.emailTemplates ?? {},
      });
      setFeedback(null);
      toast.info("Unsaved changes discarded. Restored last saved settings.");
    }
  };

  const onValidSettingsSubmit = async (data: OperationalSettingsFormValues) => {
    setFeedback(null);

    const trimmedWebhook = (data.discordWebhookUrl || "").trim();
    const trimmedSiteKey = (data.turnstileSiteKey || "").trim();
    const trimmedSecretKey = (data.turnstileSecretKey || "").trim();

    if (!isDemoMode) {
      if (data.discordEnabled && !trimmedWebhook && !hasDiscordWebhookUrl) {
        const msg =
          "Discord webhook URL is required before enabling Discord integration.";
        setFeedback({ type: "error", message: msg });
        toast.error(msg);
        return;
      }
      if (
        data.discordEnabled &&
        trimmedWebhook &&
        !trimmedWebhook.startsWith("https://discord.com/api/webhooks/") &&
        !trimmedWebhook.startsWith("https://discordapp.com/api/webhooks/")
      ) {
        const msg =
          "Discord webhook URL must start with https://discord.com/api/webhooks/";
        setFeedback({ type: "error", message: msg });
        toast.error(msg);
        return;
      }

      if (
        data.turnstileEnabled &&
        (!trimmedSiteKey || (!hasTurnstileSecretKey && !trimmedSecretKey))
      ) {
        const msg =
          "Both Turnstile Site Key and Secret Key must be configured before enabling protection.";
        setFeedback({ type: "error", message: msg });
        toast.error(msg);
        return;
      }
    }

    try {
      const payload: Record<string, unknown> = {
        maxActiveTicketsPerAgent: Number(data.maxActiveTicketsPerAgent),
        autoAssignEnabled: data.autoAssignEnabled,
        offHoursSlaDeferralEnabled: data.offHoursSlaDeferralEnabled,
        autoEscalateOnBreachEnabled: data.autoEscalateOnBreachEnabled,
        discordRedactPii: data.discordRedactPii,
        emailTemplates: data.emailTemplates || null,
      };

      if (!isDemoMode) {
        payload.discordEnabled = data.discordEnabled;
        if (trimmedWebhook) {
          payload.discordWebhookUrl = trimmedWebhook;
        }
        payload.discordChannelId = (data.discordChannelId || "").trim() || null;
        payload.turnstileEnabled = data.turnstileEnabled;
        payload.turnstileSiteKey = trimmedSiteKey || null;
        payload.smtpEnabled = data.smtpEnabled;
        payload.emailProvider = data.emailProvider;
        payload.smtpHost = (data.smtpHost || "").trim() || null;
        payload.smtpPort = Number(data.smtpPort) || 587;
        payload.smtpUser = (data.smtpUser || "").trim() || null;
        payload.smtpFrom = (data.smtpFrom || "").trim() || null;
        payload.sendgridVerifyTemplateId =
          (data.sendgridVerifyTemplateId || "").trim() || null;
        payload.sendgridResetTemplateId =
          (data.sendgridResetTemplateId || "").trim() || null;
        payload.sendgridInviteTemplateId =
          (data.sendgridInviteTemplateId || "").trim() || null;

        // Write-only preservation: only send secrets if explicitly modified
        if (trimmedSecretKey) {
          payload.turnstileSecretKey = trimmedSecretKey;
        }
        const trimmedSmtpPass = (data.smtpPass || "").trim();
        if (trimmedSmtpPass) {
          payload.smtpPass = trimmedSmtpPass;
        }
        const trimmedSendgridApiKey = (data.sendgridApiKey || "").trim();
        if (trimmedSendgridApiKey) {
          payload.sendgridApiKey = trimmedSendgridApiKey;
        }
      }

      await updateSettingsMutation.mutateAsync({
        data: payload as any,
      });

      queryClient.invalidateQueries({
        queryKey: getSettingsControllerGetOperationalSettingsQueryKey(),
      });

      const now = new Date();
      setLastSavedAt(now);
      setIsSavedRecently(true);
      setTimeout(() => setIsSavedRecently(false), 3500);

      const successMsg = "Operational settings saved and applied successfully.";
      setFeedback({
        type: "success",
        message: successMsg,
      });
      toast.success(successMsg);
    } catch (err: any) {
      const errData = err?.response?.data;
      const details = Array.isArray(errData?.errors)
        ? errData.errors
            .map((e: any) => `${e.field ? `${e.field}: ` : ""}${e.message}`)
            .join(", ")
        : null;
      const msg =
        details || errData?.message || "Failed to update operational settings.";
      setFeedback({
        type: "error",
        message: msg,
      });
      toast.error(msg);
    }
  };

  const onTestEmailSubmit = async (values: TestEmailFormValues) => {
    try {
      const res = (await sendTestEmailMutation.mutateAsync({
        data: {
          toEmail: values.toEmail.trim() || undefined,
          templateType: values.templateType,
        },
      })) as any;

      const msg = res?.message || "Test email dispatched successfully!";
      toast.success(msg);
      setIsTestEmailOpen(false);
      testEmailForm.reset();
      if (res?.logId) {
        recordSandboxChecklistStep("inspect-sandbox");
        setPreviewEmailLogId(res.logId);
      }
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        "Failed to dispatch test email. Check your SMTP credentials.";
      toast.error(msg);
    }
  };

  const handleSendTestForTemplate = async (templateKey: EmailTemplateKey) => {
    try {
      const res = (await sendTestEmailMutation.mutateAsync({
        data: {
          templateType: templateKey,
        },
      })) as any;
      toast.success(
        res?.message ||
          `Test email for ${templateKey} dispatched successfully!`,
      );
      if (res?.logId) {
        recordSandboxChecklistStep("inspect-sandbox");
        setPreviewEmailLogId(res.logId);
      }
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        "Failed to dispatch test email. Check your SMTP credentials.";
      toast.error(msg);
    }
  };

  const handleToggleDiscordRedactPii = async (nextValue: boolean) => {
    setValue("discordRedactPii", nextValue, { shouldDirty: false });
    try {
      await updateSettingsMutation.mutateAsync({
        data: { discordRedactPii: nextValue } as any,
      });
      await queryClient.invalidateQueries({
        queryKey: getSettingsControllerGetOperationalSettingsQueryKey(),
      });
      toast.success(
        nextValue
          ? "Discord PII redaction enabled."
          : "Discord PII redaction disabled.",
      );
    } catch (err: any) {
      setValue("discordRedactPii", !nextValue, { shouldDirty: false });
      toast.error(
        err?.response?.data?.message || "Unable to update PII redaction toggle.",
      );
    }
  };

  if (isLoading) {
    return (
      <div className="py-8">
        <ContextualLoader
          context="operational-settings"
          label="Loading System Configuration"
          sublabel="Retrieving Turnstile, SMTP, routing parameters, and SLA policies..."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6 w-full pb-24 relative">
      {/* Header Bar with Live Save Status & Quick Save */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-spruce-200 dark:border-spruce-800 pb-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-spruce-950 dark:text-spruce-50 flex items-center gap-2">
            <Sliders className="size-5 text-spruce-600 dark:text-spruce-300" />
            Operational System Settings
          </h2>
          <p className="text-xs text-spruce-600 dark:text-spruce-400 mt-1">
            Configure workload thresholds, Cloudflare Turnstile bot protection,
            SMTP outbound delivery, email templates, and notifications.
          </p>
        </div>

        {/* Live Save Status Badge & Quick Save Button */}
        <div className="flex items-center gap-2.5 shrink-0">
          <AnimatePresence mode="wait">
            {updateSettingsMutation.isPending ? (
              <motion.span
                key="status-saving"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-spruce-100 text-spruce-800 dark:bg-spruce-900/70 dark:text-spruce-200 border border-spruce-300 dark:border-spruce-700"
              >
                <Loader2 className="size-3.5 animate-spin text-spruce-600 dark:text-spruce-300" />
                <span>Saving settings...</span>
              </motion.span>
            ) : isSavedRecently ? (
              <motion.span
                key="status-saved"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 shadow-xs"
              >
                <CheckCircle className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>All changes saved</span>
              </motion.span>
            ) : isDirty ? (
              <motion.span
                key="status-dirty"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-300 dark:border-amber-700"
              >
                <span className="size-2 rounded-full bg-amber-500 animate-pulse" />
                <span>Unsaved changes ({dirtyCount})</span>
              </motion.span>
            ) : (
              <motion.span
                key="status-clean"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-spruce-50 text-spruce-700 dark:bg-spruce-950/60 dark:text-spruce-300 border border-spruce-200 dark:border-spruce-800"
              >
                <CheckCircle className="size-3 text-spruce-500" />
                <span>
                  All changes saved{" "}
                  {lastSavedAt ? `• ${formatRelativeTime(lastSavedAt)}` : ""}
                </span>
              </motion.span>
            )}
          </AnimatePresence>

          {/* Quick Save Header Button */}
          <Button
            type="button"
            size="sm"
            onClick={handleSubmit(onValidSettingsSubmit)}
            disabled={
              updateSettingsMutation.isPending || (!isDirty && !isSavedRecently)
            }
            className={`text-xs h-8 px-3.5 flex items-center gap-1.5 font-semibold transition-all ${
              isSavedRecently
                ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                : isDirty
                  ? "bg-spruce-600 hover:bg-spruce-700 text-white shadow-sm ring-2 ring-spruce-500/20"
                  : "bg-spruce-100 dark:bg-spruce-800 text-spruce-400 dark:text-spruce-500 cursor-not-allowed"
            }`}
          >
            {updateSettingsMutation.isPending ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                <span>Saving...</span>
              </>
            ) : isSavedRecently ? (
              <>
                <CheckCircle className="size-3.5" />
                <span>Saved!</span>
              </>
            ) : (
              <>
                <Save className="size-3.5" />
                <span>Save</span>
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Top Banner Alert Feedback */}
      <AnimatePresence mode="wait">
        {feedback ? (
          <motion.div
            key="settings-feedback"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            role="alert"
            className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-2.5 ${
              feedback.type === "success"
                ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200"
                : "bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-200"
            }`}
          >
            <div className="flex items-center gap-2">
              {feedback.type === "success" ? (
                <CheckCircle className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <AlertCircle className="size-4 shrink-0 text-rose-600 dark:text-rose-400" />
              )}
              <span>{feedback.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-[11px] underline opacity-80 hover:opacity-100 cursor-pointer"
            >
              Dismiss
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* Category Navigation Tabs */}
      <div className="flex items-center gap-1.5 p-1 bg-spruce-100/80 dark:bg-spruce-900/60 rounded-xl border border-spruce-200/80 dark:border-spruce-800 w-full sm:w-fit overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveCategoryTab("operational")}
          className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
            activeCategoryTab === "operational"
              ? "bg-white dark:bg-spruce-800 text-spruce-950 dark:text-spruce-100 shadow-xs"
              : "text-spruce-600 dark:text-spruce-400 hover:text-spruce-900 dark:hover:text-spruce-200"
          }`}
        >
          <Sliders className="size-3.5" />
          <span>Operational Rules</span>
          {isOperationalDirty && (
            <span className="size-1.5 rounded-full bg-amber-500" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveCategoryTab("integrations")}
          className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
            activeCategoryTab === "integrations"
              ? "bg-white dark:bg-spruce-800 text-spruce-950 dark:text-spruce-100 shadow-xs"
              : "text-spruce-600 dark:text-spruce-400 hover:text-spruce-900 dark:hover:text-spruce-200"
          }`}
        >
          <Share2 className="size-3.5" />
          <span>External Integrations</span>
          {isIntegrationsDirty && (
            <span className="size-1.5 rounded-full bg-amber-500" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveCategoryTab("templates")}
          className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
            activeCategoryTab === "templates"
              ? "bg-white dark:bg-spruce-800 text-spruce-950 dark:text-spruce-100 shadow-xs"
              : "text-spruce-600 dark:text-spruce-400 hover:text-spruce-900 dark:hover:text-spruce-200"
          }`}
        >
          <Palette className="size-3.5" />
          <span>Email Templates &amp; Layouts</span>
          {isTemplatesDirty && (
            <span className="size-1.5 rounded-full bg-amber-500" />
          )}
        </button>
      </div>

      <form
        onSubmit={handleSubmit(onValidSettingsSubmit)}
        className="space-y-6"
      >
        {/* ================================================================= */}
        {/* CATEGORY 1: OPERATIONAL RULES & CAPACITY                          */}
        {/* ================================================================= */}
        {activeCategoryTab === "operational" && (
        <div className="space-y-6">
          {/* Section: Workload & Auto-Assignment Routing */}
          <Card
            className={`border-spruce-200 dark:border-spruce-800 transition-colors ${
              isWorkloadDirty
                ? "border-amber-300 dark:border-amber-700/70 shadow-xs"
                : ""
            }`}
          >
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-semibold flex items-center gap-2 text-spruce-900 dark:text-spruce-100">
                  <ShieldAlert className="size-4 text-spruce-600 dark:text-spruce-300" />
                  Workload &amp; Auto-Assignment Routing
                </CardTitle>
                {isWorkloadDirty && (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                    Modified
                  </span>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-5">
              <div>
                <Label
                  htmlFor="maxActiveTickets"
                  className="text-xs font-semibold"
                >
                  Maximum Active Tickets Per Agent
                </Label>
                <div className="mt-1.5 max-w-xs">
                  <Input
                    id="maxActiveTickets"
                    type="number"
                    min={1}
                    max={50}
                    {...register("maxActiveTicketsPerAgent", {
                      valueAsNumber: true,
                    })}
                    className="h-8 text-xs font-mono"
                    required
                  />
                  {errors.maxActiveTicketsPerAgent?.message && (
                    <p className="text-[11px] text-rose-600">
                      {errors.maxActiveTicketsPerAgent.message}
                    </p>
                  )}
                </div>
                <p className="text-[11px] text-spruce-500 dark:text-spruce-400 mt-1">
                  Upper bound for concurrent active tickets (&apos;OPEN&apos;,
                  &apos;IN_PROGRESS&apos;, &apos;WAITING_ON_CUSTOMER&apos;)
                  assigned to a single support engineer. Once reached, excess
                  tickets fall back to the unassigned triage queue.
                </p>
              </div>

              <div className="flex items-start justify-between gap-4 pt-3 border-t border-spruce-100 dark:border-spruce-800">
                <div className="space-y-0.5">
                  <Label
                    htmlFor="autoAssignEnabled"
                    className="text-xs font-semibold cursor-pointer"
                  >
                    Automated Least-Loaded Routing
                  </Label>
                  <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                    Toggles automated least-loaded and skill-based ticket
                    routing. When disabled, newly created tickets remain
                    unassigned in the triage queue for manual claiming.
                  </p>
                </div>
                <input
                  id="autoAssignEnabled"
                  type="checkbox"
                  {...register("autoAssignEnabled")}
                  className="size-4 rounded border-spruce-300 text-spruce-600 focus:ring-spruce-500 mt-0.5 cursor-pointer"
                />
              </div>
            </CardContent>
          </Card>

          {/* Section: SLA & Business Hours Deferral */}
          <Card
            className={`border-spruce-200 dark:border-spruce-800 transition-colors ${
              isSlaDirty
                ? "border-amber-300 dark:border-amber-700/70 shadow-xs"
                : ""
            }`}
          >
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-semibold flex items-center gap-2 text-spruce-900 dark:text-spruce-100">
                  <Clock className="size-4 text-spruce-600 dark:text-spruce-300" />
                  SLA &amp; Business Calendar Rules
                </CardTitle>
                {isSlaDirty && (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                    Modified
                  </span>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-0.5">
                  <Label
                    htmlFor="offHoursSlaDeferralEnabled"
                    className="text-xs font-semibold cursor-pointer"
                  >
                    Off-Hours SLA Clock Deferral
                  </Label>
                  <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                    When enabled, non-urgent tickets submitted outside business
                    hours anchor their SLA calculation to the next calendar
                    opening. Urgent tickets remain 24/7.
                  </p>
                </div>
                <input
                  id="offHoursSlaDeferralEnabled"
                  type="checkbox"
                  {...register("offHoursSlaDeferralEnabled")}
                  className="size-4 rounded border-spruce-300 text-spruce-600 focus:ring-spruce-500 mt-0.5 cursor-pointer"
                />
              </div>

              <div className="flex items-start justify-between gap-4 pt-3 border-t border-spruce-100 dark:border-spruce-800">
                <div className="space-y-0.5">
                  <Label
                    htmlFor="autoEscalateOnBreachEnabled"
                    className="text-xs font-semibold cursor-pointer"
                  >
                    Auto-Escalate on First Response Breach
                  </Label>
                  <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                    Automatically escalates ticket priority (Low &rarr; Medium
                    &rarr; High) upon first response SLA breach to expedite
                    resolution.
                  </p>
                </div>
                <input
                  id="autoEscalateOnBreachEnabled"
                  type="checkbox"
                  {...register("autoEscalateOnBreachEnabled")}
                  className="size-4 rounded border-spruce-300 text-spruce-600 focus:ring-spruce-500 mt-0.5 cursor-pointer"
                />
              </div>
            </CardContent>
          </Card>
        </div>
        )}

        {/* ================================================================= */}
        {/* CATEGORY 2: EXTERNAL INTEGRATIONS                                 */}
        {/* ================================================================= */}
        {activeCategoryTab === "integrations" && (
        <div className="space-y-6">
          {isDemoMode && (
            <div
              role="status"
              className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/40 p-3.5 flex items-start gap-3 text-amber-950 dark:text-amber-200"
            >
              <div className="size-8 rounded-lg bg-amber-100 dark:bg-amber-900/60 flex items-center justify-center shrink-0">
                <Lock className="size-4 text-amber-700 dark:text-amber-300" />
              </div>
              <div className="space-y-0.5">
                <h3 className="text-xs font-bold">
                  Virtual Integration Sandbox Active
                </h3>
                <p className="text-[11px] leading-relaxed text-amber-800 dark:text-amber-300">
                  Real Turnstile, SMTP, and Discord credentials remain locked and masked for visitor safety. You can trigger virtual test emails, preview rendered HTML payloads, toggle PII redaction, and inspect live webhook thread embeds locally.
                </p>
              </div>
            </div>
          )}

          {/* Section 1: Cloudflare Turnstile Bot Protection */}
          <Card
            className={`border-spruce-200 dark:border-spruce-800 transition-colors ${
              isTurnstileDirty
                ? "border-amber-300 dark:border-amber-700/70 shadow-xs"
                : ""
            }`}
          >
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-semibold flex items-center gap-2 text-spruce-900 dark:text-spruce-100">
                  <ShieldCheck className="size-4 text-spruce-600 dark:text-spruce-300" />
                  Cloudflare Turnstile Bot Protection
                </CardTitle>
                <div className="flex items-center gap-2">
                  {isDemoMode && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-spruce-100 dark:bg-spruce-800 text-spruce-700 dark:text-spruce-300 border border-spruce-200 dark:border-spruce-700">
                      <Lock className="size-2.5" />
                      Read-Only
                    </span>
                  )}
                  {isTurnstileDirty && (
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                      Modified
                    </span>
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <fieldset
                disabled={isDemoMode}
                className={`space-y-4 ${isDemoMode ? "opacity-75 [&_input]:cursor-not-allowed [&_label]:cursor-not-allowed" : ""}`}
              >
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-0.5">
                  <Label
                    htmlFor="turnstileEnabled"
                    className="text-xs font-semibold cursor-pointer"
                  >
                    Enable Turnstile Bot Challenge Gate
                  </Label>
                  <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                    Protects customer registration, login, and forgot password
                    routes against automated credential stuffing and bot spam.
                    Demo accounts remain strictly exempt.
                  </p>
                </div>
                <input
                  id="turnstileEnabled"
                  type="checkbox"
                  {...register("turnstileEnabled")}
                  className="size-4 rounded border-spruce-300 text-spruce-600 focus:ring-spruce-500 mt-0.5 cursor-pointer"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-spruce-100 dark:border-spruce-800">
                <div className="space-y-1.5">
                  <Label
                    htmlFor="turnstileSiteKey"
                    className="text-xs font-semibold flex items-center gap-1"
                  >
                    Turnstile Site Key (Public)
                    {isTurnstileEnabled && (
                      <span className="text-red-500 font-bold">*</span>
                    )}
                  </Label>
                  <Input
                    id="turnstileSiteKey"
                    type="text"
                    placeholder="0x4AAAAAA..."
                    {...register("turnstileSiteKey")}
                    className={`h-8 text-xs font-mono ${
                      errors.turnstileSiteKey
                        ? "border-red-500 focus-visible:ring-red-500"
                        : ""
                    }`}
                  />
                  {errors.turnstileSiteKey && (
                    <p className="text-[11px] text-red-600 dark:text-red-400">
                      {errors.turnstileSiteKey.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label
                    htmlFor="turnstileSecretKey"
                    className="text-xs font-semibold flex items-center gap-1"
                  >
                    Turnstile Secret Key (Write-Only)
                    {isTurnstileEnabled && !hasTurnstileSecretKey && (
                      <span className="text-red-500 font-bold">*</span>
                    )}
                  </Label>
                  <Input
                    id="turnstileSecretKey"
                    type="password"
                    placeholder={
                      hasTurnstileSecretKey
                        ? "•••••••••••• (configured - leave empty to keep)"
                        : "0x4AAAAAA..."
                    }
                    {...register("turnstileSecretKey")}
                    className={`h-8 text-xs font-mono ${
                      errors.turnstileSecretKey
                        ? "border-red-500 focus-visible:ring-red-500"
                        : ""
                    }`}
                  />
                  {errors.turnstileSecretKey && (
                    <p className="text-[11px] text-red-600 dark:text-red-400">
                      {errors.turnstileSecretKey.message}
                    </p>
                  )}
                </div>
              </div>
              </fieldset>
            </CardContent>
          </Card>

          {/* Section 2: Outbound SMTP Delivery Settings & Template Customizer */}
          <Card
            className={`border-spruce-200 dark:border-spruce-800 transition-colors ${
              isSmtpDirty
                ? "border-amber-300 dark:border-amber-700/70 shadow-xs"
                : ""
            }`}
          >
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <div className="flex items-center gap-2">
                <CardTitle className="text-sm font-semibold flex items-center gap-2 text-spruce-900 dark:text-spruce-100">
                  <Mail className="size-4 text-spruce-600 dark:text-spruce-300" />
                  Outbound SMTP &amp; Email Delivery
                </CardTitle>
                {isDemoMode && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-spruce-100 dark:bg-spruce-800 text-spruce-700 dark:text-spruce-300 border border-spruce-200 dark:border-spruce-700">
                    <Lock className="size-2.5" />
                    Read-Only
                  </span>
                )}
                {isSmtpDirty && (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                    Modified
                  </span>
                )}
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsTestEmailOpen(!isTestEmailOpen)}
                className="text-xs h-7 px-2.5 flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="size-3 text-spruce-600" />
                <span>{isDemoMode ? "Test / Preview Email" : "Send Test Email"}</span>
              </Button>
            </CardHeader>
            <CardContent className="space-y-4">
              <AnimatePresence mode="wait">
                {isTestEmailOpen ? (
                  <motion.div
                    key="test-email-panel"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    className="p-3.5 rounded-xl bg-spruce-50/70 dark:bg-spruce-950/60 border border-spruce-200 dark:border-spruce-800 space-y-2.5 overflow-hidden"
                  >
                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <div className="flex-1 space-y-1">
                        <Label
                          htmlFor="testEmailRecipient"
                          className="text-xs font-semibold"
                        >
                          {isDemoMode
                            ? "Recipient Label (Captured locally in virtual outbox)"
                            : "Target Recipient Address (Optional, defaults to your admin account)"}
                        </Label>
                        <Input
                          id="testEmailRecipient"
                          type="email"
                          placeholder="admin@company.com"
                          {...testEmailForm.register("toEmail")}
                          className="h-8 text-xs font-mono"
                        />
                      </div>
                      <div className="sm:w-52 space-y-1">
                        <Label
                          htmlFor="testEmailTemplateType"
                          className="text-xs font-semibold"
                        >
                          Template to Dispatch
                        </Label>
                        <select
                          id="testEmailTemplateType"
                          {...testEmailForm.register("templateType")}
                          className="h-8 text-xs w-full rounded-md border border-spruce-300 bg-white dark:bg-spruce-900 px-2 py-1 text-spruce-900 dark:text-spruce-100"
                        >
                          <option value="TEST_DELIVERY">
                            SMTP Diagnostic Test
                          </option>
                          <option value="VERIFICATION_CODE">
                            Customer Verification OTP
                          </option>
                          <option value="PASSWORD_RESET">Password Reset</option>
                          <option value="STAFF_INVITE">Staff Invitation</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex justify-end pt-1">
                      <Button
                        type="button"
                        size="sm"
                        disabled={sendTestEmailMutation.isPending}
                        onClick={testEmailForm.handleSubmit(onTestEmailSubmit)}
                        className="h-8 text-xs font-semibold cursor-pointer"
                      >
                        {sendTestEmailMutation.isPending
                          ? "Rendering..."
                          : isDemoMode
                            ? "Capture & Preview Email"
                            : "Dispatch Test Email"}
                      </Button>
                    </div>
                  </motion.div>
                ) : null}
              </AnimatePresence>

              <fieldset
                disabled={isDemoMode}
                className={`space-y-4 ${isDemoMode ? "opacity-75 [&_input]:cursor-not-allowed [&_button]:cursor-not-allowed [&_select]:cursor-not-allowed [&_label]:cursor-not-allowed" : ""}`}
              >
              {/* Outbound SMTP Master Toggle */}
              <div className="flex items-start justify-between gap-4 p-3 rounded-xl bg-spruce-50/70 dark:bg-spruce-950/40 border border-spruce-200/80 dark:border-spruce-800">
                <div className="space-y-0.5">
                  <Label
                    htmlFor="smtpEnabled"
                    className="text-xs font-semibold cursor-pointer"
                  >
                    Enable Outbound Email Delivery (SMTP / SendGrid)
                  </Label>
                  <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                    When enabled, real transactional emails (verification OTPs,
                    password resets, staff invitations, and ticket alerts) will
                    be dispatched to mail servers. Disable to pause outbound
                    email traffic.
                  </p>
                </div>
                <input
                  id="smtpEnabled"
                  type="checkbox"
                  {...register("smtpEnabled")}
                  className="size-4 rounded border-spruce-300 text-spruce-600 focus:ring-spruce-500 mt-0.5 cursor-pointer"
                />
              </div>

              {!isSmtpEnabled && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-200 flex items-center gap-2">
                  <AlertCircle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>
                    Outbound email delivery is currently paused. System
                    notifications, registration codes, and test emails will not
                    be sent to external mailboxes.
                  </span>
                </div>
              )}

              <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                Configure SMTP credentials for sending 6-digit email
                verification codes, password resets, and staff invitations. You
                can customize the look and feel of all system emails below.
              </p>

              {/* Email Provider Mode Selector */}
              <div className="space-y-1.5 pt-1">
                <Label className="text-xs font-semibold">
                  Delivery Mechanism
                </Label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-1 rounded-xl bg-spruce-100/70 dark:bg-spruce-900/50 border border-spruce-200 dark:border-spruce-800">
                  <button
                    type="button"
                    onClick={() =>
                      setValue("emailProvider", "smtp", { shouldDirty: true })
                    }
                    className={`py-1.5 px-3 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                      selectedProvider === "smtp"
                        ? "bg-white dark:bg-spruce-800 text-spruce-950 dark:text-white shadow-sm"
                        : "text-spruce-600 dark:text-spruce-400 hover:text-spruce-950 dark:hover:text-white"
                    }`}
                  >
                    Standard Outbound SMTP
                  </button>
                  <button
                    type="button"
                    disabled
                    title="SendGrid Web API integration is coming soon"
                    className="py-1.5 px-3 rounded-lg text-xs font-medium transition-all opacity-60 cursor-not-allowed text-spruce-500 dark:text-spruce-400 flex items-center justify-center gap-1.5 border border-dashed border-spruce-300 dark:border-spruce-700"
                  >
                    <span>SendGrid Web API v3</span>
                    <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-spruce-200 dark:bg-spruce-800 text-spruce-700 dark:text-spruce-300">
                      Coming Soon
                    </span>
                  </button>
                </div>
              </div>

              {selectedProvider === "sendgrid" ? (
                <div className="space-y-4 pt-2">
                  <div className="space-y-1.5">
                    <Label
                      htmlFor="sendgridApiKey"
                      className="text-xs font-semibold"
                    >
                      SendGrid API Key (Write-Only)
                    </Label>
                    <Input
                      id="sendgridApiKey"
                      type="password"
                      placeholder={
                        hasSendgridApiKey
                          ? "•••••••••••• (configured - leave empty to keep)"
                          : "SG.xxxxxxxxxxxxxxxxxxxxxxxx..."
                      }
                      {...register("sendgridApiKey")}
                      className="h-8 text-xs font-mono"
                    />
                    <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                      SendGrid requires a Mail Send API Key starting with{" "}
                      <code className="font-mono text-[10px]">SG.</code> from
                      your SendGrid API Keys dashboard.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="smtpFrom" className="text-xs font-semibold">
                      Sender Address (From)
                    </Label>
                    <Input
                      id="smtpFrom"
                      type="text"
                      placeholder="TicketSupport <verified@company.com>"
                      {...register("smtpFrom")}
                      className="h-8 text-xs font-mono"
                    />
                    <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                      Must match a verified Single Sender Identity or
                      Authenticated Domain in SendGrid (e.g.{" "}
                      <code className="font-mono text-[10px]">
                        Support &lt;verified@domain.com&gt;
                      </code>
                      ).
                    </p>
                  </div>

                  {/* Collapsible SendGrid Dynamic Templates */}
                  <div className="pt-3 border-t border-spruce-100 dark:border-spruce-800 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="text-xs font-semibold text-spruce-900 dark:text-spruce-100">
                          SendGrid Dynamic Templates (Optional)
                        </h4>
                        <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                          Leave blank to automatically use TicketSupport&apos;s
                          built-in styled HTML templates.
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setShowSendgridTemplates(!showSendgridTemplates)
                        }
                        className="text-xs h-7 px-2"
                      >
                        {showSendgridTemplates
                          ? "Hide Template IDs"
                          : "Configure Template IDs"}
                      </Button>
                    </div>

                    <AnimatePresence mode="wait">
                      {showSendgridTemplates ? (
                        <motion.div
                          key="sendgrid-template-ids"
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: "auto" }}
                          exit={{ opacity: 0, height: 0 }}
                          className="space-y-3 pt-1 overflow-hidden"
                        >
                          <div className="space-y-1">
                            <Label
                              htmlFor="sendgridVerifyTemplateId"
                              className="text-xs font-medium"
                            >
                              Verification OTP Template ID (
                              <code className="font-mono">d-...</code>)
                            </Label>
                            <Input
                              id="sendgridVerifyTemplateId"
                              type="text"
                              placeholder="d-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                              {...register("sendgridVerifyTemplateId")}
                              className="h-8 text-xs font-mono"
                            />
                            <p className="text-[10px] text-spruce-500">
                              Available Handlebars tags:{" "}
                              <code className="font-mono">
                                {"{{fullName}}"}
                              </code>
                              , <code className="font-mono">{"{{code}}"}</code>,{" "}
                              <code className="font-mono">
                                {"{{expiresInMinutes}}"}
                              </code>
                            </p>
                          </div>

                          <div className="space-y-1">
                            <Label
                              htmlFor="sendgridResetTemplateId"
                              className="text-xs font-medium"
                            >
                              Password Reset Template ID (
                              <code className="font-mono">d-...</code>)
                            </Label>
                            <Input
                              id="sendgridResetTemplateId"
                              type="text"
                              placeholder="d-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                              {...register("sendgridResetTemplateId")}
                              className="h-8 text-xs font-mono"
                            />
                            <p className="text-[10px] text-spruce-500">
                              Available Handlebars tags:{" "}
                              <code className="font-mono">
                                {"{{fullName}}"}
                              </code>
                              , <code className="font-mono">{"{{code}}"}</code>,{" "}
                              <code className="font-mono">
                                {"{{expiresInMinutes}}"}
                              </code>
                            </p>
                          </div>

                          <div className="space-y-1">
                            <Label
                              htmlFor="sendgridInviteTemplateId"
                              className="text-xs font-medium"
                            >
                              Staff Invitation Template ID (
                              <code className="font-mono">d-...</code>)
                            </Label>
                            <Input
                              id="sendgridInviteTemplateId"
                              type="text"
                              placeholder="d-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                              {...register("sendgridInviteTemplateId")}
                              className="h-8 text-xs font-mono"
                            />
                            <p className="text-[10px] text-spruce-500">
                              Available Handlebars tags:{" "}
                              <code className="font-mono">{"{{role}}"}</code>,{" "}
                              <code className="font-mono">
                                {"{{inviteCode}}"}
                              </code>
                              ,{" "}
                              <code className="font-mono">
                                {"{{inviteUrl}}"}
                              </code>
                              ,{" "}
                              <code className="font-mono">
                                {"{{invitedBy}}"}
                              </code>
                            </p>
                          </div>
                        </motion.div>
                      ) : null}
                    </AnimatePresence>
                  </div>
                </div>
              ) : (
                <div className="space-y-4 pt-1">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div className="space-y-1.5 md:col-span-2">
                      <Label
                        htmlFor="smtpHost"
                        className="text-xs font-semibold"
                      >
                        SMTP Host
                      </Label>
                      <Input
                        id="smtpHost"
                        type="text"
                        placeholder="smtp.mailgun.org / smtp.gmail.com"
                        {...register("smtpHost")}
                        className="h-8 text-xs font-mono"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label
                        htmlFor="smtpPort"
                        className="text-xs font-semibold"
                      >
                        SMTP Port
                      </Label>
                      <Input
                        id="smtpPort"
                        type="number"
                        placeholder="587"
                        {...register("smtpPort", { valueAsNumber: true })}
                        className="h-8 text-xs font-mono"
                      />
                      {errors.smtpPort?.message && (
                        <p className="text-[11px] text-rose-600">
                          {errors.smtpPort.message}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label
                        htmlFor="smtpUser"
                        className="text-xs font-semibold"
                      >
                        SMTP Username
                      </Label>
                      <Input
                        id="smtpUser"
                        type="text"
                        placeholder="postmaster@company.com"
                        {...register("smtpUser")}
                        className="h-8 text-xs font-mono"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label
                        htmlFor="smtpPass"
                        className="text-xs font-semibold"
                      >
                        SMTP Password (Write-Only)
                      </Label>
                      <Input
                        id="smtpPass"
                        type="password"
                        placeholder={
                          hasSmtpPass
                            ? "•••••••••••• (configured - leave empty to keep)"
                            : "Enter SMTP password"
                        }
                        {...register("smtpPass")}
                        className="h-8 text-xs font-mono"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label
                      htmlFor="smtpFrom"
                      className="text-xs font-semibold"
                    >
                      Sender Address (From)
                    </Label>
                    <Input
                      id="smtpFrom"
                      type="text"
                      placeholder="TicketSupport <no-reply@company.com>"
                      {...register("smtpFrom")}
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                </div>
              )}
              </fieldset>
            </CardContent>
          </Card>

          {/* Section 5: Outbound Discord Notifications */}
          <Card
            className={`border-spruce-200 dark:border-spruce-800 transition-colors ${
              isDiscordDirty
                ? "border-amber-300 dark:border-amber-700/70 shadow-xs"
                : ""
            }`}
          >
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-semibold flex items-center gap-2 text-spruce-900 dark:text-spruce-100">
                  <Bell className="size-4 text-spruce-600 dark:text-spruce-300" />
                  Discord Webhook Alerts &amp; Dispatch
                </CardTitle>
                <div className="flex items-center gap-2">
                  {isDemoMode && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-spruce-100 dark:bg-spruce-800 text-spruce-700 dark:text-spruce-300 border border-spruce-200 dark:border-spruce-700">
                      <Lock className="size-2.5" />
                      Read-Only
                    </span>
                  )}
                  {isDiscordEnabled && (
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                      Active
                    </span>
                  )}
                  {isDiscordDirty && (
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                      Modified
                    </span>
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-5">
              <fieldset
                disabled={isDemoMode}
                className={`space-y-5 ${isDemoMode ? "opacity-75 [&_input]:cursor-not-allowed [&_button]:cursor-not-allowed [&_label]:cursor-not-allowed" : ""}`}
              >
              <div className="rounded-lg p-3 bg-spruce-50 dark:bg-spruce-900/50 border border-spruce-200 dark:border-spruce-800 text-spruce-700 dark:text-spruce-300 text-xs flex items-start gap-2">
                <Info className="size-4 shrink-0 text-spruce-600 dark:text-spruce-400 mt-0.5" />
                <p className="text-[11px] leading-relaxed">
                  Use a Discord <strong>Forum channel</strong> webhook to create a dedicated thread per ticket (with automatic flat-message fallback for standard text channels). When enabled, admin ticket-creation and SLA email alerts are offloaded to Discord while in-app notifications stay active.
                </p>
              </div>

              <div className="flex items-start justify-between gap-4">
                <div className="space-y-0.5">
                  <Label
                    htmlFor="discordEnabled"
                    className="text-xs font-semibold cursor-pointer"
                  >
                    Enable Outbound Discord Webhook
                  </Label>
                  <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                    Enables outbound webhook notifications to your designated
                    Discord channel for ticket dispatch, SLA alerts, and
                    resolution updates.
                  </p>
                </div>
                <input
                  id="discordEnabled"
                  type="checkbox"
                  {...register("discordEnabled")}
                  className="size-4 rounded border-spruce-300 text-spruce-600 focus:ring-spruce-500 mt-0.5 cursor-pointer"
                />
              </div>

              <div>
                <Label
                  htmlFor="discordWebhookUrl"
                  className="text-xs font-semibold"
                >
                  Discord Webhook Endpoint URL (Write-Only)
                </Label>
                <div className="mt-1.5 flex items-center gap-2">
                  <Input
                    id="discordWebhookUrl"
                    type="password"
                    placeholder={
                      hasDiscordWebhookUrl
                        ? `${discordWebhookUrlPreview || "https://discord.com/api/webhooks/.../••••••••••••"} (leave empty to keep)`
                        : "https://discord.com/api/webhooks/..."
                    }
                    {...register("discordWebhookUrl")}
                    className="h-8 text-xs font-mono flex-1"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleSendTestDiscord}
                    disabled={sendTestDiscordMutation.isPending}
                    className="h-8 text-xs shrink-0 gap-1.5"
                  >
                    {sendTestDiscordMutation.isPending ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Send className="size-3.5" />
                    )}
                    <span>Test Webhook</span>
                  </Button>
                </div>
                {errors.discordWebhookUrl && (
                  <p className="text-[11px] text-red-600 dark:text-red-400 mt-1">
                    {errors.discordWebhookUrl.message}
                  </p>
                )}
                <p className="text-[11px] text-spruce-500 dark:text-spruce-400 mt-1">
                  Target Discord channel webhook endpoint (must start with
                  https://discord.com/api/webhooks/).
                </p>
              </div>

              <div>
                <Label
                  htmlFor="discordChannelId"
                  className="text-xs font-semibold"
                >
                  Target Discord Channel ID (Optional)
                </Label>
                <div className="mt-1.5">
                  <Input
                    id="discordChannelId"
                    type="text"
                    placeholder="e.g. 1234567890123456789 (auto-detected if left blank)"
                    {...register("discordChannelId")}
                    className="h-8 text-xs font-mono"
                  />
                </div>
                {errors.discordChannelId && (
                  <p className="text-[11px] text-red-600 dark:text-red-400 mt-1">
                    {errors.discordChannelId.message}
                  </p>
                )}
                <p className="text-[11px] text-spruce-500 dark:text-spruce-400 mt-1">
                  Enforces that the webhook belongs to this exact Discord channel ID (right-click channel in Discord → Copy Channel ID). Leave blank to auto-detect on save or test.
                </p>
              </div>
              </fieldset>

              <div className="flex items-start justify-between gap-4 pt-3 border-t border-spruce-100 dark:border-spruce-800">
                <div className="space-y-0.5">
                  <Label
                    htmlFor="discordRedactPii"
                    className="text-xs font-semibold cursor-pointer"
                  >
                    Mask Customer PII in Discord Embeds
                  </Label>
                  <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                    Masks customer full names and email addresses in outbound
                    Discord notifications to ensure data privacy.
                  </p>
                </div>
                <input
                  id="discordRedactPii"
                  type="checkbox"
                  {...register("discordRedactPii")}
                  className="size-4 rounded border-spruce-300 text-spruce-600 focus:ring-spruce-500 mt-0.5 cursor-pointer"
                />
              </div>
            </CardContent>
          </Card>

          <WebhookSandboxPanel
            isSandboxEnabled={isDemoMode}
            isDiscordEnabled={isDiscordEnabled}
            redactPii={Boolean(watch("discordRedactPii"))}
            onToggleRedactPii={handleToggleDiscordRedactPii}
            isSavingRedactPii={updateSettingsMutation.isPending}
          />
        </div>
        )}

        {/* ================================================================= */}
        {/* CATEGORY 3: EMAIL TEMPLATES & LAYOUTS                             */}
        {/* ================================================================= */}
        {activeCategoryTab === "templates" && (
        <div className="space-y-6">
          <Card
            className={`border-spruce-200 dark:border-spruce-800 transition-colors ${
              isTemplatesDirty
                ? "border-amber-300 dark:border-amber-700/70 shadow-xs"
                : ""
            }`}
          >
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle className="text-sm font-semibold flex items-center gap-2 text-spruce-900 dark:text-spruce-100">
                  <Palette className="size-4 text-spruce-600 dark:text-spruce-300" />
                  Email Templates &amp; Layout Customizer
                </CardTitle>
                <p className="text-[11px] text-spruce-500 dark:text-spruce-400 mt-1">
                  Customize subject lines, headlines, body messages, theme
                  accent colors, and footer notices with live Desktop and Mobile
                  preview.
                </p>
              </div>
              {isTemplatesDirty && (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                  Modified
                </span>
              )}
            </CardHeader>
            <CardContent className="pt-2">
              <EmailTemplatesCustomizer
                isActive={activeCategoryTab === "templates"}
                value={emailTemplatesValue}
                onChange={(updated) =>
                  setValue("emailTemplates", updated, { shouldDirty: true })
                }
                onSendTestForTemplate={handleSendTestForTemplate}
                isSendingTest={sendTestEmailMutation.isPending}
                senderAddress={watch("smtpFrom")}
              />
            </CardContent>
          </Card>
        </div>
        )}

        {/* Bottom Static Save Bar */}
        <div className="flex items-center justify-between pt-2 border-t border-spruce-100 dark:border-spruce-800">
          <div className="text-xs text-spruce-500">
            {lastSavedAt
              ? `Last saved ${formatRelativeTime(lastSavedAt)}`
              : "No recent updates"}
          </div>

          <div className="flex items-center gap-2">
            {isDirty && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleDiscardChanges}
                disabled={updateSettingsMutation.isPending}
                className="text-xs h-9 px-3 text-spruce-600 dark:text-spruce-400"
              >
                <RotateCcw className="size-3.5 mr-1.5" />
                <span>Discard Changes</span>
              </Button>
            )}

            <Button
              type="submit"
              disabled={
                updateSettingsMutation.isPending ||
                (!isDirty && !isSavedRecently)
              }
              className={`flex items-center gap-2 h-9 px-5 text-xs font-semibold transition-all ${
                isSavedRecently
                  ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                  : "bg-spruce-600 hover:bg-spruce-700 text-white"
              }`}
            >
              {updateSettingsMutation.isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  <span>Saving Settings...</span>
                </>
              ) : isSavedRecently ? (
                <>
                  <CheckCircle className="size-4" />
                  <span>Settings Saved!</span>
                </>
              ) : (
                <>
                  <Save className="size-4" />
                  <span>Save Operational Settings</span>
                </>
              )}
            </Button>
          </div>
        </div>
      </form>

      {/* Floating Sticky Bottom Action Bar when there are unsaved changes */}
      <AnimatePresence>
        {isDirty && (
          <motion.div
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 bg-white/95 dark:bg-spruce-900/95 backdrop-blur-md border border-spruce-300 dark:border-spruce-700 shadow-2xl rounded-2xl px-5 py-3 flex items-center justify-between gap-4 max-w-xl w-[92%]"
          >
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-spruce-950 dark:text-white flex items-center gap-1.5 truncate">
                <span className="size-2 rounded-full bg-amber-500 shrink-0" />
                <span>
                  Unsaved changes pending ({dirtyCount}{" "}
                  {dirtyCount === 1 ? "setting" : "settings"})
                </span>
              </p>
              <p className="text-[11px] text-spruce-500 dark:text-spruce-400 truncate">
                Click save to apply your changes to the operational environment.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleDiscardChanges}
                disabled={updateSettingsMutation.isPending}
                className="text-xs h-8 px-3"
              >
                Discard
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleSubmit(onValidSettingsSubmit)}
                disabled={updateSettingsMutation.isPending}
                className={`text-xs h-8 px-4 flex items-center gap-1.5 font-semibold transition-all ${
                  isSavedRecently
                    ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                    : "bg-spruce-600 hover:bg-spruce-700 text-white"
                }`}
              >
                {updateSettingsMutation.isPending ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : isSavedRecently ? (
                  <>
                    <CheckCircle className="size-3.5" />
                    <span>Saved!</span>
                  </>
                ) : (
                  <>
                    <Save className="size-3.5" />
                    <span>Save Changes</span>
                  </>
                )}
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <EmailPreviewDialog
        logId={previewEmailLogId}
        onClose={() => setPreviewEmailLogId(null)}
      />
    </div>
  );
}
