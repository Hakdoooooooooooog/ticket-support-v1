'use client';

import { useState } from 'react';
import { cn } from '@lib/helpers';

export interface ExpandableTextProps {
  text?: string | null;
  maxChars?: number;
  maxLines?: number;
  className?: string;
  buttonClassName?: string;
  seeMoreLabel?: string;
  showLessLabel?: string;
}

function buildTruncatedPreview(
  text: string,
  maxChars: number,
  maxLines: number,
): { preview: string; isTruncated: boolean } {
  const lines = text.split('\n');
  let candidate = text;
  let truncatedByLines = false;

  if (lines.length > maxLines) {
    candidate = lines.slice(0, maxLines).join('\n');
    truncatedByLines = true;
  }

  if (candidate.length <= maxChars && !truncatedByLines) {
    return { preview: text, isTruncated: false };
  }

  let sliced = candidate.slice(0, maxChars).trimEnd();
  if (candidate.length > maxChars) {
    const lastSpace = sliced.lastIndexOf(' ');
    if (lastSpace > Math.floor(maxChars * 0.65)) {
      sliced = sliced.slice(0, lastSpace);
    }
  }

  return {
    preview: `${sliced}…`,
    isTruncated: true,
  };
}

export function ExpandableText({
  text,
  maxChars = 220,
  maxLines = 4,
  className,
  buttonClassName,
  seeMoreLabel = 'See more',
  showLessLabel = 'Show less',
}: ExpandableTextProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  if (!text) return null;

  const { preview, isTruncated } = buildTruncatedPreview(
    text,
    maxChars,
    maxLines,
  );

  if (!isTruncated) {
    return <p className={cn('whitespace-pre-wrap', className)}>{text}</p>;
  }

  return (
    <div className="space-y-1">
      <p className={cn('whitespace-pre-wrap', className)}>
        {isExpanded ? text : preview}
      </p>
      <button
        type="button"
        aria-expanded={isExpanded}
        data-testid="expandable-text-toggle"
        onClick={(e) => {
          e.stopPropagation();
          setIsExpanded((prev) => !prev);
        }}
        className={cn(
          'inline-flex items-center text-[11px] font-semibold text-spruce-700 dark:text-spruce-300 hover:text-spruce-950 dark:hover:text-white hover:underline cursor-pointer',
          buttonClassName,
        )}
      >
        {isExpanded ? showLessLabel : seeMoreLabel}
      </button>
    </div>
  );
}
