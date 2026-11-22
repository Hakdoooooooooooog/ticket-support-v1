'use client';

import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { ticketsControllerFindPaginated } from '../api/endpoints/tickets/tickets';
import type { Ticket } from '@components/ticket-list';

export interface TicketSummaryCounts {
  total: number;
  open: number;
  inProgress: number;
  needsInfo: number;
  resolved: number;
  closed: number;
  active: number;
  actionNeeded: number;
  resolvedAndClosed: number;
}

export interface PaginatedTicketsResult {
  items: Ticket[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
  summary?: TicketSummaryCounts;
}

export interface UsePaginatedTicketsParams {
  enabled?: boolean;
  status?: string;
  priority?: string;
  department?: string;
  assignment?: string;
  search?: string;
  page: number;
  limit: number;
}

const EMPTY_PAGE: PaginatedTicketsResult = {
  items: [],
  total: 0,
  page: 1,
  limit: 10,
  totalPages: 1,
  hasMore: false,
};

/**
 * Fetches server-paginated tickets via GET /tickets/paginated with AbortSignal
 * cancellation and keepPreviousData to avoid flicker across page transitions.
 */
export function usePaginatedTickets({
  enabled = true,
  status,
  priority,
  department,
  assignment,
  search,
  page,
  limit,
}: UsePaginatedTicketsParams) {
  const normalizedParams = {
    ...(status && status !== 'ALL' ? { status } : {}),
    ...(priority && priority !== 'ALL' ? { priority } : {}),
    ...(department && department !== 'ALL' ? { department } : {}),
    ...(assignment && assignment !== 'ALL' ? { assignment } : {}),
    ...(search?.trim() ? { search: search.trim() } : {}),
    page: String(Math.max(1, page)),
    limit: String(Math.min(100, Math.max(1, limit))),
  };

  const query = useQuery<PaginatedTicketsResult>({
    queryKey: ['tickets', 'paginated', normalizedParams],
    enabled,
    queryFn: async ({ signal }) => {
      const res = (await ticketsControllerFindPaginated(
        normalizedParams,
        { signal },
        signal,
      )) as unknown as PaginatedTicketsResult;
      return res ?? EMPTY_PAGE;
    },
    staleTime: 30 * 1000,
    placeholderData: keepPreviousData,
  });

  const payload = query.data ?? EMPTY_PAGE;

  return {
    items: payload.items,
    total: payload.total,
    page: payload.page,
    limit: payload.limit,
    totalPages: payload.totalPages,
    hasMore: payload.hasMore,
    summary: payload.summary,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isPlaceholderData: query.isPlaceholderData,
    isError: query.isError,
    error: query.error,
    dataUpdatedAt: query.dataUpdatedAt,
    refetch: query.refetch,
  };
}
