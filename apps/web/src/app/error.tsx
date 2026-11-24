'use client';

import * as Sentry from '@sentry/nextjs';
import Link from 'next/link';
import { useEffect } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@ui/button';

export default function RouteErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
    console.error('Unhandled route error boundary caught:', error?.digest || 'client-error');
  }, [error]);

  return (
    <main className="min-h-screen flex items-center justify-center bg-spruce-50 dark:bg-spruce-950 p-6">
      <div className="max-w-md w-full rounded-2xl border border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900 p-6 text-center space-y-4 shadow-sm">
        <div className="mx-auto w-11 h-11 rounded-full bg-rose-100 dark:bg-rose-950/60 flex items-center justify-center text-rose-600 dark:text-rose-400">
          <AlertTriangle className="size-5" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-lg font-bold text-spruce-950 dark:text-white">
            Something went wrong
          </h1>
          <p className="text-sm text-spruce-600 dark:text-spruce-300">
            An unexpected interruption occurred while rendering this view. You can retry or return to the workspace home.
          </p>
        </div>
        <div className="flex items-center justify-center gap-3 pt-1">
          <Button type="button" onClick={() => reset()} className="gap-1.5 cursor-pointer">
            <RefreshCw className="size-3.5" />
            Try again
          </Button>
          <Button type="button" variant="outline" asChild>
            <Link href="/">Back to sign-in</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
