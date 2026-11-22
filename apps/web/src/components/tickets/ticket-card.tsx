"use client";

import { Card, CardContent } from "@ui/card";
import { Button } from "@ui/button";
import { ExpandableText } from "@ui/expandable-text";
import {
  formatTicketDate,
  computeTicketSlaStatus,
  DecryptedAttachmentResult,
} from "@lib/helpers";
import { CsatRatingWidget } from "@components/csat-rating-widget";
import { Ticket } from "./ticket-types";
import { TicketAttachmentPreview } from "./ticket-attachment-preview";
import { TicketCommentThread } from "./ticket-comment-thread";
import { TicketAmendmentForm } from "./ticket-amendment-form";
import {
  TicketCardHeader,
  getTicketCardBorderClasses,
} from "./ticket-card-header";
import { useState, Dispatch, SetStateAction, ChangeEvent, type SubmitEvent } from "react";
import { motion, AnimatePresence } from "framer-motion";

export interface TicketCardProps {
  ticket: Ticket;
  isExpanded?: boolean;
  isViewed?: boolean;
  isHighlighted?: boolean;
  onToggleExpand: (id: string) => void;
  onToggleViewed?: (id: string, currentViewed: boolean) => void;
  currentUserId?: string;
  currentUserRole?: "ADMIN" | "AGENT" | "CUSTOMER";
  decryptedAttachments?: Record<string, DecryptedAttachmentResult>;
  loadingAttachmentKeys?: Record<string, boolean>;
  hiddenAttachmentKeys?: Record<string, boolean>;
  onToggleAttachmentVisibility?: (key: string) => void;
  onInspectImage?: (payload: DecryptedAttachmentResult) => void;
  isHistoryExpanded?: boolean;
  onToggleCommentHistory?: (ticketId: string) => void;
  showAssignee?: boolean;
  onAssignToMe?: () => void;
  enableInlineAccordion?: boolean;

  // Customer inline amendment props (optional)
  isAmending?: boolean;
  onOpenAmend?: (ticket: Ticket, showFieldEdit: boolean) => void;
  onCancelAmend?: () => void;
  onConfirmResolution?: (ticketId: string) => void;
  onReopenTicket?: (ticketId: string) => void;
  onCancelTicket?: (ticketId: string) => void;
  isResolvingOrReopening?: boolean;
  showFieldEdit?: boolean;
  setShowFieldEdit?: Dispatch<SetStateAction<boolean>>;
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
  onAmendFileChange?: (e: ChangeEvent<HTMLInputElement>) => void;
  onSubmitAmend?: (e: SubmitEvent<HTMLFormElement>) => void;
  isSubmittingAmend?: boolean;
  isPreparingAmendImage?: boolean;
  amendError?: string | null;
}

export function TicketCard({
  ticket,
  isExpanded = false,
  isViewed = true,
  isHighlighted = false,
  onToggleExpand,
  onToggleViewed,
  currentUserId,
  currentUserRole,
  decryptedAttachments = {},
  loadingAttachmentKeys = {},
  hiddenAttachmentKeys = {},
  onToggleAttachmentVisibility = () => {},
  onInspectImage,
  isHistoryExpanded = false,
  onToggleCommentHistory = () => {},
  showAssignee = false,
  onAssignToMe,
  enableInlineAccordion = false,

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
  amendPriority = "MEDIUM",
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
}: TicketCardProps) {
  const ticketAttachmentKey = `ticket:${ticket.id}`;
  const decryptedTicketImg = decryptedAttachments[ticketAttachmentKey];
  const isLoadingTicketImg = Boolean(loadingAttachmentKeys[ticketAttachmentKey]);
  const isTicketImgHidden = Boolean(hiddenAttachmentKeys[ticketAttachmentKey]);
  const commentCount = ticket.comments?.length || 0;
  const [isConfirmingCancel, setIsConfirmingCancel] = useState(false);
  const slaStatus = computeTicketSlaStatus(ticket);

  return (
    <Card
      id={`ticket-${ticket.id}`}
      className={`overflow-hidden transition-all duration-150 ts-card ${getTicketCardBorderClasses(
        {
          isHighlighted,
          isViewed,
          status: ticket.status,
          priority: ticket.priority,
          isSlaBreached: slaStatus.isBreached,
          isSlaWarning: slaStatus.isWarning,
        },
      )}`}
    >
      <TicketCardHeader
        ticket={ticket}
        isExpanded={isExpanded}
        isViewed={isViewed}
        onToggleExpand={onToggleExpand}
        showAssignee={showAssignee}
        onAssignToMe={onAssignToMe}
        decryptedAttachments={decryptedAttachments}
        onInspectImage={onInspectImage}
      />

      <AnimatePresence initial={false}>
        {enableInlineAccordion && isExpanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden"
          >
            <CardContent className="p-4 pt-3 border-t border-spruce-100 dark:border-spruce-800/80 space-y-4">
              {ticket.status === "NEEDS_INFO" && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>Follow-up requested:</strong> Support requested additional details or a screenshot on this ticket.
                  </span>
                  {!isAmending && onOpenAmend && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onOpenAmend(ticket, false)}
                      className="h-7 text-xs shrink-0"
                    >
                      Reply &amp; attach info
                    </Button>
                  )}
                </div>
              )}

              {ticket.status === "RESOLVED" && (
                <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>Marked resolved:</strong> Please confirm if your issue is fixed or re-open the ticket if you still need assistance.
                  </span>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {onConfirmResolution && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={isResolvingOrReopening}
                        onClick={() => onConfirmResolution(ticket.id)}
                        className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                      >
                        Confirm &amp; close ticket
                      </Button>
                    )}
                    {onReopenTicket && !ticket.csatRating && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isResolvingOrReopening}
                        onClick={() => onReopenTicket(ticket.id)}
                        className="h-7 text-xs border-spruce-300 dark:border-spruce-700 hover:bg-spruce-100 dark:hover:bg-spruce-800"
                      >
                        Not fixed (re-open)
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {ticket.status === "CLOSED" &&
                !ticket.csatRating &&
                !ticket.comments?.some((c) =>
                  c.content?.startsWith("[CUSTOMER CANCELLED]"),
                ) &&
                onReopenTicket && (
                  <div className="p-3 rounded-lg bg-spruce-50/80 dark:bg-spruce-900/60 border border-spruce-200 dark:border-spruce-800 flex items-center justify-between gap-3 text-xs">
                    <span className="text-spruce-600 dark:text-spruce-400">
                      This ticket is closed. If your issue persists, you may reopen it.
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isResolvingOrReopening}
                      onClick={() => onReopenTicket(ticket.id)}
                      className="h-7 text-xs"
                    >
                      Re-open ticket
                    </Button>
                  </div>
                )}

              {ticket.status === "OPEN" && onCancelTicket && (
                <div className="p-2.5 rounded-lg border border-spruce-200 dark:border-spruce-800 bg-white/60 dark:bg-spruce-900/30 flex items-center justify-between gap-3 text-xs">
                  <span className="text-spruce-600 dark:text-spruce-400">
                    Waiting for support engineer assignment.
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

              {(ticket.status === "RESOLVED" || ticket.status === "CLOSED") &&
                !ticket.comments?.some((c) =>
                  c.content?.startsWith("[CUSTOMER CANCELLED]"),
                ) && (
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
                )}

              <div className="p-3.5 rounded-lg bg-spruce-50/70 dark:bg-spruce-900/50 border border-spruce-200 dark:border-spruce-800 space-y-2">
                <div className="flex items-center justify-between text-xs text-spruce-600 dark:text-spruce-400">
                  <span className="font-semibold text-spruce-800 dark:text-spruce-200">
                    Initial ticket report
                  </span>
                  <span>
                    Reported by {ticket.creator?.fullName || "Customer"} · {formatTicketDate(ticket.createdAt)}
                  </span>
                </div>
                <ExpandableText
                  text={ticket.description}
                  maxChars={220}
                  maxLines={4}
                  className="text-sm text-spruce-900 dark:text-spruce-100 leading-relaxed"
                />

                {ticket.hasAttachment && (
                  <TicketAttachmentPreview
                    attachmentName={ticket.attachmentName}
                    attachmentOriginalSize={ticket.attachmentOriginalSize}
                    decryptedImage={decryptedTicketImg}
                    isLoading={isLoadingTicketImg}
                    isHidden={isTicketImgHidden}
                    onToggleVisibility={() =>
                      onToggleAttachmentVisibility(ticketAttachmentKey)
                    }
                    onClickPreview={onInspectImage || (() => {})}
                  />
                )}
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <p className="font-semibold text-spruce-700 dark:text-spruce-300">
                    Activity &amp; comments ({commentCount})
                  </p>
                  {ticket.status !== "CLOSED" && !isAmending && onOpenAmend && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenAmend(ticket, false)}
                        className="text-xs text-spruce-700 dark:text-spruce-300 hover:underline font-medium"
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
                  isHistoryExpanded={isHistoryExpanded}
                  onToggleHistory={onToggleCommentHistory}
                  decryptedAttachments={decryptedAttachments}
                  loadingAttachmentKeys={loadingAttachmentKeys}
                  hiddenAttachmentKeys={hiddenAttachmentKeys}
                  onToggleAttachmentVisibility={onToggleAttachmentVisibility}
                  onInspectImage={onInspectImage || (() => {})}
                />
              </div>

              <AnimatePresence initial={false}>
                {isAmending && onCancelAmend && onSubmitAmend && (
                  <motion.div
                    key="amendment-container"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                    className="overflow-hidden"
                  >
                    <TicketAmendmentForm
                      ticket={ticket}
                      showFieldEdit={showFieldEdit}
                      setShowFieldEdit={setShowFieldEdit as any}
                      amendTitle={amendTitle}
                      setAmendTitle={setAmendTitle as any}
                      amendDescription={amendDescription}
                      setAmendDescription={setAmendDescription as any}
                      amendPriority={amendPriority}
                      setAmendPriority={setAmendPriority as any}
                      amendNote={amendNote}
                      setAmendNote={setAmendNote as any}
                      amendAttachment={amendAttachment}
                      setAmendAttachment={setAmendAttachment as any}
                      onFileChange={onAmendFileChange as any}
                      onCancel={onCancelAmend}
                      onSubmit={onSubmitAmend}
                      isSubmitting={isSubmittingAmend}
                      isPreparingImage={isPreparingAmendImage}
                      error={amendError}
                    />
                  </motion.div>
                )}
              </AnimatePresence>
            </CardContent>
          </motion.div>
        )}
      </AnimatePresence>
    </Card>
  );
}
