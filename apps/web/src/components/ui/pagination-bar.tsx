'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowUp,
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
  const prefersReducedMotion = useReducedMotion();
  const [floatingCta, setFloatingCta] = useState<{
    visible: boolean;
    centerX: number;
  }>({ visible: false, centerX: 0 });

  const evaluateScrollCta = useCallback(() => {
    const navEl = navRef.current;
    if (!navEl || typeof window === 'undefined') {
      setFloatingCta((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }

    const rect = navEl.getBoundingClientRect();
    const listEl = navEl.nextElementSibling as HTMLElement | null;
    const listRect = listEl?.getBoundingClientRect();

    const shouldShow =
      rect.width > 0 &&
      rect.bottom < 72 &&
      (!listRect || listRect.bottom > 80);

    const centerX = Math.round(rect.left + rect.width / 2);

    setFloatingCta((prev) => {
      if (prev.visible === shouldShow && (!shouldShow || Math.abs(prev.centerX - centerX) < 2)) {
        return prev;
      }
      return { visible: shouldShow, centerX };
    });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || total <= 1) {
      return;
    }

    let rafId: number | null = window.requestAnimationFrame(() => {
      rafId = null;
      evaluateScrollCta();
    });
    const onScrollOrResize = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        evaluateScrollCta();
      });
    };

    window.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [evaluateScrollCta, total, page, limit]);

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

    const rect = navEl.getBoundingClientRect();
    const targetTop = Math.max(0, rect.top + window.scrollY - 84);
    window.scrollTo({ top: targetTop, behavior: 'smooth' });
  };

  return (
    <>
      <nav
        ref={navRef}
        aria-label={`${itemLabel} pagination`}
        data-testid={testId}
        className={`flex flex-col md:flex-row md:items-center justify-between gap-2.5 rounded-xl border border-spruce-200/90 dark:border-spruce-800 bg-white/85 dark:bg-spruce-900/50 px-3.5 py-2.5 shadow-2xs text-xs text-spruce-600 dark:text-spruce-300 ${className}`.trim()}
      >
        {/* Left: Page navigation & preferred row count pills */}
        <div className="flex flex-wrap items-center gap-2.5">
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

      {/* Floating Scroll-to-Latest CTA when user scrolls deep into the list */}
      <AnimatePresence>
        {total > 1 && floatingCta.visible && (
          <motion.button
            key={`${testId}-scroll-latest`}
            type="button"
            onClick={handleScrollToLatestCard}
            aria-label={`Scroll back to latest ${itemLabel} card and pagination controls`}
            data-testid={`${testId}-scroll-latest`}
            style={
              floatingCta.centerX > 0
                ? { left: `${floatingCta.centerX}px` }
                : { left: '50%' }
            }
            initial={
              prefersReducedMotion
                ? { opacity: 0, x: '-50%' }
                : { opacity: 0, y: 18, scale: 0.9, x: '-50%' }
            }
            animate={
              prefersReducedMotion
                ? { opacity: 1, x: '-50%' }
                : { opacity: 1, y: 0, scale: 1, x: '-50%' }
            }
            exit={
              prefersReducedMotion
                ? { opacity: 0, x: '-50%' }
                : { opacity: 0, y: 16, scale: 0.92, x: '-50%' }
            }
            transition={
              prefersReducedMotion
                ? { duration: 0.14 }
                : { type: 'spring', damping: 24, stiffness: 320, mass: 0.7 }
            }
            whileHover={prefersReducedMotion ? undefined : { y: -2, scale: 1.03 }}
            whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
            className="fixed bottom-20 lg:bottom-5 z-40 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-spruce-900/95 dark:bg-spruce-100/95 text-white dark:text-spruce-950 text-xs font-semibold shadow-xl border border-spruce-700/50 dark:border-spruce-300 backdrop-blur-md hover:bg-spruce-800 dark:hover:bg-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowUp className="size-3.5" />
            <span>Back to latest</span>
          </motion.button>
        )}
      </AnimatePresence>
    </>
  );
}
