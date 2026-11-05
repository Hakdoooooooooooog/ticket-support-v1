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
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-7 gap-3">
      {/* 1. Urgent / High */}
      <div
        onClick={onFilterUrgent}
        className="ts-card ts-card-interactive p-3.5 space-y-1.5"
      >
        <div className="flex items-center justify-between gap-1.5 min-w-0">
          <p className="text-xs font-semibold text-spruce-700 dark:text-spruce-300 truncate">
            Urgent / high
          </p>
          {kpis.urgentHigh > 0 && (
            <span className="ts-tag-failed text-[10px] px-1.5 py-0.5 rounded font-semibold shrink-0">
              Critical
            </span>
          )}
        </div>
        <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums tracking-tight text-spruce-950 dark:text-white">
          {kpis.urgentHigh}
        </p>
        <p className="text-[11px] text-spruce-500 dark:text-spruce-400 truncate">
          {kpis.urgentHigh > 0 ? 'High-priority active' : 'No critical incidents'}
        </p>
      </div>

      {/* 2. Unassigned queue */}
      <div
        onClick={onFilterUnassigned}
        className="ts-card ts-card-interactive p-3.5 space-y-1.5"
      >
        <div className="flex items-center justify-between gap-1.5 min-w-0">
          <p className="text-xs font-semibold text-spruce-700 dark:text-spruce-300 truncate">
            Unassigned queue
          </p>
          {unassignedCount > 0 && (
            <span className="ts-tag-pending text-[10px] px-1.5 py-0.5 rounded font-semibold shrink-0">
              Triage
            </span>
          )}
        </div>
        <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums tracking-tight text-spruce-950 dark:text-white">
          {unassignedCount}
        </p>
        <p className="text-[11px] text-spruce-500 dark:text-spruce-400 truncate">
          {unassignedCount > 0 ? 'Awaiting engineer claim' : 'Queue fully triaged'}
        </p>
      </div>

      {/* 3. Assigned to me */}
      <div
        onClick={onFilterMyAssigned}
        className="ts-card ts-card-interactive p-3.5 space-y-1.5"
      >
        <div className="flex items-center justify-between gap-1.5 min-w-0">
          <p className="text-xs font-semibold text-spruce-700 dark:text-spruce-300 truncate">
            Assigned to me
          </p>
          <span className="ts-tag-progress text-[10px] px-1.5 py-0.5 rounded font-medium shrink-0">
            Active
          </span>
        </div>
        <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums tracking-tight text-spruce-950 dark:text-white">
          {myAssignedCount}
        </p>
        <p className="text-[11px] text-spruce-500 dark:text-spruce-400 truncate">
          Personal ticket queue
        </p>
      </div>

      {/* 4. CSAT score */}
      <div className="ts-card p-3.5 space-y-1.5">
        <div className="flex items-center justify-between gap-1.5 min-w-0">
          <p className="text-xs font-semibold text-spruce-700 dark:text-spruce-300 truncate">
            CSAT score
          </p>
          <span className="ts-tag-submitted text-[10px] px-1.5 py-0.5 rounded font-medium shrink-0">
            KPI
          </span>
        </div>
        <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums tracking-tight text-spruce-950 dark:text-white">
          {kpis.csatAverage ? `${kpis.csatAverage} / 5.0` : 'N/A'}
        </p>
        <p className="text-[11px] text-spruce-500 dark:text-spruce-400 truncate">
          {kpis.csatCount > 0
            ? `${kpis.csatCount} ${kpis.csatCount === 1 ? 'review recorded' : 'reviews recorded'}`
            : 'Awaiting reviews'}
        </p>
      </div>

      {/* 5. In progress / info */}
      <div className="ts-card p-3.5 space-y-1.5">
        <p className="text-xs font-semibold text-spruce-700 dark:text-spruce-300 truncate">
          In progress / info
        </p>
        <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums tracking-tight text-spruce-950 dark:text-white">
          {kpis.inProgress + kpis.needsInfo}
        </p>
        <p className="text-[11px] text-spruce-500 dark:text-spruce-400 truncate">
          Active investigations
        </p>
      </div>

      {/* 6. Resolved & closed */}
      <div className="ts-card p-3.5 space-y-1.5">
        <p className="text-xs font-semibold text-spruce-700 dark:text-spruce-300 truncate">
          Resolved &amp; closed
        </p>
        <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums tracking-tight text-spruce-950 dark:text-white">
          {kpis.resolvedClosed}
        </p>
        <p className="text-[11px] text-spruce-500 dark:text-spruce-400 truncate">
          Completed incidents
        </p>
      </div>

      {/* 7. Total tickets */}
      <div
        onClick={onFilterAllTickets}
        className="ts-card ts-card-interactive p-3.5 space-y-1.5 col-span-2 sm:col-span-3 lg:col-span-2 2xl:col-span-1"
      >
        <p className="text-xs font-semibold text-spruce-700 dark:text-spruce-300 truncate">
          Total tickets
        </p>
        <p className="text-2xl sm:text-3xl font-extrabold font-mono tabular-nums tracking-tight text-spruce-950 dark:text-white">
          {kpis.total}
        </p>
        <p className="text-[11px] text-spruce-500 dark:text-spruce-400 truncate">
          All incidents in desk
        </p>
      </div>
    </div>
  );
}
