'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePaginationPrefsStore } from '@store/pagination-prefs.store';

/**
 * Hydration-safe hook that persists a user's preferred rows-per-page
 * per tab/component key in localStorage via Zustand persist.
 */
export function usePreferredPageSize(
  scopeKey: string,
  defaultLimit: number,
  allowedOptions?: readonly number[],
): [number, (nextLimit: number) => void] {
  const [hasMounted, setHasMounted] = useState(false);
  const storedLimit = usePaginationPrefsStore((s) => s.limits[scopeKey]);
  const setPreferredLimit = usePaginationPrefsStore((s) => s.setPreferredLimit);

  useEffect(() => {
    setHasMounted(true);
  }, []);

  const isAllowed =
    typeof storedLimit === 'number' &&
    Number.isFinite(storedLimit) &&
    storedLimit >= 1 &&
    (!allowedOptions || allowedOptions.includes(storedLimit));

  const effectiveLimit = hasMounted && isAllowed ? storedLimit : defaultLimit;

  const updateLimit = useCallback(
    (nextLimit: number) => {
      setPreferredLimit(scopeKey, nextLimit);
    },
    [scopeKey, setPreferredLimit],
  );

  return [effectiveLimit, updateLimit];
}
