"use client";

import { useState, useEffect, type SubmitEvent } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent } from "@ui/card";
import { Button } from "@ui/button";
import { Badge } from "@ui/badge";
import { Input } from "@ui/input";
import {
  auditControllerFindAll,
  auditControllerGetSettings,
  auditControllerUpdateSettings,
} from "@api/endpoints/audit/audit";
import { formatCommentTime, formatEnumLabel } from "@lib/helpers";
import { useDebounce } from "@hooks/use-debounce";
import {
  COLLECTION_PAGE_SIZE_OPTIONS,
  DEFAULT_COLLECTION_PAGE_SIZE,
} from "@hooks/use-client-pagination";
import { usePreferredPageSize } from "@hooks/use-preferred-page-size";
import { PaginationBar } from "@ui/pagination-bar";

export interface AuditRecord {
  id: string;
  createdAt: string;
  actorId?: string | null;
  actorEmail: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  changes?: Record<string, unknown> | null;
  ip?: string | null;
}

export interface AuditSettingsResponse {
  id: string;
  retentionDays?: number | null;
  updatedAt?: string;
  createdAt?: string;
}

export interface AuditLogsResponse {
  data: AuditRecord[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

function formatAuditChanges(changes?: Record<string, unknown> | null): string {
  if (!changes || typeof changes !== "object") return "—";

  const diffs: string[] = [];
  for (const [key, val] of Object.entries(changes)) {
    if (val && typeof val === "object") {
      const v = val as Record<string, unknown>;
      if ("from" in v || "to" in v) {
        diffs.push(
          `${key}: ${String(v.from ?? "none")} → ${String(v.to ?? "none")}`,
        );
        continue;
      }
      if ("before" in v || "after" in v) {
        diffs.push(
          `${key}: ${String(v.before ?? "none")} → ${String(v.after ?? "none")}`,
        );
        continue;
      }
    }
    diffs.push(`${key}: ${JSON.stringify(val)}`);
  }

  return diffs.length > 0 ? diffs.join("; ") : "—";
}

export function AdminAuditLogs() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [limit, setLimit] = usePreferredPageSize(
    "admin:audit",
    DEFAULT_COLLECTION_PAGE_SIZE,
    COLLECTION_PAGE_SIZE_OPTIONS,
  );
  const [actionFilter, setActionFilter] = useState("");
  const [emailSearch, setEmailSearch] = useState("");
  const debouncedEmailSearch = useDebounce(emailSearch, 300);
  const [retentionDaysInput, setRetentionDaysInput] = useState("7");

  const {
    data: logsDataRaw,
    isLoading: isLoadingLogs,
    isFetching: isFetchingLogs,
  } = useQuery({
    queryKey: ["auditLogs", page, limit, actionFilter, debouncedEmailSearch],
    queryFn: async ({ signal }) => {
      const res = await auditControllerFindAll(
        {
          page,
          limit,
          action: actionFilter || undefined,
          actorEmail: debouncedEmailSearch.trim() || undefined,
        },
        { signal },
        signal,
      );
      return res as unknown as AuditLogsResponse;
    },
  });

  const { data: settingsDataRaw, isLoading: isLoadingSettings } = useQuery({
    queryKey: ["auditSettings"],
    queryFn: async ({ signal }) => {
      const res = await auditControllerGetSettings({ signal }, signal);
      return res as unknown as AuditSettingsResponse;
    },
  });

  useEffect(() => {
    if (settingsDataRaw && settingsDataRaw.retentionDays !== undefined) {
      setRetentionDaysInput(
        settingsDataRaw.retentionDays === null
          ? ""
          : String(settingsDataRaw.retentionDays),
      );
    }
  }, [settingsDataRaw]);

  const updateSettingsMutation = useMutation({
    mutationFn: (days: number | null) =>
      auditControllerUpdateSettings({ retentionDays: days }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["auditSettings"] });
      queryClient.invalidateQueries({ queryKey: ["auditLogs"] });
    },
  });

  const handleSaveSettings = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = retentionDaysInput.trim();
    if (!trimmed) {
      updateSettingsMutation.mutate(null);
      return;
    }
    const parsed = Number.parseInt(trimmed, 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      return;
    }
    updateSettingsMutation.mutate(parsed);
  };

  const logs = logsDataRaw?.data || [];
  const meta = logsDataRaw?.meta || { total: 0, page: 1, totalPages: 1 };

  return (
    <div className="space-y-6">
      <Card className="border border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900/40">
        <CardContent className="p-4 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-spruce-900 dark:text-spruce-100 flex items-center gap-2">
                Audit trail immutability & retention
                <Badge
                  variant="outline"
                  className="text-[10px] py-0 px-1.5 border-emerald-500 text-emerald-600 dark:text-emerald-400"
                >
                  DB protected (append-only)
                </Badge>
                <Badge variant="secondary" className="text-[10px] py-0 px-1.5">
                  {settingsDataRaw?.retentionDays
                    ? `Active: ${settingsDataRaw.retentionDays}d`
                    : "Active: Unlimited"}
                </Badge>
              </h2>
              <p className="text-xs text-spruce-500 dark:text-spruce-400 mt-0.5">
                Audit logs are locked against manual modification or deletion
                via database triggers. Retention purges run daily for audit
                logs, email delivery logs, and expired auth tokens (default: 7
                days).
              </p>
            </div>

            <form
              onSubmit={handleSaveSettings}
              className="flex items-center gap-2"
            >
              <Input
                type="number"
                min="1"
                max="3650"
                placeholder="Unlimited"
                value={retentionDaysInput}
                onChange={(e) => setRetentionDaysInput(e.target.value)}
                className="w-36 h-8 text-xs"
              />
              <span className="text-xs text-spruce-500">days</span>
              <Button
                type="submit"
                size="sm"
                disabled={updateSettingsMutation.isPending || isLoadingSettings}
                className="h-8 text-xs shrink-0"
              >
                {updateSettingsMutation.isPending ? "Saving..." : "Save policy"}
              </Button>
            </form>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-col sm:flex-row gap-3 items-center justify-between">
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <Input
            data-search-input="true"
            placeholder="Filter by actor email..."
            value={emailSearch}
            onChange={(e) => {
              setEmailSearch(e.target.value);
              setPage(1);
            }}
            className="text-xs h-8 w-48"
          />
          <select
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value);
              setPage(1);
            }}
            className="h-8 px-2 text-xs rounded-md border border-spruce-200 dark:border-spruce-700 bg-white dark:bg-spruce-900 text-spruce-800 dark:text-spruce-200"
          >
            <option value="">All actions</option>
            <option value="USER_CREATED">User created</option>
            <option value="USER_INVITED">Staff invited</option>
            <option value="INVITE_RESENT">Invite resent</option>
            <option value="INVITE_REVOKED">Invite revoked</option>
            <option value="AUTH_EMAIL_VERIFIED">Email verified</option>
            <option value="AUTH_PASSWORD_RESET">Password reset</option>
            <option value="SYSTEM_SETTINGS_UPDATED">
              System settings updated
            </option>
            <option value="TICKET_CREATED">Ticket created</option>
            <option value="TICKET_UPDATED">Ticket updated</option>
            <option value="TICKET_UNASSIGNED">Ticket unassigned</option>
            <option value="TICKET_FORCE_CLOSED">Ticket force closed</option>
            <option value="ESCALATION_OVERRIDE">Escalation overridden</option>
            <option value="CSAT_SUBMITTED">CSAT submitted</option>
            <option value="SLA_WARNING_TRIGGERED">SLA warning triggered</option>
            <option value="SLA_BREACH_TRIGGERED">SLA breach triggered</option>
            <option value="TICKET_DELETED">Ticket deleted</option>
            <option value="AUDIT_SETTINGS_UPDATED">
              Audit settings updated
            </option>
            <option value="AUDIT_LOGS_PURGED">Retention purged</option>
          </select>
        </div>

        <span className="text-xs text-spruce-500 dark:text-spruce-400 self-end sm:self-center">
          Total records:{" "}
          <strong className="text-spruce-800 dark:text-spruce-200">
            {meta.total}
          </strong>
        </span>
      </div>

      <div className="border border-spruce-200 dark:border-spruce-800 rounded-lg overflow-hidden bg-white dark:bg-spruce-900/40">
        <PaginationBar
          page={meta.page}
          limit={limit}
          total={meta.total}
          totalPages={meta.totalPages}
          itemLabel="audit records"
          isFetching={isFetchingLogs}
          onPageChange={setPage}
          onLimitChange={(nextLimit) => {
            setLimit(nextLimit);
            setPage(1);
          }}
          testId="audit-logs-pagination-bar"
          className="rounded-none border-x-0 border-t-0 border-b"
        />

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-spruce-50/70 dark:bg-spruce-800/50 border-b border-spruce-200 dark:border-spruce-800 text-spruce-600 dark:text-spruce-300">
              <tr>
                <th className="py-2.5 px-3 font-semibold">Timestamp</th>
                <th className="py-2.5 px-3 font-semibold">Actor</th>
                <th className="py-2.5 px-3 font-semibold">Action</th>
                <th className="py-2.5 px-3 font-semibold">Entity</th>
                <th className="py-2.5 px-3 font-semibold">Summary</th>
                <th className="py-2.5 px-3 font-semibold">Changes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-spruce-100 dark:divide-spruce-800/80">
              {isLoadingLogs ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-spruce-400">
                    Loading audit trail...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-spruce-400">
                    No audit records found matching criteria.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr
                    key={log.id}
                    className="hover:bg-spruce-50/40 dark:hover:bg-spruce-800/30"
                  >
                    <td className="py-2.5 px-3 whitespace-nowrap text-spruce-500 dark:text-spruce-400">
                      {formatCommentTime(log.createdAt)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <div className="font-medium text-spruce-900 dark:text-spruce-100">
                        {log.actorEmail}
                      </div>
                      <span className="text-[10px] text-spruce-500">
                        {formatEnumLabel(log.actorRole)}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <Badge
                        variant="outline"
                        className="text-[10px] py-0 px-1.5 font-medium"
                      >
                        {formatEnumLabel(log.action)}
                      </Badge>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px] text-spruce-600 dark:text-spruce-300">
                      {formatEnumLabel(log.entityType)} #
                      {log.entityId.slice(-6)}
                    </td>
                    <td className="py-2.5 px-3 text-spruce-800 dark:text-spruce-200">
                      {log.summary}
                    </td>
                    <td
                      className="py-2.5 px-3 font-mono text-[10px] text-spruce-600 dark:text-spruce-400 max-w-xs truncate"
                      title={formatAuditChanges(log.changes as any)}
                    >
                      {formatAuditChanges(log.changes as any)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
