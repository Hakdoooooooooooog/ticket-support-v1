'use client';

import { useEffect, useState } from 'react';
import { Globe } from 'lucide-react';
import { cn, getDetectedTimezoneInfo } from '@lib/helpers';

export interface TimezoneBadgeProps {
  className?: string;
}

export function TimezoneBadge({ className }: TimezoneBadgeProps) {
  const [info, setInfo] = useState<{
    timeZone: string;
    badgeLabel: string;
  } | null>(null);

  useEffect(() => {
    const detected = getDetectedTimezoneInfo();
    setInfo({
      timeZone: detected.timeZone,
      badgeLabel: detected.badgeLabel,
    });
  }, []);

  if (!info) {
    return null;
  }

  return (
    <span
      data-testid="detected-timezone-badge"
      title={`All dates and deadlines are shown in your detected local timezone (${info.timeZone})`}
      className={cn(
        'inline-flex items-center gap-1 rounded-md border border-spruce-200 dark:border-spruce-700/80 bg-spruce-50/90 dark:bg-spruce-900/70 px-2 py-0.5 text-[11px] font-medium text-spruce-700 dark:text-spruce-300 whitespace-nowrap',
        className,
      )}
    >
      <Globe className="size-3 text-spruce-500 dark:text-spruce-400 shrink-0" />
      <span>{info.badgeLabel}</span>
    </span>
  );
}
