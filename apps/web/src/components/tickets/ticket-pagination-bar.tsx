'use client';

import {
  PaginationBar,
  buildVisiblePageNumbers,
} from '@ui/pagination-bar';

export { buildVisiblePageNumbers };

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

export function TicketPaginationBar({
  pageSizeOptions = [10, 25, 50],
  ...props
}: TicketPaginationBarProps) {
  return (
    <PaginationBar
      {...props}
      itemLabel="tickets"
      pageSizeOptions={pageSizeOptions}
      testId="ticket-pagination-bar"
    />
  );
}
