'use client';

import { motion, AnimatePresence } from 'framer-motion';
import { Badge } from '@ui/badge';
import { Button } from '@ui/button';
import { ExpandableText } from '@ui/expandable-text';
import {
  DISPLAY_TIMEZONE_LABEL,
  formatCommentTime,
  formatTicketDateTime,
  formatByteSize,
  parseTimelineComment,
  DecryptedAttachmentResult,
} from '@lib/helpers';
import { TicketComment } from './ticket-types';

export interface TicketCommentThreadProps {
  comments?: TicketComment[];
  ticketId: string;
  isHistoryExpanded: boolean;
  onToggleHistory: (ticketId: string) => void;
  decryptedAttachments: Record<string, DecryptedAttachmentResult>;
  loadingAttachmentKeys: Record<string, boolean>;
  hiddenAttachmentKeys: Record<string, boolean>;
  onToggleAttachmentVisibility: (key: string) => void;
  onInspectImage: (payload: DecryptedAttachmentResult) => void;
}

export function TicketCommentThread({
  comments = [],
  ticketId,
  isHistoryExpanded,
  onToggleHistory,
  decryptedAttachments,
  loadingAttachmentKeys,
  hiddenAttachmentKeys,
  onToggleAttachmentVisibility,
  onInspectImage,
}: TicketCommentThreadProps) {
  if (comments.length === 0) {
    return (
      <p className="text-xs text-spruce-400 italic py-1">
        No replies yet.
      </p>
    );
  }

  const RECENT_VISIBLE_COUNT = 3;
  const hasMultiple = comments.length > 1;
  const hasEarlierComments = comments.length > RECENT_VISIBLE_COUNT;
  const earlierComments = hasEarlierComments
    ? comments.slice(0, -RECENT_VISIBLE_COUNT)
    : [];
  const recentComments = comments.slice(-RECENT_VISIBLE_COUNT);

  const renderCommentCard = (comment: TicketComment, isLatest = false) => {
    const parsed = parseTimelineComment(comment.content);
    const commentAttachmentKey = `comment:${comment.id}`;
    const altCommentKey = `${ticketId}_comment_${comment.id}`;
    const decryptedCommentImg =
      decryptedAttachments[commentAttachmentKey] ||
      decryptedAttachments[altCommentKey];
    const isLoadingCommentImg =
      Boolean(loadingAttachmentKeys[commentAttachmentKey]) ||
      Boolean(loadingAttachmentKeys[altCommentKey]);
    const isCommentImgHidden =
      Boolean(hiddenAttachmentKeys[commentAttachmentKey]) ||
      Boolean(hiddenAttachmentKeys[altCommentKey]);

    const cardTone = comment.isInternal
      ? 'bg-amber-50 dark:bg-amber-500/10 border-dashed border-amber-400/70 text-amber-950 dark:text-amber-100'
      : parsed.kind === 'FOLLOW_UP' || parsed.kind === 'REOPENED'
        ? 'bg-amber-500/10 border-amber-500/30 text-amber-950 dark:text-amber-200'
        : parsed.kind === 'CANCELLED'
          ? 'bg-rose-50/70 dark:bg-rose-950/25 border-rose-200/80 dark:border-rose-900/60 text-rose-950 dark:text-rose-200'
          : parsed.kind === 'CONFIRMED'
            ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200/80 dark:border-emerald-900/60 text-emerald-950 dark:text-emerald-200'
            : parsed.kind === 'AMENDMENT' || parsed.kind === 'CUSTOMER_REPLY'
              ? 'bg-spruce-100/70 dark:bg-spruce-900/60 border-spruce-300 dark:border-spruce-700/80 text-spruce-950 dark:text-spruce-100'
              : 'bg-white dark:bg-spruce-900/40 border-spruce-200/90 dark:border-spruce-800 text-spruce-950 dark:text-spruce-200';

    const pillVariant =
      parsed.kind === 'FOLLOW_UP' || parsed.kind === 'REOPENED' || parsed.kind === 'HANDOFF' || parsed.kind === 'OVERRIDE'
        ? 'pending'
        : parsed.kind === 'CANCELLED'
          ? 'failed'
          : parsed.kind === 'CONFIRMED'
            ? 'success'
            : parsed.kind === 'AMENDMENT'
              ? 'progress'
              : 'neutral';

    return (
      <div key={comment.id} className={`p-3 rounded-lg border text-xs space-y-2 ${cardTone}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-spruce-900 dark:text-white">
              {comment.author?.fullName || 'Support'}
            </span>
            {comment.author?.role && (
              <span className="text-[11px] text-spruce-600 dark:text-spruce-400 font-normal">
                ({comment.author.role.toLowerCase()})
              </span>
            )}
            {comment.isInternal ? (
              <Badge variant="pending" className="text-[10px] py-0 px-1.5">
                {parsed.kind === 'HANDOFF' || parsed.kind === 'OVERRIDE'
                  ? parsed.badgeLabel
                  : 'Internal'}
              </Badge>
            ) : parsed.kind !== 'NOTE' ? (
              <Badge variant={pillVariant} className="text-[10px] py-0 px-1.5">
                {parsed.badgeLabel}
              </Badge>
            ) : null}
            {isLatest && hasMultiple && (
              <Badge
                variant="outline"
                className="text-[9px] py-0 px-1.5 font-semibold border-spruce-300 dark:border-spruce-700 bg-spruce-100/70 dark:bg-spruce-800/60 text-spruce-800 dark:text-spruce-200"
              >
                Latest
              </Badge>
            )}
          </div>
          <span
            className="text-[11px] text-spruce-500 dark:text-spruce-400"
            title={`${formatTicketDateTime(comment.createdAt)} (${DISPLAY_TIMEZONE_LABEL})`}
          >
            {formatCommentTime(comment.createdAt)}
          </span>
        </div>

        <ExpandableText
          text={parsed.cleanText}
          maxChars={220}
          maxLines={4}
          className="text-spruce-800 dark:text-spruce-200 leading-relaxed"
        />

        {/* Attachment linked to comment */}
        {comment.hasAttachment && (
          <div className="p-2.5 rounded-md bg-white/80 dark:bg-spruce-950/70 border border-spruce-200/80 dark:border-spruce-800 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-medium text-spruce-800 dark:text-spruce-200">
                  {comment.attachmentName || 'attachment.webp'}
                </span>
                {comment.attachmentOriginalSize && (
                  <span className="text-spruce-500 dark:text-spruce-400">
                    ({formatByteSize(comment.attachmentOriginalSize)})
                  </span>
                )}
              </div>
              {decryptedCommentImg ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onToggleAttachmentVisibility(commentAttachmentKey)}
                  className="h-7 text-xs"
                >
                  {isCommentImgHidden ? 'Show Image' : 'Hide Image'}
                </Button>
              ) : (
                <span className="text-[11px] text-spruce-400">
                  {isLoadingCommentImg ? 'Decrypting image...' : ''}
                </span>
              )}
            </div>

            {decryptedCommentImg && !isCommentImgHidden && (
              <div className="pt-1 max-w-full overflow-hidden">
                <img
                  src={decryptedCommentImg.dataUrl}
                  alt={decryptedCommentImg.fileName}
                  onClick={() => onInspectImage(decryptedCommentImg)}
                  title="Click to inspect full-size image"
                  className="max-h-48 sm:max-h-56 max-w-full rounded-md border border-spruce-200 dark:border-spruce-700 object-contain cursor-zoom-in hover:opacity-95 transition-opacity"
                />
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-2">
      {hasEarlierComments && (
        <div className="flex items-center justify-between">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onToggleHistory(ticketId)}
            className="text-[11px] h-7 px-2 text-spruce-600 dark:text-spruce-400 hover:text-spruce-950 dark:hover:text-white"
          >
            {isHistoryExpanded
              ? `Hide ${earlierComments.length} earlier message${earlierComments.length > 1 ? 's' : ''}`
              : `Show ${earlierComments.length} earlier message${earlierComments.length > 1 ? 's' : ''}`}
          </Button>
        </div>
      )}

      <AnimatePresence initial={false}>
        {hasEarlierComments && isHistoryExpanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden space-y-2 pl-2 border-l-2 border-spruce-200 dark:border-spruce-800"
          >
            {earlierComments.map((c) => renderCommentCard(c, false))}
          </motion.div>
        )}
      </AnimatePresence>

      {recentComments.map((c, idx) =>
        renderCommentCard(c, idx === recentComments.length - 1),
      )}
    </div>
  );
}
