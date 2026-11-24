"use client";

import { motion, AnimatePresence } from "framer-motion";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@ui/button";
import { IconButton } from "@ui/icon-button";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@ui/card";
import { Input } from "@ui/input";
import { Textarea } from "@ui/textarea";
import { Label } from "@ui/label";
import { ContextualLoader } from "@ui/contextual-loader";
import { ticketsControllerCreate } from "../../api/endpoints/tickets/tickets";
import {
  formatShortTicketId,
  extractApiErrorMessage,
  compressAndEncryptImageFile,
  formatByteSize,
  EncryptedAttachmentPayload,
} from "@lib/helpers";
import { useAuthStore } from "@store/auth.store";
import { useUploadsEnabled } from "@hooks/use-uploads-enabled";
import { useClientPlatform } from "@hooks/use-client-platform";
import { formatShortcutCompact } from "@lib/platform";
import { UPLOADS_DISABLED_MESSAGE } from "@lib/constants";
import { TEXT_LIMITS } from "@constants/limits.constants";
import { SAMPLE_TICKET_SCENARIOS } from "@constants/sandbox.constants";
import { useSandboxMode } from "@lib/demo-showcase";
import { useTicketsStore } from "@store/tickets.store";
import { usePortalStore } from "@store/portal.store";
import {
  KNOWLEDGE_BASE_ARTICLES,
  fetchKnowledgeBaseArticles,
  searchKnowledgeBaseArticles,
  recordArticleDeflection,
  KnowledgeArticle,
} from "@lib/knowledge-base";
import { useState, useRef, useEffect, useMemo, ChangeEvent, ClipboardEvent, DragEvent } from "react";
import {
  Wrench,
  Layers,
  ArrowDownCircle,
  SlidersHorizontal,
  AlertTriangle,
  AlertOctagon,
  Paperclip,
  Check,
  X,
  UploadCloud,
} from "lucide-react";

const ticketSchema = z.object({
  title: z
    .string()
    .min(5, { message: "Title must be at least 5 characters long" })
    .max(100, { message: "Title cannot exceed 100 characters" }),
  description: z
    .string()
    .min(TEXT_LIMITS.TICKET_DESCRIPTION_MIN, {
      message: `Please provide a detailed description (at least ${TEXT_LIMITS.TICKET_DESCRIPTION_MIN} characters)`,
    })
    .max(TEXT_LIMITS.TICKET_DESCRIPTION_MAX, {
      message: `Description cannot exceed ${TEXT_LIMITS.TICKET_DESCRIPTION_MAX} characters`,
    }),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]),
  department: z.enum(["TECHNICAL_SUPPORT", "GENERAL"]),
});

type TicketFormValues = z.infer<typeof ticketSchema>;

export interface TicketFormProps {
  creatorId?: string;
  onSuccess?: () => void;
  isDrawer?: boolean;
}

const DEPARTMENTS = [
  { value: "TECHNICAL_SUPPORT", label: "Technical support", icon: Wrench },
  { value: "GENERAL", label: "General", icon: Layers },
] as const;

const PRIORITIES = [
  { value: "LOW", label: "Low", icon: ArrowDownCircle, tagClass: "ts-tag-neutral" },
  { value: "MEDIUM", label: "Medium", icon: SlidersHorizontal, tagClass: "ts-tag-progress" },
  { value: "HIGH", label: "High", icon: AlertTriangle, tagClass: "ts-tag-pending" },
  { value: "URGENT", label: "Urgent", icon: AlertOctagon, tagClass: "ts-tag-failed" },
] as const;

export function TicketForm({ creatorId, onSuccess, isDrawer = false }: TicketFormProps) {
  const { isSandboxEnabled } = useSandboxMode();
  const { uploadsEnabled } = useUploadsEnabled();
  const { effectivePlatform } = useClientPlatform();
  const pasteShortcutLabel = formatShortcutCompact(["Mod", "V"], effectivePlatform);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [encryptedAttachment, setEncryptedAttachment] =
    useState<EncryptedAttachmentPayload | null>(null);
  const [isEncryptingImage, setIsEncryptingImage] = useState(false);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const attachmentSeqRef = useRef<number>(0);
  const deflectionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (deflectionTimerRef.current) clearTimeout(deflectionTimerRef.current);
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
    };
  }, []);

  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const { upsertTicket } = useTicketsStore();
  const { prefillDraft, clearPrefillDraft, recordDeflection } =
    usePortalStore();

  const [dismissedSuggestionId, setDismissedSuggestionId] = useState<
    string | null
  >(null);
  const [showSuggestionSteps, setShowSuggestionSteps] = useState(false);
  const [deflectionNotice, setDeflectionNotice] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<TicketFormValues>({
    resolver: zodResolver(ticketSchema),
    defaultValues: {
      title: "",
      description: "",
      priority: "MEDIUM",
      department: "TECHNICAL_SUPPORT",
    },
  });

  const watchedTitle = watch("title") || "";
  const watchedDepartment = watch("department") || "TECHNICAL_SUPPORT";
  const watchedPriority = watch("priority") || "MEDIUM";

  useEffect(() => {
    if (prefillDraft) {
      setValue("title", prefillDraft.title, { shouldValidate: true });
      setValue("department", prefillDraft.department, { shouldValidate: true });
      clearPrefillDraft();
    }
  }, [prefillDraft, setValue, clearPrefillDraft]);

  const { data: liveKbArticles } = useQuery<KnowledgeArticle[]>({
    queryKey: ["kb-articles", "PUBLISHED"],
    queryFn: ({ signal }) =>
      fetchKnowledgeBaseArticles({ status: "PUBLISHED" }, { signal }),
    staleTime: 5 * 60_000,
    enabled: Boolean(user?.id),
  });

  const kbCorpus =
    liveKbArticles && liveKbArticles.length > 0
      ? liveKbArticles
      : KNOWLEDGE_BASE_ARTICLES;

  const suggestedArticle = useMemo(() => {
    if (watchedTitle.trim().length < 3) return null;
    const matches = searchKnowledgeBaseArticles(
      kbCorpus,
      watchedTitle,
      watchedDepartment,
    );
    if (matches.length > 0 && matches[0].score >= 12) {
      if (matches[0].article.id === dismissedSuggestionId) return null;
      return matches[0].article;
    }
    return null;
  }, [kbCorpus, watchedTitle, watchedDepartment, dismissedSuggestionId]);

  const handleSolveIssue = async (article: KnowledgeArticle) => {
    recordDeflection(article.title);
    try {
      await recordArticleDeflection(article.id);
    } catch {}
    reset();
    clearAttachment();
    setDismissedSuggestionId(null);
    setShowSuggestionSteps(false);
    setDeflectionNotice(
      `Resolved via "${article.title}". Ticket draft safely cleared without waiting in the queue!`,
    );
    if (deflectionTimerRef.current) clearTimeout(deflectionTimerRef.current);
    deflectionTimerRef.current = setTimeout(() => setDeflectionNotice(null), 8000);
  };

  const handleDismissSuggestion = (articleId: string) => {
    setDismissedSuggestionId(articleId);
    setShowSuggestionSteps(false);
  };

  const applySampleScenario = (scenario: (typeof SAMPLE_TICKET_SCENARIOS)[number]) => {
    setValue("department", scenario.department, { shouldValidate: true });
    setValue("priority", scenario.priority, { shouldValidate: true });
    setValue("title", scenario.title, { shouldValidate: true });
    setValue("description", scenario.description, { shouldValidate: true });
    setDismissedSuggestionId(null);
    setShowSuggestionSteps(false);
  };

  const processImageFile = async (file: File) => {
    if (!uploadsEnabled) {
      setAttachmentError(UPLOADS_DISABLED_MESSAGE);
      return;
    }
    const seq = ++attachmentSeqRef.current;
    setAttachmentError(null);
    if (!file.type.startsWith("image/")) {
      setAttachmentError("Please select a valid image file (PNG, JPG, WebP, GIF).");
      return;
    }

    setIsEncryptingImage(true);
    try {
      const payload = await compressAndEncryptImageFile(file);
      if (seq === attachmentSeqRef.current) {
        setEncryptedAttachment(payload);
      }
    } catch (err) {
      if (seq === attachmentSeqRef.current) {
        console.error("Failed to process attachment:", err);
        setAttachmentError(
          err instanceof Error && err.message === UPLOADS_DISABLED_MESSAGE
            ? UPLOADS_DISABLED_MESSAGE
            : "Could not attach the selected image.",
        );
        setEncryptedAttachment(null);
      }
    } finally {
      if (seq === attachmentSeqRef.current) {
        setIsEncryptingImage(false);
      }
    }
  };

  const handleImageChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processImageFile(file);
    } else {
      clearAttachment();
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!uploadsEnabled) return;
    const items = e.clipboardData?.items;
    if (!items) return;

    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith("image/")) {
        const file = items[i].getAsFile();
        if (file) {
          e.preventDefault();
          processImageFile(file);
          break;
        }
      }
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith("image/")) {
      processImageFile(file);
    }
  };

  const clearAttachment = () => {
    attachmentSeqRef.current++;
    setEncryptedAttachment(null);
    setAttachmentError(null);
    setIsEncryptingImage(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const createTicketMutation = useMutation({
    mutationFn: async (values: TicketFormValues) => {
      const activeCreatorId = creatorId || user?.id;
      const response = (await ticketsControllerCreate({
        ...values,
        ...(activeCreatorId ? { creatorId: activeCreatorId } : {}),
        ...(encryptedAttachment
          ? { encryptedAttachment: encryptedAttachment as any }
          : {}),
      } as any)) as any;
      return response;
    },
    onSuccess: (data) => {
      upsertTicket(data);
      setSuccessMessage(
        `Ticket ${formatShortTicketId(data.id)} created successfully!`,
      );
      reset();
      clearAttachment();
      queryClient.invalidateQueries({ queryKey: ["tickets"] });
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
      successTimerRef.current = setTimeout(() => {
        setSuccessMessage(null);
        if (onSuccess) onSuccess();
      }, 1200);
    },
  });

  const onSubmit = (data: TicketFormValues) => {
    if (isEncryptingImage || createTicketMutation.isPending) return;
    createTicketMutation.mutate(data);
  };

  const content = (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      {createTicketMutation.isPending && (
        <ContextualLoader context="ticket-submission" />
      )}

      <AnimatePresence initial={false}>
        {successMessage && (
          <motion.div
            key="form-success"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18 }}
            className="overflow-hidden"
          >
            <div className="p-3 text-sm rounded-lg bg-emerald-50 text-emerald-900 border border-emerald-200 dark:bg-emerald-950/70 dark:text-emerald-200 dark:border-emerald-800">
              {successMessage}
            </div>
          </motion.div>
        )}

        {deflectionNotice && (
          <motion.div
            key="form-deflection"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18 }}
            className="overflow-hidden"
          >
            <div className="p-3 text-xs sm:text-sm rounded-lg bg-emerald-50 text-emerald-900 border border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-100 dark:border-emerald-800 border-l-4 border-l-emerald-600 dark:border-l-emerald-400">
              <div className="flex items-center gap-2">
                <span className="font-bold">Issue resolved:</span>
                <span>{deflectionNotice}</span>
              </div>
            </div>
          </motion.div>
        )}

        {createTicketMutation.isError && (
          <motion.div
            key="form-error"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18 }}
            className="overflow-hidden"
          >
            <div className="p-3 text-sm rounded-lg bg-rose-50 text-rose-800 border border-rose-200 dark:bg-rose-950 dark:text-rose-200 dark:border-rose-800">
              {extractApiErrorMessage(
                createTicketMutation.error,
                "Unable to submit your ticket right now. Please try again shortly.",
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Sample Scenarios (Quick Demo Fill) */}
      {isSandboxEnabled && (
        <div className="rounded-xl border border-spruce-200/80 dark:border-spruce-800/80 bg-spruce-50/60 dark:bg-spruce-900/40 p-2.5 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-spruce-700 dark:text-spruce-300">
              Quick examples
            </span>
            <span className="text-[10px] text-spruce-500 dark:text-spruce-400">
              Try a sample issue or see suggested answers
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SAMPLE_TICKET_SCENARIOS.map((scenario) => (
              <button
                key={scenario.label}
                type="button"
                onClick={() => applySampleScenario(scenario)}
                className="inline-flex items-center rounded-lg border border-spruce-200 dark:border-spruce-700 bg-white dark:bg-spruce-950 px-2.5 py-1 text-[11px] font-medium text-spruce-800 dark:text-spruce-200 hover:border-emerald-400 hover:bg-emerald-50/70 dark:hover:border-emerald-700 dark:hover:bg-emerald-950/50 transition-colors cursor-pointer"
              >
                {scenario.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Title */}
      <div className="space-y-1.5">
        <Label htmlFor="title" className="text-xs font-semibold text-spruce-800 dark:text-spruce-200">
          Ticket title
        </Label>
        <Input
          id="title"
          placeholder={
            watchedDepartment === "GENERAL"
              ? "e.g. Question about my monthly bill or need software access"
              : "e.g. VPN timeout or 401 webhook error after deployment"
          }
          {...register("title")}
          className="ts-input"
        />
        {errors.title && (
          <p className="text-xs text-rose-500 font-medium">
            {errors.title.message}
          </p>
        )}
      </div>

      {/* Deflection Suggestion Banner */}
      <AnimatePresence initial={false}>
        {suggestedArticle && (
          <motion.div
            key="suggested-article-banner"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden"
          >
            <div className="p-3.5 rounded-xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/40 text-amber-950 dark:text-amber-100 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-0.5">
                  <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 uppercase tracking-wider">
                    This might help right away
                  </span>
                  <p className="text-xs font-medium">{suggestedArticle.title}</p>
                </div>
                <IconButton
                  label="Dismiss suggestion"
                  size="xs"
                  onClick={() => handleDismissSuggestion(suggestedArticle.id)}
                  className="text-amber-700 hover:text-amber-950 dark:text-amber-300 dark:hover:text-amber-100"
                >
                  <X className="size-3.5" />
                </IconButton>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => handleSolveIssue(suggestedArticle)}
                  className="h-7 text-xs bg-emerald-700 hover:bg-emerald-800 text-white font-medium"
                >
                  <Check className="size-3 mr-1" /> That fixed it
                </Button>
                <button
                  type="button"
                  onClick={() => setShowSuggestionSteps((prev) => !prev)}
                  className="text-xs text-amber-700 dark:text-amber-300 hover:underline"
                >
                  {showSuggestionSteps ? "Hide steps" : "View steps"}
                </button>
              </div>

              {showSuggestionSteps && (
                <ol className="mt-2 space-y-1.5 text-xs bg-white/80 dark:bg-spruce-900/80 p-2.5 rounded-lg border border-amber-200/80 dark:border-amber-800/60">
                  {suggestedArticle.steps.map((step, idx) => (
                    <li key={idx} className="flex items-start gap-2 text-spruce-800 dark:text-spruce-200">
                      <span className="font-bold text-amber-800 dark:text-amber-300">{idx + 1}.</span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Department Selector Pills */}
      <div className="space-y-1.5">
        <Label className="text-xs font-semibold text-spruce-800 dark:text-spruce-200">
          Department
        </Label>
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
          {DEPARTMENTS.map((dept) => {
            const Icon = dept.icon;
            const isSelected = watchedDepartment === dept.value;
            return (
              <button
                key={dept.value}
                type="button"
                onClick={() => setValue("department", dept.value, { shouldValidate: true })}
                className={`inline-flex items-center justify-center sm:justify-start gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                  isSelected
                    ? "bg-indigo-50 border-indigo-300 text-indigo-700 dark:bg-indigo-950/60 dark:border-indigo-700 dark:text-indigo-200 shadow-xs ring-1 ring-indigo-500/20"
                    : "border-spruce-200 dark:border-spruce-800 text-spruce-700 dark:text-spruce-300 hover:bg-spruce-100 dark:hover:bg-spruce-800/60"
                }`}
              >
                <Icon className="size-3.5 shrink-0" />
                <span className="truncate">{dept.label}</span>
              </button>
            );
          })}
        </div>
        {errors.department && (
          <p className="text-xs text-rose-500 font-medium">
            {errors.department.message}
          </p>
        )}
      </div>

      {/* Priority Selector Pills */}
      <div className="space-y-1.5">
        <Label className="text-xs font-semibold text-spruce-800 dark:text-spruce-200">
          Priority level
        </Label>
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
          {PRIORITIES.map((p) => {
            const Icon = p.icon;
            const isSelected = watchedPriority === p.value;
            return (
              <button
                key={p.value}
                type="button"
                onClick={() => setValue("priority", p.value, { shouldValidate: true })}
                className={`inline-flex items-center justify-center sm:justify-start gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                  isSelected
                    ? `${p.tagClass} ring-1 ring-black/10 dark:ring-white/10 font-semibold shadow-xs`
                    : "border-spruce-200 dark:border-spruce-800 text-spruce-600 dark:text-spruce-400 hover:bg-spruce-100 dark:hover:bg-spruce-800/60"
                }`}
              >
                <Icon className="size-3.5 shrink-0" />
                <span className="truncate">{p.label}</span>
              </button>
            );
          })}
        </div>
        {errors.priority && (
          <p className="text-xs text-rose-500 font-medium">
            {errors.priority.message}
          </p>
        )}
        <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
          {watchedPriority === "URGENT"
            ? "Urgent requests are monitored 24/7 with a 30-minute first reply goal."
            : watchedPriority === "HIGH"
              ? "High-priority requests aim for a 2-hour reply during support hours."
              : watchedDepartment === "GENERAL"
                ? "General and billing questions usually receive a first reply within 4 business hours."
                : "Technical requests are routed to the right specialist automatically."}
        </p>
      </div>

      {/* Description with Clipboard Image Paste Support */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor="description" className="text-xs font-semibold text-spruce-800 dark:text-spruce-200">
            What happened?
          </Label>
          {uploadsEnabled && (
            <span suppressHydrationWarning className="text-[11px] text-spruce-400">
              Paste a screenshot with {pasteShortcutLabel}
            </span>
          )}
        </div>
        <Textarea
          id="description"
          rows={isDrawer ? 4 : 5}
          maxLength={TEXT_LIMITS.TICKET_DESCRIPTION_MAX}
          placeholder={
            watchedDepartment === "GENERAL"
              ? "Tell us what happened in plain words (for example: invoice number, charge date, or tool name)..."
              : "Share what happened, steps to reproduce, error codes, and what you expected..."
          }
          onPaste={handlePaste}
          {...register("description")}
          className="ts-input min-h-[96px] py-2"
        />
        {errors.description && (
          <p className="text-xs text-rose-500 font-medium">
            {errors.description.message}
          </p>
        )}
      </div>

      {/* Drag & Drop Image Attachment Zone */}
      {uploadsEnabled && (
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold text-spruce-800 dark:text-spruce-200">
            Screenshot (optional)
          </Label>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleImageChange}
            className="hidden"
            id="ticket-image-input"
          />

          {encryptedAttachment ? (
            <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-spruce-50 dark:bg-spruce-900 border border-spruce-200 dark:border-spruce-800 text-xs">
              <div className="flex items-center gap-2 truncate">
                <Paperclip className="size-4 text-spruce-600 dark:text-spruce-400 shrink-0" />
                <span className="font-medium truncate text-spruce-950 dark:text-spruce-100">
                  {encryptedAttachment.fileName}
                </span>
                <span className="text-spruce-500 text-[11px] shrink-0">
                  ({formatByteSize(encryptedAttachment.originalSize)})
                </span>
              </div>
              <button
                type="button"
                onClick={clearAttachment}
                className="text-xs text-rose-600 hover:text-rose-700 dark:text-rose-400 font-medium"
              >
                Remove
              </button>
            </div>
          ) : (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`border border-dashed rounded-xl p-3.5 text-center cursor-pointer transition-colors ${
                isDragOver
                  ? "border-spruce-500 bg-spruce-100/60 dark:bg-spruce-800/60"
                  : "border-spruce-200 dark:border-spruce-800 hover:border-spruce-400 dark:hover:border-spruce-700 bg-spruce-50/30 dark:bg-spruce-950/20"
              }`}
            >
              <div className="flex flex-col items-center gap-1 text-xs text-spruce-600 dark:text-spruce-400">
                <UploadCloud className="size-5 text-spruce-500" />
                <span suppressHydrationWarning className="hidden sm:inline">
                  Click to browse or drop screenshot here (or paste with {pasteShortcutLabel})
                </span>
                <span suppressHydrationWarning className="sm:hidden">
                  Tap to attach screenshot (or paste {pasteShortcutLabel})
                </span>
              </div>
            </div>
          )}

          {isEncryptingImage && (
            <p className="text-xs text-spruce-600 dark:text-spruce-300 animate-pulse">
              Compressing and encrypting image...
            </p>
          )}
          {attachmentError && (
            <p className="text-xs text-rose-500 font-medium">
              {attachmentError}
            </p>
          )}
        </div>
      )}

      {/* Submit / Clear Footer */}
      <div className="pt-2 flex items-center justify-between gap-3 border-t border-spruce-200 dark:border-spruce-800">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            reset();
            clearAttachment();
          }}
          disabled={createTicketMutation.isPending || isEncryptingImage}
        >
          Clear
        </Button>
        <Button
          type="submit"
          size="sm"
          disabled={createTicketMutation.isPending || isEncryptingImage}
          className="ts-btn-primary"
        >
          {createTicketMutation.isPending ? "Submitting..." : "Submit ticket"}
        </Button>
      </div>
    </form>
  );

  if (isDrawer) {
    return content;
  }

  return (
    <Card className="w-full shadow-sm border-spruce-200 dark:border-spruce-800">
      <CardHeader>
        <CardTitle className="text-lg">Submit support ticket</CardTitle>
        <CardDescription>
          Fill in details below. Our support engineering team will respond shortly.
        </CardDescription>
      </CardHeader>
      <CardContent>{content}</CardContent>
    </Card>
  );
}
