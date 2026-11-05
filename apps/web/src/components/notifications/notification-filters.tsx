'use client';

import { useState, useEffect } from 'react';
import { Input } from '@ui/input';
import { Search, X } from 'lucide-react';
import { useDebounce } from '@hooks/use-debounce';

export interface NotificationFiltersProps {
  activeFilter: 'ALL' | 'UNREAD';
  onFilterChange: (filter: 'ALL' | 'UNREAD') => void;
  totalCount: number;
  unreadCount: number;
  searchQuery: string;
  onSearchChange: (query: string) => void;
}

export function NotificationFilters({
  activeFilter,
  onFilterChange,
  totalCount,
  unreadCount,
  searchQuery,
  onSearchChange,
}: NotificationFiltersProps) {
  const [localSearch, setLocalSearch] = useState(searchQuery);
  const debouncedSearch = useDebounce(localSearch, 300);

  useEffect(() => {
    setLocalSearch(searchQuery);
  }, [searchQuery]);

  useEffect(() => {
    if (debouncedSearch !== searchQuery) {
      onSearchChange(debouncedSearch);
    }
  }, [debouncedSearch, onSearchChange, searchQuery]);

  return (
    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
      {/* Filter Tabs */}
      <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-spruce-100/80 dark:bg-spruce-900/60 border border-spruce-200 dark:border-spruce-800 w-fit">
        <button
          type="button"
          onClick={() => onFilterChange('ALL')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
            activeFilter === 'ALL'
              ? 'bg-white dark:bg-spruce-800 text-spruce-950 dark:text-white shadow-xs'
              : 'text-spruce-600 dark:text-spruce-400 hover:text-spruce-900 dark:hover:text-spruce-100'
          }`}
        >
          <span>All</span>
          <span className="text-[11px] px-1.5 py-0.2 rounded-full bg-spruce-100 dark:bg-spruce-900/80 text-spruce-700 dark:text-spruce-300 font-mono">
            {totalCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => onFilterChange('UNREAD')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
            activeFilter === 'UNREAD'
              ? 'bg-white dark:bg-spruce-800 text-spruce-950 dark:text-white shadow-xs'
              : 'text-spruce-600 dark:text-spruce-400 hover:text-spruce-900 dark:hover:text-spruce-100'
          }`}
        >
          <span>Unread</span>
          <span
            className={`text-[11px] px-1.5 py-0.2 rounded-full font-mono ${
              unreadCount > 0
                ? 'bg-blue-100 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 font-bold'
                : 'bg-spruce-100 dark:bg-spruce-900/80 text-spruce-700 dark:text-spruce-300'
            }`}
          >
            {unreadCount}
          </span>
        </button>
      </div>

      {/* Search Bar */}
      <div className="relative w-full sm:w-80">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-spruce-400" />
        <Input
          placeholder="Search by title, message, or #ticket ID..."
          value={localSearch}
          onChange={(e) => setLocalSearch(e.target.value)}
          className="ts-input pl-9 pr-8 text-xs h-9 bg-white dark:bg-spruce-950/70 border-spruce-200 dark:border-spruce-800"
        />
        {localSearch && (
          <button
            type="button"
            onClick={() => {
              setLocalSearch('');
              onSearchChange('');
            }}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-spruce-400 hover:text-spruce-700 dark:hover:text-spruce-200 transition-colors"
            title="Clear search query"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
