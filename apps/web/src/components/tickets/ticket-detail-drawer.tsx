"use client";

import { useEffect, useMemo, useRef, useState, type SubmitEvent, ChangeEvent } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  ChevronUp,
  ChevronDown,
  MessageSquare,
  AlertTriangle,
  Paperclip,
  Clock,
  Send,
  Lock,
  Trash2,
  HelpCircle,
  Zap,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
} from "lucide-react";
import { useTicketEmailLogs, useRetryTicketEmail } from "@lib/email-delivery-api";
import { toast } from "@store/toast.store";
import { Button } from "@ui/button";
import { ExpandableText } from "@ui/expandable-text";
import { Textarea } from "@ui/textarea";
import { Input } from "@ui/input";
import { TEXT_LIMITS } from "@constants/limits.constants";
import { StatusTag, PriorityTag, DepartmentTag, SlaTag } from "@ui/badge";
import {
  DISPLAY_TIMEZONE_LABEL,
  formatShortTicketId,
  formatTicketDate,
  formatTicketDateTime,
  formatRelativeTime,
  getUserInitial,
  getUserDisplayName,
  computeTicketSlaStatus,
  DecryptedAttachmentResult,
} from "@lib/helpers";
import { Ticket } from "./ticket-types";
import { TicketCommentThread } from "./ticket-comment-thread";
import { TicketAttachmentPreview } from "./ticket-attachment-preview";
import { TicketAmendmentForm } from "./ticket-amendment-form";
import { CsatRatingWidget } from "@components/csat-rating-widget";
import { CannedResponsesMenu } from "@components/canned-responses-menu";
import { useTicketPresence } from "@hooks/use-ticket-presence";
import { useKeyHoldRateLimit } from "@hooks/use-key-hold-rate-limit";
import { useUploadsEnabled } from "@hooks/use-uploads-enabled";
import { UPLOADS_DISABLED_MESSAGE } from "@lib/constants";
import { useShortcutsStore } from "@store/shortcuts.store";
import { useBodyScrollLock } from "@hooks/use-body-scroll-lock";

export interface TicketDetailDrawerProps {
  ticket: Ticket | null;
  isOpen: boolean;
  onClose: () => void;
  // Sequential navigation
  onPrevTicket?: () => void;
  onNextTicket?: () => void;
  hasPrev?: boolean;
  hasNext?: boolean;
  currentIndex?: number;
  totalTickets?: number;
  // Current user info
  currentUserId?: string;
  currentUserRole?: "ADMIN" | "AGENT" | "CUSTOMER";
  // Attachments & Lightbox
  decryptedAttachments: Record<string, DecryptedAttachmentResult>;
  loadingAttachmentKeys: Record<string, boolean>;
  hiddenAttachmentKeys: Record<string, boolean>;
  onToggleAttachmentVisibility: (key: string) => void;
  onInspectImage: (payload: DecryptedAttachmentResult) => void;
  // Comment threads
  isHistoryExpanded?: boolean;
  onToggleCommentHistory?: (ticketId: string) => void;
  // Amendment / Follow-up state (Customer)
  isAmending?: boolean;
  onOpenAmend?: (ticket: Ticket, showFieldEdit: boolean) => void;
  onCancelAmend?: () => void;
  onConfirmResolution?: (ticketId: string) => void;
  onReopenTicket?: (ticketId: string) => void;
  onCancelTicket?: (ticketId: string) => void;
  isResolvingOrReopening?: boolean;
  showFieldEdit?: boolean;
  setShowFieldEdit?: (val: boolean | ((prev: boolean) => boolean)) => void;
  amendTitle?: string;
  setAmendTitle?: (val: string) => void;
  amendDescription?: string;
  setAmendDescription?: (val: string) => void;
  amendPriority?: Ticket["priority"];
  setAmendPriority?: (val: Ticket["priority"]) => void;
  amendNote?: string;
  setAmendNote?: (val: string) => void;
  amendAttachment?: any;
  setAmendAttachment?: (val: any) => void;
  onAmendFileChange?: (e: any) => void;
  onSubmitAmend?: (e: any) => void;
  isSubmittingAmend?: boolean;
  isPreparingAmendImage?: boolean;
  amendError?: string | null;

  // Staff / Admin triage controls
  onQuickUpdateStatus?: (status: Ticket["status"]) => void;
  onQuickUpdatePriority?: (priority: Ticket["priority"]) => void;
  onQuickAssign?: (userId: string) => void;
  onAssignToMe?: () => void;
  onAutoAssign?: () => void;
  assigneeOptions?: Array<{ id: string; fullName: string; role: string }>;
  onDeleteTicket?: (id: string) => void;
  isDeleting?: boolean;
  onPostStaffNote?: (
    ticketId: string,
    content: string,
    isInternal: boolean,
    file?: File | null,
  ) => Promise<void> | void;
  isPostingStaffNote?: boolean;
  onSendFollowUp?: (
    ticket: Ticket,
    prompt: string,
    file?: File | null,
  ) => Promise<void> | void;
  isSendingFollowUp?: boolean;
}

const STATUS_STEPS: Array<{ key: Ticket["status"]; label: string }> = [
  { key: "OPEN", label: "Open" },
  { key: "IN_PROGRESS", label: "In progress" },
  { key: "RESOLVED", label: "Resolved" },
  { key: "CLOSED", label: "Closed" },
];

export function TicketDetailDrawer({
  ticket: propTicket,
  isOpen,
  onClose,
  onPrevTicket,
  onNextTicket,
  hasPrev = false,
  hasNext = false,
  currentIndex,
  totalTickets,
  currentUserId,
  currentUserRole,
  decryptedAttachments,
  loadingAttachmentKeys,
  hiddenAttachmentKeys,
  onToggleAttachmentVisibility,
  onInspectImage,
  isHistoryExpanded = true,
  onToggleCommentHistory,
  isAmending = false,
  onOpenAmend,
  onCancelAmend,
  onConfirmResolution,
  onReopenTicket,
  onCancelTicket,
  isResolvingOrReopening = false,
  showFieldEdit = false,
  setShowFieldEdit,
  amendTitle = "",
  setAmendTitle,
  amendDescription = "",
  setAmendDescription,
  amendPriority,
  setAmendPriority,
  amendNote = "",
  setAmendNote,
  amendAttachment,
  setAmendAttachment,
  onAmendFileChange,
  onSubmitAmend,
  isSubmittingAmend = false,
  isPreparingAmendImage = false,
  amendError,

  onQuickUpdateStatus,
  onQuickUpdatePriority,
  onQuickAssign,
  onAssignToMe,
  onAutoAssign,
  assigneeOptions = [],
  onDeleteTicket,
  isDeleting = false,
  onPostStaffNote,
  isPostingStaffNote = false,
  onSendFollowUp,
  isSendingFollowUp = false,
}: TicketDetailDrawerProps) {
  const { uploadsEnabled } = useUploadsEnabled();
  const replyInputRef = useRef<HTMLDivElement>(null);

  // Staff composer local state
  const [staffDraft, setStaffDraft] = useState("");
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [staffFile, setStaffFile] = useState<File | null>(null);
  const [isFollowUpComposerOpen, setIsFollowUpComposerOpen] = useState(false);
  const [followUpPromptText, setFollowUpPromptText] = useState("");
  const [internalHistoryExpanded, setInternalHistoryExpanded] = useState(false);
  const [cachedTicket, setCachedTicket] = useState<Ticket | null>(propTicket);

  useEffect(() => {
    if (propTicket) {
      setCachedTicket(propTicket);
    }
  }, [propTicket]);

  const ticket = propTicket || cachedTicket;
  const isVisible = Boolean(isOpen && ticket);

  const [isTypingStaff, setIsTypingStaff] = useState(false);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [isConfirmingCancel, setIsConfirmingCancel] = useState(false);
  const typingTimerRef = useRef<NodeJS.Timeout | null>(null);

  const { otherViewers, typingAgents, hasCollision } = useTicketPresence({
    ticketId: isOpen && ticket ? ticket.id : null,
    isTyping: isTypingStaff,
  });

  const handleStaffDraftChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
    setStaffDraft(e.target.value);
    if (!isTypingStaff) {
      setIsTypingStaff(true);
    }
    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current);
    }
    typingTimerRef.current = setTimeout(() => {
      setIsTypingStaff(false);
    }, 2500);
  };

  const effectiveHistoryExpanded =
    onToggleCommentHistory !== undefined
      ? isHistoryExpanded
      : internalHistoryExpanded;

  const handleToggleCommentHistory = (ticketId: string) => {
    if (onToggleCommentHistory) {
      onToggleCommentHistory(ticketId);
    } else {
      setInternalHistoryExpanded((prev) => !prev);
    }
  };

  const [isEmailLogExpanded, setIsEmailLogExpanded] = useState(false);

  const isStaff = currentUserRole === "ADMIN" || currentUserRole === "AGENT";
  const { data: ticketEmailLogs, isLoading: isEmailLogsLoading } = useTicketEmailLogs(
    isOpen && isStaff ? ticket?.id : undefined,
  );
  const retryTicketEmailMutation = useRetryTicketEmail(ticket?.id || "");

  const latestEmailLog =
    ticketEmailLogs && ticketEmailLogs.length > 0 ? ticketEmailLogs[0] : null;

  const handleRetryTicketEmail = async (logId: string) => {
    try {
      await retryTicketEmailMutation.mutateAsync(logId);
      toast.success("Queued email for immediate re-delivery.");
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message || "Failed to retry email delivery",
      );
    }
  };

  // Lock body scroll with gutter preservation when drawer is open
  useBodyScrollLock(isOpen);

  // Reset staff composer when switching tickets
  useEffect(() => {
    setStaffDraft("");
    setIsInternalNote(false);
    setStaffFile(null);
    setIsFollowUpComposerOpen(false);
    setFollowUpPromptText("");
    setIsTypingStaff(false);
    setIsEmailLogExpanded(false);
  }, [ticket?.id]);

  const ticketNavThrottleMs = useShortcutsStore((state) => state.ticketNavThrottleMs);

  // Rate-limited keyboard navigation: J/K or Up/Down for next/previous ticket, and discrete Esc
  useKeyHoldRateLimit({
    enabled: isOpen,
    priority: "drawer",
    defaultThrottleMs: ticketNavThrottleMs,
    shortcuts: [
      {
        key: "Escape",
        repeatable: false,
        handler: () => onClose(),
      },
      {
        key: ["k", "ArrowUp"],
        repeatable: true,
        throttleMs: ticketNavThrottleMs,
        enabled: Boolean(hasPrev && onPrevTicket),
        handler: () => onPrevTicket?.(),
      },
      {
        key: ["j", "ArrowDown"],
        repeatable: true,
        throttleMs: ticketNavThrottleMs,
        enabled: Boolean(hasNext && onNextTicket),
        handler: () => onNextTicket?.(),
      },
    ],
  });

  // Aggregate all attachments from ticket root + comments
  const allMediaAttachments = useMemo(() => {
    if (!ticket) return [];
    const media: Array<{
      key: string;
      id?: string;
      name: string;
      url?: string;
      source: string;
    }> = [];

    if (ticket.hasAttachment) {
      const key = `${ticket.id}_ticket`;
      media.push({
        key,
        id: ticket.id,
        name: ticket.attachmentName || "Ticket attachment",
        source: "Initial request",
      });
    }

    if (ticket.comments?.length) {
      ticket.comments.forEach((c) => {
        if (c.hasAttachment) {
          const key = `${ticket.id}_comment_${c.id}`;
          media.push({
            key,
            id: c.id,
            name:
              c.attachmentName ||
              `Attachment (${formatTicketDate(c.createdAt)})`,
            source: c.author?.fullName || "Comment",
          });
        }
      });
    }

    return media;
  }, [ticket]);

  const slaStatus = ticket
    ? computeTicketSlaStatus(ticket)
    : {
        label: "",
        hasSla: false,
        isBreached: false,
        isResolved: false,
        isWarning: false,
        isMet: false,
        isPaused: false,
        remainingFormatted: "",
        targetDueAtIso: null,
        firstResponseDueAtIso: null,
        targetResolutionText: "",
        firstResponseText: null,
        healthPercent: 0,
        urgencyScore: 0,
      };
  const isCustomer = currentUserRole === "CUSTOMER";
  const isAgentOrAdmin =
    currentUserRole === "ADMIN" || currentUserRole === "AGENT";
  const isAdmin = currentUserRole === "ADMIN";
  const isCustomerCancelled = Boolean(
    ticket?.comments?.some((c) => c.content?.startsWith("[CUSTOMER CANCELLED]")),
  );
  const hasCsatRating = Boolean(ticket?.csatRating != null);

  // Step tracker active index
  const stepIndex =
    ticket?.status === "CLOSED"
      ? 3
      : ticket?.status === "RESOLVED"
        ? 2
        : ticket?.status === "IN_PROGRESS" || ticket?.status === "NEEDS_INFO"
          ? 1
          : 0;

  const handleSendStaffReply = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!onPostStaffNote || !ticket) return;
    if (!staffDraft.trim() && !staffFile) return;

    setIsTypingStaff(false);
    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current);
    }

    try {
      await onPostStaffNote(
        ticket.id,
        staffDraft.trim(),
        isInternalNote,
        staffFile,
      );
      setStaffDraft("");
      setStaffFile(null);
    } catch {
      // Preserve draft and attachment on error so staff can retry
    }
  };

  const handleSendFollowUp = async () => {
    if (!onSendFollowUp || !ticket) return;
    try {
      await onSendFollowUp(ticket, followUpPromptText, staffFile);
      setIsFollowUpComposerOpen(false);
      setFollowUpPromptText("");
      setStaffFile(null);
    } catch {
      // Preserve follow-up draft and attachment on error
    }
  };

  return (
    <AnimatePresence>
      {isVisible && ticket && (
        <div className="fixed inset-0 z-50 flex justify-end">
          {/* Backdrop (rendered behind panel at z-0) */}
          <motion.div
            key="drawer-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/50 dark:bg-black/75 z-0 cursor-pointer"
          />

          {/* Slide-over panel (rendered above backdrop at z-10) */}
          <motion.div
            key="drawer-panel"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 28, stiffness: 280 }}
            className="relative w-full max-w-2xl h-full bg-white dark:bg-spruce-900 border-l border-spruce-200 dark:border-spruce-800 text-spruce-950 dark:text-spruce-50 ts-drawer-panel flex flex-col z-10 shadow-2xl overflow-hidden"
          >
          {/* Header Bar */}
          <div className="px-5 py-3.5 border-b border-spruce-200 dark:border-spruce-800 flex items-center justify-between gap-3 bg-white dark:bg-spruce-900 shrink-0">
            <div className="flex items-center gap-3">
              <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-md ts-tag-outline">
                {formatShortTicketId(ticket.id)}
              </span>

              {totalTickets && totalTickets > 1 && (
                <div className="flex items-center gap-1 text-xs text-spruce-500 dark:text-spruce-400">
                  <button
                    type="button"
                    onClick={onPrevTicket}
                    disabled={!hasPrev}
                    title="Previous ticket (K or ↑)"
                    className="p-1 rounded hover:bg-spruce-100 dark:hover:bg-spruce-800 disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
                  >
                    <ChevronUp className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={onNextTicket}
                    disabled={!hasNext}
                    title="Next ticket (J or ↓)"
                    className="p-1 rounded hover:bg-spruce-100 dark:hover:bg-spruce-800 disabled:opacity-30 disabled:hover:bg-transparent transition-colors"
                  >
                    <ChevronDown className="size-4" />
                  </button>
                  {typeof currentIndex === "number" && (
                    <span className="ml-1 text-[11px] font-medium">
                      {currentIndex + 1} of {totalTickets}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <span className="hidden sm:inline-flex items-center gap-1 text-[10px] text-spruce-500 dark:text-spruce-400 bg-spruce-100/80 dark:bg-spruce-800/70 px-2 py-0.5 rounded border border-spruce-200 dark:border-spruce-700/80 font-mono">
                <kbd className="px-1 py-0.2 rounded bg-white dark:bg-spruce-900 border border-spruce-300 dark:border-spruce-600">J</kbd>/<kbd className="px-1 py-0.2 rounded bg-white dark:bg-spruce-900 border border-spruce-300 dark:border-spruce-600">K</kbd> nav • <kbd className="px-1 py-0.2 rounded bg-white dark:bg-spruce-900 border border-spruce-300 dark:border-spruce-600">Esc</kbd> close
              </span>
              <button
                type="button"
                onClick={onClose}
                title="Close drawer (Esc)"
                className="p-1.5 rounded-lg text-spruce-500 hover:text-spruce-900 dark:text-spruce-400 dark:hover:text-spruce-100 hover:bg-spruce-100 dark:hover:bg-spruce-800 transition-colors"
              >
                <X className="size-5" />
              </button>
            </div>
          </div>

          {/* Staff Triage Action Bar (Admin / Agent) */}
          {isAgentOrAdmin && (
            <div className="px-5 py-2.5 bg-spruce-50/80 dark:bg-spruce-950/60 border-b border-spruce-200/80 dark:border-spruce-800/80 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-spruce-500 font-medium">Status:</span>
                {ticket.status === "CLOSED" ? (
                  <StatusTag status="CLOSED" size="sm" />
                ) : onQuickUpdateStatus ? (
                  <select
                    value={ticket.status}
                    disabled={!ticket.assigneeId}
                    title={
                      !ticket.assigneeId
                        ? "Claim or assign ticket before updating status"
                        : undefined
                    }
                    onChange={(e) =>
                      onQuickUpdateStatus(e.target.value as Ticket["status"])
                    }
                    className="ts-select h-7 text-xs py-0 px-2 disabled:opacity-50"
                  >
                    <option value="OPEN">Open</option>
                    <option value="IN_PROGRESS">In progress</option>
                    <option value="NEEDS_INFO">Needs info</option>
                    <option value="RESOLVED">Resolved</option>
                    <option value="CLOSED">Closed</option>
                  </select>
                ) : (
                  <StatusTag status={ticket.status} size="sm" />
                )}

                <span className="text-spruce-500 font-medium ml-1">
                  Priority:
                </span>
                {ticket.status === "CLOSED" ? (
                  <PriorityTag priority={ticket.priority} size="sm" />
                ) : onQuickUpdatePriority ? (
                  <select
                    value={ticket.priority}
                    onChange={(e) =>
                      onQuickUpdatePriority(
                        e.target.value as Ticket["priority"],
                      )
                    }
                    className="ts-select h-7 text-xs py-0 px-2"
                  >
                    <option value="LOW">Low</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High</option>
                    <option value="URGENT">Urgent</option>
                  </select>
                ) : (
                  <PriorityTag priority={ticket.priority} size="sm" />
                )}

                <span className="text-spruce-500 font-medium ml-1">
                  Assignee:
                </span>
                {ticket.status === "CLOSED" ? (
                  ticket.assignee ? (
                    <div
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-spruce-100 dark:bg-spruce-800 text-spruce-800 dark:text-spruce-200 text-xs min-w-0 max-w-[200px]"
                      title={getUserDisplayName(ticket.assignee as any)}
                    >
                      <span className="size-4 rounded-full bg-spruce-300 dark:bg-spruce-600 flex items-center justify-center text-[10px] font-bold shrink-0">
                        {getUserInitial(ticket.assignee as any)}
                      </span>
                      <span className="truncate">{getUserDisplayName(ticket.assignee as any)}</span>
                    </div>
                  ) : (
                    <span className="text-spruce-500 font-medium">Unassigned</span>
                  )
                ) : assigneeOptions.length > 0 && onQuickAssign ? (
                  <select
                    value={ticket.assigneeId || ""}
                    onChange={(e) => onQuickAssign(e.target.value)}
                    title={
                      assigneeOptions.find((a) => a.id === ticket.assigneeId)
                        ?.fullName || "Unassigned"
                    }
                    className="ts-select h-7 text-xs py-0 px-2 min-w-0 max-w-[190px] sm:max-w-[230px] truncate"
                  >
                    <option value="">Unassigned</option>
                    {(isAdmin
                      ? assigneeOptions
                      : assigneeOptions.filter((a) => a.id === currentUserId)
                    ).map((agent) => (
                      <option key={agent.id} value={agent.id}>
                        {agent.fullName}
                      </option>
                    ))}
                  </select>
                ) : ticket.assignee ? (
                  <div
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-spruce-100 dark:bg-spruce-800 text-spruce-800 dark:text-spruce-200 text-xs min-w-0 max-w-[200px]"
                    title={getUserDisplayName(ticket.assignee as any)}
                  >
                    <span className="size-4 rounded-full bg-spruce-300 dark:bg-spruce-600 flex items-center justify-center text-[10px] font-bold shrink-0">
                      {getUserInitial(ticket.assignee as any)}
                    </span>
                    <span className="truncate">{getUserDisplayName(ticket.assignee as any)}</span>
                  </div>
                ) : (
                  <span className="text-amber-600 dark:text-amber-400 font-medium">
                    Unassigned
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {!ticket.assigneeId && onAssignToMe && (
                  <Button
                    type="button"
                    size="sm"
                    variant="default"
                    onClick={onAssignToMe}
                    className="h-7 text-xs px-2.5"
                  >
                    Claim
                  </Button>
                )}

                {!ticket.assigneeId && onAutoAssign && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={onAutoAssign}
                    className="h-7 text-xs px-2"
                    title="Auto-assign via round-robin distribution"
                  >
                    Auto-assign
                  </Button>
                )}

                {isAdmin && onDeleteTicket && (
                  isConfirmingDelete ? (
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={isDeleting}
                        onClick={() => {
                          setIsConfirmingDelete(false);
                          onDeleteTicket(ticket.id);
                          onClose();
                        }}
                        className="h-7 text-xs px-2"
                      >
                        Confirm
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setIsConfirmingDelete(false)}
                        className="h-7 text-xs px-1.5"
                      >
                        ✕
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={isDeleting}
                      onClick={() => setIsConfirmingDelete(true)}
                      className="h-7 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 p-1"
                      title="Delete ticket"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  )
                )}

                <SlaTag ticket={ticket} size="sm" />
              </div>
            </div>
          )}

          {/* Scrollable Content Container */}
          <div className="flex-1 overflow-y-auto [overflow-y:overlay] px-5 py-5 space-y-5 overscroll-contain bg-white dark:bg-spruce-900">
            {/* Customer Progress Steps */}
            {isCustomer && (
              <div className="p-3.5 rounded-xl border border-spruce-200/80 dark:border-spruce-800/80 bg-spruce-50/50 dark:bg-spruce-950/40 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-spruce-900 dark:text-spruce-100">
                    Ticket progress
                  </span>
                  <span className="text-spruce-500 font-medium">
                    Updated {formatRelativeTime(ticket.updatedAt)}
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {STATUS_STEPS.map((step, idx) => {
                    const isDone = idx < stepIndex;
                    const isCurrent = idx === stepIndex;
                    return (
                      <div key={step.key} className="space-y-1">
                        <div
                          className={`h-1.5 rounded-full transition-colors ${
                            isDone || isCurrent
                              ? "bg-spruce-700 dark:bg-spruce-400"
                              : "bg-spruce-200 dark:bg-spruce-800"
                          }`}
                        />
                        <div
                          className={`text-[11px] truncate ${
                            isCurrent
                              ? "font-semibold text-spruce-900 dark:text-spruce-100"
                              : "text-spruce-500"
                          }`}
                        >
                          {step.label}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Auto-escalated Alert Notice */}
            {ticket.autoEscalated && (
              <div className="flex items-center gap-2.5 p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200 text-xs shadow-xs">
                <Zap className="size-4 shrink-0 text-rose-600 dark:text-rose-400" />
                <div className="min-w-0 flex-1">
                  <span className="font-semibold">Priority auto-escalated: </span>
                  <span>
                    {ticket.escalationReason ||
                      "Incident automatically escalated to urgent due to critical outage keywords."}
                  </span>
                </div>
              </div>
            )}

            {/* Agent Collision Warning Banner */}
            {hasCollision && (
              <div
                role="alert"
                className="p-3.5 rounded-xl border border-amber-300 dark:border-amber-700/80 bg-amber-50/90 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 flex items-start gap-3 shadow-xs"
              >
                <AlertTriangle className="size-4.5 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                <div className="text-xs space-y-0.5">
                  <p className="font-semibold text-amber-950 dark:text-amber-100">
                    Collision Warning: Another support engineer is reviewing this ticket
                  </p>
                  <p className="text-amber-800/90 dark:text-amber-300/90 leading-relaxed">
                    Currently viewing:{" "}
                    <span className="font-medium text-amber-950 dark:text-amber-100">
                      {otherViewers.map((v) => v.fullName || v.email).join(", ")}
                    </span>
                    . Coordinate before applying updates or submitting replies to avoid duplicate actions.
                  </p>
                </div>
              </div>
            )}

            {/* Resolved Banner & Customer Actions */}
            {ticket.status === "RESOLVED" && (
              <div className="p-3.5 rounded-xl border border-emerald-300 dark:border-emerald-700/80 bg-emerald-50/90 dark:bg-emerald-950/50 text-emerald-950 dark:text-emerald-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
                <div className="flex items-start gap-2.5 min-w-0">
                  <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                  <div className="text-xs space-y-0.5 min-w-0">
                    <p className="font-semibold">Resolution provided by support</p>
                    <p className="text-emerald-800/90 dark:text-emerald-300/90 leading-relaxed">
                      Please verify if the resolution solved your issue. You may confirm and close, or reopen if you need further help.
                    </p>
                  </div>
                </div>
                {isCustomer && (
                  <div className="flex flex-wrap items-center justify-end gap-2 max-w-full self-end sm:self-center sm:shrink-0">
                    {onConfirmResolution && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={isResolvingOrReopening}
                        onClick={() => onConfirmResolution(ticket.id)}
                        className="h-7 text-xs px-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-medium"
                      >
                        Confirm &amp; close
                      </Button>
                    )}
                    {onReopenTicket && !hasCsatRating && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isResolvingOrReopening}
                        onClick={() => onReopenTicket(ticket.id)}
                        className="h-7 text-xs px-2.5 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200"
                      >
                        Not fixed (re-open)
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Closed & Archived Banner */}
            {ticket.status === "CLOSED" && (
              <div className="p-3.5 rounded-xl bg-spruce-50 dark:bg-spruce-950/50 border border-spruce-200 dark:border-spruce-800 text-spruce-900 dark:text-spruce-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <span className="font-semibold">
                    {isCustomerCancelled ? "Ticket Cancelled: " : "Closed & archived: "}
                  </span>
                  <span className="text-spruce-600 dark:text-spruce-400">
                    {isCustomerCancelled
                      ? "This ticket was cancelled by the customer before resolution."
                      : hasCsatRating
                        ? "This ticket is closed and finalized with a satisfaction rating."
                        : "This ticket is resolved and closed."}
                  </span>
                </div>
                {isCustomer && !hasCsatRating && !isCustomerCancelled && onReopenTicket && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isResolvingOrReopening}
                    onClick={() => onReopenTicket(ticket.id)}
                    className="h-7 text-xs px-2.5 shrink-0"
                  >
                    Re-open ticket
                  </Button>
                )}
              </div>
            )}

            {/* Open Ticket Cancellation for Customer */}
            {ticket.status === "OPEN" && isCustomer && onCancelTicket && (
              <div className="p-3 rounded-lg border border-spruce-200 dark:border-spruce-800 bg-white/70 dark:bg-spruce-950/30 flex items-center justify-between gap-3 text-xs">
                <span className="text-spruce-600 dark:text-spruce-400">
                  Ticket submitted and queued for specialist triage.
                </span>
                {isConfirmingCancel ? (
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={() => {
                        setIsConfirmingCancel(false);
                        onCancelTicket(ticket.id);
                      }}
                      className="h-7 text-xs px-2"
                    >
                      Confirm
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setIsConfirmingCancel(false)}
                      className="h-7 text-xs px-1.5"
                    >
                      ✕
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsConfirmingCancel(true)}
                    className="h-7 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 border-rose-200 dark:border-rose-900/60"
                  >
                    Cancel ticket
                  </Button>
                )}
              </div>
            )}

            {/* Customer Action Required (Needs info) */}
            {ticket.status === "NEEDS_INFO" && (
              <div className="p-3.5 rounded-xl border border-amber-300 dark:border-amber-700/80 bg-amber-50/80 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 flex items-start justify-between gap-3 shadow-xs">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                  <div className="text-xs space-y-0.5">
                    <p className="font-semibold">Reply needed</p>
                    <p className="text-amber-800/90 dark:text-amber-300/90 leading-relaxed">
                      Our team asked for a few more details so we can finish looking into this.
                    </p>
                  </div>
                </div>
                {isCustomer && (
                  <button
                    type="button"
                    onClick={() => {
                      replyInputRef.current?.scrollIntoView({
                        behavior: "smooth",
                      });
                      const textarea =
                        replyInputRef.current?.querySelector("textarea");
                      textarea?.focus();
                    }}
                    className="px-2.5 py-1 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-md shrink-0 transition-colors"
                  >
                    Write reply
                  </button>
                )}
              </div>
            )}

            {/* Resolution Timeline & SLA Health */}
            {slaStatus.hasSla && (
              <div className="p-3.5 rounded-xl border border-spruce-200 dark:border-spruce-800 bg-white/80 dark:bg-spruce-950/40 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-spruce-800 dark:text-spruce-100 font-semibold">
                    <Clock className="size-4 shrink-0 text-spruce-500" />
                    <span>
                      {slaStatus.isMet
                        ? slaStatus.targetResolutionText
                        : slaStatus.isPaused
                          ? "Resolution clock paused while awaiting customer reply"
                          : `Expected resolution: ${slaStatus.targetResolutionText}`}
                    </span>
                  </div>
                  <SlaTag ticket={ticket} size="sm" />
                </div>

                {!slaStatus.isMet && (
                  <div className="space-y-1">
                    <div className="w-full h-1.5 rounded-full bg-spruce-200/80 dark:bg-spruce-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          slaStatus.isBreached
                            ? "bg-rose-500"
                            : slaStatus.isWarning
                              ? "bg-amber-500"
                              : slaStatus.isPaused
                                ? "bg-slate-400"
                                : "bg-spruce-600 dark:bg-spruce-300"
                        }`}
                        style={{ width: `${Math.max(6, slaStatus.healthPercent)}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-spruce-500 dark:text-spruce-400">
                  {slaStatus.firstResponseText && (
                    <span>{slaStatus.firstResponseText}</span>
                  )}
                  {slaStatus.targetDueAtIso && !slaStatus.isMet && (
                    <span className="font-mono">
                      Deadline: {formatTicketDateTime(slaStatus.targetDueAtIso)}
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Header Metadata */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <StatusTag status={ticket.status} />
                <PriorityTag priority={ticket.priority} />
                <DepartmentTag department={ticket.department} />

                {/* Staff-only Interactive Email Delivery Status Pill */}
                {isStaff && latestEmailLog && (
                  <button
                    type="button"
                    data-testid="ticket-email-delivery-toggle"
                    aria-expanded={isEmailLogExpanded}
                    onClick={() => setIsEmailLogExpanded((prev) => !prev)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                      latestEmailLog.status === "SENT"
                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20 hover:bg-emerald-500/20"
                        : latestEmailLog.status === "FAILED"
                          ? "bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20 hover:bg-rose-500/20"
                          : latestEmailLog.status === "RETRYING"
                            ? "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20 hover:bg-amber-500/20"
                            : latestEmailLog.status === "SUPPRESSED"
                              ? "bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/20 hover:bg-slate-500/20"
                              : "bg-spruce-500/10 text-spruce-700 dark:text-spruce-300 border-spruce-500/20 hover:bg-spruce-500/20"
                    }`}
                    title="Click to inspect per-ticket email delivery log"
                  >
                    {latestEmailLog.status === "SENT" && (
                      <>
                        <CheckCircle2 className="size-3" />
                        <span>Email Delivered</span>
                      </>
                    )}
                    {(latestEmailLog.status === "QUEUED" ||
                      latestEmailLog.status === "PROCESSING" ||
                      latestEmailLog.status === "PENDING") && (
                      <>
                        <Clock className="size-3" />
                        <span>Email Queued</span>
                      </>
                    )}
                    {latestEmailLog.status === "SUPPRESSED" && (
                      <>
                        <Clock className="size-3" />
                        <span>Email Suppressed</span>
                      </>
                    )}
                    {latestEmailLog.status === "RETRYING" && (
                      <>
                        <RefreshCw className="size-3 animate-spin" />
                        <span>
                          Email Retrying ({latestEmailLog.attempts ?? (latestEmailLog as any).attemptsMade ?? 0}/
                          {latestEmailLog.maxAttempts ?? 5})
                        </span>
                      </>
                    )}
                    {latestEmailLog.status === "FAILED" && (
                      <>
                        <AlertCircle className="size-3" />
                        <span>Email Failed</span>
                      </>
                    )}
                    {ticketEmailLogs.length > 1 && (
                      <span className="ml-0.5 text-[10px] opacity-80">
                        ({ticketEmailLogs.length})
                      </span>
                    )}
                    {isEmailLogExpanded ? (
                      <ChevronUp className="size-3 ml-0.5" />
                    ) : (
                      <ChevronDown className="size-3 ml-0.5" />
                    )}
                  </button>
                )}
              </div>

              {isStaff && isEmailLogExpanded && (
                <div
                  data-testid="ticket-email-delivery-log"
                  className="rounded-xl border border-spruce-200 dark:border-spruce-800 bg-spruce-50/70 dark:bg-spruce-900/50 p-3 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-spruce-900 dark:text-spruce-100">
                      Ticket email delivery log ({ticketEmailLogs.length})
                    </span>
                    <span className="text-[11px] font-mono text-spruce-500 dark:text-spruce-400">
                      {formatShortTicketId(ticket.id)}
                    </span>
                  </div>

                  {isEmailLogsLoading ? (
                    <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                      Loading delivery attempts...
                    </p>
                  ) : ticketEmailLogs.length === 0 ? (
                    <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                      No outbound email attempts recorded for this ticket.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {ticketEmailLogs.map((log) => {
                        const attemptCount =
                          log.attempts ?? (log as any).attemptsMade ?? 0;
                        return (
                          <li
                            key={log.id}
                            className="rounded-lg border border-spruce-200/80 dark:border-spruce-800/80 bg-white dark:bg-spruce-950/60 p-2.5 space-y-1"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${
                                    log.status === "SENT"
                                      ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                      : log.status === "FAILED"
                                        ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                                        : log.status === "RETRYING"
                                          ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                          : "bg-slate-500/15 text-slate-600 dark:text-slate-300"
                                  }`}
                                >
                                  {log.status}
                                </span>
                                <span className="font-medium text-spruce-900 dark:text-spruce-100 truncate">
                                  {log.templateKey}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="text-[11px] font-mono text-spruce-500 dark:text-spruce-400">
                                  Retries: {attemptCount}/{log.maxAttempts ?? 5}
                                </span>
                                {log.status === "FAILED" && log.isRetryable && (
                                  <button
                                    type="button"
                                    disabled={retryTicketEmailMutation.isPending}
                                    onClick={() => handleRetryTicketEmail(log.id)}
                                    className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-700 dark:text-rose-300 hover:bg-rose-500/25 font-semibold text-[11px] cursor-pointer disabled:opacity-50"
                                  >
                                    Retry
                                  </button>
                                )}
                              </div>
                            </div>
                            <p className="text-[11px] text-spruce-600 dark:text-spruce-300 truncate">
                              To: {log.recipientEmail} · {log.subject}
                            </p>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-spruce-500 dark:text-spruce-400">
                              <span>Queued: {formatTicketDateTime(log.createdAt)}</span>
                              {log.sentAt && (
                                <span>Sent: {formatTicketDateTime(log.sentAt)}</span>
                              )}
                              {log.nextRetryAt && (
                                <span>
                                  Next retry: {formatTicketDateTime(log.nextRetryAt)}
                                </span>
                              )}
                            </div>
                            {log.lastError && (
                              <p className="text-[11px] text-rose-700 dark:text-rose-300 bg-rose-50/80 dark:bg-rose-950/40 border border-rose-200/70 dark:border-rose-900/60 rounded px-2 py-1 break-words">
                                Bounce / error: {log.lastError}
                              </p>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}

              <h2 className="text-lg sm:text-xl font-bold tracking-tight text-spruce-950 dark:text-spruce-50">
                {ticket.title}
              </h2>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-spruce-500 dark:text-spruce-400">
                <span title={`${formatTicketDateTime(ticket.createdAt)} (${DISPLAY_TIMEZONE_LABEL})`}>
                  Created {formatTicketDateTime(ticket.createdAt)}
                </span>
                {ticket.creator && (
                  <span>by {getUserDisplayName(ticket.creator as any)}</span>
                )}
                <span title={`${formatTicketDateTime(ticket.updatedAt)} (${DISPLAY_TIMEZONE_LABEL})`}>
                  Updated {formatRelativeTime(ticket.updatedAt)}
                </span>
              </div>
            </div>

            {/* Initial Problem Request */}
            <div className="p-4 rounded-xl border border-spruce-200/80 dark:border-spruce-800/80 bg-white dark:bg-spruce-900/60 shadow-xs space-y-3">
              <h3 className="text-xs font-semibold text-spruce-500 dark:text-spruce-400">
                What was reported
              </h3>
              <ExpandableText
                text={ticket.description}
                maxChars={240}
                maxLines={5}
                className="text-sm text-spruce-900 dark:text-spruce-100 leading-relaxed"
              />

              {ticket.hasAttachment && (
                <div className="pt-2 border-t border-spruce-100 dark:border-spruce-800">
                  <TicketAttachmentPreview
                    attachmentName={ticket.attachmentName}
                    attachmentOriginalSize={ticket.attachmentOriginalSize}
                    decryptedImage={decryptedAttachments[`${ticket.id}_ticket`]}
                    isLoading={
                      Boolean(loadingAttachmentKeys[`${ticket.id}_ticket`])
                    }
                    isHidden={Boolean(hiddenAttachmentKeys[`${ticket.id}_ticket`])}
                    onToggleVisibility={() =>
                      onToggleAttachmentVisibility(`${ticket.id}_ticket`)
                    }
                    onClickPreview={onInspectImage}
                  />
                </div>
              )}
            </div>

            {/* Media & Attachments Grid */}
            {allMediaAttachments.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-spruce-700 dark:text-spruce-300 flex items-center gap-1.5">
                    <Paperclip className="size-3.5" />
                    Media &amp; files ({allMediaAttachments.length})
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {allMediaAttachments.map((m) => {
                    const decrypted =
                      decryptedAttachments[m.key] ||
                      (m.id
                        ? decryptedAttachments[`comment:${m.id}`] ||
                          decryptedAttachments[`ticket:${m.id}`]
                        : undefined);
                    return (
                      <div
                        key={m.key}
                        onClick={() => decrypted && onInspectImage(decrypted)}
                        className="p-2 rounded-lg border border-spruce-200 dark:border-spruce-800 bg-white/60 dark:bg-spruce-900/40 hover:border-spruce-300 dark:hover:border-spruce-700 cursor-pointer transition-colors flex items-center gap-2 text-xs"
                      >
                        {decrypted?.mimeType?.startsWith("image/") &&
                        decrypted.dataUrl ? (
                          <img
                            src={decrypted.dataUrl}
                            alt="Attachment"
                            className="size-8 rounded object-cover shrink-0 ring-1 ring-black/10"
                          />
                        ) : (
                          <div className="size-8 rounded bg-spruce-100 dark:bg-spruce-800 flex items-center justify-center shrink-0">
                            <Paperclip className="size-4 text-spruce-500" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-spruce-800 dark:text-spruce-200">
                            {decrypted?.fileName || m.name}
                          </p>
                          <p className="text-[10px] text-spruce-400 truncate">
                            {m.source}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* CSAT Rating (if resolved or closed, and not cancelled) */}
            {(ticket.status === "RESOLVED" || ticket.status === "CLOSED") &&
              !isCustomerCancelled && (
                <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/50 dark:bg-emerald-950/30">
                  <CsatRatingWidget
                    ticketId={ticket.id}
                    creatorId={ticket.creatorId}
                    creatorName={ticket.creator?.fullName}
                    currentUserId={currentUserId}
                    currentUserRole={currentUserRole}
                    initialRating={ticket.csatRating}
                    initialComment={ticket.csatComment}
                    ratedAt={ticket.csatRatedAt}
                  />
                </div>
              )}

            {/* Customer Amendment Form */}
            {isAmending && (
              <div className="p-4 rounded-xl border border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900 shadow-sm">
                <TicketAmendmentForm
                  ticket={ticket}
                  showFieldEdit={showFieldEdit}
                  setShowFieldEdit={setShowFieldEdit as any}
                  amendTitle={amendTitle}
                  setAmendTitle={setAmendTitle as any}
                  amendDescription={amendDescription}
                  setAmendDescription={setAmendDescription as any}
                  amendPriority={amendPriority as any}
                  setAmendPriority={setAmendPriority as any}
                  amendNote={amendNote}
                  setAmendNote={setAmendNote as any}
                  amendAttachment={amendAttachment}
                  setAmendAttachment={setAmendAttachment as any}
                  onFileChange={onAmendFileChange as any}
                  onSubmit={onSubmitAmend as any}
                  onCancel={onCancelAmend as any}
                  isSubmitting={isSubmittingAmend}
                  isPreparingImage={isPreparingAmendImage}
                  error={amendError}
                />
              </div>
            )}

            {/* Activity & Comment Thread */}
            <div ref={replyInputRef} className="space-y-3 pt-2">
              <div className="flex items-center justify-between border-b border-spruce-200 dark:border-spruce-800 pb-2">
                <h3 className="text-xs font-semibold text-spruce-500 dark:text-spruce-400 flex items-center gap-1.5">
                  <MessageSquare className="size-3.5" />
                  Activity &amp; comments ({ticket.comments?.length || 0})
                </h3>
                {isCustomer && ticket.status !== "CLOSED" && !isAmending && onOpenAmend && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenAmend(ticket, false)}
                      className="text-xs text-spruce-700 dark:text-spruce-300 hover:underline font-semibold"
                    >
                      Add follow-up reply
                    </button>
                    <span className="text-spruce-300 dark:text-spruce-700">·</span>
                    <button
                      type="button"
                      onClick={() => onOpenAmend(ticket, true)}
                      className="text-xs text-spruce-500 hover:text-spruce-800 dark:hover:text-spruce-200 hover:underline"
                    >
                      Amend details
                    </button>
                  </div>
                )}
              </div>

              <TicketCommentThread
                comments={ticket.comments}
                ticketId={ticket.id}
                decryptedAttachments={decryptedAttachments}
                loadingAttachmentKeys={loadingAttachmentKeys}
                hiddenAttachmentKeys={hiddenAttachmentKeys}
                onToggleAttachmentVisibility={onToggleAttachmentVisibility}
                onInspectImage={onInspectImage}
                isHistoryExpanded={effectiveHistoryExpanded}
                onToggleHistory={handleToggleCommentHistory}
              />
            </div>

            {/* Staff Reply & Resolution Composer (Admin / Agent Only) */}
            {isAgentOrAdmin && ticket.status !== "CLOSED" && (
              <div className="pt-4 border-t border-spruce-200 dark:border-spruce-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                  <h3 className="text-xs font-bold text-spruce-900 dark:text-spruce-100 flex items-center gap-1.5 min-w-0">
                    {isInternalNote ? (
                      <span className="text-amber-600 dark:text-amber-400 font-semibold flex items-center gap-1">
                        <Lock className="size-3.5" />
                        Internal note (staff only)
                      </span>
                    ) : (
                      <span className="text-spruce-800 dark:text-spruce-200 font-semibold flex items-center gap-1">
                        <Send className="size-3.5" />
                        Reply to customer
                      </span>
                    )}
                  </h3>

                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    {onSendFollowUp && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setIsFollowUpComposerOpen(!isFollowUpComposerOpen)
                        }
                        className="h-7 text-xs text-spruce-600 dark:text-spruce-300 hover:text-spruce-950 dark:hover:text-white whitespace-nowrap shrink-0"
                      >
                        <HelpCircle className="size-3.5 mr-1 text-spruce-500" />
                        {isFollowUpComposerOpen
                          ? "Hide info request"
                          : "Request more info"}
                      </Button>
                    )}

                    <CannedResponsesMenu
                      buttonLabel="Insert canned"
                      onSelect={(content) =>
                        setStaffDraft((prev) =>
                          prev ? `${prev}\n\n${content}` : content,
                        )
                      }
                      context={{
                        customerName: ticket.creator?.fullName || "Customer",
                        ticketId: ticket.id,
                        ticketTitle: ticket.title,
                        agentName: currentUserRole || "IT Support",
                      }}
                    />
                  </div>
                </div>

                {/* Follow-up info request panel */}
                {isFollowUpComposerOpen && (
                  <div className="p-3.5 rounded-xl border border-amber-300 dark:border-amber-700/80 bg-amber-50/70 dark:bg-amber-950/30 space-y-2.5">
                    <div className="flex items-center justify-between text-xs font-semibold text-amber-900 dark:text-amber-200">
                      <span>Request customer follow-up / screenshot</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-200 dark:bg-amber-900/60 font-mono">
                        Sets status to Needs Info
                      </span>
                    </div>
                    <Textarea
                      rows={2}
                      maxLength={TEXT_LIMITS.TICKET_COMMENT_MAX}
                      value={followUpPromptText}
                      onChange={(e) => setFollowUpPromptText(e.target.value)}
                      placeholder="Specify what additional details or log files you need from the customer..."
                      className="text-xs border-amber-300 dark:border-amber-700 bg-white dark:bg-spruce-950"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setIsFollowUpComposerOpen(false)}
                        className="h-7 text-xs"
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={isSendingFollowUp}
                        onClick={handleSendFollowUp}
                        className="h-7 text-xs bg-amber-600 hover:bg-amber-700 text-white font-semibold"
                      >
                        {isSendingFollowUp
                          ? "Sending request..."
                          : "Send follow-up request"}
                      </Button>
                    </div>
                  </div>
                )}

                {/* Typing status indicator */}
                {typingAgents.length > 0 && (
                  <div className="flex items-center gap-1.5 text-xs text-spruce-500 dark:text-spruce-400 italic py-0.5">
                    <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    <span>
                      {typingAgents.map((a) => a.fullName || a.email).join(", ")} is currently typing a response...
                    </span>
                  </div>
                )}

                {/* Standard staff reply form */}
                <form onSubmit={handleSendStaffReply} className="space-y-2.5">
                  <Textarea
                    placeholder={
                      isInternalNote
                        ? "Write a private note for support staff only..."
                        : "Write a public reply or resolution update for the customer..."
                    }
                    value={staffDraft}
                    onChange={handleStaffDraftChange}
                    maxLength={TEXT_LIMITS.TICKET_COMMENT_MAX}
                    rows={3}
                    className={`text-xs leading-relaxed ${
                      isInternalNote
                        ? "border-amber-400/80 bg-amber-50/50 dark:bg-amber-950/20 text-spruce-950 dark:text-amber-100"
                        : ""
                    }`}
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                    <label className="flex items-center gap-2 cursor-pointer select-none text-spruce-700 dark:text-spruce-300">
                      <input
                        type="checkbox"
                        checked={isInternalNote}
                        onChange={(e) => setIsInternalNote(e.target.checked)}
                        className="size-3.5 rounded border-spruce-300 text-amber-600 focus:ring-amber-500"
                      />
                      <span className="text-xs">
                        Private note (hidden from customer)
                      </span>
                    </label>

                    <div className="flex items-center gap-2">
                      {uploadsEnabled ? (
                        <label className="cursor-pointer inline-flex items-center gap-1 px-2 py-1 rounded text-xs text-spruce-600 dark:text-spruce-400 hover:bg-spruce-100 dark:hover:bg-spruce-800 transition-colors">
                          <Paperclip className="size-3.5" />
                          <span className="text-[11px]">
                            {staffFile ? staffFile.name : "Attach screenshot"}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) =>
                              setStaffFile(e.target.files?.[0] || null)
                            }
                            className="hidden"
                          />
                        </label>
                      ) : (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] text-spruce-400 dark:text-spruce-500"
                          title={UPLOADS_DISABLED_MESSAGE}
                        >
                          <Paperclip className="size-3.5 opacity-60" />
                          {UPLOADS_DISABLED_MESSAGE}
                        </span>
                      )}
                      {staffFile && (
                        <button
                          type="button"
                          onClick={() => setStaffFile(null)}
                          className="text-[11px] text-rose-500 hover:underline"
                        >
                          Remove
                        </button>
                      )}

                      <Button
                        type="submit"
                        size="sm"
                        disabled={
                          isPostingStaffNote ||
                          (!staffDraft.trim() && !staffFile)
                        }
                        className={`text-xs ${
                          isInternalNote
                            ? "bg-amber-600 hover:bg-amber-700 text-white"
                            : ""
                        }`}
                      >
                        {isPostingStaffNote
                          ? "Posting..."
                          : isInternalNote
                            ? "Post internal note"
                            : "Send reply"}
                      </Button>
                    </div>
                  </div>
                </form>
              </div>
            )}
          </div>
        </motion.div>
      </div>
      )}
    </AnimatePresence>
  );
}
