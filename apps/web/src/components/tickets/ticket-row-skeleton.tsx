"use client";

import { HTMLAttributes } from "react";
import { cn } from "@lib/helpers";

export function TicketRowSkeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "ts-card p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-pulse",
        className
      )}
      {...props}
    >
      <div className="flex items-start gap-3 flex-1 min-w-0">
        <div className="w-2 h-2 rounded-full bg-spruce-200 dark:bg-spruce-700 mt-2 shrink-0" />
        <div className="space-y-2 flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <div className="h-4 bg-spruce-200 dark:bg-spruce-750 rounded w-1/3 min-w-[140px]" />
            <div className="h-4 bg-spruce-150 dark:bg-spruce-800 rounded w-16" />
          </div>
          <div className="h-3 bg-spruce-100 dark:bg-spruce-800 rounded w-2/3" />
        </div>
      </div>

      <div className="flex items-center gap-2 self-start sm:self-center shrink-0">
        <div className="h-6 w-20 bg-spruce-150 dark:bg-spruce-800 rounded-md" />
        <div className="h-6 w-16 bg-spruce-150 dark:bg-spruce-800 rounded-md" />
        <div className="h-6 w-24 bg-spruce-150 dark:bg-spruce-800 rounded-md hidden md:block" />
        <div className="w-7 h-7 rounded-full bg-spruce-200 dark:bg-spruce-700 shrink-0" />
      </div>
    </div>
  );
}

export function TicketListSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: count }).map((_, i) => (
        <TicketRowSkeleton key={i} />
      ))}
    </div>
  );
}
