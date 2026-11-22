'use client';

import { CardHeader, CardTitle } from '@ui/card';
import {
  StatusTag,
  PriorityTag,
  DepartmentTag,
  SlaTag,
  Badge,
} from '@ui/badge';
import {
  formatShortTicketId,
  formatTicketDate,
  formatRelativeTime,
  getUserInitial,
  getUserDisplayName,
  countTicketAttachments,
  DecryptedAttachmentResult,
} from '@lib/helpers';
import {
  Zap,
  Star,
  ChevronRight,
  User,
  Paperclip,
} from 'lucide-react';
import type { Ticket } from './ticket-types';

export interface TicketCardHeaderProps {
  ticket: Ticket;
  isExpanded?: boolean;
  isViewed?: boolean;
  onToggleExpand: (id: string) => void;
  showAssignee?: boolean;
  onAssignToMe?: () => void;
  decryptedAttachments?: Record<string, DecryptedAttachmentResult>;
  onInspectImage?: (payload: DecryptedAttachmentResult) => void;
}

export function getTicketCardBorderClasses({
  isHighlighted = false,
  isViewed = false,
  status,
}: {
  isHighlighted?: boolean;
  isViewed?: boolean;
  status?: Ticket['status'];
}): string {
  if (isHighlighted) {
    return 'ring-2 ring-spruce-400 dark:ring-spruce-300 shadow-md';
  }
  if (status === 'NEEDS_INFO') {
    return 'border-amber-300/80 dark:border-amber-700/80 bg-amber-500/[0.02] hover:border-amber-400';
  }
  if (!isViewed) {
    return 'border-spruce-300 dark:border-spruce-700 bg-white dark:bg-spruce-900/90 shadow-2xs';
  }
  return 'border-spruce-200/80 dark:border-spruce-800/80 bg-white/70 dark:bg-spruce-950/40 hover:bg-white dark:hover:bg-spruce-900/50';
}

export function TicketCardHeader({
  ticket,
  isExpanded = false,
  isViewed = true,
  onToggleExpand,
  showAssignee = false,
  onAssignToMe,
  decryptedAttachments = {},
  onInspectImage,
}: TicketCardHeaderProps) {
  const attachmentCount = countTicketAttachments(ticket);

  // Gather previewable images for this ticket
  const previewImages: DecryptedAttachmentResult[] = [];
  const ticketImg =
    decryptedAttachments[`${ticket.id}_ticket`] ||
    decryptedAttachments[`ticket:${ticket.id}`];
  if (ticketImg?.dataUrl) {
    previewImages.push(ticketImg);
  }
  if (ticket.comments?.length) {
    for (const c of ticket.comments) {
      const commentImg =
        decryptedAttachments[`${ticket.id}_comment_${c.id}`] ||
        decryptedAttachments[`comment:${c.id}`];
      if (commentImg?.dataUrl) {
        previewImages.push(commentImg);
      }
    }
  }

  return (
    <CardHeader className="p-0">
      <div
        onClick={() => onToggleExpand(ticket.id)}
        className="w-full p-3.5 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-3.5 rounded-xl hover:bg-spruce-50/50 dark:hover:bg-spruce-900/40 transition-colors cursor-pointer select-none"
      >
        {/* Left Side: Unread dot + Title + ID + Metadata */}
        <div className="flex items-start gap-2.5 sm:gap-3 min-w-0 flex-1">
          {/* Subtle unread accent dot */}
          {!isViewed ? (
            <span
              className="size-2 rounded-full bg-blue-600 dark:bg-blue-400 mt-1.5 sm:mt-2 shrink-0 ring-4 ring-blue-500/10"
              title="Unread updates"
            />
          ) : (
            <span className="size-2 rounded-full bg-transparent mt-1.5 sm:mt-2 shrink-0" />
          )}

          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-mono font-medium px-1.5 py-0.5 rounded ts-tag-outline shrink-0">
                {formatShortTicketId(ticket.id)}
              </span>

              <CardTitle
                className={`text-sm sm:text-base transition-colors line-clamp-2 sm:truncate ${
                  !isViewed
                    ? 'font-bold text-spruce-950 dark:text-white'
                    : 'font-medium text-spruce-800 dark:text-spruce-200'
                }`}
              >
                {ticket.title}
              </CardTitle>
            </div>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-spruce-500 dark:text-spruce-400">
              <span>{ticket.creator?.fullName || 'Customer'}</span>
              <span>·</span>
              <span>{formatRelativeTime(ticket.updatedAt || ticket.createdAt)}</span>

              {/* Inline Image Thumbnail Strip */}
              {previewImages.length > 0 && (
                <>
                  <span>·</span>
                  <div
                    className="inline-flex items-center gap-1.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {previewImages.slice(0, 3).map((img, idx) => (
                      <img
                        key={idx}
                        src={img.dataUrl}
                        alt="attachment preview"
                        onClick={() => onInspectImage && onInspectImage(img)}
                        className="size-6 rounded-md object-cover ring-1 ring-black/10 dark:ring-white/10 hover:opacity-80 transition-opacity cursor-pointer shrink-0"
                        title={img.fileName || 'View attachment'}
                      />
                    ))}
                    {previewImages.length > 3 && (
                      <span className="text-[10px] font-mono font-semibold px-1 rounded bg-spruce-100 dark:bg-spruce-800 text-spruce-600 dark:text-spruce-300">
                        +{previewImages.length - 3}
                      </span>
                    )}
                  </div>
                </>
              )}

              {/* Assignee Avatar Chip */}
              {showAssignee && (
                <>
                  <span>·</span>
                  {ticket.assignee ? (
                    <span
                      className="inline-flex items-center gap-1.5 font-medium text-spruce-700 dark:text-spruce-300 min-w-0 max-w-[200px]"
                      title={getUserDisplayName(ticket.assignee as any)}
                    >
                      <span className="size-4 rounded-full bg-spruce-200 dark:bg-spruce-700 flex items-center justify-center text-[9px] font-bold shrink-0">
                        {getUserInitial(ticket.assignee as any)}
                      </span>
                      <span className="truncate">{getUserDisplayName(ticket.assignee as any)}</span>
                    </span>
                  ) : (
                    onAssignToMe && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAssignToMe();
                        }}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700/80 transition-colors cursor-pointer"
                      >
                        Claim
                      </button>
                    )
                  )}
                </>
              )}

              {typeof ticket.csatRating === 'number' && (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                    <Star className="size-3 fill-emerald-500 text-emerald-500" />
                    {ticket.csatRating}.0
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right Side: Semantic Tags + Sla + Chevron */}
        <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto sm:shrink-0 pt-2 sm:pt-0 border-t border-spruce-100/70 dark:border-spruce-800/60 sm:border-0">
          {ticket.autoEscalated && (
            <Badge
              variant="destructive"
              size="sm"
              icon={<Zap className="size-3" />}
              title={ticket.escalationReason || 'Auto-escalated by high-severity keyword match'}
            >
              Auto-escalated
            </Badge>
          )}

          <SlaTag ticket={ticket} size="sm" />
          <DepartmentTag department={ticket.department} size="sm" />
          <PriorityTag priority={ticket.priority} size="sm" />
          <StatusTag status={ticket.status} size="sm" />

          <ChevronRight className="size-4 text-spruce-400 dark:text-spruce-500 ml-1 hidden sm:block" />
        </div>
      </div>
    </CardHeader>
  );
}
