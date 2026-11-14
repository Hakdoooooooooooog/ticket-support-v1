'use client';

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  MAX_VISIBLE_TOASTS,
  useToastStore,
  type ToastItem,
  type ToastType,
} from '../../store/toast.store';
import {
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Info,
  X,
} from 'lucide-react';

const icons: Record<ToastType, React.ComponentType<{ className?: string }>> = {
  success: CheckCircle2,
  error: AlertCircle,
  warning: AlertTriangle,
  info: Info,
};

const badgeStyles: Record<ToastType, { bg: string; border: string; text: string; icon: string }> = {
  success: {
    bg: 'bg-emerald-50/95 dark:bg-emerald-950/90',
    border: 'border-emerald-200 dark:border-emerald-800/80',
    text: 'text-emerald-900 dark:text-emerald-100',
    icon: 'text-emerald-600 dark:text-emerald-400',
  },
  error: {
    bg: 'bg-rose-50/95 dark:bg-rose-950/90',
    border: 'border-rose-200 dark:border-rose-800/80',
    text: 'text-rose-900 dark:text-rose-100',
    icon: 'text-rose-600 dark:text-rose-400',
  },
  warning: {
    bg: 'bg-amber-50/95 dark:bg-amber-950/90',
    border: 'border-amber-200 dark:border-amber-800/80',
    text: 'text-amber-900 dark:text-amber-100',
    icon: 'text-amber-600 dark:text-amber-400',
  },
  info: {
    bg: 'bg-blue-50/95 dark:bg-blue-950/90',
    border: 'border-blue-200 dark:border-blue-800/80',
    text: 'text-blue-900 dark:text-blue-100',
    icon: 'text-blue-600 dark:text-blue-400',
  },
};

interface ToastCardProps {
  toast: ToastItem;
  onDismiss: (id: string) => void;
}

const ToastCard = React.forwardRef<HTMLDivElement, ToastCardProps>(
  function ToastCard({ toast, onDismiss }, ref) {
    const [isPaused, setIsPaused] = useState(false);
    const Icon = icons[toast.type];
    const style = badgeStyles[toast.type];

    useEffect(() => {
      if (!toast.duration || toast.duration === Infinity || isPaused) {
        return;
      }

      const timer = setTimeout(() => {
        onDismiss(toast.id);
      }, toast.duration);

      return () => clearTimeout(timer);
    }, [toast.id, toast.duration, isPaused, onDismiss]);

    return (
      <motion.div
        ref={ref}
        layout
        initial={{ opacity: 0, y: 12, scale: 0.94 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{
          opacity: 0,
          scale: 0.88,
          y: 8,
          filter: 'blur(1px)',
          transition: { duration: 0.18, ease: [0.16, 1, 0.3, 1] },
        }}
        transition={{ type: 'spring', stiffness: 450, damping: 30 }}
        onMouseEnter={() => setIsPaused(true)}
        onMouseLeave={() => setIsPaused(false)}
        role="alert"
        aria-live="polite"
        className={`pointer-events-auto flex w-full ${toast.title ? 'items-start' : 'items-center'} gap-2 rounded-lg border px-3 py-2 shadow-md backdrop-blur-md transition-shadow hover:shadow-lg ${style.bg} ${style.border}`}
      >
        <div className={`shrink-0 ${toast.title ? 'mt-0.5' : ''}`}>
          <Icon className={`h-4 w-4 ${style.icon}`} />
        </div>

        <div className="flex-1 min-w-0 pr-0.5">
          {toast.title && (
            <h4 className={`text-xs font-semibold leading-tight tracking-tight ${style.text}`}>
              {toast.title}
            </h4>
          )}
          <p className={`text-[11px] font-medium leading-snug opacity-95 break-words line-clamp-2 ${style.text}`}>
            {toast.message}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onDismiss(toast.id)}
          aria-label="Dismiss notification"
          className="shrink-0 -mr-1 rounded-md p-0.5 text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300 transition-colors focus:outline-none focus:ring-2 focus:ring-slate-400/50"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </motion.div>
    );
  },
);
ToastCard.displayName = 'ToastCard';

export function Toaster() {
  const toasts = useToastStore((state) => state.toasts);
  const dismissToast = useToastStore((state) => state.dismissToast);
  const visibleToasts = toasts.slice(-MAX_VISIBLE_TOASTS);

  return (
    <div
      aria-label="Notifications"
      className="pointer-events-none fixed bottom-14 right-4 z-50 flex max-h-screen w-full max-w-[280px] flex-col-reverse gap-1.5 sm:bottom-16 sm:right-5 sm:max-w-[300px]"
    >
      <AnimatePresence initial={false} mode="popLayout">
        {visibleToasts.map((t) => (
          <ToastCard key={t.id} toast={t} onDismiss={dismissToast} />
        ))}
      </AnimatePresence>
    </div>
  );
}
