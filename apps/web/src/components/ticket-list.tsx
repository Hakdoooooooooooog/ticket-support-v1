"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Input } from "@ui/input";
import { Button } from "@ui/button";
import { ticketsControllerUpdate } from "../api/endpoints/tickets/tickets";
import {
  formatLastUpdatedTimestamp,
  compressAndEncryptImageFile,
  extractApiErrorMessage,
  EncryptedAttachmentPayload,
} from "@lib/helpers";
import { isWafHtmlBlockError } from "@lib/status-dictionary";
import { UPLOADS_DISABLED_MESSAGE } from "@lib/constants";
import { useAuthStore } from "@store/auth.store";
import { useConnectivityStore } from "@lib/http-transport";
import { resolveSyncSuffix } from "@lib/realtime-indicator";
import { useTicketsStore } from "@store/tickets.store";
import { useTicketReadState } from "@hooks/use-ticket-read-state";
import { Ticket, TicketComment } from "./tickets/ticket-types";
import { TicketCard } from "./tickets/ticket-card";
import { TicketLightbox } from "./tickets/ticket-lightbox";
import { TicketDetailDrawer } from "./tickets/ticket-detail-drawer";
import { TicketListSkeleton } from "./tickets/ticket-row-skeleton";
import { TicketPaginationBar } from "./tickets/ticket-pagination-bar";
import { usePaginatedTickets } from "@hooks/use-paginated-tickets";
import { usePreferredPageSize } from "@hooks/use-preferred-page-size";
import { useState, useEffect, useMemo, ChangeEvent, type SubmitEvent } from "react";
import { Search, RefreshCw, X } from "lucide-react";
import { useDebounce } from "@hooks/use-debounce";

export type { Ticket, TicketComment };

export interface TicketListProps {
  onSelectDrawerTicket?: (ticket: Ticket | null) => void;
  selectedTicketId?: string | null;
}

export function TicketList({ onSelectDrawerTicket, selectedTicketId }: TicketListProps = {}) {
  const queryClient = useQueryClient();
  const { user } = useAuthStore();
  const { isTicketUnread, markTicketAsRead } = useTicketReadState(user?.id);
  const {
    tickets: storedTickets,
    hasLoadedTickets,
    lastUpdatedAt,
    expandedTicketIds,
    expandedCommentHistories,
    viewedTicketIds,
    highlightedTicketId,
    portalSearchQuery,
    decryptedAttachments,
    loadingAttachmentKeys,
    hiddenAttachmentKeys,
    lightboxImage,
    setTickets,
    setPortalSummary,
    upsertTicket,
    setPortalSearchQuery,
    initializeDefaultExpansion,
    toggleTicketExpanded,
    setTicketExpanded,
    setAllTicketsExpanded,
    markTicketViewed,
    markTicketUnviewed,
    toggleCommentHistory,
    ensureTicketAttachmentsLoaded,
    toggleAttachmentVisibility,
    setLightboxImage,
  } = useTicketsStore();

  const [activeDrawerTicketId, setActiveDrawerTicketId] = useState<string | null>(null);
  const [localSearch, setLocalSearch] = useState(portalSearchQuery);
  const debouncedSearch = useDebounce(localSearch, 300);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = usePreferredPageSize("portal:tickets", 10, [10, 25, 50]);

  useEffect(() => {
    setLocalSearch(portalSearchQuery);
  }, [portalSearchQuery]);

  useEffect(() => {
    if (debouncedSearch !== portalSearchQuery) {
      setPortalSearchQuery(debouncedSearch);
      setPage(1);
    }
  }, [debouncedSearch, setPortalSearchQuery, portalSearchQuery]);
  const [amendingTicketId, setAmendingTicketId] = useState<string | null>(null);
  const [showFieldEdit, setShowFieldEdit] = useState(false);
  const [amendTitle, setAmendTitle] = useState("");
  const [amendDescription, setAmendDescription] = useState("");
  const [amendPriority, setAmendPriority] =
    useState<Ticket["priority"]>("MEDIUM");
  const [amendNote, setAmendNote] = useState("");
  const [amendAttachment, setAmendAttachment] =
    useState<EncryptedAttachmentPayload | null>(null);
  const [isPreparingAmendImage, setIsPreparingAmendImage] = useState(false);
  const [amendError, setAmendError] = useState<string | null>(null);

  const isOnline = useConnectivityStore((s) => s.isOnline);
  const isRealtimeActive = useConnectivityStore((s) => s.isRealtimeActive);

  const paginatedQuery = usePaginatedTickets({
    enabled: Boolean(user?.id),
    search: portalSearchQuery,
    page,
    limit,
  });

  const isSearchWafBlocked =
    paginatedQuery.isError && isWafHtmlBlockError(paginatedQuery.error);

  useEffect(() => {
    if (paginatedQuery.summary) {
      setPortalSummary(paginatedQuery.summary);
    }
  }, [paginatedQuery.summary, setPortalSummary]);

  useEffect(() => {
    if (!paginatedQuery.isLoading && !paginatedQuery.isError) {
      if (!portalSearchQuery.trim() && page === 1) {
        setTickets(paginatedQuery.items);
      }
      initializeDefaultExpansion(paginatedQuery.items);
      for (const t of paginatedQuery.items) {
        if (expandedTicketIds[t.id]) {
          void ensureTicketAttachmentsLoaded(t);
        }
      }
    }
  }, [
    paginatedQuery.items,
    paginatedQuery.isLoading,
    paginatedQuery.isError,
    paginatedQuery.dataUpdatedAt,
    portalSearchQuery,
    page,
    setTickets,
    initializeDefaultExpansion,
    expandedTicketIds,
    ensureTicketAttachmentsLoaded,
  ]);

  const tickets =
    paginatedQuery.items.length > 0
      ? paginatedQuery.items
      : hasLoadedTickets
        ? storedTickets
        : [];
  const showInitialSkeleton =
    paginatedQuery.isLoading && !hasLoadedTickets && paginatedQuery.items.length === 0;
  const visiblePageTickets = isSearchWafBlocked ? [] : paginatedQuery.items;
  const totalCount = isSearchWafBlocked ? 0 : paginatedQuery.total;
  const totalPages = isSearchWafBlocked ? 1 : paginatedQuery.totalPages;
  const isFetching = paginatedQuery.isFetching;
  const isError = paginatedQuery.isError;
  const dataUpdatedAt = paginatedQuery.dataUpdatedAt;

  const allExpanded =
    visiblePageTickets.length > 0 &&
    visiblePageTickets.every((t) => Boolean(expandedTicketIds[t.id]));

  const toggleExpandAll = () => {
    const next = !allExpanded;
    setAllTicketsExpanded(visiblePageTickets, next);
    if (next) {
      for (const t of visiblePageTickets) {
        void ensureTicketAttachmentsLoaded(t);
      }
    }
  };

  const formattedLastUpdated = useMemo(() => {
    return formatLastUpdatedTimestamp(dataUpdatedAt, lastUpdatedAt);
  }, [dataUpdatedAt, lastUpdatedAt]);

  const amendTicketMutation = useMutation({
    mutationFn: async ({
      id,
      payload,
    }: {
      id: string;
      payload: {
        title?: string;
        description?: string;
        priority?: Ticket["priority"];
        status?: Ticket["status"];
        amendmentNote?: string;
        actorId?: string;
        encryptedAttachment?: EncryptedAttachmentPayload;
      };
    }) => {
      const res = (await ticketsControllerUpdate(id, payload as any)) as any;
      return res;
    },
    onSuccess: (updated) => {
      upsertTicket(updated);
      setAmendingTicketId(null);
      setAmendAttachment(null);
      setAmendNote("");
      setShowFieldEdit(false);
      setAmendError(null);
      void ensureTicketAttachmentsLoaded(updated);
      queryClient.invalidateQueries({ queryKey: ["tickets"] });
    },
    onError: (err) => {
      setAmendError(extractApiErrorMessage(err, "Failed to submit update."));
    },
  });

  const openAmendPanel = (ticket: Ticket, editFields = false) => {
    setTicketExpanded(ticket.id, true);
    setAmendingTicketId(ticket.id);
    setShowFieldEdit(editFields);
    setAmendTitle(ticket.title);
    setAmendDescription(ticket.description);
    setAmendPriority(ticket.priority);
    setAmendNote("");
    setAmendAttachment(null);
    setAmendError(null);
  };

  const handleAmendFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setAmendError(null);
    if (!file) {
      setAmendAttachment(null);
      return;
    }
    setIsPreparingAmendImage(true);
    try {
      const encrypted = await compressAndEncryptImageFile(file);
      setAmendAttachment(encrypted);
    } catch (err) {
      console.error("Failed to process amend attachment:", err);
      setAmendError(
        err instanceof Error && err.message === UPLOADS_DISABLED_MESSAGE
          ? UPLOADS_DISABLED_MESSAGE
          : "Could not attach the selected image.",
      );
    } finally {
      setIsPreparingAmendImage(false);
    }
  };

  const handleOpenDrawer = (ticket: Ticket) => {
    markTicketAsRead(ticket.id);
    markTicketViewed(ticket.id);
    void ensureTicketAttachmentsLoaded(ticket);
    setActiveDrawerTicketId(ticket.id);
    if (onSelectDrawerTicket) {
      onSelectDrawerTicket(ticket);
    }
  };

  const handleToggleExpand = (id: string) => {
    const target = tickets.find((t) => t.id === id);
    if (target) {
      handleOpenDrawer(target);
    }
  };

  const handleSubmitAmend = (e: SubmitEvent<HTMLFormElement>, ticket: Ticket) => {
    e.preventDefault();
    const trimmedNote = amendNote.trim();
    const prefix = showFieldEdit ? "[CUSTOMER AMENDMENT]" : "[CUSTOMER REPLY]";
    const formattedNote = trimmedNote
      ? `${prefix} ${trimmedNote}`
      : amendAttachment
        ? `${prefix} Attached ${amendAttachment.fileName}`
        : showFieldEdit
          ? "[CUSTOMER AMENDMENT] Updated ticket details."
          : "[CUSTOMER REPLY] Added follow-up reply.";

    amendTicketMutation.mutate({
      id: ticket.id,
      payload: {
        ...(showFieldEdit
          ? {
              title: amendTitle.trim(),
              description: amendDescription.trim(),
              priority: amendPriority,
            }
          : {}),
        amendmentNote: formattedNote,
        actorId: user?.id,
        ...(amendAttachment ? { encryptedAttachment: amendAttachment } : {}),
      },
    });
  };

  // Sequential drawer navigation
  const drawerTicket = useMemo(() => {
    const id = selectedTicketId || activeDrawerTicketId;
    if (!id) return null;
    return (
      visiblePageTickets.find((t) => t.id === id) ||
      tickets.find((t) => t.id === id) ||
      null
    );
  }, [selectedTicketId, activeDrawerTicketId, visiblePageTickets, tickets]);

  const currentDrawerIndex = useMemo(() => {
    if (!drawerTicket) return -1;
    return visiblePageTickets.findIndex((t) => t.id === drawerTicket.id);
  }, [drawerTicket, visiblePageTickets]);

  const handlePrevTicket = () => {
    if (currentDrawerIndex > 0) {
      const prev = visiblePageTickets[currentDrawerIndex - 1];
      handleOpenDrawer(prev);
    }
  };

  const handleNextTicket = () => {
    if (currentDrawerIndex >= 0 && currentDrawerIndex < visiblePageTickets.length - 1) {
      const next = visiblePageTickets[currentDrawerIndex + 1];
      handleOpenDrawer(next);
    }
  };

  return (
    <div className="w-full space-y-4">
      <div className="flex flex-wrap justify-between items-center gap-2">
        <div className="space-y-0.5">
          <h2 className="text-xl font-bold tracking-tight text-spruce-950 dark:text-white">
            Active tickets
          </h2>
          {formattedLastUpdated && (
            <p
              data-testid="portal-last-updated"
              suppressHydrationWarning
              className="text-xs text-spruce-600 dark:text-spruce-400 flex items-center gap-1.5"
            >
              <span
                className={`inline-block size-1.5 rounded-full ${
                  isFetching
                    ? "bg-spruce-400 animate-ping"
                    : !isOnline
                      ? "bg-rose-500"
                      : isRealtimeActive
                        ? "bg-emerald-500"
                        : "bg-amber-500"
                }`}
              />
              <span suppressHydrationWarning>
                Updated {formattedLastUpdated} • {resolveSyncSuffix(isOnline, isRealtimeActive)}
              </span>
            </p>
          )}
        </div>

        <div className="flex items-center gap-2">
          {visiblePageTickets.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={toggleExpandAll}
              className="h-8 px-2.5 text-xs text-spruce-700 dark:text-spruce-300 font-medium"
            >
              {allExpanded ? "Collapse all" : "Expand all"}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void paginatedQuery.refetch();
            }}
            disabled={paginatedQuery.isFetching}
            title={paginatedQuery.isFetching ? "Refreshing tickets..." : "Refresh tickets"}
            aria-label="Refresh tickets"
            className="h-8 w-8 p-0 shrink-0 text-spruce-700 dark:text-spruce-300"
          >
            <RefreshCw className={`size-3.5 ${paginatedQuery.isFetching ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </div>

      {/* Search Bar */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-spruce-400" />
        <Input
          data-search-input="true"
          placeholder="Search tickets by #ID, title, or description..."
          value={localSearch}
          onChange={(e) => setLocalSearch(e.target.value)}
          className="ts-input pl-9 pr-8 text-xs h-9"
        />
        {localSearch && (
          <button
            type="button"
            onClick={() => {
              setLocalSearch('');
              setPortalSearchQuery('');
            }}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-spruce-400 hover:text-spruce-700 dark:hover:text-spruce-200 transition-colors"
            title="Clear search query"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>

      {showInitialSkeleton && <TicketListSkeleton count={4} />}

      {isSearchWafBlocked && (
        <div
          role="alert"
          data-testid="portal-search-waf-error"
          className="p-3.5 rounded-xl text-xs sm:text-sm bg-amber-50 text-amber-900 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800/80 flex items-center justify-between gap-3"
        >
          <span>Unsupported search characters</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setLocalSearch("");
              setPortalSearchQuery("");
              setPage(1);
            }}
            className="h-7 px-2.5 text-xs shrink-0"
          >
            Clear search
          </Button>
        </div>
      )}

      {isError && !isSearchWafBlocked && (
        <div
          role="alert"
          className="p-4 rounded-xl text-sm bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800/80"
        >
          Unable to load tickets right now. Please try refreshing the page.
        </div>
      )}

      {!showInitialSkeleton && !isError && visiblePageTickets.length === 0 && (
        <div className="text-center py-12 border border-dashed rounded-xl bg-spruce-50/50 dark:bg-spruce-900/20 border-spruce-300 dark:border-spruce-800">
          <p className="text-sm text-spruce-600 dark:text-spruce-400">
            {portalSearchQuery
              ? `No tickets match "${portalSearchQuery}". Try adjusting your search term.`
              : "You have not submitted any tickets yet. Use the form to submit your first request."}
          </p>
        </div>
      )}

      <TicketPaginationBar
        page={page}
        limit={limit}
        total={totalCount}
        totalPages={totalPages}
        isFetching={paginatedQuery.isFetching && paginatedQuery.isPlaceholderData}
        onPageChange={(nextPage) => setPage(nextPage)}
        onLimitChange={(nextLimit) => {
          setLimit(nextLimit);
          setPage(1);
        }}
      />

      <div className="space-y-3">
        {visiblePageTickets.map((ticket) => {
          const isExpanded = Boolean(expandedTicketIds[ticket.id]);
          const unread = isTicketUnread(ticket.id, ticket.updatedAt);
          const isViewed = !unread;
          const isHighlighted = highlightedTicketId === ticket.id;
          const isAmending = amendingTicketId === ticket.id;
          const isHistoryExpanded = Boolean(expandedCommentHistories[ticket.id]);

          return (
            <TicketCard
              key={ticket.id}
              ticket={ticket}
              isExpanded={isExpanded}
              isViewed={isViewed}
              isHighlighted={isHighlighted}
              onToggleExpand={handleToggleExpand}
              onToggleViewed={(id) => {
                if (unread) {
                  markTicketAsRead(id);
                }
              }}
              currentUserId={user?.id}
              currentUserRole={user?.role}
              decryptedAttachments={decryptedAttachments}
              loadingAttachmentKeys={loadingAttachmentKeys}
              hiddenAttachmentKeys={hiddenAttachmentKeys}
              onToggleAttachmentVisibility={toggleAttachmentVisibility}
              onInspectImage={setLightboxImage}
              isHistoryExpanded={isHistoryExpanded}
              onToggleCommentHistory={toggleCommentHistory}
              isAmending={isAmending}
              onOpenAmend={openAmendPanel}
              onCancelAmend={() => setAmendingTicketId(null)}
              onConfirmResolution={(id) =>
                amendTicketMutation.mutate({
                  id,
                  payload: {
                    status: "CLOSED",
                    amendmentNote:
                      "[CUSTOMER CONFIRMATION] Confirmed issue resolved.",
                    actorId: user?.id,
                  },
                })
              }
              onReopenTicket={(id) =>
                amendTicketMutation.mutate({
                  id,
                  payload: {
                    status: "OPEN",
                    amendmentNote:
                      "[CUSTOMER RE-OPEN] Issue still persists after resolution.",
                    actorId: user?.id,
                  },
                })
              }
              onCancelTicket={(id) =>
                amendTicketMutation.mutate({
                  id,
                  payload: {
                    status: "CLOSED",
                    amendmentNote:
                      "[CUSTOMER CANCELLED] Ticket cancelled by customer.",
                    actorId: user?.id,
                  },
                })
              }
              isResolvingOrReopening={amendTicketMutation.isPending}
              showFieldEdit={showFieldEdit}
              setShowFieldEdit={setShowFieldEdit}
              amendTitle={amendTitle}
              setAmendTitle={setAmendTitle}
              amendDescription={amendDescription}
              setAmendDescription={setAmendDescription}
              amendPriority={amendPriority}
              setAmendPriority={setAmendPriority}
              amendNote={amendNote}
              setAmendNote={setAmendNote}
              amendAttachment={amendAttachment}
              setAmendAttachment={setAmendAttachment}
              onAmendFileChange={handleAmendFileChange}
              onSubmitAmend={(e) => handleSubmitAmend(e, ticket)}
              isSubmittingAmend={amendTicketMutation.isPending}
              isPreparingAmendImage={isPreparingAmendImage}
              amendError={amendError}
            />
          );
        })}
      </div>

      {/* Slide-over Ticket Detail Drawer */}
      <TicketDetailDrawer
        ticket={drawerTicket}
        isOpen={Boolean(drawerTicket)}
        onClose={() => {
          setActiveDrawerTicketId(null);
          if (onSelectDrawerTicket) onSelectDrawerTicket(null);
        }}
        onPrevTicket={handlePrevTicket}
        onNextTicket={handleNextTicket}
        hasPrev={currentDrawerIndex > 0}
        hasNext={currentDrawerIndex >= 0 && currentDrawerIndex < visiblePageTickets.length - 1}
        currentIndex={currentDrawerIndex}
        totalTickets={visiblePageTickets.length}
        currentUserId={user?.id}
        currentUserRole={user?.role}
        decryptedAttachments={decryptedAttachments}
        loadingAttachmentKeys={loadingAttachmentKeys}
        hiddenAttachmentKeys={hiddenAttachmentKeys}
        onToggleAttachmentVisibility={toggleAttachmentVisibility}
        onInspectImage={setLightboxImage}
        isHistoryExpanded={Boolean(
          drawerTicket && expandedCommentHistories[drawerTicket.id],
        )}
        onToggleCommentHistory={toggleCommentHistory}
        isAmending={Boolean(drawerTicket && amendingTicketId === drawerTicket.id)}
        onOpenAmend={openAmendPanel}
        onCancelAmend={() => setAmendingTicketId(null)}
        showFieldEdit={showFieldEdit}
        setShowFieldEdit={setShowFieldEdit}
        amendTitle={amendTitle}
        setAmendTitle={setAmendTitle}
        amendDescription={amendDescription}
        setAmendDescription={setAmendDescription}
        amendPriority={amendPriority}
        setAmendPriority={setAmendPriority}
        amendNote={amendNote}
        setAmendNote={setAmendNote}
        amendAttachment={amendAttachment}
        setAmendAttachment={setAmendAttachment}
        onAmendFileChange={handleAmendFileChange}
        onSubmitAmend={(e) => drawerTicket && handleSubmitAmend(e, drawerTicket)}
        isSubmittingAmend={amendTicketMutation.isPending}
        isPreparingAmendImage={isPreparingAmendImage}
        amendError={amendError}
        onConfirmResolution={(id) =>
          amendTicketMutation.mutate({
            id,
            payload: {
              status: "CLOSED",
              amendmentNote: "[CUSTOMER CONFIRMATION] Confirmed issue resolved.",
              actorId: user?.id,
            },
          })
        }
        onReopenTicket={(id, reason) =>
          amendTicketMutation.mutate({
            id,
            payload: {
              status: "OPEN",
              amendmentNote: `[CUSTOMER RE-OPEN] ${
                reason?.trim() || "Issue still persists after resolution."
              }`,
              actorId: user?.id,
            },
          })
        }
        onCancelTicket={(id) =>
          amendTicketMutation.mutate({
            id,
            payload: {
              status: "CLOSED",
              amendmentNote: "[CUSTOMER CANCELLED] Ticket cancelled by customer.",
              actorId: user?.id,
            },
          })
        }
        isResolvingOrReopening={amendTicketMutation.isPending}
      />

      <TicketLightbox
        image={lightboxImage}
        onClose={() => setLightboxImage(null)}
      />
    </div>
  );
}
