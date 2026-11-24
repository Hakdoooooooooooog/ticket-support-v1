'use client';

import { useClientPlatform } from '@hooks/use-client-platform';
import {
  formatKeyToken,
  formatShortcutAriaLabel,
  formatShortcutCompact,
} from '@lib/platform';
import { cn } from '@lib/helpers';

export interface ShortcutKeysProps {
  keys: readonly string[];
  isSequence?: boolean;
  compact?: boolean;
  className?: string;
  kbdClassName?: string;
}

/**
 * Accessible, OS-aware keycap renderer.
 * Adapts modifier symbols (`⌘` / `Ctrl`, `⌥` / `Alt`, `⇧` / `Shift`) to the
 * user's detected or overridden OS while exposing clean spoken `aria-label` text
 * (`"Command plus K"`, `"Control plus K"`, `"G then S"`) to screen readers.
 */
export function ShortcutKeys({
  keys,
  isSequence = false,
  compact = false,
  className,
  kbdClassName,
}: ShortcutKeysProps) {
  const { effectivePlatform } = useClientPlatform();
  const ariaLabel = formatShortcutAriaLabel(keys, effectivePlatform, isSequence);

  if (compact) {
    const label = formatShortcutCompact(keys, effectivePlatform, isSequence);
    return (
      <kbd
        aria-label={ariaLabel}
        suppressHydrationWarning
        className={cn(
          'font-mono text-[10px] px-1.5 py-0.5 rounded bg-white dark:bg-spruce-800 border border-spruce-200 dark:border-spruce-700 text-spruce-700 dark:text-spruce-300 font-semibold shadow-2xs',
          kbdClassName,
          className,
        )}
      >
        <span aria-hidden="true" suppressHydrationWarning>
          {label}
        </span>
      </kbd>
    );
  }

  return (
    <span
      aria-label={ariaLabel}
      suppressHydrationWarning
      className={cn('inline-flex items-center gap-1 shrink-0', className)}
    >
      {keys.map((token, idx) => (
        <kbd
          key={`${token}-${idx}`}
          aria-hidden="true"
          suppressHydrationWarning
          className={cn(
            'font-mono text-[10px] px-1.5 py-0.5 rounded bg-spruce-100 dark:bg-spruce-800 border border-spruce-300/80 dark:border-spruce-700 font-semibold text-spruce-800 dark:text-spruce-200 shadow-2xs',
            kbdClassName,
          )}
        >
          {formatKeyToken(token, effectivePlatform)}
        </kbd>
      ))}
    </span>
  );
}
