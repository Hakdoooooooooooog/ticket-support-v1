import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@lib/helpers';

export interface IconButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  label: string;
  children: ReactNode;
  variant?: 'ghost' | 'outline' | 'danger';
  size?: 'xs' | 'sm' | 'md';
}

const VARIANT_CLASSES: Record<NonNullable<IconButtonProps['variant']>, string> = {
  ghost:
    'text-spruce-600 dark:text-spruce-300 hover:text-spruce-950 dark:hover:text-white hover:bg-spruce-100 dark:hover:bg-spruce-800 disabled:text-slate-500 dark:disabled:text-spruce-500 disabled:hover:bg-transparent',
  outline:
    'border border-spruce-300/80 dark:border-spruce-700/80 bg-white dark:bg-spruce-950/60 text-spruce-700 dark:text-spruce-200 hover:bg-spruce-100 dark:hover:bg-spruce-800 hover:text-spruce-950 dark:hover:text-white disabled:bg-slate-100 disabled:text-slate-600 disabled:border-slate-300 dark:disabled:bg-spruce-900/60 dark:disabled:text-spruce-400',
  danger:
    'text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:text-slate-500 dark:disabled:text-spruce-500 disabled:hover:bg-transparent',
};

const SIZE_CLASSES: Record<NonNullable<IconButtonProps['size']>, string> = {
  xs: 'h-6 w-6 p-0.5 rounded-md',
  sm: 'h-8 w-8 p-1 rounded-lg',
  md: 'h-9 w-9 p-1.5 rounded-lg',
};

/**
 * Accessible icon-only button enforcing an explicit aria-label, title tooltip,
 * and high-contrast focus-visible ring.
 */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  function IconButton(
    {
      label,
      title,
      children,
      variant = 'ghost',
      size = 'sm',
      type = 'button',
      className,
      ...props
    },
    ref,
  ) {
    return (
      <button
        ref={ref}
        type={type}
        aria-label={label}
        title={title ?? label}
        className={cn(
          'inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-spruce-500 dark:focus-visible:ring-spruce-300 focus-visible:ring-offset-1 focus-visible:ring-offset-white dark:focus-visible:ring-offset-spruce-950',
          VARIANT_CLASSES[variant],
          SIZE_CLASSES[size],
          className,
        )}
        {...props}
      >
        {children}
      </button>
    );
  },
);
