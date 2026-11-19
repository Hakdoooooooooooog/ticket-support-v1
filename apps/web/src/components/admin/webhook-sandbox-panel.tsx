'use client';

import { useQueryClient } from '@tanstack/react-query';
import {
  Send,
  RefreshCw,
  ShieldCheck,
  MessageSquare,
  Loader2,
  EyeOff,
  Eye,
} from 'lucide-react';
import {
  getSettingsControllerGetDiscordSandboxFeedQueryKey,
  useSettingsControllerGetDiscordSandboxFeed,
  useSettingsControllerSendTestDiscord,
} from '@api/endpoints/settings/settings';
import { Button } from '@ui/button';
import { toast } from '@store/toast.store';
import { recordSandboxChecklistStep } from '@lib/demo-showcase';
import { extractApiErrorMessage } from '@lib/helpers';

export interface WebhookSandboxPanelProps {
  isSandboxEnabled: boolean;
  isDiscordEnabled: boolean;
  redactPii: boolean;
  onToggleRedactPii: (nextValue: boolean) => Promise<void>;
  isSavingRedactPii?: boolean;
}

function colorIntToHex(color: number | null): string {
  if (typeof color !== 'number' || !Number.isFinite(color) || color <= 0) {
    return '#1d6f5f';
  }
  return `#${Math.min(0xffffff, Math.max(0, Math.floor(color)))
    .toString(16)
    .padStart(6, '0')}`;
}

export function WebhookSandboxPanel({
  isSandboxEnabled,
  isDiscordEnabled,
  redactPii,
  onToggleRedactPii,
  isSavingRedactPii = false,
}: WebhookSandboxPanelProps) {
  const queryClient = useQueryClient();

  const {
    data: feedData,
    isLoading,
    isFetching,
    refetch,
  } = useSettingsControllerGetDiscordSandboxFeed({
    query: {
      staleTime: 15_000,
    },
  });

  const sendTestDiscord = useSettingsControllerSendTestDiscord();
  const entries = feedData?.entries ?? [];

  const handleSendTestAlert = async () => {
    try {
      const result = await sendTestDiscord.mutateAsync({ data: {} });
      await queryClient.invalidateQueries({
        queryKey: getSettingsControllerGetDiscordSandboxFeedQueryKey(),
      });
      recordSandboxChecklistStep('inspect-sandbox');
      toast.success(
        result.message ||
          (result.mode === 'sandbox'
            ? 'Virtual webhook payload captured in sandbox feed.'
            : 'Discord test alert dispatched.'),
      );
    } catch (err) {
      toast.error(
        extractApiErrorMessage(err, 'Unable to trigger test Discord alert.'),
      );
    }
  };

  return (
    <div className="rounded-xl border border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900 p-5 space-y-4 shadow-2xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <MessageSquare className="size-4 text-spruce-700 dark:text-spruce-300" />
            <h3 className="text-sm font-bold text-spruce-950 dark:text-white">
              Virtual Webhook &amp; Thread Feed
            </h3>
          </div>
          <p className="text-xs text-spruce-600 dark:text-spruce-400">
            {isSandboxEnabled
              ? 'Demo sandbox intercepts all outbound webhook calls locally so you can test embeds, threads, and PII redaction safely without entering external tokens.'
              : 'Recent sandbox webhook payloads recorded while previewing Discord alert formatting.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isSavingRedactPii}
            onClick={() => void onToggleRedactPii(!redactPii)}
            className="h-8 text-xs gap-1.5 cursor-pointer"
          >
            {redactPii ? (
              <EyeOff className="size-3.5 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Eye className="size-3.5 text-amber-600 dark:text-amber-400" />
            )}
            <span>{redactPii ? 'PII Redaction: On' : 'PII Redaction: Off'}</span>
          </Button>

          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => void refetch()}
            disabled={isFetching}
            className="h-8 px-2.5 text-xs gap-1 cursor-pointer"
            title="Refresh sandbox feed"
          >
            <RefreshCw className={`size-3.5 ${isFetching ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {/* Interactive test trigger */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-spruce-200/80 dark:border-spruce-800 bg-spruce-50/70 dark:bg-spruce-950/60 px-3.5 py-2.5">
        <p className="text-xs text-spruce-600 dark:text-spruce-400">
          Dispatch a sample alert payload to inspect thread formatting and live PII masking.
        </p>
        <Button
          type="button"
          size="sm"
          onClick={() => void handleSendTestAlert()}
          disabled={sendTestDiscord.isPending || (!isSandboxEnabled && !isDiscordEnabled)}
          className="ts-btn-primary h-8 px-3.5 text-xs gap-1.5 shrink-0 cursor-pointer"
        >
          {sendTestDiscord.isPending ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Send className="size-3.5" />
          )}
          <span>Send Test Alert</span>
        </Button>
      </div>

      {/* Feed list */}
      {isLoading ? (
        <div className="py-10 flex items-center justify-center gap-2 text-xs text-spruce-500 dark:text-spruce-400">
          <Loader2 className="size-4 animate-spin" />
          <span>Loading virtual webhook feed...</span>
        </div>
      ) : entries.length === 0 ? (
        <div className="rounded-lg border border-dashed border-spruce-200 dark:border-spruce-800 p-6 text-center space-y-1.5">
          <p className="text-xs font-medium text-spruce-800 dark:text-spruce-200">
            No captured webhook payloads yet
          </p>
          <p className="text-xs text-spruce-500 dark:text-spruce-400">
            Click &ldquo;Send Test Alert&rdquo; above or create an urgent ticket to inspect a formatted thread embed here.
          </p>
        </div>
      ) : (
        <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
          {entries.map((entry) => (
            <div
              key={entry.id}
              className="rounded-lg border border-spruce-200 dark:border-spruce-800 bg-spruce-50/50 dark:bg-spruce-950/60 p-3.5 pl-4 space-y-2 border-l-4"
              style={{ borderLeftColor: colorIntToHex(entry.color) }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-spruce-500 dark:text-spruce-400">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-spruce-800 dark:text-spruce-200">
                    {entry.eventKind}
                  </span>
                  {entry.threadName && (
                    <span className="font-mono">#{entry.threadName}</span>
                  )}
                  {entry.redactPii && (
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                      <ShieldCheck className="size-3" />
                      PII Redacted
                    </span>
                  )}
                </div>
                <time dateTime={entry.createdAt}>
                  {new Date(entry.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </time>
              </div>

              <p className="text-xs font-bold text-spruce-950 dark:text-white">
                {entry.title}
              </p>

              {entry.description && (
                <p className="text-xs text-spruce-700 dark:text-spruce-300 leading-relaxed break-words">
                  {entry.description}
                </p>
              )}

              {entry.fields.length > 0 && (
                <div className="grid sm:grid-cols-2 gap-2 pt-1">
                  {entry.fields.map((field, index) => (
                    <div
                      key={`${entry.id}-${field.name}-${index}`}
                      className="rounded bg-white dark:bg-spruce-900 border border-spruce-200/70 dark:border-spruce-800 px-2.5 py-1.5"
                    >
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-spruce-500 dark:text-spruce-400">
                        {field.name}
                      </p>
                      <p className="text-xs font-medium text-spruce-900 dark:text-spruce-100 break-words">
                        {field.value}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {entry.footer && (
                <p className="text-[11px] text-spruce-500 dark:text-spruce-400 pt-0.5">
                  {entry.footer}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
