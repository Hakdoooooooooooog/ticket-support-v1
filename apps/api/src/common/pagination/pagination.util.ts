export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
}

export const DEFAULT_BACKEND_PAGE_SIZE = 5;
export const MAX_BACKEND_PAGE_SIZE = 100;

export function normalizePaginationParams(
  rawPage?: unknown,
  rawLimit?: unknown,
  defaultLimit = DEFAULT_BACKEND_PAGE_SIZE,
  maxLimit = MAX_BACKEND_PAGE_SIZE,
): { page: number; limit: number; skip: number } {
  const parsedPage = Number(rawPage);
  const parsedLimit = Number(rawLimit);

  const page =
    Number.isFinite(parsedPage) && parsedPage >= 1
      ? Math.floor(parsedPage)
      : 1;
  const limit =
    Number.isFinite(parsedLimit) && parsedLimit >= 1
      ? Math.min(Math.floor(parsedLimit), maxLimit)
      : defaultLimit;

  return {
    page,
    limit,
    skip: (page - 1) * limit,
  };
}

export function buildPaginatedResult<T>(
  items: T[],
  total: number,
  page: number,
  limit: number,
): PaginatedResult<T> {
  const safeTotal = Math.max(0, total);
  const totalPages = Math.max(1, Math.ceil(safeTotal / limit));
  return {
    items,
    total: safeTotal,
    page,
    limit,
    totalPages,
    hasMore: page < totalPages,
  };
}
