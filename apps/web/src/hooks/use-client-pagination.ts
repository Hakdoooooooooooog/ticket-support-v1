'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

export const DEFAULT_COLLECTION_PAGE_SIZE = 5;
export const COLLECTION_PAGE_SIZE_OPTIONS = [5, 10, 25, 50] as const;

export interface ClientPaginationOptions {
  initialLimit?: number;
}

export function computeClientPaginationSlice<T>(
  items: readonly T[],
  requestedPage: number,
  limit: number,
) {
  const safeLimit = Math.max(1, limit);
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / safeLimit));
  const safePage = Math.min(Math.max(1, requestedPage), totalPages);
  const start = (safePage - 1) * safeLimit;
  return {
    page: safePage,
    limit: safeLimit,
    total,
    totalPages,
    paginatedItems: items.slice(start, start + safeLimit),
  };
}

export function useClientPagination<T>(
  items: readonly T[],
  options?: ClientPaginationOptions,
) {
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(
    options?.initialLimit ?? DEFAULT_COLLECTION_PAGE_SIZE,
  );

  const slice = useMemo(
    () => computeClientPaginationSlice(items, page, limit),
    [items, page, limit],
  );

  useEffect(() => {
    if (page !== slice.page) {
      setPage(slice.page);
    }
  }, [page, slice.page]);

  const handleLimitChange = useCallback((nextLimit: number) => {
    setLimit(nextLimit);
    setPage(1);
  }, []);

  const resetPage = useCallback(() => {
    setPage(1);
  }, []);

  return {
    ...slice,
    setPage,
    setLimit: handleLimitChange,
    resetPage,
  };
}
