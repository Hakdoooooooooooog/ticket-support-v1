"use client";

import { useQuery } from "@tanstack/react-query";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@ui/card";
import { Button } from "@ui/button";
import { Badge } from "@ui/badge";
import {
  reportsControllerGetSummary,
  reportsControllerExportTicketsCsv,
  reportsControllerExportCsatCsv,
} from "../../api/endpoints/reports/reports";
import { formatTicketDate } from "@lib/helpers";
import { useState } from "react";
import { useClientPagination } from "@hooks/use-client-pagination";
import { PaginationBar } from "@ui/pagination-bar";
import { useAuthStore } from "@store/auth.store";

type PerformanceTier =
  | "TOP_PERFORMER"
  | "STRONG"
  | "NEEDS_COACHING"
  | "CALIBRATING";

const TIER_META: Record<
  PerformanceTier,
  { label: string; badgeClass: string }
> = {
  TOP_PERFORMER: {
    label: "Top performer",
    badgeClass: "ts-tag-success",
  },
  STRONG: {
    label: "Strong",
    badgeClass: "ts-tag-info",
  },
  NEEDS_COACHING: {
    label: "Needs coaching",
    badgeClass: "ts-tag-warning",
  },
  CALIBRATING: {
    label: "Calibrating",
    badgeClass: "ts-tag-neutral",
  },
};

interface DimensionAverages {
  responsiveness: number | null;
  communication: number | null;
  resolution: number | null;
}

interface ReportsSummaryData {
  kpis: {
    totalTickets: number;
    openTickets: number;
    inProgressTickets: number;
    needsInfoTickets: number;
    resolvedTickets: number;
    closedTickets: number;
    unassignedTickets: number;
    resolutionRate: number;
  };
  departments: {
    technicalSupport: number;
    general: number;
  };
  csat: {
    totalRatings: number;
    average: number | null;
    bayesianAverage: number | null;
    positiveRate: number | null;
    dimensions: DimensionAverages;
    distribution: {
      fiveStar: number;
      fourStar: number;
      threeStar: number;
      twoStar: number;
      oneStar: number;
    };
  };
  sla: {
    adherenceRate: number | null;
    firstResponseComplianceRate: number | null;
    resolutionComplianceRate: number | null;
    avgFirstResponseMinutes: number | null;
    avgResolutionMinutes: number | null;
    reopenRate: number;
  };
  agents: Array<{
    id: string;
    fullName: string;
    email: string;
    role: string;
    department: string;
    lastAssignedAt: string | null;
    assignedCount: number;
    resolvedCount: number;
    csatAverage: number | null;
    csatBayesian: number | null;
    csatPositiveRate: number | null;
    csatRatingsCount: number;
    dimensions?: DimensionAverages;
    slaAdherenceRate: number | null;
    firstPassResolutionRate: number | null;
    avgFirstResponseMinutes: number | null;
    avgResolutionMinutes: number | null;
    compositeScore: number | null;
    performanceTier: PerformanceTier;
  }>;
}

export function AdminReports() {
  const { user } = useAuthStore();
  const isAdmin = user?.role === "ADMIN";
  const [departmentFilter, setDepartmentFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [priorityFilter, setPriorityFilter] = useState<string>("ALL");
  const [isExportingTickets, setIsExportingTickets] = useState(false);
  const [isExportingCsat, setIsExportingCsat] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const { data, isLoading, error, refetch } = useQuery<ReportsSummaryData>({
    queryKey: ["reports-summary"],
    queryFn: async ({ signal }) => {
      const res = (await reportsControllerGetSummary({ signal }, signal)) as any;
      return res;
    },
  });

  const {
    page: staffPage,
    limit: staffLimit,
    total: staffTotal,
    totalPages: staffTotalPages,
    paginatedItems: paginatedStaffAgents,
    setPage: setStaffPage,
    setLimit: setStaffLimit,
  } = useClientPagination(data?.agents ?? [], {
    persistenceKey: "admin:reports:staff",
  });

  const handleDownloadTicketsCsv = async () => {
    setIsExportingTickets(true);
    setExportError(null);
    try {
      const queryParams: Record<string, string> = {};
      if (departmentFilter !== "ALL") queryParams.department = departmentFilter;
      if (statusFilter !== "ALL") queryParams.status = statusFilter;
      if (priorityFilter !== "ALL") queryParams.priority = priorityFilter;

      const res = (await reportsControllerExportTicketsCsv(queryParams as any, {
        responseType: "blob" as any,
      })) as any;

      const blob = new Blob([res], { type: "text/csv;charset=utf-8;" });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute(
        "download",
        `tickets-export-${new Date().toISOString().slice(0, 10)}.csv`,
      );
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      setExportError(
        "Failed to generate tickets CSV export. Please try again.",
      );
    } finally {
      setIsExportingTickets(false);
    }
  };

  const handleDownloadCsatCsv = async () => {
    setIsExportingCsat(true);
    setExportError(null);
    try {
      const res = (await reportsControllerExportCsatCsv({
        responseType: "blob" as any,
      })) as any;

      const blob = new Blob([res], { type: "text/csv;charset=utf-8;" });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute(
        "download",
        `csat-ratings-${new Date().toISOString().slice(0, 10)}.csv`,
      );
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      setExportError("Failed to generate CSAT CSV export. Please try again.");
    } finally {
      setIsExportingCsat(false);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-28 rounded-xl bg-spruce-100 dark:bg-spruce-900/50" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="h-32 rounded-xl bg-spruce-100 dark:bg-spruce-900/50" />
          <div className="h-32 rounded-xl bg-spruce-100 dark:bg-spruce-900/50" />
          <div className="h-32 rounded-xl bg-spruce-100 dark:bg-spruce-900/50" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <Card className="border-red-200 dark:border-red-900 bg-red-50/50 dark:bg-red-950/30">
        <CardContent className="p-6 text-center space-y-3">
          <p className="text-sm text-red-600 dark:text-red-400 font-medium">
            Could not load reporting dashboard. Ensure staff authentication
            credentials are valid.
          </p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            Retry
          </Button>
        </CardContent>
      </Card>
    );
  }

  const { kpis, departments, csat, sla } = data;

  return (
    <div className="space-y-6">
      {isAdmin ? (
        <Card className="border-spruce-200/90 dark:border-spruce-800 bg-white dark:bg-spruce-900/90 text-spruce-950 dark:text-white shadow-sm border-l-4 border-l-spruce-700 dark:border-l-spruce-300">
          <CardHeader className="pb-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle className="text-lg font-bold text-spruce-950 dark:text-white flex items-center gap-2">
                  <span>Data export &amp; reporting studio</span>
                  <Badge className="bg-spruce-100 text-spruce-800 dark:bg-spruce-800 dark:text-spruce-200 border border-spruce-300/80 dark:border-spruce-700 text-[10px] font-semibold">
                    RFC 4180 CSV
                  </Badge>
                </CardTitle>
                <CardDescription className="text-spruce-600 dark:text-spruce-300 text-xs mt-1">
                  Download raw audit logs, customer survey feedback, and
                  operational KPI extracts.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="default"
                  size="sm"
                  onClick={handleDownloadTicketsCsv}
                  disabled={isExportingTickets}
                  className="text-xs font-semibold"
                >
                  {isExportingTickets
                    ? "Generating CSV..."
                    : "Download tickets CSV"}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadCsatCsv}
                  disabled={isExportingCsat}
                  className="text-xs font-semibold"
                >
                  {isExportingCsat
                    ? "Generating CSV..."
                    : "Download CSAT feedback CSV"}
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-0">
            <div className="flex flex-wrap items-center gap-3 text-xs bg-spruce-50/90 dark:bg-spruce-950/60 p-3 rounded-lg border border-spruce-200/90 dark:border-spruce-800">
              <span className="text-spruce-700 dark:text-spruce-300 font-semibold">
                Export filter presets:
              </span>
              <select
                value={departmentFilter}
                onChange={(e) => setDepartmentFilter(e.target.value)}
                className="h-8 rounded-md bg-white dark:bg-spruce-900 border border-spruce-300 dark:border-spruce-700 text-spruce-900 dark:text-white px-2.5 text-xs focus:ring-1 focus:ring-spruce-500 shadow-2xs"
              >
                <option value="ALL">All departments</option>
                <option value="TECHNICAL_SUPPORT">Tech support</option>
                <option value="GENERAL">General scope</option>
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-8 rounded-md bg-white dark:bg-spruce-900 border border-spruce-300 dark:border-spruce-700 text-spruce-900 dark:text-white px-2.5 text-xs focus:ring-1 focus:ring-spruce-500 shadow-2xs"
              >
                <option value="ALL">All statuses</option>
                <option value="OPEN">Open</option>
                <option value="IN_PROGRESS">In progress</option>
                <option value="NEEDS_INFO">Needs info</option>
                <option value="RESOLVED">Resolved</option>
                <option value="CLOSED">Closed</option>
              </select>
              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                className="h-8 rounded-md bg-white dark:bg-spruce-900 border border-spruce-300 dark:border-spruce-700 text-spruce-900 dark:text-white px-2.5 text-xs focus:ring-1 focus:ring-spruce-500 shadow-2xs"
              >
                <option value="ALL">All priorities</option>
                <option value="URGENT">Urgent</option>
                <option value="HIGH">High</option>
                <option value="MEDIUM">Medium</option>
                <option value="LOW">Low</option>
              </select>
            </div>
            {exportError && (
              <p className="text-xs text-rose-500 mt-2 font-medium">
                {exportError}
              </p>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card className="border-spruce-200/90 dark:border-spruce-800 bg-white dark:bg-spruce-900/90 shadow-xs border-l-4 border-l-spruce-600">
          <CardContent className="p-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-spruce-950 dark:text-white">
                Agent performance &amp; team benchmarks
              </h3>
              <p className="text-xs text-spruce-600 dark:text-spruce-300">
                Displays team-wide CSAT and SLA benchmarks alongside your
                individual composite performance breakdown.
              </p>
            </div>
            <span className="ts-tag-neutral text-[11px] font-medium px-2.5 py-0.5 rounded-full">
              Scoped view
            </span>
          </CardContent>
        </Card>
      )}

      {/* 2. Executive KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Card className="border-spruce-200 dark:border-spruce-800 shadow-xs">
          <CardContent className="p-4 sm:p-5">
            <span className="text-xs font-semibold text-spruce-500">
              Total volume
            </span>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-2xl sm:text-3xl font-extrabold text-spruce-950 dark:text-white tabular-nums">
                {kpis.totalTickets}
              </span>
              <Badge variant="secondary" className="text-xs">
                {kpis.resolutionRate}% resolved
              </Badge>
            </div>
            <p className="text-[11px] text-spruce-500 mt-1">
              {kpis.openTickets} open · {kpis.inProgressTickets} in progress
            </p>
          </CardContent>
        </Card>

        <Card className="border-spruce-200 dark:border-spruce-800 shadow-xs">
          <CardContent className="p-4 sm:p-5">
            <span className="text-xs font-semibold text-spruce-500">
              CSAT score (Bayesian)
            </span>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span className="text-2xl sm:text-3xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {csat.bayesianAverage ?? csat.average
                  ? `${csat.bayesianAverage ?? csat.average} ★`
                  : "N/A"}
              </span>
              <Badge
                variant="outline"
                className="text-xs font-medium border-emerald-500/30 text-emerald-600"
              >
                {csat.positiveRate !== null
                  ? `${csat.positiveRate}% 4-5★`
                  : `${csat.totalRatings} reviews`}
              </Badge>
            </div>
            <p className="text-[11px] text-spruce-500 mt-1">
              Raw avg: {csat.average ? `${csat.average} ★` : "—"} ·{" "}
              {csat.totalRatings} surveys
            </p>
          </CardContent>
        </Card>

        <Card className="border-spruce-200 dark:border-spruce-800 shadow-xs">
          <CardContent className="p-4 sm:p-5">
            <span className="text-xs font-semibold text-spruce-500">
              Team SLA adherence
            </span>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span className="text-2xl sm:text-3xl font-extrabold text-spruce-800 dark:text-spruce-200 tabular-nums">
                {sla?.adherenceRate !== null && sla?.adherenceRate !== undefined
                  ? `${sla.adherenceRate}%`
                  : "N/A"}
              </span>
              <Badge
                variant="outline"
                className="text-xs font-medium border-spruce-500/30 text-spruce-700 dark:text-spruce-300"
              >
                {sla?.reopenRate ?? 0}% reopen
              </Badge>
            </div>
            <p className="text-[11px] text-spruce-500 mt-1">
              Avg FRT:{" "}
              {sla?.avgFirstResponseMinutes !== null &&
              sla?.avgFirstResponseMinutes !== undefined
                ? `${sla.avgFirstResponseMinutes}m`
                : "—"}{" "}
              · Avg res:{" "}
              {sla?.avgResolutionMinutes !== null &&
              sla?.avgResolutionMinutes !== undefined
                ? `${sla.avgResolutionMinutes}m`
                : "—"}
            </p>
          </CardContent>
        </Card>

        <Card className="border-spruce-200 dark:border-spruce-800 shadow-xs">
          <CardContent className="p-4 sm:p-5">
            <span className="text-xs font-semibold text-spruce-500">
              Department split
            </span>
            <div className="mt-1 flex items-baseline justify-between">
              <span className="text-2xl sm:text-3xl font-extrabold text-spruce-700 dark:text-spruce-300 tabular-nums">
                {departments.technicalSupport} / {departments.general}
              </span>
              <Badge
                variant="outline"
                className="text-xs font-medium border-spruce-400/30 text-spruce-600 dark:text-spruce-400"
              >
                Tech / General
              </Badge>
            </div>
            <p className="text-[11px] text-spruce-500 mt-1">
              {kpis.unassignedTickets} currently unassigned
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card className="border-spruce-200 dark:border-spruce-800 shadow-xs">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-bold">
              Customer interaction dimensions
            </CardTitle>
            <CardDescription className="text-xs">
              Post-resolution sub-scores across responsiveness, communication, and
              fix quality.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {[
              {
                label: "Responsiveness (reply speed)",
                value: csat.dimensions?.responsiveness ?? null,
              },
              {
                label: "Communication (clarity & tone)",
                value: csat.dimensions?.communication ?? null,
              },
              {
                label: "Resolution quality (fix completeness)",
                value: csat.dimensions?.resolution ?? null,
              },
            ].map((dim) => {
              const pct = dim.value ? (dim.value / 5) * 100 : 0;
              return (
                <div key={dim.label}>
                  <div className="flex items-center justify-between mb-1 font-medium">
                    <span>{dim.label}</span>
                    <span className="tabular-nums font-semibold">
                      {dim.value ? `${dim.value} / 5.0` : "No ratings yet"}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-spruce-100 dark:bg-spruce-800 overflow-hidden">
                    <div
                      className="h-full bg-emerald-600 dark:bg-emerald-400 transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>

        <Card className="border-spruce-200 dark:border-spruce-800 shadow-xs">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-bold">
              CSAT rating distribution
            </CardTitle>
            <CardDescription className="text-xs">
              Breakdown of customer feedback ratings from 1 to 5 stars.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {[
              {
                stars: 5,
                count: csat.distribution.fiveStar,
                color: "bg-emerald-500",
              },
              {
                stars: 4,
                count: csat.distribution.fourStar,
                color: "bg-emerald-400",
              },
              {
                stars: 3,
                count: csat.distribution.threeStar,
                color: "bg-amber-400",
              },
              {
                stars: 2,
                count: csat.distribution.twoStar,
                color: "bg-orange-400",
              },
              {
                stars: 1,
                count: csat.distribution.oneStar,
                color: "bg-rose-500",
              },
            ].map((rating) => {
              const pct =
                csat.totalRatings > 0
                  ? Math.round((rating.count / csat.totalRatings) * 100)
                  : 0;
              return (
                <div key={rating.stars} className="flex items-center gap-2">
                  <span className="w-12 shrink-0 font-medium">
                    {rating.stars} ★
                  </span>
                  <div className="flex-1 h-2 rounded-full bg-spruce-100 dark:bg-spruce-800 overflow-hidden">
                    <div
                      className={`h-full ${rating.color}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="w-10 text-right text-spruce-500">
                    {rating.count} ({pct}%)
                  </span>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>

      <Card className="border-spruce-200 dark:border-spruce-800 shadow-xs">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-bold">
            Staff composite performance &amp; scoring
          </CardTitle>
          <CardDescription className="text-xs">
            Weighted score (40% Bayesian interaction CSAT · 30% SLA adherence ·
            20% First-pass resolution · 10% First response speed). Self-dealt
            and cancelled tickets are excluded.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <PaginationBar
            page={staffPage}
            limit={staffLimit}
            total={staffTotal}
            totalPages={staffTotalPages}
            itemLabel="staff members"
            onPageChange={setStaffPage}
            onLimitChange={setStaffLimit}
            testId="reports-staff-pagination-bar"
            className="rounded-none border-x-0 border-t-0 border-b"
          />
          <table className="w-full text-xs text-left">
            <thead className="bg-spruce-100/60 dark:bg-spruce-900/40 text-spruce-600 dark:text-spruce-400 font-semibold border-y border-spruce-200 dark:border-spruce-800">
              <tr>
                <th className="py-2.5 px-4">Staff member</th>
                <th className="py-2.5 px-4">Score &amp; tier</th>
                <th className="py-2.5 px-4">Adjusted CSAT</th>
                <th className="py-2.5 px-4">SLA adherence</th>
                <th className="py-2.5 px-4">First-pass res.</th>
                <th className="py-2.5 px-4">Avg FRT</th>
                <th className="py-2.5 px-4">Assigned / Resolved</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-spruce-100 dark:divide-spruce-800/60">
              {paginatedStaffAgents.map((agent) => {
                const tierInfo =
                  TIER_META[agent.performanceTier] || TIER_META.CALIBRATING;
                return (
                  <tr
                    key={agent.id}
                    className="hover:bg-spruce-50/50 dark:hover:bg-spruce-900/20"
                  >
                    <td className="py-3 px-4">
                      <div className="font-semibold text-spruce-950 dark:text-white">
                        {agent.fullName}
                      </div>
                      <div className="text-[11px] text-spruce-500">
                        {agent.department === "GENERAL"
                          ? "General scope"
                          : "Tech support"}{" "}
                        · {agent.email}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-spruce-950 dark:text-white tabular-nums">
                          {agent.compositeScore !== null
                            ? `${agent.compositeScore}`
                            : "—"}
                        </span>
                        <span
                          className={`${tierInfo.badgeClass} text-[10px] font-semibold px-2 py-0.5 rounded-full whitespace-nowrap`}
                        >
                          {tierInfo.label}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4 tabular-nums">
                      {agent.csatBayesian || agent.csatAverage ? (
                        <div>
                          <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                            {agent.csatBayesian ?? agent.csatAverage} ★
                          </span>
                          <span className="text-[11px] text-spruce-500 ml-1">
                            ({agent.csatRatingsCount})
                          </span>
                        </div>
                      ) : (
                        <span className="text-spruce-400">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-semibold tabular-nums">
                      {agent.slaAdherenceRate !== null &&
                      agent.slaAdherenceRate !== undefined
                        ? `${agent.slaAdherenceRate}%`
                        : "—"}
                    </td>
                    <td className="py-3 px-4 font-semibold tabular-nums">
                      {agent.firstPassResolutionRate !== null &&
                      agent.firstPassResolutionRate !== undefined
                        ? `${agent.firstPassResolutionRate}%`
                        : "—"}
                    </td>
                    <td className="py-3 px-4 text-spruce-600 dark:text-spruce-300 tabular-nums">
                      {agent.avgFirstResponseMinutes !== null &&
                      agent.avgFirstResponseMinutes !== undefined
                        ? `${agent.avgFirstResponseMinutes}m`
                        : "—"}
                    </td>
                    <td className="py-3 px-4 tabular-nums">
                      <span className="font-semibold text-spruce-900 dark:text-spruce-100">
                        {agent.assignedCount}
                      </span>{" "}
                      /{" "}
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                        {agent.resolvedCount}
                      </span>
                      <div className="text-[10px] text-spruce-400">
                        {agent.lastAssignedAt
                          ? formatTicketDate(agent.lastAssignedAt)
                          : "Awaiting turn"}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
