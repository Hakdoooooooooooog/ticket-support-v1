import type { ReactNode } from 'react';

export interface QueryStateProps {
  isPending: boolean;
  isFetching?: boolean;
  isError?: boolean;
  isEmpty: boolean;
  skeleton: ReactNode;
  errorFallback?: ReactNode;
  emptyFallback: ReactNode;
  children: ReactNode;
}

/**
 * Centralizes async query state transitions so cold-load mounts render skeletons
 * and empty states only appear once pending and background fetches have settled.
 */
export function QueryState({
  isPending,
  isFetching = false,
  isError = false,
  isEmpty,
  skeleton,
  errorFallback,
  emptyFallback,
  children,
}: QueryStateProps) {
  if (isPending) {
    return <>{skeleton}</>;
  }
  if (isError && isEmpty && errorFallback) {
    return <>{errorFallback}</>;
  }
  if (isFetching && isEmpty) {
    return <>{skeleton}</>;
  }
  if (!isPending && !isFetching && isEmpty) {
    return <>{emptyFallback}</>;
  }
  return <>{children}</>;
}
