import { QueryClient, MutationCache, QueryCache } from '@tanstack/react-query';
import { toast } from '../store/toast.store';

function extractErrorMessage(error: unknown): string {
  if (!error) return 'An unexpected error occurred';
  if (typeof error === 'string') return error;
  if (typeof error === 'object') {
    const err = error as Record<string, any>;
    if (typeof err.response?.data?.message === 'string') {
      return err.response.data.message;
    }
    if (Array.isArray(err.response?.data?.message)) {
      return err.response.data.message.join(', ');
    }
    if (typeof err.message === 'string') {
      return err.message;
    }
  }
  return 'An unexpected error occurred';
}

export function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60 * 1000,
        gcTime: 10 * 60 * 1000,
        refetchOnWindowFocus: false,
        refetchInterval: 15 * 1000,
        retry: 2,
      },
    },
    mutationCache: new MutationCache({
      onError: (error, _variables, _context, mutation) => {
        if (mutation.meta?.suppressGlobalToast) return;
        const message = extractErrorMessage(error);
        toast.error(message);
      },
    }),
    queryCache: new QueryCache({
      onError: (error, query) => {
        if (query.meta?.suppressGlobalToast) return;
        // Suppress on silent background refetch attempts
        if (query.state.data !== undefined) return;
        const message = extractErrorMessage(error);
        toast.error(message);
      },
    }),
  });
}

let browserQueryClient: QueryClient | undefined = undefined;

export function getQueryClient() {
  if (typeof window === 'undefined') {
    return makeQueryClient();
  } else {
    if (!browserQueryClient) browserQueryClient = makeQueryClient();
    return browserQueryClient;
  }
}
