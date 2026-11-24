'use client';

import { useState, useEffect, useRef } from 'react';
import { Input } from '@ui/input';
import { IconButton } from '@ui/icon-button';
import { FilterSelect } from '@ui/filter-select';
import { AuthUser, formatEnumLabel } from '@lib/helpers';
import { Search, X } from 'lucide-react';
import { useDebounce } from '@hooks/use-debounce';

interface AdminTicketFiltersProps {
  statusFilter: string;
  onSelectStatus: (status: string) => void;
  priorityFilter: string;
  onSelectPriority: (priority: string) => void;
  departmentFilter?: string;
  onSelectDepartment?: (dept: string) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;

  assignmentFilter?: 'ALL' | 'UNASSIGNED' | 'MINE' | 'ASSIGNED';
  onSelectAssignment?: (filter: 'ALL' | 'UNASSIGNED' | 'MINE' | 'ASSIGNED') => void;
  slaFilter?: 'ALL' | 'AT_RISK';
  onSelectSlaFilter?: (filter: 'ALL' | 'AT_RISK') => void;
  totalCount?: number;
  unassignedCount?: number;
  allAssignedCount?: number;
  atRiskCount?: number;

  assignedScope?: string;
  onSelectAssignedScope?: (scope: string) => void;
  agents?: AuthUser[];
  currentUserId?: string;
  myAssignedCount?: number;
  isAdmin?: boolean;
}

export function AdminTicketFilters({
  statusFilter,
  onSelectStatus,
  priorityFilter,
  onSelectPriority,
  departmentFilter = 'ALL',
  onSelectDepartment,
  searchQuery,
  onSearchChange,
  assignmentFilter = 'ALL',
  onSelectAssignment,
  slaFilter = 'ALL',
  onSelectSlaFilter,
  totalCount = 0,
  unassignedCount = 0,
  allAssignedCount = 0,
  atRiskCount = 0,
  assignedScope = 'ALL_ASSIGNED',
  onSelectAssignedScope,
  agents = [],
  currentUserId,
  myAssignedCount = 0,
  isAdmin = true,
}: AdminTicketFiltersProps) {
  const [localSearch, setLocalSearch] = useState(searchQuery);
  const debouncedSearch = useDebounce(localSearch, 300);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastCommittedSearchRef = useRef(searchQuery);
  const onSearchChangeRef = useRef(onSearchChange);

  useEffect(() => {
    onSearchChangeRef.current = onSearchChange;
  }, [onSearchChange]);

  useEffect(() => {
    if (searchQuery !== lastCommittedSearchRef.current) {
      lastCommittedSearchRef.current = searchQuery;
      setLocalSearch(searchQuery);
    }
  }, [searchQuery]);

  useEffect(() => {
    if (
      debouncedSearch === localSearch &&
      debouncedSearch !== lastCommittedSearchRef.current
    ) {
      lastCommittedSearchRef.current = debouncedSearch;
      onSearchChangeRef.current(debouncedSearch);
    }
  }, [debouncedSearch, localSearch]);

  const commitSearchImmediately = (nextValue: string) => {
    lastCommittedSearchRef.current = nextValue;
    setLocalSearch(nextValue);
    onSearchChangeRef.current(nextValue);
  };

  const statuses = ['ALL', 'OPEN', 'IN_PROGRESS', 'NEEDS_INFO', 'RESOLVED', 'CLOSED'] as const;

  const otherAgents = agents.filter((a) => a.id !== currentUserId);

  return (
    <div className="ts-filter-bar p-3.5 sm:p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {onSelectAssignment &&
            (
              [
                { id: 'ALL', label: `All (${totalCount})` },
                { id: 'UNASSIGNED', label: `Unassigned (${unassignedCount})` },
                { id: 'MINE', label: `Assigned to me (${myAssignedCount})` },
                { id: 'ASSIGNED', label: `All assigned (${allAssignedCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={assignmentFilter === tab.id}
                onClick={() => {
                  onSelectAssignment(tab.id);
                  if (tab.id === 'MINE') onSelectAssignedScope?.('MINE');
                  else if (tab.id === 'ASSIGNED') onSelectAssignedScope?.('ALL_ASSIGNED');
                }}
                className={`ts-filter-chip ${assignmentFilter === tab.id ? 'active' : ''}`}
              >
                {tab.label}
              </button>
            ))}

          {onSelectSlaFilter && (
            <>
              <span
                aria-hidden="true"
                className="hidden sm:inline-block h-4 w-px bg-spruce-200 dark:bg-spruce-700/80 mx-1"
              />
              <button
                type="button"
                aria-pressed={slaFilter === 'AT_RISK'}
                onClick={() =>
                  onSelectSlaFilter(slaFilter === 'AT_RISK' ? 'ALL' : 'AT_RISK')
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs border transition-colors cursor-pointer ${
                  slaFilter === 'AT_RISK'
                    ? 'border-rose-400 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-200 font-semibold shadow-2xs'
                    : 'border-dashed border-spruce-300 dark:border-spruce-700 bg-transparent text-spruce-700 dark:text-spruce-300 hover:bg-spruce-100/70 dark:hover:bg-spruce-800/60 font-medium'
                }`}
              >
                <span>At risk / Breached SLA ({atRiskCount})</span>
              </button>
            </>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {statuses.map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => onSelectStatus(status)}
              className={`ts-filter-chip ${statusFilter === status ? 'active' : ''}`}
            >
              {status === 'ALL' ? 'All statuses' : formatEnumLabel(status)}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between pt-2.5 border-t border-spruce-200/70 dark:border-spruce-800/70">
        <div className="flex flex-wrap items-center gap-2">
          <FilterSelect
            ariaLabel="Filter by department"
            value={departmentFilter}
            onChange={(val) => onSelectDepartment?.(val)}
            options={[
              { value: 'ALL', label: 'All departments' },
              { value: 'TECHNICAL_SUPPORT', label: 'Technical support' },
              { value: 'GENERAL', label: 'General' },
            ]}
          />

          <FilterSelect
            ariaLabel="Filter by priority"
            value={priorityFilter}
            onChange={(val) => onSelectPriority(val)}
            options={[
              { value: 'ALL', label: 'All priorities' },
              { value: 'URGENT', label: 'Urgent only' },
              { value: 'HIGH', label: 'High only' },
              { value: 'MEDIUM', label: 'Medium only' },
              { value: 'LOW', label: 'Low only' },
            ]}
          />

          {isAdmin &&
            assignmentFilter === 'ASSIGNED' &&
            otherAgents.length > 0 &&
            onSelectAssignedScope && (
              <FilterSelect
                ariaLabel="Filter by assigned agent"
                value={assignedScope}
                onChange={(val) => onSelectAssignedScope(val)}
                options={[
                  { value: 'ALL_ASSIGNED', label: 'All assigned staff' },
                  ...agents.map((a) => ({
                    value: a.id,
                    label: a.fullName,
                  })),
                ]}
              />
            )}
        </div>

        <div className="relative w-full sm:w-80">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-spruce-400" />
          <Input
            ref={searchInputRef}
            data-search-input="true"
            placeholder="Search tickets by #ID, title, description..."
            value={localSearch}
            onChange={(e) => setLocalSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitSearchImmediately(localSearch);
              }
            }}
            className="ts-input h-8 pl-8 pr-8 text-xs"
          />
          {localSearch && (
            <IconButton
              label="Clear search"
              size="xs"
              onClick={() => {
                commitSearchImmediately('');
                searchInputRef.current?.focus();
              }}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 text-spruce-500 hover:text-spruce-800 dark:hover:text-spruce-200"
            >
              <X className="size-3" />
            </IconButton>
          )}
        </div>
      </div>
    </div>
  );
}
