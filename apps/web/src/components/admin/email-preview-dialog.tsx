'use client';

import { useEffect, useState } from 'react';
import {
  X,
  Mail,
  Code2,
  FileText,
  AlertCircle,
  Loader2,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { useSettingsControllerGetEmailLogDetail } from '@api/endpoints/settings/settings';
import { recordSandboxChecklistStep } from '@lib/demo-showcase';
import { Button } from '@ui/button';

export interface EmailPreviewDialogProps {
  logId: string | null;
  onClose: () => void;
}

export function EmailPreviewDialog({
  logId,
  onClose,
}: EmailPreviewDialogProps) {
  const [viewMode, setViewMode] = useState<'html' | 'text'>('html');

  const {
    data: detail,
    isLoading,
    isError,
    refetch,
  } = useSettingsControllerGetEmailLogDetail(logId || '', {
    query: {
      enabled: Boolean(logId),
    },
  });

  useEffect(() => {
    if (!logId) return;
    setViewMode('html');
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [logId, onClose]);

  useEffect(() => {
    if (logId && detail) {
      recordSandboxChecklistStep('inspect-sandbox');
    }
  }, [logId, detail]);

  if (!logId) {
    return null;
  }

  const transportLabel =
    typeof detail?.transport === 'string' ? detail.transport : null;
  const messageIdLabel =
    typeof detail?.messageId === 'string' ? detail.messageId : null;
  const htmlBody = typeof detail?.html === 'string' ? detail.html : null;
  const textBody = typeof detail?.text === 'string' ? detail.text : null;
  const lastErrorText =
    typeof detail?.lastError === 'string' ? detail.lastError : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="email-preview-dialog-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl border border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-spruce-200 dark:border-spruce-800 bg-spruce-50/70 dark:bg-spruce-950/60">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <Mail className="size-4 text-spruce-700 dark:text-spruce-300 shrink-0" />
              <h3
                id="email-preview-dialog-title"
                className="text-sm font-bold text-spruce-950 dark:text-white truncate"
              >
                {detail?.subject || 'Rendered Email Preview'}
              </h3>
            </div>
            {detail && (
              <p className="text-xs text-spruce-600 dark:text-spruce-400 truncate">
                To: <span className="font-medium text-spruce-900 dark:text-spruce-200">{detail.recipientEmail}</span>
                {' · '}
                Template: <span className="font-mono">{detail.templateKey}</span>
                {transportLabel ? ` · Transport: ${transportLabel}` : ''}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close email preview"
            className="p-1.5 rounded-lg text-spruce-500 hover:text-spruce-900 hover:bg-spruce-200/60 dark:text-spruce-400 dark:hover:text-white dark:hover:bg-spruce-800 cursor-pointer shrink-0"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Metadata + View Toggle Bar */}
        {detail && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 border-b border-spruce-100 dark:border-spruce-800/80 bg-white dark:bg-spruce-900 text-xs">
            <div className="flex flex-wrap items-center gap-3 text-spruce-600 dark:text-spruce-400">
              <span className="inline-flex items-center gap-1 font-medium">
                {detail.status === 'SENT' ? (
                  <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Clock className="size-3.5 text-amber-600 dark:text-amber-400" />
                )}
                <span>{detail.status}</span>
              </span>
              {messageIdLabel && (
                <span className="font-mono text-[11px] truncate max-w-[260px]" title={messageIdLabel}>
                  ID: {messageIdLabel}
                </span>
              )}
              <span>
                Attempts: {detail.attemptsMade}/{detail.maxAttempts}
              </span>
            </div>

            <div
              role="tablist"
              aria-label="Email body format"
              className="inline-flex rounded-lg border border-spruce-200 dark:border-spruce-700 bg-spruce-50 dark:bg-spruce-950 p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'html'}
                onClick={() => setViewMode('html')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                  viewMode === 'html'
                    ? 'bg-white dark:bg-spruce-800 text-spruce-950 dark:text-white shadow-2xs'
                    : 'text-spruce-600 dark:text-spruce-400 hover:text-spruce-900 dark:hover:text-white'
                }`}
              >
                <Code2 className="size-3.5" />
                <span>HTML</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'text'}
                onClick={() => setViewMode('text')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                  viewMode === 'text'
                    ? 'bg-white dark:bg-spruce-800 text-spruce-950 dark:text-white shadow-2xs'
                    : 'text-spruce-600 dark:text-spruce-400 hover:text-spruce-900 dark:hover:text-white'
                }`}
              >
                <FileText className="size-3.5" />
                <span>Plain Text</span>
              </button>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 min-h-[340px] overflow-auto bg-spruce-50/40 dark:bg-spruce-950/40 p-4">
          {isLoading ? (
            <div className="h-[320px] flex flex-col items-center justify-center gap-2 text-xs text-spruce-500 dark:text-spruce-400">
              <Loader2 className="size-5 animate-spin text-spruce-600 dark:text-spruce-300" />
              <span>Loading rendered email payload...</span>
            </div>
          ) : isError || !detail ? (
            <div className="h-[320px] flex flex-col items-center justify-center gap-3 text-center px-4">
              <AlertCircle className="size-6 text-rose-500" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-spruce-900 dark:text-white">
                  Unable to load email preview
                </p>
                <p className="text-xs text-spruce-500 dark:text-spruce-400">
                  The delivery log may have been pruned or temporarily unreachable.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void refetch()}
              >
                Retry
              </Button>
            </div>
          ) : viewMode === 'html' ? (
            <iframe
              sandbox=""
              title={`Email preview: ${detail.subject}`}
              srcDoc={
                htmlBody ||
                '<div style="font-family:sans-serif;padding:24px;color:#475569;">No HTML body recorded for this delivery log.</div>'
              }
              className="w-full h-[420px] rounded-xl border border-spruce-200 dark:border-spruce-800 bg-white"
            />
          ) : (
            <pre className="w-full min-h-[320px] rounded-xl border border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-950 p-4 text-xs font-mono text-spruce-800 dark:text-spruce-200 whitespace-pre-wrap break-words leading-relaxed">
              {textBody || 'No plain-text fallback recorded for this email.'}
            </pre>
          )}
        </div>

        {/* Footer */}
        {lastErrorText && (
          <div className="px-5 py-2.5 border-t border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300">
            Delivery note: {lastErrorText}
          </div>
        )}
      </div>
    </div>
  );
}
