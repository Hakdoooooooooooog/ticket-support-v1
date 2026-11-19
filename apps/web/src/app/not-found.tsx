import Link from 'next/link';
import { Button } from '@ui/button';

export default function NotFoundPage() {
  return (
    <main className="min-h-screen flex items-center justify-center bg-spruce-50 dark:bg-spruce-950 p-6">
      <div className="max-w-md w-full rounded-2xl border border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900 p-6 text-center space-y-4 shadow-sm">
        <p className="text-xs font-mono uppercase tracking-wider text-spruce-500 dark:text-spruce-400">
          404
        </p>
        <div className="space-y-1.5">
          <h1 className="text-xl font-bold text-spruce-950 dark:text-white">
            Page not found
          </h1>
          <p className="text-sm text-spruce-600 dark:text-spruce-300">
            The requested route does not exist or may have moved.
          </p>
        </div>
        <div className="flex items-center justify-center gap-3 pt-1">
          <Button type="button" asChild>
            <Link href="/">Go to sign-in</Link>
          </Button>
          <Button type="button" variant="outline" asChild>
            <Link href="/portal">Customer portal</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
