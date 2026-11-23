"use client";

import { useState, type SubmitEvent } from "react";
import { AlertTriangle, X } from "lucide-react";
import { Button } from "@ui/button";
import { Textarea } from "@ui/textarea";
import { PriorityTag } from "@ui/badge";
import { Ticket } from "./ticket-types";

const OVERRIDE_REASON_MIN_LENGTH = 15;

export interface EscalationOverrideModalProps {
  isOpen: boolean;
  ticket: Ticket | null;
  targetPriority: Ticket["priority"] | null;
  onConfirm: (overrideReason: string) => void;
  onCancel: () => void;
}

export function EscalationOverrideModal({
  isOpen,
  ticket,
  targetPriority,
  onConfirm,
  onCancel,
}: EscalationOverrideModalProps) {
  const [reason, setReason] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);

  if (!isOpen || !ticket || !targetPriority) {
    return null;
  }

  const trimmedReason = reason.trim();
  const canSubmit =
    acknowledged && trimmedReason.length >= OVERRIDE_REASON_MIN_LENGTH;

  const handleSubmit = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canSubmit) return;
    onConfirm(trimmedReason);
    setReason("");
    setAcknowledged(false);
  };

  const handleClose = () => {
    setReason("");
    setAcknowledged(false);
    onCancel();
  };

  return (
    <div
      className="fixed inset-0 z-70 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="escalation-override-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-amber-300 dark:border-amber-700/80 bg-white dark:bg-spruce-900 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-spruce-200 dark:border-spruce-800 flex items-center justify-between gap-3 bg-amber-50/70 dark:bg-amber-950/40">
          <div className="flex items-center gap-2.5">
            <div className="size-8 rounded-lg bg-amber-100 dark:bg-amber-900/70 flex items-center justify-center shrink-0">
              <AlertTriangle className="size-4 text-amber-700 dark:text-amber-300" />
            </div>
            <div>
              <h3
                id="escalation-override-modal-title"
                className="text-sm font-bold text-spruce-950 dark:text-white"
              >
                Confirm Escalation Override
              </h3>
              <p className="text-[11px] text-amber-800 dark:text-amber-300">
                Audited administrative action
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close escalation override dialog"
            className="p-1 rounded-md text-spruce-500 hover:text-spruce-900 dark:hover:text-white cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <div className="p-3 rounded-lg border border-spruce-200 dark:border-spruce-800 bg-spruce-50/70 dark:bg-spruce-950/60 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-spruce-600 dark:text-spruce-400 font-medium">
                Priority downgrade
              </span>
              <div className="flex items-center gap-1.5">
                <PriorityTag priority={ticket.priority} size="sm" />
                <span className="text-spruce-400">→</span>
                <PriorityTag priority={targetPriority} size="sm" />
              </div>
            </div>
            {ticket.autoEscalated && (
              <p className="text-[11px] text-amber-800 dark:text-amber-300">
                This ticket was automatically escalated
                {ticket.escalationReason
                  ? ` (${ticket.escalationReason})`
                  : " due to SLA escalation policy"}
                .
              </p>
            )}
            <p className="text-[11px] text-spruce-600 dark:text-spruce-400 leading-relaxed">
              Downgrading recalculates SLA deadlines using the lower target
              priority and records a permanent{" "}
              <span className="font-semibold">ESCALATION_OVERRIDE</span> audit
              entry.
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="escalation-override-reason"
                className="font-semibold text-spruce-900 dark:text-spruce-100"
              >
                Justification (min {OVERRIDE_REASON_MIN_LENGTH} characters)
              </label>
              <span className="text-[11px] text-spruce-500 tabular-nums">
                {trimmedReason.length}/{OVERRIDE_REASON_MIN_LENGTH} chars
              </span>
            </div>
            <Textarea
              id="escalation-override-reason"
              rows={3}
              maxLength={400}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why lowering priority / overriding escalation is warranted (e.g., duplicate urgency report, customer clarified non-blocking impact)..."
              className="text-xs bg-white dark:bg-spruce-950"
              required
            />
          </div>

          <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-spruce-200 dark:border-spruce-800 bg-spruce-50/40 dark:bg-spruce-950/30 cursor-pointer">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(e) => setAcknowledged(e.target.checked)}
              className="size-4 mt-0.5 rounded border-spruce-300 text-spruce-600 focus:ring-spruce-500 cursor-pointer"
            />
            <span className="text-[11px] text-spruce-700 dark:text-spruce-300 leading-relaxed">
              I confirm this priority override is intentional and understand SLA
              deadlines and escalation history will be updated.
            </span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleClose}
              className="h-8 text-xs"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="destructive"
              size="sm"
              disabled={!canSubmit}
              className="h-8 text-xs font-semibold"
            >
              Confirm Override
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
