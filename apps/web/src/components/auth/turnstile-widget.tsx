'use client';

import dynamic from 'next/dynamic';
import React, {
  useRef,
  useState,
  useEffect,
  useImperativeHandle,
  forwardRef,
} from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, RefreshCw, ShieldCheck } from 'lucide-react';
import type { TurnstileInstance, TurnstileProps } from '@marsidev/react-turnstile';

const DynamicTurnstile = dynamic(
  () => import('@marsidev/react-turnstile').then((mod) => mod.Turnstile),
  { ssr: false },
) as React.ComponentType<
  TurnstileProps & { ref?: React.Ref<TurnstileInstance | undefined> }
>;

const TURNSTILE_LOAD_TIMEOUT_MS = 10_000;

export interface TurnstileWidgetHandle {
  reset: () => void;
}

interface TurnstileWidgetProps {
  siteKey: string;
  action?: 'login' | 'register' | 'forgot-password';
  onVerify: (token: string) => void;
  onError?: (error?: string | null) => void;
  onExpire?: () => void;
  theme?: 'light' | 'dark' | 'auto';
  className?: string;
}

function resolveDocumentTheme(preference: 'light' | 'dark' | 'auto'): 'light' | 'dark' {
  if (preference === 'light' || preference === 'dark') {
    return preference;
  }
  if (typeof document !== 'undefined') {
    return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
  }
  return 'light';
}

export const TurnstileWidget = forwardRef<TurnstileWidgetHandle, TurnstileWidgetProps>(
  function TurnstileWidget(
    { siteKey, action, onVerify, onError, onExpire, theme = 'auto', className = '' },
    ref,
  ) {
    const turnstileRef = useRef<TurnstileInstance | undefined>(undefined);
    const [isWidgetLoaded, setIsWidgetLoaded] = useState(false);
    const [hasLoadFailure, setHasLoadFailure] = useState(false);
    const [retryNonce, setRetryNonce] = useState(0);
    const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() =>
      resolveDocumentTheme(theme),
    );

    const handleReset = () => {
      setHasLoadFailure(false);
      setIsWidgetLoaded(false);
      turnstileRef.current?.reset();
      setRetryNonce((prev) => prev + 1);
    };

    useImperativeHandle(ref, () => ({
      reset: () => {
        setHasLoadFailure(false);
        turnstileRef.current?.reset();
      },
    }));

    useEffect(() => {
      setResolvedTheme(resolveDocumentTheme(theme));
      if (theme !== 'auto' || typeof document === 'undefined') {
        return;
      }

      const observer = new MutationObserver(() => {
        setResolvedTheme(resolveDocumentTheme('auto'));
      });
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class'],
      });
      return () => observer.disconnect();
    }, [theme]);

    useEffect(() => {
      if (isWidgetLoaded || hasLoadFailure) return;
      const timer = setTimeout(() => {
        setHasLoadFailure(true);
        setIsWidgetLoaded(true);
        onError?.('timeout');
      }, TURNSTILE_LOAD_TIMEOUT_MS);
      return () => clearTimeout(timer);
    }, [isWidgetLoaded, hasLoadFailure, retryNonce, onError]);

    return (
      <div
        className={`relative min-h-[65px] flex flex-col items-center justify-center ${className}`}
      >
        <AnimatePresence mode="wait">
          {!isWidgetLoaded && !hasLoadFailure ? (
            <motion.div
              key="turnstile-skeleton"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.15 } }}
              className="absolute inset-0 flex items-center justify-between px-4 py-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 text-slate-500 dark:text-slate-400 pointer-events-none z-10"
            >
              <div className="flex items-center gap-2.5">
                <span className="h-4 w-4 rounded-full border-2 border-spruce-400 border-t-transparent animate-orbit" />
                <span className="text-xs font-medium">Loading verification...</span>
              </div>
              <ShieldCheck className="h-4 w-4 opacity-50" />
            </motion.div>
          ) : null}
        </AnimatePresence>

        {hasLoadFailure ? (
          <div className="w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/80 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span className="truncate">
                Verification widget could not load.
              </span>
            </div>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 shrink-0 font-semibold underline hover:no-underline cursor-pointer"
            >
              <RefreshCw className="size-3" />
              Retry
            </button>
          </div>
        ) : (
          <div className="w-full flex justify-center">
            <DynamicTurnstile
              key={retryNonce}
              ref={turnstileRef}
              siteKey={siteKey}
              options={{
                theme: resolvedTheme,
                size: 'flexible',
                action,
              }}
              onWidgetLoad={() => {
                setIsWidgetLoaded(true);
                setHasLoadFailure(false);
              }}
              onSuccess={(token) => {
                setIsWidgetLoaded(true);
                setHasLoadFailure(false);
                onVerify(token);
              }}
              onError={(err) => {
                setIsWidgetLoaded(true);
                setHasLoadFailure(true);
                onError?.(err);
              }}
              onExpire={() => {
                onExpire?.();
                turnstileRef.current?.reset();
              }}
            />
          </div>
        )}
      </div>
    );
  },
);
