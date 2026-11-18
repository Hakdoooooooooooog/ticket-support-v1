'use client';

import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { Button } from '@ui/button';

export interface TicketPaginationBarProps {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  isFetching?: boolean;
  onPageChange: (nextPage: number) => void;
  onLimitChange?: (nextLimit: number) => void;
  pageSizeOptions?: number[];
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

export function TicketPaginationBar({
  page,
  limit,
  total,
  totalPages,
  isFetching = false,
  onPageChange,
  onLimitChange,
  pageSizeOptions = [10, 25, 50],
}: TicketPaginationBarProps) {
  if (total === 0) {
    return null;
  }

  const startIndex = (page - 1) * limit + 1;
  const endIndex = Math.min(page * limit, total);
  const visiblePages = buildVisiblePageNumbers(page, totalPages);

  return (
    <nav
      aria-label="Ticket pagination"
      data-testid="ticket-pagination-bar"
      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-spruce-200 dark:border-spruce-800 text-xs text-spruce-600 dark:text-spruce-400"
    >
      <div className="flex items-center gap-3 flex-wrap">
        <span className="tabular-nums">
          Showing <strong className="text-spruce-900 dark:text-spruce-100">{startIndex}</strong>–
          <strong className="text-spruce-900 dark:text-spruce-100">{endIndex}</strong> of{' '}
          <strong className="text-spruce-900 dark:text-spruce-100">{total}</strong> tickets
        </span>

        {isFetching && (
          <span className="inline-flex items-center gap-1 text-[11px] text-spruce-500">
            <Loader2 className="size-3 animate-spin" />
            <span>Syncing page...</span>
          </span>
        )}

        {onLimitChange && (
          <label className="inline-flex items-center gap-1.5 text-[11px]">
            <span>Per page</span>
            <select
              aria-label="Tickets per page"
              value={limit}
              onChange={(e) => onLimitChange(Number(e.target.value))}
              className="h-7 rounded-md border border-spruce-300 dark:border-spruce-700 bg-white dark:bg-spruce-900 px-2 text-xs text-spruce-900 dark:text-spruce-100 cursor-pointer"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="flex items-center gap-1">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          aria-label="Previous page"
          data-testid="pagination-prev"
          className="h-7 px-2 text-xs gap-1 cursor-pointer"
        >
          <ChevronLeft className="size-3.5" />
          <span className="hidden xs:inline">Prev</span>
        </Button>

        {visiblePages.map((entry, idx) =>
          entry === 'ellipsis' ? (
            <span
              key={`ellipsis-${idx}`}
              className="px-1.5 text-spruce-400 select-none"
            >
              ...
            </span>
          ) : (
            <Button
              key={entry}
              type="button"
              variant={entry === page ? 'default' : 'outline'}
              size="sm"
              onClick={() => onPageChange(entry)}
              aria-label={`Page ${entry}`}
              aria-current={entry === page ? 'page' : undefined}
              className="h-7 min-w-7 px-2 text-xs tabular-nums cursor-pointer"
            >
              {entry}
            </Button>
          ),
        )}

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          aria-label="Next page"
          data-testid="pagination-next"
          className="h-7 px-2 text-xs gap-1 cursor-pointer"
        >
          <span className="hidden xs:inline">Next</span>
          <ChevronRight className="size-3.5" />
        </Button>
      </div>
    </nav>
  );
}
