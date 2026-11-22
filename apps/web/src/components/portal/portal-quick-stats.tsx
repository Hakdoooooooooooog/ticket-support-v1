"use client";

import { useTicketsStore } from "@store/tickets.store";
import { usePortalStore } from "@store/portal.store";
import { useMemo } from "react";
import { Clock, AlertTriangle, CheckCircle2, Sparkles } from "lucide-react";

export function PortalQuickStats() {
  const { tickets, portalSummary } = useTicketsStore();
  const { deflectionCount, setActiveTab } = usePortalStore();

  const metrics = useMemo(() => {
    if (portalSummary) {
      return {
        active: portalSummary.active,
        actionNeeded: portalSummary.actionNeeded,
        resolved: portalSummary.resolvedAndClosed,
      };
    }

    let active = 0;
    let actionNeeded = 0;
    let resolved = 0;

    for (const ticket of tickets) {
      if (ticket.status === "OPEN" || ticket.status === "IN_PROGRESS") {
        active += 1;
      } else if (
        ticket.status === "NEEDS_INFO" ||
        (ticket.status === "RESOLVED" && !ticket.csatRating)
      ) {
        actionNeeded += 1;
      } else if (ticket.status === "RESOLVED" || ticket.status === "CLOSED") {
        resolved += 1;
      }
    }

    return { active, actionNeeded, resolved };
  }, [portalSummary, tickets]);

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
      {/* 1. Active tickets */}
      <div className="ts-card p-3 sm:p-4 border-l-4 border-l-blue-600 dark:border-l-blue-400">
        <div className="flex flex-col xs:flex-row xs:items-center justify-between gap-1">
          <p className="text-[11px] sm:text-xs font-semibold text-spruce-700 dark:text-spruce-300 truncate">
            Active tickets
          </p>
          <span className="ts-tag-progress text-[10px] px-1.5 py-0.5 rounded self-start xs:self-auto shrink-0">
            In queue
          </span>
        </div>
        <div className="mt-1.5 sm:mt-2 flex items-baseline gap-2">
          <span
            suppressHydrationWarning
            className="text-xl sm:text-3xl font-extrabold font-mono tabular-nums text-spruce-950 dark:text-white"
          >
            {metrics.active}
          </span>
        </div>
        <p
          suppressHydrationWarning
          className="mt-1 text-[11px] sm:text-xs text-spruce-500 dark:text-spruce-400 truncate"
        >
          {metrics.active === 1
            ? "1 active request"
            : `${metrics.active} active requests`}
        </p>
      </div>

      {/* 2. Waiting on you */}
      <div
        className={`ts-card p-3 sm:p-4 border-l-4 ${
          metrics.actionNeeded > 0
            ? "border-l-amber-500 dark:border-l-amber-400"
            : "border-l-spruce-300 dark:border-l-spruce-700"
        }`}
      >
        <div className="flex flex-col xs:flex-row xs:items-center justify-between gap-1">
          <p className="text-[11px] sm:text-xs font-semibold text-spruce-700 dark:text-spruce-300 truncate">
            Waiting on you
          </p>
          {metrics.actionNeeded > 0 ? (
            <span className="ts-tag-pending text-[10px] px-1.5 py-0.5 rounded font-semibold animate-pulse self-start xs:self-auto shrink-0">
              Needs reply
            </span>
          ) : (
            <span className="ts-tag-neutral text-[10px] px-1.5 py-0.5 rounded self-start xs:self-auto shrink-0">
              All clear
            </span>
          )}
        </div>
        <div className="mt-1.5 sm:mt-2 flex items-baseline gap-2">
          <span
            suppressHydrationWarning
            className="text-xl sm:text-3xl font-extrabold font-mono tabular-nums text-spruce-950 dark:text-white"
          >
            {metrics.actionNeeded}
          </span>
        </div>
        <p
          suppressHydrationWarning
          className="mt-1 text-[11px] sm:text-xs text-spruce-500 dark:text-spruce-400 truncate"
        >
          {metrics.actionNeeded > 0
            ? "Needs details or feedback"
            : "Nothing pending from you"}
        </p>
      </div>

      {/* 3. Solved */}
      <div className="ts-card p-3 sm:p-4 border-l-4 border-l-emerald-600 dark:border-l-emerald-400">
        <div className="flex flex-col xs:flex-row xs:items-center justify-between gap-1">
          <p className="text-[11px] sm:text-xs font-semibold text-spruce-700 dark:text-spruce-300 truncate">
            Solved
          </p>
          <span className="ts-tag-success text-[10px] px-1.5 py-0.5 rounded self-start xs:self-auto shrink-0">
            Completed
          </span>
        </div>
        <div className="mt-1.5 sm:mt-2 flex items-baseline gap-2">
          <span
            suppressHydrationWarning
            className="text-xl sm:text-3xl font-extrabold font-mono tabular-nums text-spruce-950 dark:text-white"
          >
            {metrics.resolved}
          </span>
        </div>
        <p
          suppressHydrationWarning
          className="mt-1 text-[11px] sm:text-xs text-spruce-500 dark:text-spruce-400 truncate"
        >
          <span className="hidden xs:inline">Completed successfully</span>
          <span className="xs:hidden">All resolved</span>
        </p>
      </div>

      {/* 4. Self-service resolved */}
      <div
        onClick={() => setActiveTab("knowledge-base")}
        className="ts-card ts-card-interactive p-3 sm:p-4 border-l-4 border-l-indigo-600 dark:border-l-indigo-400"
      >
        <div className="flex flex-col xs:flex-row xs:items-center justify-between gap-1">
          <p className="text-[11px] sm:text-xs font-semibold text-spruce-700 dark:text-spruce-300 truncate">
            Instant answers
          </p>
          <span className="ts-tag-submitted text-[10px] px-1.5 py-0.5 rounded font-semibold self-start xs:self-auto shrink-0">
            Self-resolved
          </span>
        </div>
        <div className="mt-1.5 sm:mt-2 flex items-baseline gap-2">
          <span
            suppressHydrationWarning
            className="text-xl sm:text-3xl font-extrabold font-mono tabular-nums text-spruce-950 dark:text-white"
          >
            {deflectionCount}
          </span>
        </div>
        <p className="mt-1 text-[11px] sm:text-xs text-indigo-700 dark:text-indigo-300 font-medium truncate">
          <span className="hidden sm:inline">Click to view knowledge base &rarr;</span>
          <span className="sm:hidden">Browse guides &rarr;</span>
        </p>
      </div>
    </div>
  );
}
