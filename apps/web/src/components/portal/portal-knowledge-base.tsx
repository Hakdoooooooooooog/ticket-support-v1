"use client";

import { motion, AnimatePresence } from "framer-motion";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { X } from "lucide-react";
import {
  Card,
  CardContent,
} from "@ui/card";
import { Input } from "@ui/input";
import { Button } from "@ui/button";
import { IconButton } from "@ui/icon-button";
import { QueryState } from "@ui/query-state";
import { ExpandableText } from "@ui/expandable-text";
import { HelpGuidesSkeleton } from "./help-guides-skeleton";
import {
  KNOWLEDGE_BASE_ARTICLES,
  searchKnowledgeBaseArticles,
  fetchKnowledgeBaseArticlesPaginated,
  PaginatedKnowledgeArticlesResponse,
  submitArticleFeedback,
  KnowledgeArticle,
} from "@lib/knowledge-base";
import { usePortalStore } from "@store/portal.store";
import { useState, useEffect, useRef } from "react";
import { useDebounce } from "@hooks/use-debounce";
import {
  COLLECTION_PAGE_SIZE_OPTIONS,
  DEFAULT_COLLECTION_PAGE_SIZE,
  computeClientPaginationSlice,
} from "@hooks/use-client-pagination";
import { usePreferredPageSize } from "@hooks/use-preferred-page-size";
import { PaginationBar } from "@ui/pagination-bar";

export function PortalKnowledgeBase() {
  const {
    departmentFilter,
    knowledgeSearchQuery,
    expandedArticleIds,
    feedbackGiven,
    setDepartmentFilter,
    setKnowledgeSearchQuery,
    toggleArticleExpanded,
    rateArticleHelpful,
    prefillTicketFromArticle,
  } = usePortalStore();

  const [copiedArticleId, setCopiedArticleId] = useState<string | null>(null);
  const [localSearch, setLocalSearch] = useState(knowledgeSearchQuery);
  const debouncedSearch = useDebounce(localSearch, 250);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastCommittedSearchRef = useRef(knowledgeSearchQuery);
  const [guidePage, setGuidePage] = useState<number>(1);
  const [guideLimit, setGuideLimit] = usePreferredPageSize(
    "portal:kb",
    DEFAULT_COLLECTION_PAGE_SIZE,
    COLLECTION_PAGE_SIZE_OPTIONS,
  );

  useEffect(() => {
    if (knowledgeSearchQuery !== lastCommittedSearchRef.current) {
      lastCommittedSearchRef.current = knowledgeSearchQuery;
      setLocalSearch(knowledgeSearchQuery);
      setGuidePage(1);
    }
  }, [knowledgeSearchQuery]);

  useEffect(() => {
    if (
      debouncedSearch === localSearch &&
      debouncedSearch !== lastCommittedSearchRef.current
    ) {
      lastCommittedSearchRef.current = debouncedSearch;
      setKnowledgeSearchQuery(debouncedSearch);
      setGuidePage(1);
    }
  }, [debouncedSearch, localSearch, setKnowledgeSearchQuery]);

  const commitSearchImmediately = (nextValue: string) => {
    lastCommittedSearchRef.current = nextValue;
    setLocalSearch(nextValue);
    setKnowledgeSearchQuery(nextValue);
    setGuidePage(1);
  };

  useEffect(() => {
    setGuidePage(1);
  }, [departmentFilter]);

  const { data: paginatedServerKb, isPending, isFetching, isError, isPlaceholderData } =
    useQuery<PaginatedKnowledgeArticlesResponse>({
      queryKey: [
        "knowledge-base-articles",
        departmentFilter,
        knowledgeSearchQuery,
        guidePage,
        guideLimit,
      ],
      queryFn: async ({ signal }) => {
        try {
          const res = await fetchKnowledgeBaseArticlesPaginated(
            {
              department:
                departmentFilter !== "ALL" ? departmentFilter : undefined,
              search: knowledgeSearchQuery.trim() || undefined,
              page: guidePage,
              limit: guideLimit,
            },
            { signal },
          );
          if (res && res.items) {
            return res;
          }
          throw new Error("Empty KB payload");
        } catch (err: any) {
          if (err?.code === "ERR_CANCELED" || signal.aborted) {
            throw err;
          }
          let fallback = KNOWLEDGE_BASE_ARTICLES;
          if (departmentFilter !== "ALL") {
            fallback = fallback.filter(
              (a) => a.department === departmentFilter,
            );
          }
          if (knowledgeSearchQuery.trim()) {
            fallback = searchKnowledgeBaseArticles(
              fallback,
              knowledgeSearchQuery,
              departmentFilter,
            ).map((item) => item.article);
          }
          const slice = computeClientPaginationSlice(
            fallback,
            guidePage,
            guideLimit,
          );
          return {
            items: slice.paginatedItems,
            total: slice.total,
            page: slice.page,
            limit: slice.limit,
            totalPages: slice.totalPages,
            hasMore: slice.page < slice.totalPages,
            departmentCounts: {
              total: KNOWLEDGE_BASE_ARTICLES.length,
              technicalSupport: KNOWLEDGE_BASE_ARTICLES.filter(
                (a) => a.department === "TECHNICAL_SUPPORT",
              ).length,
              general: KNOWLEDGE_BASE_ARTICLES.filter(
                (a) => a.department === "GENERAL",
              ).length,
            },
          };
        }
      },
      placeholderData: keepPreviousData,
      staleTime: 60 * 1000,
    });

  const filteredArticles = paginatedServerKb?.items ?? [];
  const paginatedArticles = filteredArticles;
  const guideTotal = paginatedServerKb?.total ?? filteredArticles.length;
  const guideTotalPages =
    paginatedServerKb?.totalPages ?? Math.max(1, Math.ceil(guideTotal / guideLimit));
  const totalGuidesCount =
    paginatedServerKb?.departmentCounts?.total ?? KNOWLEDGE_BASE_ARTICLES.length;
  const techCount =
    paginatedServerKb?.departmentCounts?.technicalSupport ??
    KNOWLEDGE_BASE_ARTICLES.filter((a) => a.department === "TECHNICAL_SUPPORT")
      .length;
  const generalCount =
    paginatedServerKb?.departmentCounts?.general ??
    KNOWLEDGE_BASE_ARTICLES.filter((a) => a.department === "GENERAL").length;

  const handleCopySteps = async (article: KnowledgeArticle) => {
    const stepsText =
      article.steps && article.steps.length > 0
        ? `\n\nSteps:\n${article.steps.map((step, idx) => `${idx + 1}. ${step}`).join("\n")}`
        : "";
    const bodyText = article.body ? `\n\n${article.body}` : "";
    const text = `${article.title}${bodyText}${stepsText}`;

    try {
      await navigator.clipboard.writeText(text);
      setCopiedArticleId(article.id);
      setTimeout(() => setCopiedArticleId(null), 2000);
    } catch {
      // Fallback
    }
  };

  const handleFeedback = async (articleId: string, isHelpful: boolean) => {
    rateArticleHelpful(articleId, isHelpful);
    try {
      await submitArticleFeedback(articleId, isHelpful);
    } catch {
      // Local optimistic feedback preserved in store
    }
  };

  return (
    <div className="space-y-6">
      {/* Search and Category Filter Header */}
      <Card className="border border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900/90 shadow-xs">
        <CardContent className="p-4 sm:p-6 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg sm:text-xl font-extrabold text-spruce-950 dark:text-white">
                Self-service knowledge base &amp; FAQs
              </h2>
              <p className="text-xs sm:text-sm text-spruce-600 dark:text-spruce-300 mt-0.5">
                Instant troubleshooting guides for technical support inquiries
                and general IT requests.
              </p>
            </div>

            {/* Search Input */}
            <div className="relative w-full md:w-80">
              <Input
                ref={searchInputRef}
                data-search-input="true"
                type="text"
                placeholder="Search solutions (e.g. VPN, SSO, Invoice)..."
                value={localSearch}
                onChange={(e) => setLocalSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitSearchImmediately(localSearch);
                  }
                }}
                className="pr-8 text-xs sm:text-sm"
              />
              {localSearch && (
                <IconButton
                  size="xs"
                  label="Clear guide search"
                  title="Clear search filter"
                  onClick={() => {
                    commitSearchImmediately("");
                    searchInputRef.current?.focus();
                  }}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2"
                >
                  <X className="size-3.5" />
                </IconButton>
              )}
            </div>
          </div>

          {/* Department Filter Pills */}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-spruce-100 dark:border-spruce-800/80">
            <span className="text-xs font-semibold text-spruce-600 dark:text-spruce-400 mr-1">
              Category:
            </span>
            <button
              type="button"
              onClick={() => setDepartmentFilter("ALL")}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                departmentFilter === "ALL"
                  ? "bg-spruce-800 text-white dark:bg-spruce-200 dark:text-spruce-950 font-bold"
                  : "bg-spruce-100 text-spruce-700 hover:bg-spruce-200 dark:bg-spruce-800 dark:text-spruce-300 dark:hover:bg-spruce-700"
              }`}
            >
              All guides ({totalGuidesCount})
            </button>
            <button
              type="button"
              onClick={() => setDepartmentFilter("TECHNICAL_SUPPORT")}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                departmentFilter === "TECHNICAL_SUPPORT"
                  ? "bg-spruce-800 text-white dark:bg-spruce-200 dark:text-spruce-950 font-bold"
                  : "bg-spruce-100 text-spruce-700 hover:bg-spruce-200 dark:bg-spruce-800 dark:text-spruce-300 dark:hover:bg-spruce-700"
              }`}
            >
              Technical support ({techCount})
            </button>
            <button
              type="button"
              onClick={() => setDepartmentFilter("GENERAL")}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                departmentFilter === "GENERAL"
                  ? "bg-spruce-800 text-white dark:bg-spruce-200 dark:text-spruce-950 font-bold"
                  : "bg-spruce-100 text-spruce-700 hover:bg-spruce-200 dark:bg-spruce-800 dark:text-spruce-300 dark:hover:bg-spruce-700"
              }`}
            >
              General ({generalCount})
            </button>
          </div>
        </CardContent>
      </Card>

      {/* Articles List */}
      <QueryState
        isPending={isPending}
        isFetching={isFetching && !isPlaceholderData}
        isError={isError}
        isEmpty={filteredArticles.length === 0}
        skeleton={<HelpGuidesSkeleton />}
        emptyFallback={
          <Card className="p-8 text-center bg-white dark:bg-spruce-900/90 border border-spruce-200 dark:border-spruce-800">
            <p className="text-sm font-semibold text-spruce-900 dark:text-spruce-100">
              {knowledgeSearchQuery.trim()
                ? `No matching guides found for "${knowledgeSearchQuery.trim()}"`
                : "No guides available in this category"}
            </p>
            <p className="text-xs text-spruce-600 dark:text-spruce-400 mt-1">
              Try broadening your search term or switch to My requests to submit
              a support ticket.
            </p>
            {(knowledgeSearchQuery.trim() || departmentFilter !== "ALL") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  commitSearchImmediately("");
                  setDepartmentFilter("ALL");
                  searchInputRef.current?.focus();
                }}
                className="mt-4"
              >
                Clear search filter
              </Button>
            )}
          </Card>
        }
      >
        <div className="space-y-4">
          <PaginationBar
            page={guidePage}
            limit={guideLimit}
            total={guideTotal}
            totalPages={guideTotalPages}
            itemLabel="guides"
            isFetching={isFetching}
            onPageChange={setGuidePage}
            onLimitChange={(nextLimit) => {
              setGuideLimit(nextLimit);
              setGuidePage(1);
            }}
            testId="portal-kb-pagination-bar"
          />

          <div className="space-y-4">
            {paginatedArticles.map((article) => {
            const isExpanded = Boolean(expandedArticleIds[article.id]);
            const feedback = feedbackGiven[article.id];

            return (
              <div
                key={article.id}
                className="bg-white dark:bg-spruce-900/90 border border-spruce-200 dark:border-spruce-800 border-l-4 border-l-spruce-700 dark:border-l-spruce-300 rounded-xl overflow-hidden shadow-xs transition-all"
              >
                {/* Header Row */}
                <div
                  onClick={() => toggleArticleExpanded(article.id)}
                  className="p-4 sm:p-5 flex items-start justify-between gap-4 cursor-pointer hover:bg-spruce-50/60 dark:hover:bg-spruce-800/40 transition-colors"
                >
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold tracking-wide ${
                          article.department === "TECHNICAL_SUPPORT"
                            ? "bg-spruce-100 text-spruce-800 dark:bg-spruce-800 dark:text-spruce-200"
                            : "bg-teal-100 text-teal-800 dark:bg-teal-900/50 dark:text-teal-200"
                        }`}
                      >
                        {article.department === "TECHNICAL_SUPPORT"
                          ? "Technical support"
                          : "General"}
                      </span>
                      <span className="text-[11px] font-mono text-spruce-500 dark:text-spruce-400">
                        {article.readTime}
                      </span>
                      <span className="text-[11px] text-spruce-500 dark:text-spruce-400">
                        • {article.category}
                      </span>
                    </div>

                    <h3 className="text-base sm:text-lg font-bold text-spruce-950 dark:text-white">
                      {article.title}
                    </h3>

                    <ExpandableText
                      text={article.summary}
                      maxChars={160}
                      maxLines={3}
                      className="text-xs sm:text-sm text-spruce-600 dark:text-spruce-300"
                    />
                  </div>

                  <div className="shrink-0 flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      aria-label={
                        isExpanded ? "Collapse guide" : "Expand guide"
                      }
                      className="text-spruce-500 dark:text-spruce-400 hover:text-spruce-900 dark:hover:text-white p-1"
                    >
                      <span
                        className={`inline-block transform transition-transform ${isExpanded ? "rotate-180" : ""}`}
                      >
                        ▼
                      </span>
                    </button>
                  </div>
                </div>

                {/* Expanded Troubleshooting Steps and Guide Content */}
                <AnimatePresence initial={false}>
                  {isExpanded && (
                    <motion.div
                      key={`guide-${article.id}`}
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                      className="overflow-hidden border-t border-spruce-100 dark:border-spruce-800 bg-spruce-50/50 dark:bg-spruce-950/40"
                    >
                      <div className="p-4 sm:p-6 space-y-4">
                    {/* Markdown Body */}
                    {article.body && (
                      <div className="prose prose-sm dark:prose-invert max-w-none text-xs sm:text-sm text-spruce-800 dark:text-spruce-200 border-b border-spruce-200/60 dark:border-spruce-800 pb-3 mb-2">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {article.body}
                        </ReactMarkdown>
                      </div>
                    )}

                    {/* Step-by-Step Resolution */}
                    {article.steps && article.steps.length > 0 && (
                      <div className="space-y-2">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-spruce-800 dark:text-spruce-200">
                          Resolution Steps:
                        </h4>
                        <ol className="space-y-2.5 text-xs sm:text-sm text-spruce-800 dark:text-spruce-200">
                          {article.steps.map((step, idx) => (
                            <li
                              key={idx}
                              className="flex items-start gap-2.5 leading-relaxed"
                            >
                              <span className="shrink-0 flex items-center justify-center w-5 h-5 rounded-full text-[11px] font-bold bg-spruce-200 dark:bg-spruce-800 text-spruce-900 dark:text-spruce-100 border border-spruce-300 dark:border-spruce-700">
                                {idx + 1}
                              </span>
                              <span className="flex-1 pt-0.5">{step}</span>
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}

                    {/* Actions and Feedback Bar */}
                    <div className="pt-4 border-t border-spruce-200/80 dark:border-spruce-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                      {/* Left actions: Copy & Prefill */}
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleCopySteps(article)}
                          className="h-8 text-xs"
                        >
                          {copiedArticleId === article.id
                            ? "✓ Copied to Clipboard"
                            : "Copy Solution Steps"}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            prefillTicketFromArticle(
                              article.title,
                              article.department,
                            )
                          }
                          className="h-8 text-xs text-spruce-700 hover:text-spruce-950 dark:text-spruce-300 dark:hover:text-white"
                        >
                          Still stuck? Open ticket on this topic &rarr;
                        </Button>
                      </div>

                      {/* Right feedback: Helpful? */}
                      <div className="flex items-center gap-2">
                        {feedback ? (
                          <span className="text-xs text-emerald-700 dark:text-emerald-300 font-medium">
                            ✓ Thank you for your feedback!
                          </span>
                        ) : (
                          <>
                            <span className="text-spruce-600 dark:text-spruce-400 text-xs">
                              Was this helpful?
                            </span>
                            <button
                              type="button"
                              onClick={() => handleFeedback(article.id, true)}
                              className="px-2 py-1 rounded bg-spruce-100 hover:bg-spruce-200 dark:bg-spruce-800 dark:hover:bg-spruce-700 text-spruce-800 dark:text-spruce-200 text-xs font-medium cursor-pointer"
                            >
                              👍 Yes
                            </button>
                            <button
                              type="button"
                              onClick={() => handleFeedback(article.id, false)}
                              className="px-2 py-1 rounded bg-spruce-100 hover:bg-spruce-200 dark:bg-spruce-800 dark:hover:bg-spruce-700 text-spruce-800 dark:text-spruce-200 text-xs font-medium cursor-pointer"
                            >
                              👎 No
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
              </div>
            );
          })}
          </div>
        </div>
      </QueryState>
    </div>
  );
}
