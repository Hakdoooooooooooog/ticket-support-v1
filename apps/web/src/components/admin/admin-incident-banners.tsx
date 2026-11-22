"use client";

import React, {
  useState,
  useEffect,
  useCallback,
  type SubmitEvent,
} from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  AlertCircle,
  AlertTriangle,
  Info,
  Plus,
  X,
  Trash2,
  Power,
  RotateCcw,
  CheckCircle2,
  Radio,
  Lock,
  ShieldAlert,
} from "lucide-react";
import { DEMO_BASELINE_BANNER_TITLE } from "@constants/sandbox.constants";
import { useSandboxMode } from "@lib/demo-showcase";
import {
  incidentBannersControllerFindPaginated,
  incidentBannersControllerCreate,
  incidentBannersControllerUpdate,
  incidentBannersControllerDelete,
} from "@/api/endpoints/incident-banners/incident-banners";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ExpandableText } from "@ui/expandable-text";
import { TEXT_LIMITS } from "@constants/limits.constants";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { formatEnumLabel, formatTicketDateTime } from "@lib/helpers";
import { toast } from "@store/toast.store";
import {
  COLLECTION_PAGE_SIZE_OPTIONS,
  DEFAULT_COLLECTION_PAGE_SIZE,
} from "@hooks/use-client-pagination";
import { usePreferredPageSize } from "@hooks/use-preferred-page-size";
import { PaginationBar } from "@ui/pagination-bar";

export interface AdminIncidentBanner {
  id: string;
  title: string;
  message: string;
  severity: "INFO" | "WARNING" | "CRITICAL";
  isActive: boolean;
  affectedServices: string[];
  createdAt: string;
  createdBy?: {
    fullName: string;
    email: string;
  };
}

export function AdminIncidentBanners() {
  const { isSandboxEnabled: isDemoMode } = useSandboxMode();
  const [banners, setBanners] = useState<AdminIncidentBanner[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingBannerIds, setPendingBannerIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [error, setError] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [severity, setSeverity] = useState<"INFO" | "WARNING" | "CRITICAL">(
    "WARNING",
  );
  const [affectedServicesInput, setAffectedServicesInput] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [bannerPage, setBannerPage] = useState<number>(1);
  const [bannerLimit, setBannerLimit] = usePreferredPageSize(
    "admin:banners",
    DEFAULT_COLLECTION_PAGE_SIZE,
    COLLECTION_PAGE_SIZE_OPTIONS,
  );
  const [bannerTotal, setBannerTotal] = useState<number>(0);
  const [bannerTotalPages, setBannerTotalPages] = useState<number>(1);

  const fetchBanners = useCallback(
    async (signal?: AbortSignal) => {
      const activeSignal = signal instanceof AbortSignal ? signal : undefined;
      try {
        setLoading(true);
        const res = (await incidentBannersControllerFindPaginated(
          { page: bannerPage, limit: bannerLimit },
          { signal: activeSignal },
          activeSignal,
        )) as any;
        if (!activeSignal?.aborted) {
          const nextItems = Array.isArray(res?.items) ? res.items : [];
          setBanners(nextItems);
          setBannerTotal(
            typeof res?.total === "number" ? res.total : nextItems.length,
          );
          setBannerTotalPages(
            typeof res?.totalPages === "number" ? res.totalPages : 1,
          );
          if (
            typeof res?.totalPages === "number" &&
            bannerPage > res.totalPages &&
            res.totalPages >= 1
          ) {
            setBannerPage(res.totalPages);
          }
          setError(null);
        }
      } catch (err: any) {
        if (err?.code === "ERR_CANCELED" || activeSignal?.aborted) {
          return;
        }
        setError(
          err?.response?.data?.message || "Failed to fetch incident banners",
        );
      } finally {
        if (!activeSignal?.aborted) {
          setLoading(false);
        }
      }
    },
    [bannerPage, bannerLimit],
  );

  useEffect(() => {
    const controller = new AbortController();
    fetchBanners(controller.signal);
    const handleDemoReset = () => {
      void fetchBanners();
    };
    window.addEventListener("ticketsupport:demo-reset", handleDemoReset);
    return () => {
      controller.abort();
      window.removeEventListener("ticketsupport:demo-reset", handleDemoReset);
    };
  }, [fetchBanners]);

  const handleCreate = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) return;

    try {
      setIsSubmitting(true);
      const services = affectedServicesInput
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      await incidentBannersControllerCreate({
        title: title.trim(),
        message: message.trim(),
        severity,
        isActive,
        affectedServices: services,
      });

      setTitle("");
      setMessage("");
      setSeverity("WARNING");
      setAffectedServicesInput("");
      setIsActive(true);
      setShowCreateForm(false);
      await fetchBanners();
    } catch (err: any) {
      setError(
        err?.response?.data?.message || "Failed to create incident banner",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleActive = async (banner: AdminIncidentBanner) => {
    if (pendingBannerIds.has(banner.id)) return;
    setPendingBannerIds((prev) => new Set(prev).add(banner.id));
    try {
      await incidentBannersControllerUpdate(banner.id, {
        isActive: !banner.isActive,
      });
      await fetchBanners();
    } catch (err: any) {
      const msg =
        err?.response?.data?.message || "Failed to update banner status";
      setError(msg);
      toast.error(msg);
    } finally {
      setPendingBannerIds((prev) => {
        const next = new Set(prev);
        next.delete(banner.id);
        return next;
      });
    }
  };

  const handleDelete = async (id: string) => {
    if (pendingBannerIds.has(id)) return;
    setPendingBannerIds((prev) => new Set(prev).add(id));
    try {
      await incidentBannersControllerDelete(id);
      await fetchBanners();
      setDeleteConfirmId(null);
      toast.success("Outage banner deleted.");
    } catch (err: any) {
      const msg = err?.response?.data?.message || "Failed to delete banner";
      setError(msg);
      toast.error(msg);
      setDeleteConfirmId(null);
    } finally {
      setPendingBannerIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  return (
    <div className="space-y-6" data-testid="admin-incident-banners-view">
      {isDemoMode && (
        <div
          role="status"
          className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/40 p-3.5 flex items-start gap-3 text-amber-950 dark:text-amber-200"
        >
          <ShieldAlert className="size-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
          <div className="space-y-0.5 text-xs">
            <strong className="font-semibold text-amber-950 dark:text-amber-100">
              Demo Showcase Outage Broadcast
            </strong>
            <p className="text-[11px] text-amber-800 dark:text-amber-300/90 leading-relaxed">
              Broadcast, toggle, and create incident banners in real time across
              the Customer Portal. The baseline cluster notice is locked to
              preserve demo incident context.
            </p>
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-spruce-200 dark:border-spruce-800 pb-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-spruce-950 dark:text-white">
            Global incident &amp; maintenance banners
          </h2>
          <p className="text-xs sm:text-sm text-spruce-600 dark:text-spruce-300 mt-1">
            Broadcast platform outage notices, degraded service warnings, and
            scheduled maintenance to customers in real time.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchBanners()}
            disabled={loading}
            title="Refresh"
            className="h-8"
          >
            <RotateCcw
              className={`size-3.5 ${loading ? "animate-spin" : ""}`}
            />
          </Button>
          <Button
            variant={showCreateForm ? "outline" : "default"}
            size="sm"
            onClick={() => setShowCreateForm(!showCreateForm)}
            className={showCreateForm ? "h-8 gap-1.5" : "ts-btn-primary h-8 gap-1.5"}
            data-testid="create-incident-banner-btn"
          >
            {showCreateForm ? (
              <>
                <X className="size-3.5" />
                <span>Cancel</span>
              </>
            ) : (
              <>
                <Plus className="size-3.5" />
                <span>Publish outage banner</span>
              </>
            )}
          </Button>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-rose-50 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200 rounded-lg text-xs border border-rose-200 dark:border-rose-800 flex items-center justify-between">
          <span>{error}</span>
          <button
            onClick={() => setError(null)}
            className="text-xs font-semibold underline ml-2"
          >
            Dismiss
          </button>
        </div>
      )}

      <AnimatePresence initial={false}>
        {showCreateForm && (
          <motion.div
            key="create-incident-banner-form"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden"
          >
            <Card className="ts-card shadow-sm border-spruce-300 dark:border-spruce-700">
              <CardHeader>
                <CardTitle className="text-base font-bold">
                  Publish new global incident notice
                </CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreate} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="sm:col-span-2 space-y-1.5">
                      <label className="text-xs font-semibold text-spruce-800 dark:text-spruce-200">
                        Headline title
                      </label>
                      <Input
                        placeholder="e.g. Scheduled Database Maintenance"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        required
                        data-testid="banner-title-input"
                        className="ts-input"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-spruce-800 dark:text-spruce-200">
                        Severity level
                      </label>
                      <select
                        className="ts-select w-full"
                        value={severity}
                        onChange={(e) => setSeverity(e.target.value as any)}
                        data-testid="banner-severity-select"
                      >
                        <option value="INFO">Info (Blue notice)</option>
                        <option value="WARNING">
                          Warning (Amber degradation)
                        </option>
                        <option value="CRITICAL">Critical (Red outage)</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-spruce-800 dark:text-spruce-200">
                      Detailed incident message
                    </label>
                    <Textarea
                      placeholder="Describe impact, mitigation underway, or expected resolution ETA..."
                      rows={3}
                      maxLength={TEXT_LIMITS.INCIDENT_BANNER_MESSAGE_MAX}
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      required
                      data-testid="banner-message-input"
                      className="ts-input min-h-[80px]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-spruce-800 dark:text-spruce-200">
                        Affected services (comma separated)
                      </label>
                      <Input
                        placeholder="e.g. API Gateway, Database Cluster, Auth"
                        value={affectedServicesInput}
                        onChange={(e) =>
                          setAffectedServicesInput(e.target.value)
                        }
                        className="ts-input"
                      />
                    </div>

                    <div className="flex items-center gap-2 sm:pt-6">
                      <input
                        type="checkbox"
                        id="banner-active-checkbox"
                        checked={isActive}
                        onChange={(e) => setIsActive(e.target.checked)}
                        className="size-4 accent-spruce-700 rounded"
                      />
                      <label
                        htmlFor="banner-active-checkbox"
                        className="text-xs font-medium text-spruce-800 dark:text-spruce-200 cursor-pointer"
                      >
                        Broadcast immediately upon creation
                      </label>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-spruce-100 dark:border-spruce-800">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setShowCreateForm(false)}
                      disabled={isSubmitting}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      size="sm"
                      disabled={isSubmitting}
                      className="ts-btn-primary"
                      data-testid="submit-banner-btn"
                    >
                      {isSubmitting ? "Publishing..." : "Publish banner"}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>

      {loading && banners.length === 0 ? (
        <div className="text-center py-12 text-spruce-500 text-sm">
          Loading incident notices...
        </div>
      ) : banners.length === 0 ? (
        <Card className="text-center py-12 border-dashed ts-card">
          <CardContent className="space-y-3">
            <CheckCircle2 className="size-10 text-emerald-600 dark:text-emerald-400 mx-auto" />
            <h3 className="font-semibold text-base text-spruce-950 dark:text-white">
              All systems operational
            </h3>
            <p className="text-xs sm:text-sm text-spruce-600 dark:text-spruce-300 max-w-md mx-auto">
              There are currently no active incident banners or scheduled
              maintenance warnings configured.
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowCreateForm(true)}
              className="mt-2 text-xs"
            >
              <Plus className="size-3.5 mr-1.5" />
              Create outage notice
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          <PaginationBar
            page={bannerPage}
            limit={bannerLimit}
            total={bannerTotal}
            totalPages={bannerTotalPages}
            itemLabel="banners"
            isFetching={loading && banners.length > 0}
            onPageChange={setBannerPage}
            onLimitChange={(nextLimit) => {
              setBannerLimit(nextLimit);
              setBannerPage(1);
            }}
            testId="incident-banners-pagination-bar"
          />

          <div className="space-y-3">
            {banners.map((banner) => {
            const isCritical = banner.severity === "CRITICAL";
            const isWarning = banner.severity === "WARNING";

            return (
              <div
                key={banner.id}
                className={`ts-card p-4 sm:p-5 transition-colors border-l-4 ${
                  !banner.isActive
                    ? "opacity-60 border-l-spruce-400"
                    : isCritical
                      ? "border-l-rose-500"
                      : isWarning
                        ? "border-l-amber-500"
                        : "border-l-indigo-500"
                }`}
                data-testid={`admin-banner-card-${banner.id}`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-2 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={
                          isCritical
                            ? "ts-tag-failed text-xs px-2 py-0.5 rounded font-medium flex items-center gap-1"
                            : isWarning
                              ? "ts-tag-pending text-xs px-2 py-0.5 rounded font-medium flex items-center gap-1"
                              : "ts-tag-submitted text-xs px-2 py-0.5 rounded font-medium flex items-center gap-1"
                        }
                      >
                        {isCritical ? (
                          <AlertCircle className="size-3.5" />
                        ) : isWarning ? (
                          <AlertTriangle className="size-3.5" />
                        ) : (
                          <Info className="size-3.5" />
                        )}
                        {formatEnumLabel(banner.severity)}
                      </span>

                      <span
                        className={
                          banner.isActive
                            ? "ts-tag-success text-xs px-2 py-0.5 rounded font-semibold flex items-center gap-1"
                            : "ts-tag-neutral text-xs px-2 py-0.5 rounded font-medium"
                        }
                      >
                        {banner.isActive && (
                          <Radio className="size-3 animate-pulse" />
                        )}
                        {banner.isActive ? "Broadcasting live" : "Inactive"}
                      </span>

                      <h3 className="font-semibold text-sm sm:text-base text-spruce-950 dark:text-white">
                        {banner.title}
                      </h3>
                    </div>

                    <ExpandableText
                      text={banner.message}
                      maxChars={180}
                      maxLines={3}
                      className="text-xs sm:text-sm text-spruce-800 dark:text-spruce-200 leading-relaxed"
                    />

                    {banner.affectedServices &&
                      banner.affectedServices.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1 items-center">
                          <span className="text-[11px] text-spruce-500">
                            Affected services:
                          </span>
                          {banner.affectedServices.map((service, idx) => (
                            <span
                              key={idx}
                              className="text-[11px] font-mono px-1.5 py-0.5 rounded ts-tag-outline"
                            >
                              {service}
                            </span>
                          ))}
                        </div>
                      )}

                    <div className="text-[11px] text-spruce-500 dark:text-spruce-400 pt-1">
                      Posted on {formatTicketDateTime(banner.createdAt)}
                      {banner.createdBy && ` by ${banner.createdBy.fullName}`}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-start shrink-0">
                    {isDemoMode &&
                    banner.title === DEMO_BASELINE_BANNER_TITLE ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-spruce-500 dark:text-spruce-400 px-2 py-1">
                        <Lock className="size-3" />
                        <span>Baseline broadcast</span>
                      </span>
                    ) : (
                      <>
                        <Button
                          variant={banner.isActive ? "outline" : "default"}
                          size="sm"
                          disabled={pendingBannerIds.has(banner.id)}
                          onClick={() => handleToggleActive(banner)}
                          className="text-xs h-8 gap-1.5"
                        >
                          <Power className="size-3.5" />
                          {banner.isActive ? "Pause" : "Broadcast"}
                        </Button>
                        {deleteConfirmId === banner.id ? (
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="destructive"
                              size="sm"
                              disabled={pendingBannerIds.has(banner.id)}
                              onClick={() => handleDelete(banner.id)}
                              className="text-xs h-8 px-2"
                            >
                              Confirm
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setDeleteConfirmId(null)}
                              className="text-xs h-8 px-1.5"
                            >
                              ✕
                            </Button>
                          </div>
                        ) : (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={pendingBannerIds.has(banner.id)}
                            onClick={() => setDeleteConfirmId(banner.id)}
                            className="text-xs h-8 text-rose-600 hover:text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
          </div>
        </div>
      )}
    </div>
  );
}
