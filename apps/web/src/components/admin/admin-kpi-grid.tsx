'use client';

import { ContextualLoader } from '@ui/contextual-loader';
import { AlertOctagon, UserCheck, Inbox, Star, RefreshCw, CheckCircle2, Layers } from 'lucide-react';

export interface AdminKpis {
  urgentHigh: number;
  open: number;
  inProgress: number;
  needsInfo: number;
  resolvedClosed: number;
  total: number;
  csatAverage: number | null;
  csatCount: number;
}

interface AdminKpiGridProps {
  kpis: AdminKpis;
  unassignedCount: number;
  myAssignedCount: number;
  isLoading?: boolean;
  onFilterUrgent: () => void;
  onFilterUnassigned: () => void;
  onFilterMyAssigned: () => void;
  onFilterAllTickets: () => void;
}

export function AdminKpiGrid({
  kpis,
  unassignedCount,
  myAssignedCount,
  isLoading,
  onFilterUrgent,
  onFilterUnassigned,
  onFilterMyAssigned,
  onFilterAllTickets,
}: AdminKpiGridProps) {
  if (isLoading) {
    return <ContextualLoader context="admin-kpi" />;
  }

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {/* 1. Urgent / High */}
      <button
        type="button"
        onClick={onFilterUrgent}
        className="ts-card ts-card-interactive p-3.5 text-left space-y-1"
      >
        <p className="text-xs font-semibold text-spruce-700 dark:text-spruce-300 truncate">
          Urgent / high
        </p>
        <p className="text-2xl font-extrabold font-mono tabular-nums tracking-tight text-spruce-950 dark:text-white">
          {kpis.urgentHigh}
        </p>
      </button>

      {/* 2. Unassigned */}
      <button
        type="button"
        onClick={onFilterUnassigned}
        className="ts-card ts-card-interactive p-3.5 text-left space-y-1"
      >
        <p className="text-xs font-semibold text-spruce-700 dark:text-spruce-300 truncate">
          Unassigned
        </p>
        <p className="text-2xl font-extrabold font-mono tabular-nums tracking-tight text-spruce-950 dark:text-white">
          {unassignedCount}
        </p>
      </button>

      {/* 3. Assigned to me */}
      <button
        type="button"
        onClick={onFilterMyAssigned}
        className="ts-card ts-card-interactive p-3.5 text-left space-y-1"
      >
        <p className="text-xs font-semibold text-spruce-700 dark:text-spruce-300 truncate">
          Assigned to me
        </p>
        <p className="text-2xl font-extrabold font-mono tabular-nums tracking-tight text-spruce-950 dark:text-white">
          {myAssignedCount}
        </p>
      </button>

      {/* 4. CSAT score */}
      <button
        type="button"
        onClick={onFilterAllTickets}
        className="ts-card ts-card-interactive p-3.5 text-left space-y-1"
      >
        <p className="text-xs font-semibold text-spruce-700 dark:text-spruce-300 truncate">
          CSAT score
        </p>
        <div className="flex items-baseline gap-2">
          <span className="text-2xl font-extrabold font-mono tabular-nums tracking-tight text-spruce-950 dark:text-white">
            {kpis.csatAverage ? `${kpis.csatAverage} / 5.0` : 'N/A'}
          </span>
          {kpis.csatCount > 0 && (
            <span className="text-[11px] text-spruce-500 dark:text-spruce-400">
              ({kpis.csatCount})
            </span>
          )}
        </div>
      </button>
    </div>
  );
}
