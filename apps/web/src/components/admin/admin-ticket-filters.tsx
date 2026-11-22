'use client';

import { useState, useEffect, useRef } from 'react';
import { Card, CardContent } from '@ui/card';
import { Button } from '@ui/button';
import { Input } from '@ui/input';
import { AuthUser, resolveTicketAssigneeId, formatEnumLabel } from '@lib/helpers';
import type { Ticket } from '@components/ticket-list';
import { Search, X } from 'lucide-react';
import { useDebounce } from '@hooks/use-debounce';

interface AdminTicketFiltersProps {
  mode: 'ALL_TICKETS' | 'ASSIGNED_TICKETS';
  statusFilter: string;
  onSelectStatus: (status: string) => void;
  priorityFilter: string;
  onSelectPriority: (priority: string) => void;
  departmentFilter?: string;
  onSelectDepartment?: (dept: string) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;

  assignmentFilter?: 'ALL' | 'UNASSIGNED' | 'ASSIGNED';
  onSelectAssignment?: (filter: 'ALL' | 'UNASSIGNED' | 'ASSIGNED') => void;
  totalCount?: number;
  unassignedCount?: number;
  allAssignedCount?: number;

  assignedScope?: string;
  onSelectAssignedScope?: (scope: string) => void;
  agents?: AuthUser[];
  currentUserId?: string;
  myAssignedCount?: number;
  allTickets?: Ticket[];
  isAdmin?: boolean;
}

export function AdminTicketFilters({
  mode,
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
  totalCount = 0,
  unassignedCount = 0,
  allAssignedCount = 0,
  assignedScope = 'MINE',
  onSelectAssignedScope,
  agents = [],
  currentUserId,
  myAssignedCount = 0,
  allTickets = [],
  isAdmin = true,
}: AdminTicketFiltersProps) {
  const [localSearch, setLocalSearch] = useState(searchQuery);
  const debouncedSearch = useDebounce(localSearch, 300);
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

  return (
    <div className="ts-filter-bar p-3.5 sm:p-4 space-y-3">
      {mode === 'ASSIGNED_TICKETS' && (
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-spruce-200/70 dark:border-spruce-800/70">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant={assignedScope === 'MINE' ? 'default' : 'outline'}
              onClick={() => onSelectAssignedScope?.('MINE')}
              className="text-xs h-7"
            >
              Assigned to me ({myAssignedCount})
            </Button>
            {isAdmin && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant={assignedScope === 'ALL_ASSIGNED' ? 'default' : 'outline'}
                  onClick={() => onSelectAssignedScope?.('ALL_ASSIGNED')}
                  className="text-xs h-7"
                >
                  All assigned tickets ({allAssignedCount})
                </Button>
                {agents
                  .filter((a) => a.id !== currentUserId)
                  .map((agent) => {
                    const count = allTickets.filter(
                      (t) => resolveTicketAssigneeId(t) === agent.id,
                    ).length;
                    return (
                      <Button
                        key={agent.id}
                        type="button"
                        size="sm"
                        variant={assignedScope === agent.id ? 'default' : 'ghost'}
                        onClick={() => onSelectAssignedScope?.(agent.id)}
                        className="text-xs h-7"
                      >
                        {agent.fullName} ({count})
                      </Button>
                    );
                  })}
              </>
            )}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {statuses.map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => onSelectStatus(status)}
              className={`ts-filter-chip ${statusFilter === status ? 'active' : ''}`}
            >
              {status === 'ALL' ? 'All' : formatEnumLabel(status)}
            </button>
          ))}
        </div>

        {mode === 'ALL_TICKETS' && onSelectAssignment && (
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: 'ALL', label: `All (${totalCount})` },
                { id: 'UNASSIGNED', label: `Unassigned (${unassignedCount})` },
                { id: 'ASSIGNED', label: `Assigned (${allAssignedCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectAssignment(tab.id)}
                className={`ts-filter-chip ${assignmentFilter === tab.id ? 'active' : ''}`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center justify-between pt-2.5 border-t border-spruce-200/70 dark:border-spruce-800/70">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by department"
            value={departmentFilter}
            onChange={(e) => onSelectDepartment?.(e.target.value)}
            className="ts-select h-8 text-xs py-0"
          >
            <option value="ALL">All departments</option>
            <option value="TECHNICAL_SUPPORT">Technical support</option>
            <option value="GENERAL">General</option>
          </select>

          <select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => onSelectPriority(e.target.value)}
            className="ts-select h-8 text-xs py-0"
          >
            <option value="ALL">All priorities</option>
            <option value="URGENT">Urgent only</option>
            <option value="HIGH">High only</option>
            <option value="MEDIUM">Medium only</option>
            <option value="LOW">Low only</option>
          </select>
        </div>

        <div className="relative w-full sm:w-80">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-spruce-400" />
          <Input
            data-search-input="true"
            placeholder={
              mode === 'ALL_TICKETS'
                ? 'Search tickets by #ID, title, description...'
                : 'Search assigned tickets by #ID, title...'
            }
            value={localSearch}
            onChange={(e) => setLocalSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commitSearchImmediately(localSearch);
              }
            }}
            className="ts-input h-8 pl-8 pr-7 text-xs"
          />
          {localSearch && (
            <button
              type="button"
              onClick={() => {
                commitSearchImmediately('');
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-spruce-400 hover:text-spruce-700 dark:hover:text-spruce-200 transition-colors"
              title="Clear search"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
