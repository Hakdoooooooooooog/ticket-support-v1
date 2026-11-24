"use client";

import { Clock, PauseCircle, CheckCircle2, AlertTriangle } from "lucide-react";
import { SlaTag } from "@ui/badge";
import {
  computeTicketSlaStatus,
  formatRelativeTime,
  formatTicketDateTime,
} from "@lib/helpers";
import type { Ticket } from "./ticket-types";

export interface TicketProgressTrackerProps {
  ticket: Ticket;
  currentUserRole?: "ADMIN" | "AGENT" | "CUSTOMER";
}

function getNextOwnerLabel(
  ticket: Ticket,
  isCustomerCancelled: boolean,
  role?: "ADMIN" | "AGENT" | "CUSTOMER",
): { text: string; toneClass: string } {
  if (isCustomerCancelled) {
    return {
      text: "Cancelled",
      toneClass: "ts-tag-neutral",
    };
  }
  if (ticket.status === "CLOSED") {
    return {
      text: "Completed",
      toneClass: "ts-tag-success",
    };
  }
  if (ticket.status === "RESOLVED") {
    return {
      text: role === "CUSTOMER" ? "Ready to confirm" : "Awaiting customer confirmation",
      toneClass: "ts-tag-success",
    };
  }
  if (ticket.status === "NEEDS_INFO") {
    return {
      text: role === "CUSTOMER" ? "Your reply needed" : "Awaiting customer reply",
      toneClass: "ts-tag-pending",
    };
  }
  if (!ticket.assigneeId) {
    return {
      text: "Queued for assignment",
      toneClass: "ts-tag-submitted",
    };
  }
  return {
    text: "Support reviewing",
    toneClass: "ts-tag-progress",
  };
}

export function TicketProgressTracker({
  ticket,
  currentUserRole,
}: TicketProgressTrackerProps) {
  const slaStatus = computeTicketSlaStatus(ticket);
  const isCustomerCancelled = Boolean(
    ticket.comments?.some((c) => c.content?.startsWith("[CUSTOMER CANCELLED]")),
  );

  const stepIndex =
    ticket.status === "CLOSED"
      ? 3
      : ticket.status === "RESOLVED"
        ? 2
        : ticket.status === "IN_PROGRESS" || ticket.status === "NEEDS_INFO"
          ? 1
          : 0;

  const activeStageLabel =
    ticket.status === "NEEDS_INFO" ? "Needs info" : "In progress";

  const steps: Array<{ key: string; label: string }> = [
    { key: "OPEN", label: "Open" },
    { key: "IN_PROGRESS", label: activeStageLabel },
    { key: "RESOLVED", label: "Resolved" },
    { key: "CLOSED", label: isCustomerCancelled ? "Cancelled" : "Closed" },
  ];

  const slaBarColorClass = slaStatus.isBreached
    ? "bg-rose-500"
    : slaStatus.isWarning
      ? "bg-amber-500"
      : slaStatus.isPaused
        ? "bg-amber-400"
        : slaStatus.isMet
          ? "bg-emerald-500"
          : "bg-spruce-700 dark:bg-spruce-400";

  const nextOwner = getNextOwnerLabel(
    ticket,
    isCustomerCancelled,
    currentUserRole,
  );

  const isCustomer = currentUserRole === "CUSTOMER";
  const hasPublicComment = (ticket.comments?.length ?? 0) > 0;
  const visibleFirstResponseText =
    slaStatus.firstResponseText &&
    (!isCustomer ||
      hasPublicComment ||
      !slaStatus.firstResponseText.toLowerCase().includes("first reply sent"))
      ? slaStatus.firstResponseText
      : null;

  const headlineText = isCustomerCancelled
    ? "Request cancelled before resolution"
    : slaStatus.isResolved
      ? slaStatus.targetResolutionText
      : slaStatus.isPaused
        ? isCustomer
          ? "Waiting on your reply"
          : "SLA paused while awaiting customer details"
        : slaStatus.hasSla
          ? `Target resolution: ${slaStatus.targetResolutionText}`
          : `Updated ${formatRelativeTime(ticket.updatedAt)}`;

  return (
    <div
      data-testid="unified-ticket-progress"
      className="p-3.5 rounded-xl border border-spruce-200/80 dark:border-spruce-800/80 bg-spruce-50/60 dark:bg-spruce-950/40 space-y-3 text-xs"
    >
      {/* Top row: Unified Lifecycle + Deadline header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 font-semibold text-spruce-900 dark:text-spruce-100">
          {slaStatus.isBreached ? (
            <AlertTriangle className="size-4 shrink-0 text-rose-500" />
          ) : slaStatus.isPaused ? (
            <PauseCircle className="size-4 shrink-0 text-amber-500" />
          ) : slaStatus.isMet ? (
            <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
          ) : (
            <Clock className="size-4 shrink-0 text-spruce-500" />
          )}
          <span className="truncate">{headlineText}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!isCustomer && (
            <span
              className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${nextOwner.toneClass}`}
            >
              {nextOwner.text}
            </span>
          )}
          {slaStatus.hasSla && !isCustomerCancelled && !isCustomer && (
            <SlaTag ticket={ticket} size="sm" />
          )}
        </div>
      </div>

      {/* Combined 4-stage lifecycle + SLA progress segments */}
      <div className="grid grid-cols-4 gap-1.5">
        {steps.map((step, idx) => {
          const isDone = idx < stepIndex;
          const isCurrent = idx === stepIndex;
          const isActiveOpenOrWork = isCurrent && idx < 2;
          const fillPercent = isDone
            ? 100
            : isCurrent
              ? isActiveOpenOrWork && slaStatus.hasSla
                ? Math.max(12, Math.min(100, slaStatus.healthPercent))
                : 100
              : 0;

          return (
            <div key={step.key} className="space-y-1">
              <div className="h-1.5 rounded-full bg-spruce-200/80 dark:bg-spruce-800 overflow-hidden">
                {fillPercent > 0 && (
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isDone
                        ? "bg-spruce-700 dark:bg-spruce-400"
                        : isCurrent
                          ? slaBarColorClass
                          : ""
                    }`}
                    style={{ width: `${fillPercent}%` }}
                  />
                )}
              </div>
              <div
                className={`text-[11px] truncate ${
                  isCurrent
                    ? "font-semibold text-spruce-900 dark:text-spruce-100"
                    : "text-spruce-500 dark:text-spruce-400"
                }`}
              >
                {step.label}
              </div>
            </div>
          );
        })}
      </div>

      {/* Bottom SLA milestone & pause/reopen metadata */}
      {!isCustomerCancelled && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-spruce-500 dark:text-spruce-400">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
            {visibleFirstResponseText && (
              <span>{visibleFirstResponseText}</span>
            )}
            {!isCustomer && (ticket.slaPauseCount ?? 0) > 0 && (
              <span>· Pauses used: {ticket.slaPauseCount}/2</span>
            )}
            {!isCustomer && (ticket.reopenCount ?? 0) > 0 && (
              <span>· Reopened: {ticket.reopenCount}/2</span>
            )}
          </div>
          {slaStatus.targetDueAtIso && !slaStatus.isResolved && (
            <span className="font-mono">
              Deadline: {formatTicketDateTime(slaStatus.targetDueAtIso)}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
