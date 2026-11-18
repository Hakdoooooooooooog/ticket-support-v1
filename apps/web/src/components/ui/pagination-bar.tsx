'use client';

import { useRef } from 'react';
import {
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Loader2,
} from 'lucide-react';

export interface PaginationBarProps {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  itemLabel?: string;
  isFetching?: boolean;
  onPageChange: (nextPage: number) => void;
  onLimitChange?: (nextLimit: number) => void;
  pageSizeOptions?: number[];
  testId?: string;
  className?: string;
  onScrollToLatest?: () => void;
}

export function buildVisiblePageNumbers(
  currentPage: number,
  totalPages: number,
): Array<number | 'ellipsis'> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, idx) => idx + 1);
  }

  const pages: Array<number | 'ellipsis'> = [1];
  const windowStart = Math.max(2, currentPage - 1);
  const windowEnd = Math.min(totalPages - 1, currentPage + 1);

  if (windowStart > 2) pages.push('ellipsis');
  for (let p = windowStart; p <= windowEnd; p += 1) {
    pages.push(p);
  }
  if (windowEnd < totalPages - 1) pages.push('ellipsis');
  pages.push(totalPages);

  return pages;
}

export function PaginationBar({
  page,
  limit,
  total,
  totalPages,
  itemLabel = 'items',
  isFetching = false,
  onPageChange,
  onLimitChange,
  pageSizeOptions = [5, 10, 25, 50],
  testId = 'pagination-bar',
  className = '',
  onScrollToLatest,
}: PaginationBarProps) {
  const navRef = useRef<HTMLElement | null>(null);

  if (total === 0) {
    return null;
  }

  const safeTotalPages = Math.max(1, totalPages);
  const safePage = Math.min(Math.max(1, page), safeTotalPages);
  const startIndex = (safePage - 1) * limit + 1;
  const endIndex = Math.min(safePage * limit, total);
  const visiblePages = buildVisiblePageNumbers(safePage, safeTotalPages);

  const handleScrollToLatestCard = () => {
    if (onScrollToLatest) {
      onScrollToLatest();
      return;
    }

    const navEl = navRef.current;
    if (!navEl || typeof window === 'undefined') return;

    const listContainer = navEl.nextElementSibling as HTMLElement | null;
    if (!listContainer) return;

    const lastRow =
      (listContainer.querySelector('tbody tr:last-child') as HTMLElement | null) ??
      (listContainer.lastElementChild as HTMLElement | null) ??
      listContainer;

    lastRow.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <nav
      ref={navRef}
      aria-label={`${itemLabel} pagination`}
      data-testid={testId}
      className={`flex flex-col md:flex-row md:items-center justify-between gap-2.5 rounded-xl border border-spruce-200/90 dark:border-spruce-800 bg-white/85 dark:bg-spruce-900/50 px-3.5 py-2.5 shadow-2xs text-xs text-spruce-600 dark:text-spruce-300 ${className}`.trim()}
    >
      {/* Left: Page navigation, preferred row count pills & Scroll-to-latest CTA */}
      <div className="flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label="Page navigation"
          className="inline-flex items-center rounded-lg border border-spruce-200 dark:border-spruce-700/80 bg-spruce-50/90 dark:bg-spruce-950/70 p-0.5 gap-0.5"
        >
          {safeTotalPages > 3 && (
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => onPageChange(1)}
              aria-label="First page"
              title="First page"
              data-testid={`${testId}-first`}
              className="inline-flex items-center justify-center h-6 w-6 rounded-md text-spruce-600 dark:text-spruce-300 hover:bg-white dark:hover:bg-spruce-800 hover:text-spruce-950 dark:hover:text-white disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              <ChevronsLeft className="size-3.5" />
            </button>
          )}

          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
            aria-label="Previous page"
            data-testid="pagination-prev"
            className="inline-flex items-center justify-center gap-1 h-6 px-2 rounded-md text-[11px] font-medium text-spruce-700 dark:text-spruce-200 hover:bg-white dark:hover:bg-spruce-800 hover:text-spruce-950 dark:hover:text-white disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
          >
            <ChevronLeft className="size-3.5" />
            <span className="hidden sm:inline">Prev</span>
          </button>

          {visiblePages.map((entry, idx) =>
            entry === 'ellipsis' ? (
              <span
                key={`ellipsis-${idx}`}
                className="px-1.5 text-[11px] text-spruce-400 dark:text-spruce-500 select-none"
              >
                …
              </span>
            ) : (
              <button
                key={entry}
                type="button"
                onClick={() => onPageChange(entry)}
                aria-label={`Page ${entry}`}
                aria-current={entry === safePage ? 'page' : undefined}
                className={`inline-flex items-center justify-center h-6 min-w-6 px-1.5 rounded-md text-[11px] tabular-nums transition-all cursor-pointer ${
                  entry === safePage
                    ? 'bg-spruce-800 text-white dark:bg-spruce-100 dark:text-spruce-950 font-bold shadow-2xs'
                    : 'text-spruce-700 dark:text-spruce-300 hover:bg-white dark:hover:bg-spruce-800 hover:text-spruce-950 dark:hover:text-white'
                }`}
              >
                {entry}
              </button>
            ),
          )}

          <button
            type="button"
            disabled={safePage >= safeTotalPages}
            onClick={() => onPageChange(safePage + 1)}
            aria-label="Next page"
            data-testid="pagination-next"
            className="inline-flex items-center justify-center gap-1 h-6 px-2 rounded-md text-[11px] font-medium text-spruce-700 dark:text-spruce-200 hover:bg-white dark:hover:bg-spruce-800 hover:text-spruce-950 dark:hover:text-white disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
          >
            <span className="hidden sm:inline">Next</span>
            <ChevronRight className="size-3.5" />
          </button>

          {safeTotalPages > 3 && (
            <button
              type="button"
              disabled={safePage >= safeTotalPages}
              onClick={() => onPageChange(safeTotalPages)}
              aria-label="Last page"
              title="Last page"
              data-testid={`${testId}-last`}
              className="inline-flex items-center justify-center h-6 w-6 rounded-md text-spruce-600 dark:text-spruce-300 hover:bg-white dark:hover:bg-spruce-800 hover:text-spruce-950 dark:hover:text-white disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer"
            >
              <ChevronsRight className="size-3.5" />
            </button>
          )}
        </div>

        {onLimitChange && pageSizeOptions.length > 0 && (
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-medium text-spruce-500 dark:text-spruce-400">
              Rows
            </span>
            <div
              role="group"
              aria-label={`Rows per page for ${itemLabel}`}
              className="inline-flex items-center rounded-lg border border-spruce-200 dark:border-spruce-700/80 bg-spruce-50/90 dark:bg-spruce-950/70 p-0.5 gap-0.5"
            >
              {pageSizeOptions.map((opt) => {
                const active = limit === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    aria-pressed={active}
                    data-testid={`${testId}-size-${opt}`}
                    onClick={() => {
                      if (!active) onLimitChange(opt);
                    }}
                    className={`h-6 min-w-7 px-2 rounded-md text-[11px] tabular-nums transition-all cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-spruce-800 text-spruce-950 dark:text-white font-bold shadow-2xs ring-1 ring-spruce-200/90 dark:ring-spruce-700'
                        : 'text-spruce-600 dark:text-spruce-400 hover:text-spruce-950 dark:hover:text-white hover:bg-white/60 dark:hover:bg-spruce-800/40'
                    }`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {total > 1 && (
          <button
            type="button"
            onClick={handleScrollToLatestCard}
            aria-label={`Scroll to last ${itemLabel} card`}
            title="Scroll down to the last card in this list"
            data-testid={`${testId}-scroll-latest`}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-spruce-200 dark:border-spruce-700 bg-spruce-50/90 dark:bg-spruce-800/70 hover:bg-spruce-100 dark:hover:bg-spruce-700 text-[11px] font-medium text-spruce-700 dark:text-spruce-200 hover:text-spruce-950 dark:hover:text-white transition-colors cursor-pointer"
          >
            <ArrowDown className="size-3.5" />
            <span>Latest card</span>
          </button>
        )}
      </div>

      {/* Right: Informational Status Summary */}
      <div className="flex items-center flex-wrap gap-2">
        {isFetching && (
          <span className="inline-flex items-center gap-1 text-[11px] text-spruce-500 dark:text-spruce-400">
            <Loader2 className="size-3 animate-spin" />
            <span>Syncing...</span>
          </span>
        )}

        <span className="tabular-nums">
          Showing{' '}
          <strong className="font-semibold text-spruce-950 dark:text-white">
            {startIndex}
          </strong>
          –
          <strong className="font-semibold text-spruce-950 dark:text-white">
            {endIndex}
          </strong>{' '}
          of{' '}
          <strong className="font-semibold text-spruce-950 dark:text-white">
            {total}
          </strong>{' '}
          {itemLabel}
        </span>

        {safeTotalPages > 1 && (
          <span className="inline-flex items-center rounded-md bg-spruce-100/90 dark:bg-spruce-800/80 px-2 py-0.5 text-[11px] font-medium text-spruce-700 dark:text-spruce-300 tabular-nums">
            Page {safePage} / {safeTotalPages}
          </span>
        )}
      </div>
    </nav>
  );
}
