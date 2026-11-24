'use client';

import { CardHeader, CardTitle } from '@ui/card';
import { StatusTag } from '@ui/badge';
import {
  formatShortTicketId,
  formatRelativeTime,
  formatShortStaffName,
  getUserInitial,
  getUserDisplayName,
  computeTicketSlaStatus,
  DecryptedAttachmentResult,
} from '@lib/helpers';
import { ChevronRight, Clock, PauseCircle, CheckCircle2, AlertTriangle } from 'lucide-react';
import type { Ticket } from './ticket-types';

export interface TicketCardHeaderProps {
  ticket: Ticket;
  isExpanded?: boolean;
  isViewed?: boolean;
  onToggleExpand: (id: string) => void;
  showAssignee?: boolean;
  showCreator?: boolean;
  onAssignToMe?: () => void;
  decryptedAttachments?: Record<string, DecryptedAttachmentResult>;
  onInspectImage?: (payload: DecryptedAttachmentResult) => void;
}

export function getTicketCardBorderClasses({
  isHighlighted = false,
  isViewed = false,
  status,
  priority,
  isSlaBreached = false,
  isSlaWarning = false,
}: {
  isHighlighted?: boolean;
  isViewed?: boolean;
  status?: Ticket['status'];
  priority?: Ticket['priority'];
  isSlaBreached?: boolean;
  isSlaWarning?: boolean;
}): string {
  if (isHighlighted) {
    return 'border-l-4 border-l-spruce-600 dark:border-l-spruce-300 ring-2 ring-spruce-400 dark:ring-spruce-300 shadow-md';
  }

  if (status === 'RESOLVED' || status === 'CLOSED') {
    return 'border-l-4 border-l-emerald-500 border-spruce-200/80 dark:border-spruce-800/80 bg-white/75 dark:bg-spruce-950/40 hover:bg-white dark:hover:bg-spruce-900/50';
  }

  if (isSlaBreached || priority === 'URGENT') {
    return 'border-l-4 border-l-rose-500 border-rose-200/90 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/15 hover:border-rose-300 dark:hover:border-rose-800';
  }

  if (status === 'NEEDS_INFO' || isSlaWarning || priority === 'HIGH') {
    return 'border-l-4 border-l-amber-500 border-amber-200/80 dark:border-amber-800/60 bg-amber-50/30 dark:bg-amber-950/15 hover:border-amber-300 dark:hover:border-amber-700';
  }

  if (priority === 'MEDIUM') {
    return !isViewed
      ? 'border-l-4 border-l-spruce-600 dark:border-l-spruce-300 border-spruce-300 dark:border-spruce-700 bg-white dark:bg-spruce-900/90 shadow-2xs'
      : 'border-l-4 border-l-spruce-500 border-spruce-200/80 dark:border-spruce-800/80 bg-white/80 dark:bg-spruce-950/40 hover:bg-white dark:hover:bg-spruce-900/50';
  }

  return !isViewed
    ? 'border-l-4 border-l-slate-400 dark:border-l-slate-500 border-spruce-300 dark:border-spruce-700 bg-white dark:bg-spruce-900/90 shadow-2xs'
    : 'border-l-4 border-l-slate-300 dark:border-l-slate-600 border-spruce-200/80 dark:border-spruce-800/80 bg-white/75 dark:bg-spruce-950/40 hover:bg-white dark:hover:bg-spruce-900/50';
}

export function TicketCardHeader({
  ticket,
  isViewed = true,
  onToggleExpand,
  showAssignee = false,
  showCreator = true,
  onAssignToMe,
}: TicketCardHeaderProps) {
  const slaStatus = computeTicketSlaStatus(ticket);

  const progressColorClass = slaStatus.isBreached
    ? 'bg-rose-500'
    : slaStatus.isWarning
      ? 'bg-amber-500'
      : slaStatus.isMet
        ? 'bg-emerald-500'
        : slaStatus.isPaused
          ? 'bg-slate-400'
          : 'bg-spruce-600 dark:bg-spruce-300';

  const resolutionToneClass = slaStatus.isBreached
    ? 'text-rose-600 dark:text-rose-400 font-semibold'
    : slaStatus.isWarning
      ? 'text-amber-700 dark:text-amber-300 font-semibold'
      : slaStatus.isMet
        ? 'text-emerald-700 dark:text-emerald-400 font-medium'
        : slaStatus.isPaused
          ? 'text-amber-700 dark:text-amber-300 font-medium'
          : 'text-spruce-700 dark:text-spruce-200 font-medium';

  return (
    <CardHeader className="p-0">
      <div
        onClick={() => onToggleExpand(ticket.id)}
        className="w-full p-3.5 sm:p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 rounded-xl hover:bg-spruce-50/50 dark:hover:bg-spruce-900/40 transition-colors cursor-pointer select-none"
      >
        {/* Left Side: Unread dot + ID + Title + Requester & Assignee */}
        <div className="flex items-start gap-2.5 sm:gap-3 min-w-0 flex-1">
          {!isViewed ? (
            <span
              className="size-2 rounded-full bg-blue-600 dark:bg-blue-400 mt-1.5 sm:mt-2 shrink-0 ring-4 ring-blue-500/10"
              title="Unread updates"
            />
          ) : (
            <span className="size-2 rounded-full bg-transparent mt-1.5 sm:mt-2 shrink-0" />
          )}

          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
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

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-spruce-500 dark:text-spruce-400">
              {showCreator && (
                <>
                  <span>{ticket.creator?.fullName || 'Customer'}</span>
                  <span>·</span>
                </>
              )}
              <span>{formatRelativeTime(ticket.updatedAt || ticket.createdAt)}</span>

              {showAssignee && (
                <>
                  <span>·</span>
                  {ticket.assignee ? (
                    <span
                      className="inline-flex items-center gap-1.5 font-medium text-spruce-700 dark:text-spruce-300 min-w-0 max-w-[180px]"
                      title={getUserDisplayName(ticket.assignee as any)}
                    >
                      <span className="size-4 rounded-full bg-spruce-200 dark:bg-spruce-700 flex items-center justify-center text-[9px] font-bold shrink-0">
                        {getUserInitial(ticket.assignee as any)}
                      </span>
                      <span className="truncate">
                        {formatShortStaffName(getUserDisplayName(ticket.assignee as any))}
                      </span>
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
            </div>
          </div>
        </div>

        {/* Right Side: Single Status Pill + Target Resolution Readout + SLA Health Bar */}
        <div className="flex items-center justify-between sm:justify-end gap-2.5 sm:gap-3 w-full sm:w-auto sm:shrink-0 pt-2 sm:pt-0 border-t border-spruce-100/70 dark:border-spruce-800/60 sm:border-0">
          <div className="flex flex-col items-start sm:items-end gap-1 min-w-0 flex-1 sm:flex-initial sm:min-w-[140px]">
            <div className={`inline-flex items-center gap-1 text-[11px] leading-none max-w-full ${resolutionToneClass}`}>
              {slaStatus.isBreached ? (
                <AlertTriangle className="size-3 shrink-0" />
              ) : slaStatus.isPaused ? (
                <PauseCircle className="size-3 shrink-0" />
              ) : slaStatus.isMet ? (
                <CheckCircle2 className="size-3 shrink-0" />
              ) : (
                <Clock className="size-3 shrink-0" />
              )}
              <span className="truncate max-w-full sm:max-w-[200px]">
                {slaStatus.isBreached
                  ? `${slaStatus.remainingFormatted}`
                  : slaStatus.targetResolutionText}
              </span>
            </div>

            {!slaStatus.isMet && (
              <div
                className="w-24 sm:w-28 h-1.5 rounded-full bg-spruce-200/80 dark:bg-spruce-800 overflow-hidden"
                title={slaStatus.label}
              >
                <div
                  className={`h-full rounded-full transition-all duration-300 ${progressColorClass}`}
                  style={{ width: `${Math.max(6, slaStatus.healthPercent)}%` }}
                />
              </div>
            )}
          </div>

          <div className="shrink-0">
            <StatusTag status={ticket.status} size="sm" />
          </div>

          <ChevronRight className="size-4 text-spruce-400 dark:text-spruce-500 hidden sm:block" />
        </div>
      </div>
    </CardHeader>
  );
}
