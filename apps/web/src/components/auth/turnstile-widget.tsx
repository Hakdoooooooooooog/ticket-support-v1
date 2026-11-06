'use client';

import React, { useRef, useState, useImperativeHandle, forwardRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ShieldCheck } from 'lucide-react';
import { Turnstile, type TurnstileInstance } from '@marsidev/react-turnstile';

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

export const TurnstileWidget = forwardRef<TurnstileWidgetHandle, TurnstileWidgetProps>(
  function TurnstileWidget(
    { siteKey, action, onVerify, onError, onExpire, theme = 'auto', className = '' },
    ref,
  ) {
    const turnstileRef = useRef<TurnstileInstance | undefined>(undefined);
    const [isWidgetLoaded, setIsWidgetLoaded] = useState(false);

    useImperativeHandle(ref, () => ({
      reset: () => {
        turnstileRef.current?.reset();
      },
    }));

    return (
      <div
        className={`relative min-h-[65px] flex flex-col items-center justify-center ${className}`}
      >
        <AnimatePresence mode="wait">
          {!isWidgetLoaded ? (
            <motion.div
              key="turnstile-skeleton"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.15 } }}
              className="absolute inset-0 flex items-center justify-between px-4 py-3 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 text-slate-500 dark:text-slate-400 pointer-events-none z-10"
            >
              <div className="flex items-center gap-2.5">
                <span className="h-4 w-4 rounded-full border-2 border-spruce-400 border-t-transparent animate-orbit" />
                <span className="text-xs font-medium">Verifying human session...</span>
              </div>
              <ShieldCheck className="h-4 w-4 opacity-50" />
            </motion.div>
          ) : null}
        </AnimatePresence>

        <div className="w-full flex justify-center">
          <Turnstile
            ref={turnstileRef}
            siteKey={siteKey}
            options={{
              theme,
              size: 'flexible',
              action,
            }}
            onWidgetLoad={() => setIsWidgetLoaded(true)}
            onSuccess={(token) => {
              setIsWidgetLoaded(true);
              onVerify(token);
            }}
            onError={(err) => {
              if (onError) onError(err);
            }}
            onExpire={() => {
              if (onExpire) onExpire();
              turnstileRef.current?.reset();
            }}
          />
        </div>
      </div>
    );
  },
);
