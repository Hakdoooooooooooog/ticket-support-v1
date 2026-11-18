'use client';

import { useQuery } from '@tanstack/react-query';
import { customInstance } from '@lib/custom-instance';

interface SecurityConfigPayload {
  turnstileEnabled: boolean;
  turnstileSiteKey: string | null;
  uploadsEnabled?: boolean;
}

export function useUploadsEnabled(): {
  uploadsEnabled: boolean;
  isLoading: boolean;
} {
  const { data, isLoading } = useQuery({
    queryKey: ['/auth/security-config'],
    queryFn: () =>
      customInstance<SecurityConfigPayload>({
        url: '/auth/security-config',
        method: 'GET',
      }),
    staleTime: 5 * 60 * 1000,
  });

  const uploadsEnabled = data ? data.uploadsEnabled !== false : true;
  return { uploadsEnabled, isLoading };
}
