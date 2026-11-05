"use client";

import { useTicketsStore } from "@store/tickets.store";
import { usePortalStore } from "@store/portal.store";
import { useMemo } from "react";
import { Clock, AlertTriangle, CheckCircle2, Sparkles } from "lucide-react";

export function PortalQuickStats() {
  const { tickets } = useTicketsStore();
  const { deflectionCount, setActiveTab } = usePortalStore();

  const metrics = useMemo(() => {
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
  }, [tickets]);

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      {/* 1. Active tickets */}
      <div className="ts-card p-3.5 sm:p-4 border-l-4 border-l-blue-600 dark:border-l-blue-400">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-spruce-700 dark:text-spruce-300">
            Active tickets
          </p>
          <span className="ts-tag-progress text-[10px] px-1.5 py-0.5 rounded">
            In queue
          </span>
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span
            suppressHydrationWarning
            className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-spruce-950 dark:text-white"
          >
            {metrics.active}
          </span>
        </div>
        <p
          suppressHydrationWarning
          className="mt-1 text-xs text-spruce-500 dark:text-spruce-400 truncate"
        >
          {metrics.active === 1
            ? "1 request in progress"
            : `${metrics.active} requests in progress`}
        </p>
      </div>

      {/* 2. Action needed */}
      <div
        className={`ts-card p-3.5 sm:p-4 border-l-4 ${
          metrics.actionNeeded > 0
            ? "border-l-amber-500 dark:border-l-amber-400"
            : "border-l-spruce-300 dark:border-l-spruce-700"
        }`}
      >
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-spruce-700 dark:text-spruce-300">
            Action needed
          </p>
          {metrics.actionNeeded > 0 && (
            <span className="ts-tag-pending text-[10px] px-1.5 py-0.5 rounded font-semibold animate-pulse">
              Needs input
            </span>
          )}
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span
            suppressHydrationWarning
            className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-spruce-950 dark:text-white"
          >
            {metrics.actionNeeded}
          </span>
        </div>
        <p
          suppressHydrationWarning
          className="mt-1 text-xs text-spruce-500 dark:text-spruce-400 truncate"
        >
          {metrics.actionNeeded > 0
            ? "Feedback / info requested"
            : "Queue clear and current"}
        </p>
      </div>

      {/* 3. Resolved & closed */}
      <div className="ts-card p-3.5 sm:p-4 border-l-4 border-l-emerald-600 dark:border-l-emerald-400">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-spruce-700 dark:text-spruce-300">
            Resolved &amp; closed
          </p>
          <span className="ts-tag-success text-[10px] px-1.5 py-0.5 rounded">
            Finished
          </span>
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span
            suppressHydrationWarning
            className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-spruce-950 dark:text-white"
          >
            {metrics.resolved}
          </span>
        </div>
        <p
          suppressHydrationWarning
          className="mt-1 text-xs text-spruce-500 dark:text-spruce-400 truncate"
        >
          Completed successfully
        </p>
      </div>

      {/* 4. Self-service resolved */}
      <div
        onClick={() => setActiveTab("knowledge-base")}
        className="ts-card ts-card-interactive p-3.5 sm:p-4 border-l-4 border-l-indigo-600 dark:border-l-indigo-400"
      >
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-spruce-700 dark:text-spruce-300">
            Self-service saved
          </p>
          <span className="ts-tag-submitted text-[10px] px-1.5 py-0.5 rounded font-semibold">
            Deflected
          </span>
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span
            suppressHydrationWarning
            className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums text-spruce-950 dark:text-white"
          >
            {deflectionCount}
          </span>
        </div>
        <p className="mt-1 text-xs text-indigo-700 dark:text-indigo-300 font-medium truncate">
          Click to view knowledge base &rarr;
        </p>
      </div>
    </div>
  );
}
