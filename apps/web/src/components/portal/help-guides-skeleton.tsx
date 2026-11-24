'use client';

/**
 * Fixed-height loading skeleton for Customer Portal Help Guides so cold mounts
 * and tab switches never flash blank space or premature empty-state copy.
 */
export function HelpGuidesSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div
      data-testid="help-guides-skeleton"
      aria-busy="true"
      aria-label="Loading help guides"
      className="space-y-4"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="h-32 rounded-xl border border-spruce-200 dark:border-spruce-800 border-l-4 border-l-spruce-300 dark:border-l-spruce-700 bg-white dark:bg-spruce-900/90 p-5 flex flex-col justify-between animate-pulse"
        >
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <div className="h-4 w-28 rounded bg-spruce-100 dark:bg-spruce-800" />
              <div className="h-3.5 w-16 rounded bg-spruce-100 dark:bg-spruce-800" />
            </div>
            <div className="h-5 w-2/3 rounded bg-spruce-100 dark:bg-spruce-800" />
          </div>
          <div className="h-3.5 w-5/6 rounded bg-spruce-100 dark:bg-spruce-800" />
        </div>
      ))}
    </div>
  );
}
