import { clearStoredSession } from './helpers';
import { getQueryClient } from './query-client';
import { useTicketsStore } from '@store/tickets.store';
import { useAdminStore } from '@store/admin.store';
import { usePortalStore } from '@store/portal.store';

/**
 * Completely purges all client-side state across browser storage,
 * Zustand in-memory stores, and TanStack Query cache.
 *
 * Essential when signing out or switching accounts on the same browser to
 * ensure no lingering tickets, comments, attachment previews, or notification
 * queries leak from the previous session into the new session.
 */
export function resetAllClientState(): void {
  // 1. Clear session storage tokens and vault
  clearStoredSession();

  // 2. Clear all runtime Zustand store states
  try {
    useTicketsStore.getState().resetTicketsStore?.();
  } catch {}

  try {
    useAdminStore.getState().resetAdminStore?.();
  } catch {}

  try {
    usePortalStore.getState().resetPortalStore?.();
  } catch {}

  // 3. Cancel active queries and purge TanStack Query cache in memory
  try {
    const queryClient = getQueryClient();
    void queryClient.cancelQueries();
    queryClient.clear();
  } catch {}
}
