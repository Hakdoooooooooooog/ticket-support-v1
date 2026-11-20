'use client';

import { useSecurityConfig } from '@lib/demo-showcase';
import {
  INITIAL_DEMO_MODE_HINT,
  INITIAL_UPLOADS_ENABLED_HINT,
} from '@constants/env.constants';

/**
 * Value used before /auth/security-config resolves: explicit build hint first,
 * otherwise assume uploads are off in demo deployments to avoid an enabled-then-disabled flash.
 */
export function resolveInitialUploadsEnabled(
  uploadsHint: boolean | undefined,
  demoHint: boolean | undefined,
): boolean {
  return uploadsHint ?? !(demoHint ?? false);
}

export function useUploadsEnabled(): {
  uploadsEnabled: boolean;
  isLoading: boolean;
} {
  // Shares the Orval query key/cache with other security-config consumers
  const { data, isLoading } = useSecurityConfig(true);
  const backendUploads = (data as { uploadsEnabled?: boolean } | undefined)?.uploadsEnabled;

  const uploadsEnabled = data
    ? backendUploads !== false
    : resolveInitialUploadsEnabled(INITIAL_UPLOADS_ENABLED_HINT, INITIAL_DEMO_MODE_HINT);
  return { uploadsEnabled, isLoading };
}
