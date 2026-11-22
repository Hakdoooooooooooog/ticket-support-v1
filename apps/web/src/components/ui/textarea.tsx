'use client';

import { cn } from '@lib/helpers';
import {
  forwardRef,
  useEffect,
  useState,
  type ChangeEvent,
  type TextareaHTMLAttributes,
} from 'react';

export interface TextareaProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  showCounter?: boolean;
  counterClassName?: string;
}

const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  (
    {
      className,
      maxLength,
      showCounter,
      counterClassName,
      value,
      defaultValue,
      onChange,
      ...props
    },
    ref,
  ) => {
    const [uncontrolledLength, setUncontrolledLength] = useState<number>(() => {
      if (typeof value === 'string') return value.length;
      if (typeof defaultValue === 'string') return defaultValue.length;
      return 0;
    });

    useEffect(() => {
      if (typeof value === 'string') {
        setUncontrolledLength(value.length);
      }
    }, [value]);

    const currentLength =
      typeof value === 'string' ? value.length : uncontrolledLength;
    const shouldRenderCounter =
      typeof maxLength === 'number' && maxLength > 0 && showCounter !== false;

    const usageRatio =
      typeof maxLength === 'number' && maxLength > 0
        ? currentLength / maxLength
        : 0;

    const handleChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
      setUncontrolledLength(e.target.value.length);
      onChange?.(e);
    };

    return (
      <div className="w-full space-y-1">
        <textarea
          ref={ref}
          maxLength={maxLength}
          value={value}
          defaultValue={defaultValue}
          onChange={handleChange}
          className={cn(
            'flex min-h-20 w-full rounded-lg border border-spruce-300/90 bg-white px-3.5 py-2.5 text-sm text-spruce-950 placeholder:text-spruce-400 shadow-sm transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-spruce-500/20 focus-visible:border-spruce-600 disabled:cursor-not-allowed disabled:opacity-50 dark:border-spruce-700/80 dark:bg-spruce-950/70 dark:text-spruce-50 dark:placeholder:text-spruce-400/80 dark:shadow-inner dark:focus-visible:ring-spruce-300/30 dark:focus-visible:border-spruce-300',
            className,
          )}
          {...props}
        />
        {shouldRenderCounter && (
          <div
            className={cn(
              'flex justify-end text-[11px] tabular-nums leading-none',
              usageRatio >= 0.98
                ? 'text-rose-600 dark:text-rose-400 font-semibold'
                : usageRatio >= 0.85
                  ? 'text-amber-600 dark:text-amber-400 font-medium'
                  : 'text-spruce-500 dark:text-spruce-400',
              counterClassName,
            )}
            aria-live="polite"
          >
            {currentLength} / {maxLength}
          </div>
        )}
      </div>
    );
  },
);
Textarea.displayName = 'Textarea';

export { Textarea };
