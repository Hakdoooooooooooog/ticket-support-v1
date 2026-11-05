"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  ChevronUp,
  ChevronDown,
  MessageSquare,
  AlertTriangle,
  Paperclip,
  Clock,
  Sparkles,
  ArrowRight,
  User,
  ShieldAlert,
} from "lucide-react";
import { Button } from "@ui/button";
import { StatusTag, PriorityTag, DepartmentTag, SlaTag } from "@ui/badge";
import {
  formatShortTicketId,
  formatTicketDate,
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
  // Amendment / Follow-up state
  isAmending?: boolean;
  onOpenAmend?: (ticket: Ticket, showFieldEdit: boolean) => void;
  onCancelAmend?: () => void;
  onConfirmResolution?: (ticketId: string) => void;
  onReopenTicket?: (ticketId: string) => void;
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
  // Quick status / priority change (admin/agent)
  onQuickUpdateStatus?: (status: Ticket["status"]) => void;
  onQuickUpdatePriority?: (priority: Ticket["priority"]) => void;
  onQuickAssign?: (userId: string) => void;
  onAssignToMe?: () => void;
  assigneeOptions?: Array<{ id: string; fullName: string; role: string }>;
}

const STATUS_STEPS: Array<{ key: Ticket["status"]; label: string }> = [
  { key: "OPEN", label: "Open" },
  { key: "IN_PROGRESS", label: "In progress" },
  { key: "RESOLVED", label: "Resolved" },
  { key: "CLOSED", label: "Closed" },
];

export function TicketDetailDrawer({
  ticket,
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
  assigneeOptions = [],
}: TicketDetailDrawerProps) {
  const replyInputRef = useRef<HTMLDivElement>(null);
  const [activeTab, setActiveTab] = useState<"timeline" | "files">("timeline");

  // Keyboard navigation: J/K or Up/Down for next/previous ticket
  useEffect(() => {
    if (!isOpen) return;

    function handleKeyDown(e: KeyboardEvent) {
      const activeEl = document.activeElement;
      const isInput =
        activeEl?.tagName === "INPUT" ||
        activeEl?.tagName === "TEXTAREA" ||
        activeEl?.tagName === "SELECT" ||
        (activeEl as HTMLElement)?.isContentEditable;

      if (isInput) return;

      if (e.key === "Escape") {
        onClose();
      } else if ((e.key === "k" || e.key === "ArrowUp") && hasPrev && onPrevTicket) {
        e.preventDefault();
        onPrevTicket();
      } else if ((e.key === "j" || e.key === "ArrowDown") && hasNext && onNextTicket) {
        e.preventDefault();
        onNextTicket();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, hasPrev, hasNext, onPrevTicket, onNextTicket, onClose]);

  // Aggregate all attachments from ticket root + comments
  const allMediaAttachments = useMemo(() => {
    if (!ticket) return [];
    const media: Array<{ key: string; name: string; url?: string; source: string }> = [];

    if (ticket.hasAttachment) {
      const key = `${ticket.id}_ticket`;
      media.push({
        key,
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
            name: c.attachmentName || `Attachment (${formatTicketDate(c.createdAt)})`,
            source: c.author?.fullName || "Comment",
          });
        }
      });
    }

    return media;
  }, [ticket]);

  if (!isOpen || !ticket) return null;

  const slaStatus = computeTicketSlaStatus(ticket);
  const isCustomer = currentUserRole === "CUSTOMER";
  const isAgentOrAdmin = currentUserRole === "ADMIN" || currentUserRole === "AGENT";

  // Step tracker active index
  const stepIndex =
    ticket.status === "CLOSED"
      ? 3
      : ticket.status === "RESOLVED"
      ? 2
      : ticket.status === "IN_PROGRESS" || ticket.status === "NEEDS_INFO"
      ? 1
      : 0;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex justify-end">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
          className="ts-drawer-backdrop"
        />

        <motion.div
          initial={{ x: "100%" }}
          animate={{ x: 0 }}
          exit={{ x: "100%" }}
          transition={{ type: "spring", damping: 28, stiffness: 280 }}
          className="relative w-full max-w-2xl h-full ts-drawer-panel flex flex-col z-10 shadow-2xl overflow-hidden"
        >
          <div className="px-5 py-3.5 border-b border-spruce-200 dark:border-spruce-800 flex items-center justify-between gap-3 bg-white/95 dark:bg-spruce-900/95 backdrop-blur-md shrink-0">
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
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg text-spruce-500 hover:text-spruce-900 dark:text-spruce-400 dark:hover:text-spruce-100 hover:bg-spruce-100 dark:hover:bg-spruce-800 transition-colors"
              >
                <X className="size-5" />
              </button>
            </div>
          </div>

          {isAgentOrAdmin && (
            <div className="px-5 py-2.5 bg-spruce-50/80 dark:bg-spruce-950/60 border-b border-spruce-200/80 dark:border-spruce-800/80 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
              <div className="flex items-center gap-2">
                <span className="text-spruce-500 font-medium">Status:</span>
                {onQuickUpdateStatus ? (
                  <select
                    value={ticket.status}
                    onChange={(e) => onQuickUpdateStatus(e.target.value as Ticket["status"])}
                    className="ts-select h-7 text-xs py-0 px-2"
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

                <span className="text-spruce-500 font-medium ml-2">Priority:</span>
                {onQuickUpdatePriority ? (
                  <select
                    value={ticket.priority}
                    onChange={(e) => onQuickUpdatePriority(e.target.value as Ticket["priority"])}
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
              </div>

              <div className="flex items-center gap-2">
                {ticket.assignee ? (
                  <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-spruce-100 dark:bg-spruce-800 text-spruce-800 dark:text-spruce-200 text-xs">
                    <span className="size-4 rounded-full bg-spruce-300 dark:bg-spruce-600 flex items-center justify-center text-[10px] font-bold">
                      {getUserInitial(ticket.assignee as any)}
                    </span>
                    <span>{getUserDisplayName(ticket.assignee as any)}</span>
                  </div>
                ) : (
                  onAssignToMe && (
                    <button
                      type="button"
                      onClick={onAssignToMe}
                      className="px-2 py-0.5 text-xs font-medium text-spruce-700 dark:text-spruce-300 hover:text-spruce-950 dark:hover:text-white bg-spruce-100 dark:bg-spruce-800 hover:bg-spruce-200 rounded-md transition-colors"
                    >
                      Assign to me
                    </button>
                  )
                )}
                <SlaTag ticket={ticket} size="sm" />
              </div>
            </div>
          )}

          <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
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

            {ticket.status === "NEEDS_INFO" && (
              <div className="p-3.5 rounded-xl border border-amber-300 dark:border-amber-700/80 bg-amber-50/80 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 flex items-start justify-between gap-3 shadow-xs">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                  <div className="text-xs space-y-0.5">
                    <p className="font-semibold">Action required: Response needed</p>
                    <p className="text-amber-800/90 dark:text-amber-300/90 leading-relaxed">
                      Our support team requested additional details to proceed with resolving your ticket.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    replyInputRef.current?.scrollIntoView({ behavior: "smooth" });
                    const textarea = replyInputRef.current?.querySelector("textarea");
                    textarea?.focus();
                  }}
                  className="px-2.5 py-1 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-md shrink-0 transition-colors"
                >
                  Write reply
                </button>
              </div>
            )}

            {slaStatus.hasSla && !slaStatus.isMet && !slaStatus.isPaused && (
              <div className="p-3 rounded-lg border border-spruce-200 dark:border-spruce-800 bg-white/70 dark:bg-spruce-950/30 flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 text-spruce-600 dark:text-spruce-300">
                  <Clock className="size-4 shrink-0 text-spruce-500" />
                  <span>SLA target window:</span>
                  <span className="font-mono font-semibold text-spruce-900 dark:text-spruce-100">
                    {slaStatus.remainingFormatted || "In progress"}
                  </span>
                </div>
                <SlaTag ticket={ticket} size="sm" />
              </div>
            )}

            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <StatusTag status={ticket.status} />
                <PriorityTag priority={ticket.priority} />
                <DepartmentTag department={ticket.department} />
              </div>

              <h2 className="text-lg sm:text-xl font-bold tracking-tight text-spruce-950 dark:text-spruce-50">
                {ticket.title}
              </h2>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-spruce-500 dark:text-spruce-400">
                <span>Created {formatTicketDate(ticket.createdAt)}</span>
                {ticket.creator && (
                  <span>by {getUserDisplayName(ticket.creator as any)}</span>
                )}
                <span>Updated {formatRelativeTime(ticket.updatedAt)}</span>
              </div>
            </div>

            <div className="p-4 rounded-xl border border-spruce-200/80 dark:border-spruce-800/80 bg-white dark:bg-spruce-900/60 shadow-xs space-y-3">
              <h3 className="text-xs font-semibold text-spruce-500 dark:text-spruce-400">
                Initial request
              </h3>
              <p className="text-sm text-spruce-900 dark:text-spruce-100 whitespace-pre-wrap leading-relaxed">
                {ticket.description}
              </p>

              {ticket.hasAttachment && (
                <div className="pt-2 border-t border-spruce-100 dark:border-spruce-800">
                  <TicketAttachmentPreview
                    attachmentName={ticket.attachmentName}
                    attachmentOriginalSize={ticket.attachmentOriginalSize}
                    decryptedImage={decryptedAttachments[`${ticket.id}_ticket`]}
                    isLoading={Boolean(loadingAttachmentKeys[`${ticket.id}_ticket`])}
                    isHidden={Boolean(hiddenAttachmentKeys[`${ticket.id}_ticket`])}
                    onToggleVisibility={() => onToggleAttachmentVisibility(`${ticket.id}_ticket`)}
                    onClickPreview={onInspectImage}
                  />
                </div>
              )}
            </div>

            {allMediaAttachments.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-spruce-700 dark:text-spruce-300 flex items-center gap-1.5">
                    <Paperclip className="size-3.5" />
                    Media & files ({allMediaAttachments.length})
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {allMediaAttachments.map((m) => {
                    const decrypted = decryptedAttachments[m.key];
                    return (
                      <div
                        key={m.key}
                        onClick={() => decrypted && onInspectImage(decrypted)}
                        className="p-2 rounded-lg border border-spruce-200 dark:border-spruce-800 bg-white/60 dark:bg-spruce-900/40 hover:border-spruce-300 dark:hover:border-spruce-700 cursor-pointer transition-colors flex items-center gap-2 text-xs"
                      >
                        {decrypted?.mimeType?.startsWith("image/") && decrypted.dataUrl ? (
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
                          <p className="text-[10px] text-spruce-400 truncate">{m.source}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {ticket.status === "RESOLVED" && isCustomer && (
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

            <div ref={replyInputRef} className="space-y-3 pt-2">
              <div className="flex items-center justify-between border-b border-spruce-200 dark:border-spruce-800 pb-2">
                <h3 className="text-xs font-semibold text-spruce-500 dark:text-spruce-400 flex items-center gap-1.5">
                  <MessageSquare className="size-3.5" />
                  Activity & comments ({ticket.comments?.length || 0})
                </h3>
              </div>

              <TicketCommentThread
                comments={ticket.comments}
                ticketId={ticket.id}
                decryptedAttachments={decryptedAttachments}
                loadingAttachmentKeys={loadingAttachmentKeys}
                hiddenAttachmentKeys={hiddenAttachmentKeys}
                onToggleAttachmentVisibility={onToggleAttachmentVisibility}
                onInspectImage={onInspectImage}
                isHistoryExpanded={isHistoryExpanded}
                onToggleHistory={onToggleCommentHistory || (() => {})}
              />
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
