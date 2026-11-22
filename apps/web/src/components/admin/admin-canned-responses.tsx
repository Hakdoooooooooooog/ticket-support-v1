"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardHeader, CardContent } from "@ui/card";
import { Button } from "@ui/button";
import { ExpandableText } from "@ui/expandable-text";
import { Input } from "@ui/input";
import { Badge } from "@ui/badge";
import {
  cannedResponsesControllerFindPaginated,
  cannedResponsesControllerCreate,
  cannedResponsesControllerUpdate,
  cannedResponsesControllerDelete,
} from "../../api/endpoints/canned-responses/canned-responses";
import {
  CANNED_RESPONSES,
  CannedResponseTemplate,
  extractApiErrorMessage,
} from "@lib/helpers";
import { useState, useMemo } from "react";
import { useDebounce } from "@hooks/use-debounce";
import {
  COLLECTION_PAGE_SIZE_OPTIONS,
  DEFAULT_COLLECTION_PAGE_SIZE,
  computeClientPaginationSlice,
} from "@hooks/use-client-pagination";
import { usePreferredPageSize } from "@hooks/use-preferred-page-size";
import { PaginationBar } from "@ui/pagination-bar";
import { useAuthStore } from "@store/auth.store";
import { toast } from "@store/toast.store";
import { CannedResponseModal } from "./canned-response-modal";
import { Plus, RefreshCw, Lock, ShieldAlert } from "lucide-react";
import { useSandboxMode } from "@lib/demo-showcase";

const DEMO_BASELINE_LABELS = new Set([
  "Standard Greeting & Triage",
  "Password Reset Link",
  "Escalation to Engineering",
  "Resolution Confirmation",
]);

interface AdminCannedResponsesProps {
  currentStaffName?: string;
}

export function AdminCannedResponses({
  currentStaffName = "IT Support",
}: AdminCannedResponsesProps) {
  const { isSandboxEnabled: isDemoMode } = useSandboxMode();
  const { user } = useAuthStore();
  const isAdmin = user?.role === "ADMIN";
  const queryClient = useQueryClient();
  const [activeCategory, setActiveCategory] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const debouncedSearchQuery = useDebounce(searchQuery, 300);
  const [templatePage, setTemplatePage] = useState<number>(1);
  const [templateLimit, setTemplateLimit] = usePreferredPageSize(
    "admin:canned",
    DEFAULT_COLLECTION_PAGE_SIZE,
    COLLECTION_PAGE_SIZE_OPTIONS,
  );

  // Modal & Edit State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] =
    useState<CannedResponseTemplate | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const {
    data: paginatedTemplatesRes,
    isLoading,
    refetch,
    isFetching,
  } = useQuery<{
    items: CannedResponseTemplate[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    categories: string[];
  }>({
    queryKey: [
      "canned-responses",
      "paginated",
      activeCategory,
      debouncedSearchQuery,
      templatePage,
      templateLimit,
    ],
    queryFn: async ({ signal }) => {
      try {
        const res = (await cannedResponsesControllerFindPaginated(
          {
            category: activeCategory !== "ALL" ? activeCategory : undefined,
            search: debouncedSearchQuery.trim() || undefined,
            page: templatePage,
            limit: templateLimit,
          },
          { signal },
          signal,
        )) as any;
        return res;
      } catch (err: any) {
        if (err?.code === "ERR_CANCELED" || signal.aborted) {
          throw err;
        }
        const filtered = CANNED_RESPONSES.filter((t) => {
          const matchesCategory =
            activeCategory === "ALL" || t.category === activeCategory;
          const matchesSearch =
            !debouncedSearchQuery.trim() ||
            t.label
              .toLowerCase()
              .includes(debouncedSearchQuery.toLowerCase()) ||
            t.content
              .toLowerCase()
              .includes(debouncedSearchQuery.toLowerCase()) ||
            t.category
              .toLowerCase()
              .includes(debouncedSearchQuery.toLowerCase());
          return matchesCategory && matchesSearch;
        });
        const slice = computeClientPaginationSlice(
          filtered,
          templatePage,
          templateLimit,
        );
        return {
          items: slice.paginatedItems,
          total: slice.total,
          page: slice.page,
          limit: slice.limit,
          totalPages: slice.totalPages,
          categories: Array.from(
            new Set(CANNED_RESPONSES.map((t) => t.category)),
          ),
        };
      }
    },
    placeholderData: (prev) => prev,
  });

  const createMutation = useMutation({
    mutationFn: async (payload: {
      category: string;
      label: string;
      content: string;
    }) => {
      const res = (await cannedResponsesControllerCreate(
        payload as any,
      )) as any;
      return res;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["canned-responses"] });
      setIsModalOpen(false);
      setEditingTemplate(null);
      setModalError(null);
    },
    onError: (err) => {
      setModalError(
        extractApiErrorMessage(
          err,
          "Failed to create canned response template.",
        ),
      );
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({
      id,
      payload,
    }: {
      id: string;
      payload: { category?: string; label?: string; content?: string };
    }) => {
      const res = (await cannedResponsesControllerUpdate(
        id,
        payload as any,
      )) as any;
      return res;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["canned-responses"] });
      setIsModalOpen(false);
      setEditingTemplate(null);
      setModalError(null);
    },
    onError: (err) => {
      setModalError(
        extractApiErrorMessage(
          err,
          "Failed to update canned response template.",
        ),
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = (await cannedResponsesControllerDelete(id)) as any;
      return res;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["canned-responses"] });
      setDeleteConfirmId(null);
      toast.success("Canned response template deleted.");
    },
    onError: (err) => {
      setDeleteConfirmId(null);
      toast.error(extractApiErrorMessage(err, "Failed to delete template."));
    },
  });

  const handleOpenCreate = () => {
    setEditingTemplate(null);
    setModalError(null);
    setIsModalOpen(true);
  };

  const handleStartEdit = (template: CannedResponseTemplate) => {
    setEditingTemplate(template);
    setModalError(null);
    setIsModalOpen(true);
  };

  const handleSaveModal = async (payload: {
    category: string;
    label: string;
    content: string;
  }) => {
    setModalError(null);
    if (editingTemplate) {
      await updateMutation.mutateAsync({
        id: editingTemplate.id,
        payload,
      });
    } else {
      await createMutation.mutateAsync(payload);
    }
  };

  // Categories list
  const categories = useMemo(() => {
    const serverCategories = paginatedTemplatesRes?.categories ?? [];
    if (serverCategories.length > 0) {
      return ["ALL", ...serverCategories];
    }
    const set = new Set<string>();
    (paginatedTemplatesRes?.items ?? []).forEach((t) => set.add(t.category));
    return ["ALL", ...Array.from(set)];
  }, [paginatedTemplatesRes]);

  const paginatedTemplates = paginatedTemplatesRes?.items ?? [];
  const filteredTemplates = paginatedTemplates;
  const templateTotal = paginatedTemplatesRes?.total ?? paginatedTemplates.length;
  const templateTotalPages =
    paginatedTemplatesRes?.totalPages ??
    Math.max(1, Math.ceil(templateTotal / templateLimit));
  const resetTemplatePage = () => setTemplatePage(1);
  const setTemplateLimitAndReset = (nextLimit: number) => {
    setTemplateLimit(nextLimit);
    setTemplatePage(1);
  };

  return (
    <div className="space-y-6">
      {isDemoMode && (
        <div
          role="status"
          className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/40 p-3.5 flex items-start gap-3 text-amber-950 dark:text-amber-200"
        >
          <ShieldAlert className="size-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
          <div className="space-y-0.5 text-xs">
            <strong className="font-semibold text-amber-950 dark:text-amber-100">
              Demo Showcase Response Macros
            </strong>
            <p className="text-[11px] text-amber-800 dark:text-amber-300/90 leading-relaxed">
              Create, search, and interpolate dynamic quick reply templates. Core baseline templates are locked from deletion in Demo Mode.
            </p>
          </div>
        </div>
      )}

      {/* Header bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-spruce-900 dark:text-white">
            Canned responses &amp; quick reply templates
          </h2>
          <p className="text-xs text-spruce-600 dark:text-spruce-400 mt-0.5">
            Create and maintain organization-wide standard response macros with
            dynamic customer, ticket, and staff placeholders.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            disabled={isFetching}
            className="text-xs h-9"
          >
            <RefreshCw
              className={`size-3.5 mr-1.5 ${isFetching ? "animate-spin" : ""}`}
            />
            Refresh
          </Button>
          {isAdmin && (
            <Button
              type="button"
              size="sm"
              onClick={handleOpenCreate}
              className="text-xs h-9 font-semibold bg-spruce-800 hover:bg-spruce-900 text-white dark:bg-spruce-200 dark:hover:bg-white dark:text-spruce-950"
            >
              <Plus className="size-4 mr-1" />
              Create template
            </Button>
          )}
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between p-3.5 rounded-xl border border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900/60 shadow-xs">
        <div className="flex flex-wrap gap-1.5">
          {categories.map((cat) => (
            <Button
              key={cat}
              type="button"
              size="sm"
              variant={activeCategory === cat ? "default" : "outline"}
              onClick={() => {
                setActiveCategory(cat);
                resetTemplatePage();
              }}
              className="text-xs h-8"
            >
              {cat}
            </Button>
          ))}
        </div>

        <Input
          data-search-input="true"
          placeholder="Search templates by keyword or variable..."
          value={searchQuery}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            resetTemplatePage();
          }}
          className="w-full sm:w-72 text-xs h-8"
        />
      </div>

      {/* Templates Grid / Table */}
      <div className="space-y-3">
        {isLoading ? (
          <div className="p-8 text-center text-xs text-spruce-500">
            Loading canned response templates...
          </div>
        ) : filteredTemplates.length === 0 ? (
          <div className="p-8 text-center rounded-xl border border-dashed border-spruce-200 dark:border-spruce-800 text-spruce-500 text-xs">
            No canned response templates found matching your filters.
          </div>
        ) : (
          <div className="space-y-4">
            <PaginationBar
              page={templatePage}
              limit={templateLimit}
              total={templateTotal}
              totalPages={templateTotalPages}
              itemLabel="templates"
              isFetching={isFetching}
              onPageChange={setTemplatePage}
              onLimitChange={setTemplateLimitAndReset}
              testId="canned-responses-pagination-bar"
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {paginatedTemplates.map((template) => (
              <Card
                key={template.id}
                className="border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900/50 shadow-xs flex flex-col justify-between hover:border-spruce-300 dark:hover:border-spruce-700 transition-colors"
              >
                <CardHeader className="p-3.5 pb-2 border-b border-spruce-100 dark:border-spruce-800/80 flex flex-row items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-xs text-spruce-900 dark:text-white truncate">
                        {template.label}
                      </span>
                      {template.isSystem ? (
                        <Badge
                          variant="secondary"
                          className="text-[9px] py-0 px-1 bg-spruce-100 dark:bg-spruce-800 text-spruce-700 dark:text-spruce-300"
                        >
                          System
                        </Badge>
                      ) : (
                        <Badge
                          variant="default"
                          className="text-[9px] py-0 px-1 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-none"
                        >
                          Custom
                        </Badge>
                      )}
                    </div>
                    <span className="text-[10px] font-semibold text-spruce-500 block">
                      {template.category}
                    </span>
                  </div>

                  {isAdmin && (
                    <div className="flex items-center gap-1 shrink-0">
                      {isDemoMode &&
                      (template.isSystem ||
                        DEMO_BASELINE_LABELS.has(template.label)) ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-spruce-500 dark:text-spruce-400 px-1.5 py-0.5">
                          <Lock className="size-3" />
                          <span>Locked</span>
                        </span>
                      ) : (
                        <>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => handleStartEdit(template)}
                            className="h-7 px-2 text-xs text-spruce-600 hover:text-spruce-950 dark:text-spruce-300 dark:hover:text-white"
                          >
                            Edit
                          </Button>
                          {!template.isSystem &&
                            (deleteConfirmId === template.id ? (
                              <div className="flex items-center gap-1">
                                <Button
                                  type="button"
                                  variant="destructive"
                                  size="sm"
                                  disabled={deleteMutation.isPending}
                                  onClick={() =>
                                    deleteMutation.mutate(template.id)
                                  }
                                  className="h-7 px-2 text-[10px]"
                                >
                                  Confirm
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setDeleteConfirmId(null)}
                                  className="h-7 px-1.5 text-[10px]"
                                >
                                  ✕
                                </Button>
                              </div>
                            ) : (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => setDeleteConfirmId(template.id)}
                                className="h-7 px-2 text-xs text-rose-500 hover:text-rose-700 hover:bg-rose-500/10"
                              >
                                Delete
                              </Button>
                            ))}
                        </>
                      )}
                    </div>
                  )}
                </CardHeader>

                <CardContent className="p-3.5 pt-2.5 flex-1 flex flex-col justify-between space-y-2">
                  <ExpandableText
                    text={template.content}
                    maxChars={180}
                    maxLines={4}
                    className="text-xs text-spruce-700 dark:text-spruce-300 font-sans leading-relaxed"
                  />

                  <div className="pt-2 border-t border-spruce-100 dark:border-spruce-800/50 flex items-center justify-between text-[10px] text-spruce-400">
                    <span>
                      {template.content.includes("{{")
                        ? "Interpolated variables"
                        : "Static"}
                    </span>
                    <span className="font-mono text-[9px]">
                      {template.content.length} chars
                    </span>
                  </div>
                </CardContent>
              </Card>
            ))}
            </div>
          </div>
        )}
      </div>

      {/* Canned Response Creation & Editing Modal Dialog */}
      <CannedResponseModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditingTemplate(null);
          setModalError(null);
        }}
        editingTemplate={editingTemplate}
        onSave={handleSaveModal}
        isSaving={createMutation.isPending || updateMutation.isPending}
        currentStaffName={currentStaffName}
        error={modalError}
      />
    </div>
  );
}
