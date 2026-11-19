'use client';

import { useState, useRef, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@ui/card';
import { Button } from '@ui/button';
import { Input } from '@ui/input';
import {
  Mail,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  AlertOctagon,
  Search,
  Send,
  Loader2,
  Clock,
  Eye,
} from 'lucide-react';
import {
  useEmailDeliveryLogs,
  useRetryAllFailedEmails,
  useRetrySingleEmail,
} from '@lib/email-delivery-api';
import { EmailPreviewDialog } from './email-preview-dialog';
import { toast } from '@store/toast.store';
import { formatRelativeTime } from '@lib/helpers';
import {
  COLLECTION_PAGE_SIZE_OPTIONS,
  DEFAULT_COLLECTION_PAGE_SIZE,
} from '@hooks/use-client-pagination';
import { usePreferredPageSize } from '@hooks/use-preferred-page-size';
import { PaginationBar } from '@ui/pagination-bar';

export interface EmailDeliveryOutboxProps {
  isActive?: boolean;
}

export function EmailDeliveryOutbox({ isActive = true }: EmailDeliveryOutboxProps) {
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [limit, setLimit] = usePreferredPageSize(
    'admin:email-outbox',
    DEFAULT_COLLECTION_PAGE_SIZE,
    COLLECTION_PAGE_SIZE_OPTIONS,
  );
  const [isHighlighted, setIsHighlighted] = useState<boolean>(false);
  const [previewLogId, setPreviewLogId] = useState<string | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const highlightTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const handleFocusOutbox = () => {
      setIsHighlighted(true);
      if (highlightTimeoutRef.current) {
        clearTimeout(highlightTimeoutRef.current);
      }
      highlightTimeoutRef.current = setTimeout(() => {
        setIsHighlighted(false);
      }, 2200);

      cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      cardRef.current?.focus({ preventScroll: true });
    };

    window.addEventListener('ticketsupport:focus-email-outbox', handleFocusOutbox);
    return () => {
      window.removeEventListener('ticketsupport:focus-email-outbox', handleFocusOutbox);
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current);
      }
      if (highlightTimeoutRef.current) {
        clearTimeout(highlightTimeoutRef.current);
      }
    };
  }, []);

  const { data, isLoading, isFetching, refetch } = useEmailDeliveryLogs(
    {
      status: statusFilter || undefined,
      search: debouncedSearch || undefined,
      limit,
      offset: (page - 1) * limit,
    },
    { enabled: isActive },
  );

  const retryAllMutation = useRetryAllFailedEmails();
  const retrySingleMutation = useRetrySingleEmail();

  const handleSearchChange = (val: string) => {
    setSearchTerm(val);
    if (searchTimeoutRef.current) {
      clearTimeout(searchTimeoutRef.current);
    }
    searchTimeoutRef.current = setTimeout(() => {
      setDebouncedSearch(val.trim());
      setPage(1);
    }, 300);
  };

  const handleRetryAll = async () => {
    try {
      const res = await retryAllMutation.mutateAsync();
      toast.success(
        `Dispatched retry for ${res.count} failed email${res.count === 1 ? '' : 's'}.`,
      );
      refetch();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to replay failed emails');
    }
  };

  const handleRetrySingle = async (logId: string) => {
    try {
      await retrySingleMutation.mutateAsync(logId);
      toast.success('Queued email for immediate re-delivery.');
      refetch();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to retry email delivery');
    }
  };

  const summary = data?.summary || {
    sentCount: 0,
    retryingCount: 0,
    failedRetryableCount: 0,
    failedPermanentCount: 0,
    totalFailedCount: 0,
  };

  const items = data?.items || [];

  return (
    <Card
      ref={cardRef}
      id="email-delivery-outbox-card"
      tabIndex={-1}
      className={`border-spruce-200 dark:border-spruce-800 scroll-mt-24 outline-none transition-all duration-300 ${
        isHighlighted
          ? 'ring-2 ring-rose-500 dark:ring-rose-400 shadow-lg'
          : 'focus-visible:ring-2 focus-visible:ring-spruce-500'
      }`}
    >
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="text-sm font-semibold flex items-center gap-2 text-spruce-900 dark:text-spruce-100">
              <Mail className="size-4 text-spruce-600 dark:text-spruce-300" />
              <span>Outbound Email Queue &amp; Delivery Outbox</span>
            </CardTitle>
            <p className="text-[11px] text-spruce-500 dark:text-spruce-400 mt-1">
              Background email queue tracking, automated retry schedules, and previewable delivery logs.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => refetch()}
              className="h-7 text-xs px-2.5 flex items-center gap-1.5"
            >
              <RefreshCw className="size-3 text-spruce-500" />
              <span>Refresh</span>
            </Button>

            <Button
              type="button"
              size="sm"
              disabled={retryAllMutation.isPending || summary.failedRetryableCount === 0}
              onClick={handleRetryAll}
              className="h-7 text-xs px-3 bg-spruce-700 hover:bg-spruce-800 text-white flex items-center gap-1.5 disabled:opacity-50"
            >
              {retryAllMutation.isPending ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Send className="size-3" />
              )}
              <span>Retry All Failed ({summary.failedRetryableCount})</span>
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* KPI Summary Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          <div className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/20">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-emerald-800 dark:text-emerald-300">
                Delivered
              </span>
              <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
            </div>
            <p className="text-lg font-bold text-emerald-900 dark:text-emerald-100 mt-1">
              {summary.sentCount}
            </p>
          </div>

          <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/50 dark:bg-amber-950/20">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                In Retry Queue
              </span>
              <RefreshCw className="size-3.5 text-amber-600 dark:text-amber-400" />
            </div>
            <p className="text-lg font-bold text-amber-900 dark:text-amber-100 mt-1">
              {summary.retryingCount}
            </p>
          </div>

          <div className="p-3 rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50/50 dark:bg-rose-950/20">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-rose-800 dark:text-rose-300">
                Failed (Retryable)
              </span>
              <AlertCircle className="size-3.5 text-rose-600 dark:text-rose-400" />
            </div>
            <p className="text-lg font-bold text-rose-900 dark:text-rose-100 mt-1">
              {summary.failedRetryableCount}
            </p>
          </div>

          <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/20">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300">
                Suppressed
              </span>
              <Clock className="size-3.5 text-slate-500" />
            </div>
            <p className="text-lg font-bold text-slate-900 dark:text-slate-100 mt-1">
              {summary.suppressedCount ?? 0}
            </p>
          </div>

          <div className="p-3 rounded-xl border border-spruce-200 dark:border-spruce-800 bg-spruce-50/50 dark:bg-spruce-900/20">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-spruce-700 dark:text-spruce-300">
                Hard Bounces
              </span>
              <AlertOctagon className="size-3.5 text-spruce-500" />
            </div>
            <p className="text-lg font-bold text-spruce-900 dark:text-spruce-100 mt-1">
              {summary.failedPermanentCount}
            </p>
          </div>
        </div>

        {/* Filters & Search */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-spruce-100 dark:bg-spruce-900 border border-spruce-200 dark:border-spruce-800">
            {[
              { id: '', label: 'All Logs' },
              { id: 'FAILED', label: `Failed (${summary.totalFailedCount})` },
              { id: 'RETRYING', label: `Retrying (${summary.retryingCount})` },
              {
                id: 'SUPPRESSED',
                label:
                  summary.suppressedCount !== undefined
                    ? `Suppressed (${summary.suppressedCount})`
                    : 'Suppressed',
              },
              { id: 'SENT', label: 'Delivered' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setStatusFilter(tab.id);
                  setPage(1);
                }}
                className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-white dark:bg-spruce-800 text-spruce-950 dark:text-white shadow-xs'
                    : 'text-spruce-600 dark:text-spruce-400 hover:text-spruce-950 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-64">
            <Search className="size-3.5 text-spruce-400 absolute left-2.5 top-2.5" />
            <Input
              type="text"
              value={searchTerm}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Search recipient or subject..."
              className="h-8 pl-8 text-xs font-sans"
            />
          </div>
        </div>

        <PaginationBar
          page={page}
          limit={limit}
          total={data?.total ?? items.length}
          totalPages={Math.max(1, Math.ceil((data?.total ?? items.length) / limit))}
          itemLabel="email logs"
          isFetching={isFetching}
          onPageChange={setPage}
          onLimitChange={(nextLimit) => {
            setLimit(nextLimit);
            setPage(1);
          }}
          testId="email-outbox-pagination-bar"
        />

        {/* Delivery Logs Table */}
        <div className="rounded-xl border border-spruce-200 dark:border-spruce-800 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-spruce-50 dark:bg-spruce-900/60 border-b border-spruce-200 dark:border-spruce-800 text-[11px] font-semibold text-spruce-600 dark:text-spruce-400">
                <tr>
                  <th className="py-2.5 px-3">Recipient</th>
                  <th className="py-2.5 px-3">Template</th>
                  <th className="py-2.5 px-3">Subject</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Attempts</th>
                  <th className="py-2.5 px-3">Last Activity</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-spruce-100 dark:divide-spruce-800/60 font-sans">
                {isLoading ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-spruce-500 text-xs">
                      <Loader2 className="size-4 animate-spin inline-block mr-2" />
                      Loading delivery records...
                    </td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-spruce-500 text-xs">
                      No email delivery records match the current filters.
                    </td>
                  </tr>
                ) : (
                  items.map((log) => {
                    const isFailed = log.status === 'FAILED';
                    const isRetrying = log.status === 'RETRYING';
                    const isDelivered = log.status === 'SENT';
                    const isQueuedOrProcessing =
                      log.status === 'PENDING' ||
                      (log.status as string) === 'QUEUED' ||
                      (log.status as string) === 'PROCESSING';
                    const isSuppressed = (log.status as string) === 'SUPPRESSED';
                    const attempts = log.attempts ?? (log as any).attemptsMade ?? 0;
                    const maxAttempts = log.maxAttempts ?? 5;

                    return (
                      <tr
                        key={log.id}
                        className="hover:bg-spruce-50/50 dark:hover:bg-spruce-900/30 transition-colors"
                      >
                        <td className="py-2.5 px-3 font-medium text-spruce-900 dark:text-spruce-100">
                          {log.recipientEmail}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-spruce-100 dark:bg-spruce-800 text-spruce-700 dark:text-spruce-300">
                            {log.templateKey}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 max-w-[200px] truncate text-spruce-700 dark:text-spruce-300" title={log.subject}>
                          {log.subject}
                        </td>
                        <td className="py-2.5 px-3">
                          {isDelivered && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                              <CheckCircle2 className="size-3" />
                              Delivered
                            </span>
                          )}
                          {isQueuedOrProcessing && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-spruce-500/10 text-spruce-700 dark:text-spruce-300 border border-spruce-500/20">
                              <Loader2 className="size-3 animate-spin" />
                              {(log.status as string) === 'PROCESSING' ? 'Processing' : 'Queued'}
                            </span>
                          )}
                          {isSuppressed && (
                            <div className="space-y-0.5">
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-500/10 text-slate-600 dark:text-slate-400 border border-slate-500/20"
                                title={log.lastError || 'Suppressed'}
                              >
                                <Clock className="size-3" />
                                Suppressed
                              </span>
                              {log.lastError && (
                                <p
                                  className="text-[10px] text-spruce-500 dark:text-spruce-400 max-w-[180px] truncate"
                                  title={log.lastError}
                                >
                                  {log.lastError}
                                </p>
                              )}
                            </div>
                          )}
                          {isRetrying && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20">
                              <RefreshCw className="size-3 animate-spin" />
                              Retrying ({attempts}/{maxAttempts})
                            </span>
                          )}
                          {isFailed && (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                log.isRetryable
                                  ? 'bg-rose-500/10 text-rose-700 dark:text-rose-400 border-rose-500/20'
                                  : 'bg-slate-500/10 text-slate-700 dark:text-slate-400 border-slate-500/20'
                              }`}
                              title={log.lastError || 'Delivery failure'}
                            >
                              <AlertCircle className="size-3" />
                              {log.isRetryable ? 'Failed' : 'Hard Bounce'}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-spruce-600 dark:text-spruce-400 font-mono text-[11px]">
                          {attempts} / {maxAttempts}
                        </td>
                        <td className="py-2.5 px-3 text-spruce-500 text-[11px]">
                          {formatRelativeTime(log.sentAt || log.createdAt)}
                          {log.lastError && (
                            <p className="text-[10px] text-rose-600 dark:text-rose-400 truncate max-w-[180px]" title={log.lastError}>
                              {log.lastError}
                            </p>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setPreviewLogId(log.id)}
                              className="h-6 text-[11px] px-2 text-spruce-700 dark:text-spruce-300 hover:text-spruce-950 dark:hover:text-white gap-1 cursor-pointer"
                            >
                              <Eye className="size-3" />
                              <span>Preview</span>
                            </Button>
                            {(isFailed || isRetrying) && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                disabled={retrySingleMutation.isPending}
                                onClick={() => handleRetrySingle(log.id)}
                                className="h-6 text-[11px] px-2 text-spruce-600 dark:text-spruce-400 hover:text-spruce-950 dark:hover:text-white cursor-pointer"
                              >
                                Retry
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </CardContent>
      <EmailPreviewDialog
        logId={previewLogId}
        onClose={() => setPreviewLogId(null)}
      />
    </Card>
  );
}
