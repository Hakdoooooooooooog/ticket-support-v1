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
        <p className="text-[11px] sm:text-xs font-semibold text-spruce-700 dark:text-spruce-300 truncate">
          Active tickets
        </p>
        <div className="mt-1.5 sm:mt-2 flex items-baseline gap-2">
          <span
            suppressHydrationWarning
            className="text-xl sm:text-3xl font-extrabold font-mono tabular-nums text-spruce-950 dark:text-white"
          >
            {metrics.active}
          </span>
        </div>
      </div>

      {/* 2. Waiting on you */}
      <div
        className={`ts-card p-3 sm:p-4 border-l-4 ${
          metrics.actionNeeded > 0
            ? "border-l-amber-500 dark:border-l-amber-400"
            : "border-l-spruce-300 dark:border-l-spruce-700"
        }`}
      >
        <p className="text-[11px] sm:text-xs font-semibold text-spruce-700 dark:text-spruce-300 truncate">
          Waiting on you
        </p>
        <div className="mt-1.5 sm:mt-2 flex items-baseline gap-2">
          <span
            suppressHydrationWarning
            className="text-xl sm:text-3xl font-extrabold font-mono tabular-nums text-spruce-950 dark:text-white"
          >
            {metrics.actionNeeded}
          </span>
        </div>
        {metrics.actionNeeded > 0 && (
          <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300 font-medium truncate">
            Needs reply or rating
          </p>
        )}
      </div>

      {/* 3. Solved */}
      <div className="ts-card p-3 sm:p-4 border-l-4 border-l-emerald-600 dark:border-l-emerald-400">
        <p className="text-[11px] sm:text-xs font-semibold text-spruce-700 dark:text-spruce-300 truncate">
          Solved
        </p>
        <div className="mt-1.5 sm:mt-2 flex items-baseline gap-2">
          <span
            suppressHydrationWarning
            className="text-xl sm:text-3xl font-extrabold font-mono tabular-nums text-spruce-950 dark:text-white"
          >
            {metrics.resolved}
          </span>
        </div>
      </div>

      {/* 4. Instant answers */}
      <button
        type="button"
        onClick={() => setActiveTab("knowledge-base")}
        className="ts-card ts-card-interactive p-3 sm:p-4 border-l-4 border-l-indigo-600 dark:border-l-indigo-400 text-left w-full"
      >
        <p className="text-[11px] sm:text-xs font-semibold text-spruce-700 dark:text-spruce-300 truncate">
          Instant answers
        </p>
        <div className="mt-1.5 sm:mt-2 flex items-baseline gap-2">
          <span
            suppressHydrationWarning
            className="text-xl sm:text-3xl font-extrabold font-mono tabular-nums text-spruce-950 dark:text-white"
          >
            {deflectionCount}
          </span>
        </div>
        <p className="mt-1 text-[11px] text-spruce-500 dark:text-spruce-400 truncate">
          Solved without a ticket
        </p>
      </button>
    </div>
  );
}
