"use client";

import {
  Suspense,
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
  type SubmitEvent,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import axios from "axios";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent } from "@ui/card";
import { Button } from "@ui/button";
import { IconButton } from "@ui/icon-button";
import { ContextualLoader } from "@ui/contextual-loader";
import { ThemeToggle } from "@components/theme-toggle";
import { NotificationCenter } from "@components/notification-center";
import {
  ticketsControllerFindAll,
  ticketsControllerUpdate,
  ticketsControllerAutoAssign,
  ticketsControllerAddComment,
  ticketsControllerRemove,
} from "../../api/endpoints/tickets/tickets";
import type { UpdateTicketDto } from "@api/model";
import {
  authControllerGetAgents,
  authControllerListInvites,
  authControllerCreateInvite,
  authControllerAdminCreateUser,
  authControllerRevokeInvite,
  authControllerResendInvite,
} from "../../api/endpoints/authentication/authentication";
import {
  formatLastUpdatedTimestamp,
  formatShortTicketId,
  filterTickets,
  sortTicketsByUrgency,
  computeTicketKpis,
  computeTicketSlaStatus,
  resolveTicketAssigneeId,
  resolveAdminQueueDisplayState,
  compressAndEncryptImageFile,
  extractApiErrorMessage,
  sanitizeText,
  AuthUser,
  EncryptedAttachmentPayload,
} from "@lib/helpers";
import type { Ticket } from "@components/ticket-list";
import { useRealtimeEvents } from "@hooks/use-realtime-events";
import { useAuthStore } from "@store/auth.store";
import { useTicketsStore } from "@store/tickets.store";
import { toast } from "@store/toast.store";
import { useAdminStore, type AdminSection } from "@store/admin.store";
import {
  AdminSidebar,
  AdminMobileNav,
  AdminBottomNav,
  AdminKpiGrid,
  AdminAgentWorkload,
  AdminTicketFilters,
  type StaffInviteRecord,
} from "@components/admin";

const AdminCannedResponses = dynamic(
  () =>
    import("@components/admin/admin-canned-responses").then(
      (m) => m.AdminCannedResponses,
    ),
  { ssr: false },
);
const AdminTeamManagement = dynamic(
  () =>
    import("@components/admin/admin-team-management").then(
      (m) => m.AdminTeamManagement,
    ),
  { ssr: false },
);
const AdminReports = dynamic(
  () => import("@components/admin/admin-reports").then((m) => m.AdminReports),
  { ssr: false },
);
const AdminKnowledgeBase = dynamic(
  () =>
    import("@components/admin/admin-knowledge-base").then(
      (m) => m.AdminKnowledgeBase,
    ),
  { ssr: false },
);
const AdminIncidentBanners = dynamic(
  () =>
    import("@components/admin/admin-incident-banners").then(
      (m) => m.AdminIncidentBanners,
    ),
  { ssr: false },
);
const AdminSystemLogs = dynamic(
  () =>
    import("@components/admin/admin-system-logs").then(
      (m) => m.AdminSystemLogs,
    ),
  { ssr: false },
);
const AdminSlaPolicies = dynamic(
  () =>
    import("@components/admin/admin-sla-policies").then(
      (m) => m.AdminSlaPolicies,
    ),
  { ssr: false },
);
const AdminOperationalSettings = dynamic(
  () =>
    import("@components/admin/admin-operational-settings").then(
      (m) => m.AdminOperationalSettings,
    ),
  { ssr: false },
);

const TicketDetailDrawer = dynamic(
  () =>
    import("@components/tickets/ticket-detail-drawer").then(
      (m) => m.TicketDetailDrawer,
    ),
  { ssr: false },
);
const TicketLightbox = dynamic(
  () =>
    import("@components/tickets/ticket-lightbox").then(
      (m) => m.TicketLightbox,
    ),
  { ssr: false },
);
import { TicketPaginationBar } from "@components/tickets/ticket-pagination-bar";
import { usePaginatedTickets } from "@hooks/use-paginated-tickets";
import { usePreferredPageSize } from "@hooks/use-preferred-page-size";
import { GlobalIncidentBanner } from "@components/incident-banner";
import { ConnectivityBar } from "@components/navigation/connectivity-bar";
import { TicketCard } from "@components/tickets/ticket-card";
import { useWorkspaceSync } from "@hooks/use-workspace-sync";

const QuickActionsModal = dynamic(
  () =>
    import("@components/navigation/quick-actions-modal").then(
      (m) => m.QuickActionsModal,
    ),
  { ssr: false },
);
import { useKeyHoldRateLimit } from "@hooks/use-key-hold-rate-limit";
import { useShortcutsStore } from "@store/shortcuts.store";
import {
  bindingToKeyMatcher,
  resolveShortcutIsSequence,
  resolveShortcutKeys,
} from "@lib/shortcuts-registry";
import { useEmailDeliveryLogs, useRetryAllFailedEmails } from "@lib/email-delivery-api";
import { Mail, RefreshCw, Loader2, AlertCircle } from "lucide-react";

const TAB_PARAM_TO_SECTION: Record<string, AdminSection> = {
  dashboard: "DASHBOARD",
  tickets: "ALL_TICKETS",
  assigned: "ALL_TICKETS",
  reports: "REPORTS",
  kb: "KNOWLEDGE_BASE",
  canned: "CANNED_RESPONSES",
  routing: "SLA_POLICIES",
  sla: "SLA_POLICIES",
  operational: "SETTINGS",
  settings: "SETTINGS",
  incidents: "INCIDENT_BANNERS",
  team: "TEAM_MANAGEMENT",
  logs: "AUDIT_LOGS",
  audit: "AUDIT_LOGS",
};

const SECTION_TO_TAB_PARAM: Record<AdminSection, string> = {
  DASHBOARD: "dashboard",
  ALL_TICKETS: "tickets",
  REPORTS: "reports",
  KNOWLEDGE_BASE: "kb",
  CANNED_RESPONSES: "canned",
  SLA_POLICIES: "routing",
  SETTINGS: "operational",
  INCIDENT_BANNERS: "incidents",
  TEAM_MANAGEMENT: "team",
  AUDIT_LOGS: "logs",
};

const AGENT_RESTRICTED_SECTIONS = new Set<AdminSection>([
  "TEAM_MANAGEMENT",
  "INCIDENT_BANNERS",
  "AUDIT_LOGS",
  "SLA_POLICIES",
  "SETTINGS",
]);

function AdminDashboardContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const hasHydratedUrlParamsRef = useRef(false);

  const {
    user,
    isSessionVerified,
    isVerifyingSession,
    isSwitchingPersona,
    isSigningOut,
    ensureSessionVerified,
    clearSession,
  } = useAuthStore();

  const {
    tickets: storedTickets,
    hasLoadedTickets,
    lastUpdatedAt,
    expandedTicketIds,
    decryptedAttachments,
    loadingAttachmentKeys,
    hiddenAttachmentKeys,
    lightboxImage,
    setTickets,
    upsertTicket,
    removeTicket,
    clearTickets,
    initializeDefaultExpansion,
    toggleTicketExpanded,
    viewedTicketIds,
    markTicketViewed,
    markTicketUnviewed,
    expandedCommentHistories,
    highlightedTicketId,
    toggleCommentHistory,
    highlightTicket,
    ensureTicketAttachmentsLoaded,
    toggleAttachmentVisibility,
    setLightboxImage,
  } = useTicketsStore();

  const {
    agents: storedAgents,
    activeSection,
    assignedScope,
    assignmentFilter,
    slaFilter,
    statusFilter,
    priorityFilter,
    searchQuery,
    commentDrafts,
    followUpTicketId,
    followUpPrompt,
    setAgents,
    setActiveSection,
    setAssignedScope,
    setAssignmentFilter,
    setSlaFilter,
    setStatusFilter,
    setPriorityFilter,
    setSearchQuery,
    setCommentDraft,
    openFollowUpComposer,
    closeFollowUpComposer,
    setFollowUpPrompt,
  } = useAdminStore();

  // Local state
  const [commentAttachments, setCommentAttachments] = useState<
    Record<string, File | null>
  >({});
  const [realtimeAlert, setRealtimeAlert] = useState<string | null>(null);
  const [followUpAttachment, setFollowUpAttachment] = useState<File | null>(
    null,
  );
  const [actionErrors, setActionErrors] = useState<Record<string, string>>({});
  const [selectedDrawerTicketId, setSelectedDrawerTicketId] = useState<
    string | null
  >(null);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isQuickActionsOpen, setIsQuickActionsOpen] = useState(false);
  const [systemLogsTab, setSystemLogsTab] = useState<"audit" | "email" | "system">("audit");
  const [focusedTicketIndex, setFocusedTicketIndex] = useState<number>(-1);
  const [autoFocusDrawerReply, setAutoFocusDrawerReply] = useState(false);

  const isAdmin = user?.role === "ADMIN";
  const { data: emailLogsData } = useEmailDeliveryLogs(undefined, {
    enabled:
      isSessionVerified &&
      isAdmin &&
      activeSection === "AUDIT_LOGS" &&
      systemLogsTab === "email",
  });
  const retryAllEmailsMutation = useRetryAllFailedEmails();
  const failedRetryableCount = emailLogsData?.summary?.failedRetryableCount || 0;

  useEffect(() => {
    if (isSessionVerified && user?.role === "CUSTOMER") {
      router.replace("/portal");
      return;
    }

    if (
      isSessionVerified &&
      user?.role === "AGENT" &&
      (activeSection === "TEAM_MANAGEMENT" ||
        activeSection === "INCIDENT_BANNERS" ||
        activeSection === "AUDIT_LOGS" ||
        activeSection === "SLA_POLICIES" ||
        activeSection === "SETTINGS")
    ) {
      setActiveSection("DASHBOARD");
    }
  }, [isSessionVerified, user?.role, activeSection, setActiveSection, router]);

  const handleRetryAllFailedEmails = async () => {
    try {
      const res = await retryAllEmailsMutation.mutateAsync();
      toast.success(
        `Dispatched retry for ${res.count} failed email${res.count === 1 ? "" : "s"}.`,
      );
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message || "Failed to retry failed emails",
      );
    }
  };

  const customBindings = useShortcutsStore((s) => s.customBindings);
  const ticketNavThrottleMs = useShortcutsStore((s) => s.ticketNavThrottleMs);

  const adminShortcuts = useMemo(
    () => [
      {
        ...bindingToKeyMatcher(
          resolveShortcutKeys("global-quick-actions", customBindings),
          resolveShortcutIsSequence("global-quick-actions", customBindings),
        ),
        repeatable: false,
        handler: () => setIsQuickActionsOpen((prev) => !prev),
      },
      {
        ...bindingToKeyMatcher(
          resolveShortcutKeys("global-settings", customBindings),
          resolveShortcutIsSequence("global-settings", customBindings),
        ),
        repeatable: false,
        handler: () => router.push("/settings"),
      },
      {
        ...bindingToKeyMatcher(
          resolveShortcutKeys("global-focus-search", customBindings),
          resolveShortcutIsSequence("global-focus-search", customBindings),
        ),
        repeatable: false,
        handler: (e: KeyboardEvent) => {
          const inputs = Array.from(
            document.querySelectorAll<HTMLInputElement>('[data-search-input="true"]'),
          );
          const target = inputs.find((el) => el.offsetParent !== null) || inputs[0];
          if (target) {
            e.preventDefault();
            target.focus();
            target.select();
          }
        },
      },
      {
        ...bindingToKeyMatcher(
          resolveShortcutKeys("agent-view-dashboard", customBindings),
          resolveShortcutIsSequence("agent-view-dashboard", customBindings),
        ),
        repeatable: false,
        handler: () => setActiveSection("DASHBOARD"),
      },
      {
        ...bindingToKeyMatcher(
          resolveShortcutKeys("agent-view-all-tickets", customBindings),
          resolveShortcutIsSequence("agent-view-all-tickets", customBindings),
        ),
        repeatable: false,
        handler: () => setActiveSection("ALL_TICKETS"),
      },
      {
        ...bindingToKeyMatcher(
          resolveShortcutKeys("agent-view-assigned", customBindings),
          resolveShortcutIsSequence("agent-view-assigned", customBindings),
        ),
        repeatable: false,
        handler: () => {
          setAssignmentFilter("MINE");
          setAssignedScope("MINE");
          setActiveSection("ALL_TICKETS");
        },
      },
      {
        ...bindingToKeyMatcher(
          resolveShortcutKeys("agent-view-canned", customBindings),
          resolveShortcutIsSequence("agent-view-canned", customBindings),
        ),
        repeatable: false,
        handler: () => setActiveSection("CANNED_RESPONSES"),
      },
      {
        ...bindingToKeyMatcher(
          resolveShortcutKeys("agent-view-kb", customBindings),
          resolveShortcutIsSequence("agent-view-kb", customBindings),
        ),
        repeatable: false,
        handler: () => setActiveSection("KNOWLEDGE_BASE"),
      },
      {
        ...bindingToKeyMatcher(
          resolveShortcutKeys("agent-view-reports", customBindings),
          resolveShortcutIsSequence("agent-view-reports", customBindings),
        ),
        repeatable: false,
        handler: () => setActiveSection("REPORTS"),
      },
      // Admin-only governance sections
      {
        ...bindingToKeyMatcher(
          resolveShortcutKeys("admin-outage-banners", customBindings),
          resolveShortcutIsSequence("admin-outage-banners", customBindings),
        ),
        repeatable: false,
        enabled: () => user?.role === "ADMIN",
        handler: () => setActiveSection("INCIDENT_BANNERS"),
      },
      {
        ...bindingToKeyMatcher(
          resolveShortcutKeys("admin-team-management", customBindings),
          resolveShortcutIsSequence("admin-team-management", customBindings),
        ),
        repeatable: false,
        enabled: () => user?.role === "ADMIN",
        handler: () => setActiveSection("TEAM_MANAGEMENT"),
      },
      {
        ...bindingToKeyMatcher(
          resolveShortcutKeys("admin-audit-logs", customBindings),
          resolveShortcutIsSequence("admin-audit-logs", customBindings),
        ),
        repeatable: false,
        enabled: () => user?.role === "ADMIN",
        handler: () => setActiveSection("AUDIT_LOGS"),
      },
      {
        ...bindingToKeyMatcher(
          resolveShortcutKeys("admin-sla-policies", customBindings),
          resolveShortcutIsSequence("admin-sla-policies", customBindings),
        ),
        repeatable: false,
        enabled: () => user?.role === "ADMIN",
        handler: () => setActiveSection("SLA_POLICIES"),
      },
      {
        ...bindingToKeyMatcher(
          resolveShortcutKeys("admin-system-settings", customBindings),
          resolveShortcutIsSequence("admin-system-settings", customBindings),
        ),
        repeatable: false,
        enabled: () => user?.role === "ADMIN",
        handler: () => setActiveSection("SETTINGS"),
      },
    ],
    [customBindings, router, setActiveSection, user?.role],
  );

  // Keyboard navigation & section shortcuts for /admin
  useKeyHoldRateLimit({
    enabled: true,
    activeRoutes: ["/admin"],
    shortcuts: adminShortcuts,
  });
  const [teamManagementSubtab, setTeamManagementSubtab] = useState<
    "MEMBERS" | "INVITE" | "PROVISION"
  >("MEMBERS");

  // Invitations local state
  const [generatedInviteCode, setGeneratedInviteCode] = useState<string | null>(
    null,
  );
  const [inviteSuccessMessage, setInviteSuccessMessage] = useState<
    string | null
  >(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [departmentFilter, setDepartmentFilter] = useState<string>("ALL");
  const [queuePage, setQueuePage] = useState<number>(1);
  const [queueLimit, setQueueLimit] = usePreferredPageSize(
    `admin:tickets:${activeSection}`,
    10,
    [10, 25, 50],
  );

  // Direct provisioning local state
  const [provisionSuccessMessage, setProvisionSuccessMessage] = useState<
    string | null
  >(null);
  const [provisionError, setProvisionError] = useState<string | null>(null);

  const handleDemoResetUi = useCallback(() => {
    setSelectedDrawerTicketId(null);
    highlightTicket("");
    closeFollowUpComposer();
    setRealtimeAlert(null);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (url.searchParams.has("ticketId") || url.searchParams.has("ticket")) {
        url.searchParams.delete("ticketId");
        url.searchParams.delete("ticket");
        window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
      }
    }
  }, [closeFollowUpComposer, highlightTicket]);

  // Real-time events subscription
  const { status: realtimeStatus } = useRealtimeEvents({
    onTicketCreated: (payload) => {
      const ticketId = payload?.id || payload?.ticketId;
      if (!ticketId) return;
      if (payload.title && payload.creatorId) {
        upsertTicket(payload as Ticket);
      }
      setRealtimeAlert(
        payload.title
          ? `New incident reported: "${payload.title}"`
          : `New incident ${formatShortTicketId(ticketId)} reported`,
      );
    },
    onTicketUpdated: (payload) => {
      if (payload?.reason === "DEMO_RESET" || payload?.reason === "DEMO_SWEEP") {
        handleDemoResetUi();
        void queryClient.invalidateQueries();
        return;
      }

      const ticketId = payload?.id || payload?.ticketId;
      if (!ticketId) return;

      const existing = tickets.find((t) => t.id === ticketId);
      if (existing) {
        const merged: Ticket = {
          ...existing,
          ...payload,
          id: ticketId,
        };
        upsertTicket(merged);
        void ensureTicketAttachmentsLoaded(merged);
      }
      setRealtimeAlert(`Ticket ${formatShortTicketId(ticketId)} updated`);
    },
    onTicketDeleted: (payload) => {
      const ticketId = payload?.id || payload?.ticketId;
      if (!ticketId) return;
      removeTicket(ticketId);
      setRealtimeAlert(`Ticket ${formatShortTicketId(ticketId)} deleted`);
    },
  });

  useEffect(() => {
    if (!realtimeAlert) return;
    const timer = setTimeout(() => setRealtimeAlert(null), 8000);
    return () => clearTimeout(timer);
  }, [realtimeAlert]);

  const searchParamsKey = searchParams.toString();

  useEffect(() => {
    if (
      isSwitchingPersona ||
      (user?.role !== "ADMIN" && user?.role !== "AGENT")
    ) {
      return;
    }

    const tabParam = searchParams.get("tab")?.toLowerCase();
    const logTabParam = searchParams.get("logTab")?.toLowerCase();
    const targetTicketId =
      searchParams.get("ticketId") || searchParams.get("ticket");

    if (tabParam && TAB_PARAM_TO_SECTION[tabParam]) {
      const targetSection = TAB_PARAM_TO_SECTION[tabParam];
      if (!(user?.role === "AGENT" && AGENT_RESTRICTED_SECTIONS.has(targetSection))) {
        setActiveSection(targetSection);
        if (tabParam === "assigned") {
          setAssignmentFilter("MINE");
          setAssignedScope("MINE");
        }
      }
    }

    if (logTabParam) {
      if (logTabParam === "audit") setSystemLogsTab("audit");
      else if (logTabParam === "email") setSystemLogsTab("email");
      else if (logTabParam === "worker" || logTabParam === "system") {
        setSystemLogsTab("system");
      }
    }

    if (targetTicketId) {
      setActiveSection("ALL_TICKETS");
      highlightTicket(targetTicketId);
      setSelectedDrawerTicketId(targetTicketId);
      toggleTicketExpanded(targetTicketId);
    } else {
      setSelectedDrawerTicketId(null);
    }

    hasHydratedUrlParamsRef.current = true;
  }, [
    searchParams,
    searchParamsKey,
    user?.role,
    isSwitchingPersona,
    highlightTicket,
    setActiveSection,
    setAssignedScope,
    setAssignmentFilter,
    toggleTicketExpanded,
  ]);

  useEffect(() => {
    if ((activeSection as string) === "ASSIGNED_TICKETS") {
      setAssignmentFilter("MINE");
      setAssignedScope("MINE");
      setActiveSection("ALL_TICKETS");
    }
  }, [activeSection, setActiveSection, setAssignedScope, setAssignmentFilter]);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !hasHydratedUrlParamsRef.current ||
      isSwitchingPersona ||
      (user?.role !== "ADMIN" && user?.role !== "AGENT")
    ) {
      return;
    }
    const url = new URL(window.location.href);
    const nextTab = SECTION_TO_TAB_PARAM[activeSection] || "dashboard";
    url.searchParams.set("tab", nextTab);

    if (activeSection === "AUDIT_LOGS") {
      url.searchParams.set(
        "logTab",
        systemLogsTab === "system" ? "worker" : systemLogsTab,
      );
    } else {
      url.searchParams.delete("logTab");
    }

    if (selectedDrawerTicketId) {
      url.searchParams.set("ticketId", selectedDrawerTicketId);
    } else {
      url.searchParams.delete("ticketId");
    }

    const nextHref = `${url.pathname}${url.search}${url.hash}`;
    const currentHref = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextHref !== currentHref) {
      window.history.replaceState(null, "", nextHref);
    }
  }, [activeSection, systemLogsTab, selectedDrawerTicketId, isSwitchingPersona, user?.role]);

  // Session guard
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (useAuthStore.getState().isSigningOut || (isSessionVerified && user)) return;
    void ensureSessionVerified().then((currentUser) => {
      if (!currentUser) {
        router.replace("/");
      }
    });
  }, [ensureSessionVerified, isSessionVerified, user, router]);

  // Staged workspace hydration (Promise.all for core + Promise.allSettled for auxiliary)
  const isStaffVerified =
    isSessionVerified && Boolean(user) && (user?.role === "ADMIN" || user?.role === "AGENT");

  const {
    syncPhase,
    coreError,
    degradedModules,
    isResyncing,
    resyncWorkspace,
    retryModule,
  } = useWorkspaceSync({
    scope: "staff",
    enabled: isStaffVerified,
  });

  // Tickets query
  const {
    data: queriedTickets,
    dataUpdatedAt: ticketsDataUpdatedAt,
    isLoading,
    isFetching,
    refetch,
  } = useQuery<Ticket[]>({
    queryKey: ["tickets"],
    enabled: isStaffVerified,
    queryFn: async ({ signal }) => {
      const res = (await ticketsControllerFindAll(undefined, { signal }, signal)) as any;
      return res;
    },
    staleTime: 60 * 1000,
    placeholderData: (previousData) => previousData,
  });

  const [manualSyncedAt, setManualSyncedAt] = useState<number | null>(null);
  const [isManualSyncing, setIsManualSyncing] = useState(false);

  // Reset pagination to page 1 when switching section or changing queue filters
  useEffect(() => {
    setQueuePage(1);
  }, [
    activeSection,
    assignedScope,
    assignmentFilter,
    slaFilter,
    statusFilter,
    priorityFilter,
    departmentFilter,
    searchQuery,
  ]);

  const paginatedAllTickets = usePaginatedTickets({
    enabled: isStaffVerified && activeSection === "ALL_TICKETS",
    status: statusFilter,
    priority: priorityFilter,
    department: departmentFilter,
    assignment: assignmentFilter === "MINE" ? "ASSIGNED" : assignmentFilter,
    search: searchQuery,
    page: queuePage,
    limit: queueLimit,
  });

  const tickets = queriedTickets ?? storedTickets;
  const showInitialSkeleton = isLoading && !hasLoadedTickets;
  const storedUpdatedAtMs = lastUpdatedAt
    ? new Date(lastUpdatedAt).getTime() || 0
    : 0;
  const effectiveLastUpdatedAt =
    Math.max(
      storedUpdatedAtMs,
      ticketsDataUpdatedAt ?? 0,
      paginatedAllTickets.dataUpdatedAt ?? 0,
      manualSyncedAt ?? 0,
    ) || null;
  const formattedLastUpdated = useMemo(
    () => formatLastUpdatedTimestamp(effectiveLastUpdatedAt, lastUpdatedAt),
    [effectiveLastUpdatedAt, lastUpdatedAt],
  );

  useEffect(() => {
    if (queriedTickets) {
      setTickets(queriedTickets);
      initializeDefaultExpansion(queriedTickets);
    }
  }, [queriedTickets, setTickets, initializeDefaultExpansion]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.addEventListener("ticketsupport:demo-reset", handleDemoResetUi);
    return () => {
      window.removeEventListener("ticketsupport:demo-reset", handleDemoResetUi);
    };
  }, [handleDemoResetUi]);

  useEffect(() => {
    if (
      hasLoadedTickets &&
      !isFetching &&
      selectedDrawerTicketId &&
      !tickets.some((t) => t.id === selectedDrawerTicketId)
    ) {
      setSelectedDrawerTicketId(null);
    }
  }, [hasLoadedTickets, isFetching, selectedDrawerTicketId, tickets]);

  // Agents query
  const { data: queriedAgents, refetch: refetchAgents } = useQuery<AuthUser[]>({
    queryKey: ["agents"],
    enabled: isSessionVerified && Boolean(user) && (user?.role === "ADMIN" || user?.role === "AGENT"),
    queryFn: async ({ signal }) => {
      try {
        const res = (await authControllerGetAgents({ signal }, signal)) as any;
        return res;
      } catch (err: any) {
        if (axios.isCancel(err) || err.code === "ERR_CANCELED" || signal.aborted) {
          throw err;
        }
        return [];
      }
    },
    staleTime: 60 * 1000,
    placeholderData: (previousData) => previousData,
  });

  const agents = queriedAgents ?? storedAgents;

  useEffect(() => {
    if (queriedAgents) {
      setAgents(queriedAgents);
    }
  }, [queriedAgents, setAgents]);

  // Mutations
  const updateTicketMutation = useMutation({
    mutationFn: async ({
      id,
      payload,
    }: {
      id: string;
      payload: UpdateTicketDto;
    }) => {
      return (await ticketsControllerUpdate(id, payload)) as unknown as Ticket;
    },
    onSuccess: (updatedTicket) => {
      if (updatedTicket?.id) {
        upsertTicket(updatedTicket);
        void ensureTicketAttachmentsLoaded(updatedTicket);
        setActionErrors((prev) => ({ ...prev, [updatedTicket.id]: "" }));
      }
      closeFollowUpComposer();
      setFollowUpAttachment(null);
      queryClient.invalidateQueries({ queryKey: ["tickets"] });
    },
    onError: (err: unknown, variables) => {
      const message = extractApiErrorMessage(err, "Failed to update ticket");
      setActionErrors((prev) => ({ ...prev, [variables.id]: message }));
      toast.error(message);
    },
  });

  const autoAssignMutation = useMutation({
    mutationFn: async (ticketId: string) => {
      const res = (await ticketsControllerAutoAssign(ticketId)) as any;
      return res as Ticket;
    },
    onSuccess: (updatedTicket) => {
      if (updatedTicket?.id) {
        upsertTicket(updatedTicket);
        void ensureTicketAttachmentsLoaded(updatedTicket);
        setRealtimeAlert(
          `Ticket ${formatShortTicketId(updatedTicket.id)} automatically assigned to ${updatedTicket.assignee?.fullName || "Agent"}`,
        );
        setActionErrors((prev) => ({ ...prev, [updatedTicket.id]: "" }));
      }
      queryClient.invalidateQueries({ queryKey: ["tickets"] });
      queryClient.invalidateQueries({ queryKey: ["agents"] });
    },
    onError: (err: unknown, ticketId) => {
      const message = extractApiErrorMessage(
        err,
        "Failed to auto-assign ticket",
      );
      setActionErrors((prev) => ({ ...prev, [ticketId]: message }));
    },
  });

  const addCommentMutation = useMutation({
    mutationFn: async ({
      ticketId,
      content,
      encryptedAttachment,
      isInternal,
    }: {
      ticketId: string;
      content: string;
      encryptedAttachment?: EncryptedAttachmentPayload;
      isInternal?: boolean;
    }) => {
      const res = (await ticketsControllerAddComment(ticketId, {
        content,
        authorId: user?.id,
        ...(isInternal ? { isInternal: true } : {}),
        ...(encryptedAttachment
          ? { encryptedAttachment: encryptedAttachment as any }
          : {}),
      } as any)) as any;
      return res as Ticket;
    },
    onSuccess: (updatedTicket, variables) => {
      setCommentDraft(variables.ticketId, "");
      setCommentAttachments((prev) => ({
        ...prev,
        [variables.ticketId]: null,
      }));
      if (updatedTicket?.id) {
        upsertTicket(updatedTicket);
        void ensureTicketAttachmentsLoaded(updatedTicket);
        setActionErrors((prev) => ({ ...prev, [updatedTicket.id]: "" }));
      }
      queryClient.invalidateQueries({ queryKey: ["tickets"] });
    },
    onError: (err: unknown, variables) => {
      const message = extractApiErrorMessage(
        err,
        "Failed to post resolution note",
      );
      setActionErrors((prev) => ({ ...prev, [variables.ticketId]: message }));
    },
  });

  const deleteTicketMutation = useMutation({
    mutationFn: async (id: string) => {
      await ticketsControllerRemove(id);
      return id;
    },
    onSuccess: (deletedId) => {
      removeTicket(deletedId);
      queryClient.invalidateQueries({ queryKey: ["tickets"] });
    },
    onError: (err: unknown, variables) => {
      const message = extractApiErrorMessage(err, "Failed to delete ticket");
      setActionErrors((prev) => ({ ...prev, [variables]: message }));
    },
  });

  // Staff Invitations Query (Administrators only, active when in TEAM_MANAGEMENT section)
  const { data: invites = [], refetch: refetchInvites } = useQuery<
    StaffInviteRecord[]
  >({
    queryKey: ["admin-invites"],
    enabled: isSessionVerified && user?.role === "ADMIN" && activeSection === "TEAM_MANAGEMENT",
    queryFn: async ({ signal }) => {
      try {
        const res = (await authControllerListInvites({ signal }, signal)) as any;
        return res;
      } catch (err: any) {
        if (axios.isCancel(err) || err.code === "ERR_CANCELED" || signal.aborted) {
          throw err;
        }
        return [];
      }
    },
  });

  const createInviteMutation = useMutation({
    mutationFn: async (payload: { email: string; role: "AGENT" | "ADMIN" }) => {
      const res = (await authControllerCreateInvite(payload as any)) as any;
      return res;
    },
    onSuccess: (data) => {
      refetchInvites();
      setGeneratedInviteCode(data.code);
      setInviteSuccessMessage(`Invitation link generated for ${data.email}!`);
      setInviteError(null);
    },
    onError: (err) => {
      setInviteError(
        extractApiErrorMessage(err, "Failed to create staff invitation"),
      );
      setInviteSuccessMessage(null);
    },
  });

  const adminCreateUserMutation = useMutation({
    mutationFn: async (payload: {
      fullName: string;
      email: string;
      password: string;
      role: "AGENT" | "ADMIN";
    }) => {
      const res = (await authControllerAdminCreateUser(payload as any)) as any;
      return res;
    },
    onSuccess: () => {
      refetchAgents();
      setProvisionSuccessMessage("Staff account created and active!");
      setProvisionError(null);
    },
    onError: (err) => {
      setProvisionError(
        extractApiErrorMessage(err, "Failed to provision staff member"),
      );
      setProvisionSuccessMessage(null);
    },
  });

  const revokeInviteMutation = useMutation({
    mutationFn: async (id: string) => {
      await authControllerRevokeInvite(id);
    },
    onSuccess: () => {
      refetchInvites();
    },
  });

  const [resendingInviteId, setResendingInviteId] = useState<string | null>(null);
  const resendInviteMutation = useMutation({
    mutationFn: async (id: string) => {
      setResendingInviteId(id);
      return await authControllerResendInvite(id);
    },
    onSuccess: (data: any) => {
      setResendingInviteId(null);
      toast.success(data?.message || 'Staff invitation email resent successfully.');
      refetchInvites();
    },
    onError: (err: unknown) => {
      setResendingInviteId(null);
      toast.error(extractApiErrorMessage(err, 'Failed to resend invitation email.'));
    },
  });

  const handleCopyInviteLink = async (code: string) => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const link = `${origin}?invite=${code}`;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(link);
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2500);
        toast.success("Invite link copied to clipboard.");
        return;
      }
      throw new Error("Clipboard unavailable");
    } catch {
      toast.error("Unable to copy automatically. Copy the invite link manually.");
    }
  };

  const handleSignOut = () => {
    void clearSession();
    clearTickets();
    router.replace("/");
  };

  const handleSelectTicket = useCallback(
    (ticketId: string) => {
      setActiveSection("ALL_TICKETS");
      setAssignmentFilter("ALL");
      setStatusFilter("ALL");
      setPriorityFilter("ALL");
      setSearchQuery("");
      highlightTicket(ticketId);
      setSelectedDrawerTicketId(ticketId);
    },
    [
      highlightTicket,
      setActiveSection,
      setAssignmentFilter,
      setStatusFilter,
      setPriorityFilter,
      setSearchQuery,
    ],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const targetTicketId = params.get("ticketId");
    if (targetTicketId) {
      const timer = setTimeout(() => {
        handleSelectTicket(targetTicketId);
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [handleSelectTicket]);

  const handleSendFollowUpRequest = async (ticket: Ticket) => {
    setActionErrors((prev) => ({ ...prev, [ticket.id]: "" }));
    try {
      const cleanPrompt = sanitizeText(followUpPrompt);
      const followUpNote = cleanPrompt
        ? `[FOLLOW-UP REQUESTED] ${cleanPrompt}`
        : "[FOLLOW-UP REQUESTED] Additional information or screenshot requested by IT Support.";

      const encryptedAttachment = followUpAttachment
        ? await compressAndEncryptImageFile(followUpAttachment)
        : undefined;

      await updateTicketMutation.mutateAsync({
        id: ticket.id,
        payload: {
          status: "NEEDS_INFO",
          amendmentNote: followUpNote,
          actorId: user?.id,
          ...(encryptedAttachment ? { encryptedAttachment } : {}),
        },
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to send follow-up request";
      setActionErrors((prev) => ({ ...prev, [ticket.id]: message }));
    }
  };

  const handlePostResolutionNote = async (
    ticketId: string,
    e: SubmitEvent<HTMLFormElement>,
    isInternal = false,
  ) => {
    e.preventDefault();
    setActionErrors((prev) => ({ ...prev, [ticketId]: "" }));
    const text = sanitizeText(commentDrafts[ticketId] || "");
    const file = commentAttachments[ticketId] || null;

    if (!text && !file) return;

    try {
      const encryptedAttachment = file
        ? await compressAndEncryptImageFile(file)
        : undefined;
      await addCommentMutation.mutateAsync({
        ticketId,
        content: text || "Attached reference screenshot.",
        encryptedAttachment,
        isInternal,
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to post resolution note";
      setActionErrors((prev) => ({ ...prev, [ticketId]: message }));
    }
  };

  // Counts & Subsets
  const unassignedTickets = useMemo(
    () => tickets.filter((t) => !resolveTicketAssigneeId(t)),
    [tickets],
  );
  const allAssignedTickets = useMemo(
    () => tickets.filter((t) => Boolean(resolveTicketAssigneeId(t))),
    [tickets],
  );
  const myAssignedTickets = useMemo(
    () =>
      user?.id
        ? tickets.filter((t) => resolveTicketAssigneeId(t) === user.id)
        : [],
    [tickets, user],
  );
  const atRiskTickets = useMemo(
    () =>
      tickets.filter((t) => {
        if (t.status === "RESOLVED" || t.status === "CLOSED") return false;
        const sla = computeTicketSlaStatus(t);
        return sla.isBreached || sla.isWarning;
      }),
    [tickets],
  );

  // Compute displayed tickets for active section
  const displayedTickets = useMemo(() => {
    if (activeSection === "DASHBOARD") {
      return sortTicketsByUrgency(
        filterTickets(
          tickets.filter(
            (t) =>
              !resolveTicketAssigneeId(t) ||
              ((t.priority === "URGENT" || t.priority === "HIGH") &&
                t.status !== "RESOLVED" &&
                t.status !== "CLOSED"),
          ),
          "ALL",
          "ALL",
          searchQuery,
          departmentFilter,
        ),
      );
    }

    if (activeSection === "ALL_TICKETS") {
      const assignmentScoped = tickets.filter((t) => {
        const assigneeId = resolveTicketAssigneeId(t);
        if (assignmentFilter === "UNASSIGNED") return !assigneeId;
        if (assignmentFilter === "MINE") {
          return Boolean(user?.id && assigneeId === user.id);
        }
        if (assignmentFilter === "ASSIGNED") {
          if (!assigneeId) return false;
          if (assignedScope && assignedScope !== "ALL_ASSIGNED" && assignedScope !== "MINE") {
            return assigneeId === assignedScope;
          }
          return true;
        }
        return true;
      });
      const slaScoped =
        slaFilter === "AT_RISK"
          ? assignmentScoped.filter((t) => {
              if (t.status === "RESOLVED" || t.status === "CLOSED") return false;
              const sla = computeTicketSlaStatus(t);
              return sla.isBreached || sla.isWarning;
            })
          : assignmentScoped;
      return filterTickets(
        slaScoped,
        statusFilter,
        priorityFilter,
        searchQuery,
        departmentFilter,
      );
    }

    return [];
  }, [
    activeSection,
    tickets,
    assignedScope,
    assignmentFilter,
    slaFilter,
    statusFilter,
    priorityFilter,
    departmentFilter,
    searchQuery,
    user,
  ]);

  const activeDrawerTicket = useMemo(() => {
    const id = selectedDrawerTicketId || highlightedTicketId;
    if (!id) return null;
    return tickets.find((t) => t.id === id) || null;
  }, [selectedDrawerTicketId, highlightedTicketId, tickets]);

  const currentDrawerIndex = useMemo(() => {
    if (!activeDrawerTicket) return -1;
    return displayedTickets.findIndex((t) => t.id === activeDrawerTicket.id);
  }, [activeDrawerTicket, displayedTickets]);

  const handlePrevDrawerTicket = () => {
    if (currentDrawerIndex > 0) {
      const prev = displayedTickets[currentDrawerIndex - 1];
      setSelectedDrawerTicketId(prev.id);
      highlightTicket(prev.id);
      void ensureTicketAttachmentsLoaded(prev);
    }
  };

  const handleNextDrawerTicket = () => {
    if (
      currentDrawerIndex >= 0 &&
      currentDrawerIndex < displayedTickets.length - 1
    ) {
      const next = displayedTickets[currentDrawerIndex + 1];
      setSelectedDrawerTicketId(next.id);
      highlightTicket(next.id);
      void ensureTicketAttachmentsLoaded(next);
    }
  };

  // Auto-load attachments when expanded
  useEffect(() => {
    displayedTickets.forEach((ticket) => {
      if (expandedTicketIds[ticket.id]) {
        void ensureTicketAttachmentsLoaded(ticket);
      }
    });
  }, [displayedTickets, expandedTicketIds, ensureTicketAttachmentsLoaded]);

  const kpis = useMemo(() => computeTicketKpis(tickets), [tickets]);

  const isServerPaginatedView =
    activeSection === "ALL_TICKETS" &&
    assignmentFilter !== "MINE" &&
    !(assignmentFilter === "ASSIGNED" && assignedScope !== "ALL_ASSIGNED" && assignedScope !== "MINE") &&
    slaFilter === "ALL" &&
    !paginatedAllTickets.isError;

  const handleManualSync = async () => {
    setIsManualSyncing(true);
    try {
      await Promise.allSettled([
        refetch(),
        ...(activeSection === "ALL_TICKETS" ? [paginatedAllTickets.refetch()] : []),
        refetchAgents(),
        queryClient.invalidateQueries({ queryKey: ["notifications"] }),
        ...(activeSection === "REPORTS"
          ? [queryClient.refetchQueries({ queryKey: ["reports-summary"] })]
          : []),
        ...(activeSection === "AUDIT_LOGS"
          ? [queryClient.refetchQueries({ queryKey: ["auditLogs"] })]
          : []),
        ...(activeSection === "SLA_POLICIES"
          ? [queryClient.refetchQueries({ queryKey: ["slaPolicies"] })]
          : []),
        ...(activeSection === "SETTINGS"
          ? [queryClient.refetchQueries({ queryKey: ["operationalSettings"] })]
          : []),
      ]);
      setManualSyncedAt(Date.now());
    } finally {
      setIsManualSyncing(false);
    }
  };

  const visibleQueueTickets = useMemo(() => {
    if (isServerPaginatedView) {
      return paginatedAllTickets.items;
    }
    const start = (queuePage - 1) * queueLimit;
    return displayedTickets.slice(start, start + queueLimit);
  }, [isServerPaginatedView, paginatedAllTickets.items, displayedTickets, queuePage, queueLimit]);

  const activeQueueTotal = isServerPaginatedView
    ? paginatedAllTickets.total
    : displayedTickets.length;

  const activeQueueTotalPages = isServerPaginatedView
    ? paginatedAllTickets.totalPages
    : Math.max(1, Math.ceil(displayedTickets.length / queueLimit));

  const isQueueLoading = isServerPaginatedView
    ? paginatedAllTickets.isLoading
    : showInitialSkeleton;

  // Reset keyboard focus index when queue filters/page change
  useEffect(() => {
    setFocusedTicketIndex(-1);
  }, [
    activeSection,
    queuePage,
    statusFilter,
    priorityFilter,
    departmentFilter,
    assignmentFilter,
    slaFilter,
    searchQuery,
  ]);

  // Admin Tickets queue keyboard triage: J/K move focus, Enter opens, C claims, R replies
  const queueTriageShortcuts = useMemo(
    () => [
      {
        ...bindingToKeyMatcher(
          resolveShortcutKeys("agent-triage-next", customBindings),
          resolveShortcutIsSequence("agent-triage-next", customBindings),
        ),
        repeatable: true,
        throttleMs: ticketNavThrottleMs,
        handler: (e: KeyboardEvent) => {
          e.preventDefault();
          setFocusedTicketIndex((prev) => {
            const next =
              prev < 0 ? 0 : Math.min(prev + 1, visibleQueueTickets.length - 1);
            const ticket = visibleQueueTickets[next];
            if (ticket) {
              document
                .getElementById(`ticket-${ticket.id}`)
                ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
            }
            return next;
          });
        },
      },
      {
        ...bindingToKeyMatcher(
          resolveShortcutKeys("agent-triage-prev", customBindings),
          resolveShortcutIsSequence("agent-triage-prev", customBindings),
        ),
        repeatable: true,
        throttleMs: ticketNavThrottleMs,
        handler: (e: KeyboardEvent) => {
          e.preventDefault();
          setFocusedTicketIndex((prev) => {
            const next = prev <= 0 ? 0 : prev - 1;
            const ticket = visibleQueueTickets[next];
            if (ticket) {
              document
                .getElementById(`ticket-${ticket.id}`)
                ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
            }
            return next;
          });
        },
      },
      {
        ...bindingToKeyMatcher(
          resolveShortcutKeys("agent-triage-open", customBindings),
          resolveShortcutIsSequence("agent-triage-open", customBindings),
        ),
        repeatable: false,
        enabled: () => focusedTicketIndex >= 0,
        handler: (e: KeyboardEvent) => {
          const activeTicket = visibleQueueTickets[focusedTicketIndex];
          if (!activeTicket) return;
          e.preventDefault();
          markTicketViewed(activeTicket.id);
          setSelectedDrawerTicketId(activeTicket.id);
          highlightTicket(activeTicket.id);
          void ensureTicketAttachmentsLoaded(activeTicket);
        },
      },
      {
        ...bindingToKeyMatcher(
          resolveShortcutKeys("agent-triage-claim", customBindings),
          resolveShortcutIsSequence("agent-triage-claim", customBindings),
        ),
        repeatable: false,
        enabled: () => focusedTicketIndex >= 0,
        handler: (e: KeyboardEvent) => {
          const activeTicket = visibleQueueTickets[focusedTicketIndex];
          if (!activeTicket) return;
          e.preventDefault();
          const existingAssignee = resolveTicketAssigneeId(activeTicket);
          if (existingAssignee) {
            toast.info("This ticket is already assigned.");
            return;
          }
          if (user?.id) {
            updateTicketMutation.mutate({
              id: activeTicket.id,
              payload: {
                assigneeId: user.id,
                status:
                  activeTicket.status === "OPEN"
                    ? "IN_PROGRESS"
                    : activeTicket.status,
              },
            });
            toast.success(`Claimed ticket ${formatShortTicketId(activeTicket.id)}.`);
          }
        },
      },
      {
        ...bindingToKeyMatcher(
          resolveShortcutKeys("agent-triage-reply", customBindings),
          resolveShortcutIsSequence("agent-triage-reply", customBindings),
        ),
        repeatable: false,
        enabled: () => focusedTicketIndex >= 0,
        handler: (e: KeyboardEvent) => {
          const activeTicket = visibleQueueTickets[focusedTicketIndex];
          if (!activeTicket) return;
          e.preventDefault();
          markTicketViewed(activeTicket.id);
          setSelectedDrawerTicketId(activeTicket.id);
          highlightTicket(activeTicket.id);
          void ensureTicketAttachmentsLoaded(activeTicket);
          setAutoFocusDrawerReply(true);
        },
      },
    ],
    [
      customBindings,
      ticketNavThrottleMs,
      visibleQueueTickets,
      focusedTicketIndex,
      user?.id,
      markTicketViewed,
      highlightTicket,
      ensureTicketAttachmentsLoaded,
      updateTicketMutation,
    ],
  );

  useKeyHoldRateLimit({
    enabled:
      activeSection === "ALL_TICKETS" &&
      !activeDrawerTicket &&
      !isQuickActionsOpen &&
      !isMobileMenuOpen &&
      visibleQueueTickets.length > 0,
    activeRoutes: ["/admin"],
    shortcuts: queueTriageShortcuts,
  });

  const isQueueFetching = isServerPaginatedView
    ? paginatedAllTickets.isFetching
    : isFetching;

  const queueDisplayState = resolveAdminQueueDisplayState({
    isLoading: isQueueLoading,
    isFetching: isQueueFetching,
    ticketCount: visibleQueueTickets.length,
  });

  if (isSigningOut) {
    return null;
  }

  if (
    !user?.fullName ||
    isVerifyingSession ||
    !isSessionVerified ||
    (user.role !== "ADMIN" && user.role !== "AGENT") ||
    (user.role === "AGENT" && AGENT_RESTRICTED_SECTIONS.has(activeSection))
  ) {
    return (
      <ContextualLoader
        context={user?.role === "CUSTOMER" ? "portal-auth" : "admin-auth"}
      />
    );
  }

  const renderTicketList = (emptyMessage: string) => {
    if (syncPhase === "core-error" && !hasLoadedTickets && coreError) {
      return (
        <Card
          data-testid="critical-error-panel"
          className="border-rose-300 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30"
        >
          <CardContent className="p-6 flex flex-col items-center text-center gap-3">
            <AlertCircle className="size-8 text-rose-600 dark:text-rose-400" />
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-rose-950 dark:text-rose-100">
                {coreError.userMessage}
              </h3>
              <p className="text-xs text-rose-700 dark:text-rose-300 font-mono">
                {coreError.diagnosticTag}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              disabled={isResyncing}
              onClick={() => void resyncWorkspace()}
              data-testid="critical-reload-btn"
              className="gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`size-3.5 ${isResyncing ? "animate-spin" : ""}`} />
              <span>{isResyncing ? "Reloading..." : "Reload Workspace"}</span>
            </Button>
          </CardContent>
        </Card>
      );
    }

    if (queueDisplayState === "skeleton") {
      return <ContextualLoader context="admin-queue" count={3} />;
    }

    if (queueDisplayState === "empty") {
      return (
        <Card className="border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900/40">
          <CardContent className="p-8 text-center text-sm text-spruce-500">
            {emptyMessage}
          </CardContent>
        </Card>
      );
    }

    return (
      <div className="space-y-3">
        <TicketPaginationBar
          page={queuePage}
          limit={queueLimit}
          total={activeQueueTotal}
          totalPages={activeQueueTotalPages}
          isFetching={isServerPaginatedView && paginatedAllTickets.isFetching && paginatedAllTickets.isPlaceholderData}
          onPageChange={(nextPage) => setQueuePage(nextPage)}
          onLimitChange={(nextLimit) => {
            setQueueLimit(nextLimit);
            setQueuePage(1);
          }}
        />

        <div className="space-y-2.5">
          {visibleQueueTickets.map((ticket, index) => (
            <TicketCard
              key={ticket.id}
              ticket={ticket}
              isExpanded={false}
              isViewed={Boolean(viewedTicketIds[ticket.id])}
              isKeyboardFocused={focusedTicketIndex === index}
              isHighlighted={
                highlightedTicketId === ticket.id ||
                selectedDrawerTicketId === ticket.id
              }
              onToggleExpand={(id) => {
                markTicketViewed(id);
                setSelectedDrawerTicketId(id);
                highlightTicket(id);
                void ensureTicketAttachmentsLoaded(ticket);
              }}
              onToggleViewed={(id) => {
                if (viewedTicketIds[id]) {
                  markTicketUnviewed(id);
                } else {
                  markTicketViewed(id);
                }
              }}
              showAssignee={true}
              onAssignToMe={
                !resolveTicketAssigneeId(ticket)
                  ? () => {
                      if (user?.id) {
                        updateTicketMutation.mutate({
                          id: ticket.id,
                          payload: {
                            assigneeId: user.id,
                            status:
                              ticket.status === "OPEN"
                                ? "IN_PROGRESS"
                                : ticket.status,
                          },
                        });
                      }
                    }
                  : undefined
              }
              decryptedAttachments={decryptedAttachments}
              onInspectImage={setLightboxImage}
            />
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-spruce-50 text-spruce-950 dark:bg-spruce-950 dark:text-spruce-50 transition-colors">
      {/* 1. Desktop Sidebar */}
      <AdminSidebar
        user={user}
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        unassignedCount={unassignedTickets.length}
        totalTicketsCount={tickets.length}
        isFetching={isFetching}
        realtimeStatus={realtimeStatus}
        onRefresh={() => refetch()}
        onSignOut={handleSignOut}
        onOpenQuickActions={() => setIsQuickActionsOpen(true)}
      />

      {/* 2. Mobile Navbar & Responsive Drawer */}
      <AdminMobileNav
        user={user}
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        isOpen={isMobileMenuOpen}
        onToggleOpen={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
        onClose={() => setIsMobileMenuOpen(false)}
        unassignedCount={unassignedTickets.length}
        totalTicketsCount={tickets.length}
        onSelectTicket={handleSelectTicket}
        onSignOut={handleSignOut}
      />

      {/* 3. Main Content Workspace */}
      <div className="lg:pl-64 flex-1 flex flex-col min-w-0">
        <main className="flex-1 py-6 px-4 sm:px-6 lg:px-8 space-y-6 max-w-7xl w-full mx-auto pb-28 lg:pb-24">
          {/* Network, Latency & Partial Degradation Status Bar */}
          <ConnectivityBar
            degradedModules={degradedModules}
            isResyncing={isResyncing}
            realtimeStatus={realtimeStatus}
            onResync={() => void resyncWorkspace()}
            onRetryModule={(key) => void retryModule(key)}
          />

          {/* Global Incident Outage & Maintenance Banner */}
          <GlobalIncidentBanner />

          {/* Failed Outbound Email Alert Banner (Admin-only) */}
          {user?.role === "ADMIN" && failedRetryableCount > 0 && (
            <div className="rounded-xl border border-rose-300 dark:border-rose-900/60 bg-rose-50/90 dark:bg-rose-950/40 p-3.5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
              <div className="flex items-center gap-3">
                <div className="size-8 rounded-lg bg-rose-100 dark:bg-rose-900/50 flex items-center justify-center shrink-0">
                  <Mail className="size-4 text-rose-600 dark:text-rose-400" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-rose-900 dark:text-rose-200">
                    {failedRetryableCount} Outbound Email{failedRetryableCount === 1 ? "" : "s"} Failed Delivery
                  </h4>
                  <p className="text-[11px] text-rose-700 dark:text-rose-300 mt-0.5">
                    Background retry jobs exhausted or delivery errors encountered. Click below to re-queue immediately.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={retryAllEmailsMutation.isPending}
                  onClick={handleRetryAllFailedEmails}
                  className="h-7 text-xs px-3 bg-rose-700 hover:bg-rose-800 text-white font-medium shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  {retryAllEmailsMutation.isPending ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    <RefreshCw className="size-3" />
                  )}
                  <span>Retry All Failed</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSystemLogsTab("email");
                    setActiveSection("AUDIT_LOGS");
                    window.setTimeout(() => {
                      window.dispatchEvent(
                        new CustomEvent("ticketsupport:focus-email-outbox"),
                      );
                      const outboxCard = document.getElementById(
                        "email-delivery-outbox-card",
                      );
                      outboxCard?.scrollIntoView({
                        behavior: "smooth",
                        block: "center",
                      });
                      outboxCard?.focus({ preventScroll: true });
                    }, 100);
                  }}
                  className="h-7 text-xs px-2.5 border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200 cursor-pointer"
                >
                  View Outbox
                </Button>
              </div>
            </div>
          )}

          {/* Main Top Header */}
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-spruce-200 dark:border-spruce-800 pb-5">
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-spruce-900 dark:text-white">
                {activeSection === "DASHBOARD" && "IT Service Desk Overview"}
                {activeSection === "ALL_TICKETS" && "Tickets Queue"}
                {activeSection === "CANNED_RESPONSES" &&
                  "Canned Responses & Templates"}
                {activeSection === "TEAM_MANAGEMENT" &&
                  "IT Support Team & Staff Invitations"}
                {activeSection === "REPORTS" &&
                  "Reports & CSAT"}
                {activeSection === "KNOWLEDGE_BASE" &&
                  "Knowledge Base & Troubleshooting Guides"}
                {activeSection === "INCIDENT_BANNERS" &&
                  "Platform Outage & Maintenance Alerts"}
                {activeSection === "AUDIT_LOGS" &&
                  "System & Audit Logs Hub"}
                {activeSection === "SLA_POLICIES" &&
                  "Service Level Agreement (SLA) Policies"}
                {activeSection === "SETTINGS" &&
                  "Operational System Settings"}
              </h1>
              <p className="text-xs sm:text-sm text-spruce-600 dark:text-spruce-400 mt-1 max-w-xl leading-relaxed">
                {activeSection === "DASHBOARD" &&
                  "Monitor live SLA health, review team workload, and triage top priority items."}
                {activeSection === "ALL_TICKETS" &&
                  "Unified workspace to filter, claim, inspect, and resolve customer incidents."}
                {activeSection === "CANNED_RESPONSES" &&
                  "Create, manage, and interpolate dynamic quick reply templates with variable placeholders."}
                {activeSection === "TEAM_MANAGEMENT" &&
                  "Invite-only access: invite support engineers, generate secure claim links, and manage staff accounts."}
                {activeSection === "REPORTS" &&
                  "SLA adherence, department volume, customer satisfaction, and CSV exports."}
                {activeSection === "KNOWLEDGE_BASE" &&
                  "Author, preview in Markdown, publish self-service deflection guides, and monitor helpful ratings across departments."}
                {activeSection === "INCIDENT_BANNERS" &&
                  "Broadcast active outage banners, scheduled downtime notices, and degraded service warnings."}
                {activeSection === "AUDIT_LOGS" &&
                  "Unified enterprise logs: inspect security audit trails, outbound email delivery & bounces, and system worker stream."}
                {activeSection === "SLA_POLICIES" &&
                  "Configure first-response and resolution SLA targets, business hours, and operational escalation rules."}
                {activeSection === "SETTINGS" &&
                  "Configure ticket limits, outbound email delivery, and service integrations."}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 shrink-0 max-w-full">
              {formattedLastUpdated && (
                <div
                  data-testid="dashboard-last-updated"
                  className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-md border border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900/80 text-xs text-spruce-700 dark:text-spruce-300 tabular-nums shrink-0 whitespace-nowrap max-w-full shadow-sm"
                >
                  <span
                    aria-hidden="true"
                    className={`inline-flex rounded-full h-2 w-2 ${
                      isFetching ? "bg-spruce-500" : "bg-emerald-500"
                    }`}
                  />
                  <span>
                    <span className="hidden sm:inline text-spruce-400">
                      Updated:{" "}
                    </span>
                    <strong
                      suppressHydrationWarning
                      className="font-semibold text-spruce-900 dark:text-spruce-200"
                    >
                      {formattedLastUpdated}
                    </strong>
                  </span>
                </div>
              )}
              <div className="flex items-center shrink-0">
                {updateTicketMutation.isPending && (
                  <ContextualLoader context="triage-update" />
                )}
                {addCommentMutation.isPending && (
                  <ContextualLoader context="comment-post" />
                )}
                {deleteTicketMutation.isPending && (
                  <ContextualLoader context="ticket-delete" />
                )}
              </div>
              <div className="hidden lg:flex items-center gap-2">
                <ThemeToggle />
                <NotificationCenter onSelectTicket={handleSelectTicket} />
              </div>
              <IconButton
                variant="outline"
                size="sm"
                data-testid="admin-sync-btn"
                onClick={() => void handleManualSync()}
                disabled={isFetching || isManualSyncing}
                label="Sync workspace"
                title={
                  isFetching || isManualSyncing
                    ? "Syncing workspace..."
                    : "Sync workspace"
                }
              >
                <svg
                  className={`w-4 h-4 transition-transform ${
                    isFetching || isManualSyncing
                      ? "animate-spin text-spruce-500 dark:text-spruce-300"
                      : ""
                  }`}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                  />
                </svg>
              </IconButton>
            </div>
          </div>

          {/* Live Real-Time Stream Banner */}
          {realtimeAlert && (
            <div className="flex items-center justify-between px-4 py-2.5 rounded-lg border border-spruce-300/80 bg-spruce-100/90 text-spruce-900 dark:border-spruce-600/50 dark:bg-spruce-900/80 dark:text-spruce-200 text-xs shadow-sm">
              <div className="flex items-center gap-2.5">
                <span className="relative flex h-2 w-2 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-spruce-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-spruce-500" />
                </span>
                <span className="font-semibold">{realtimeAlert}</span>
                <span className="text-[10px] text-spruce-800 dark:text-spruce-300 font-mono uppercase px-1 py-0.5 rounded bg-spruce-200 dark:bg-spruce-800">
                  Live SSE
                </span>
              </div>
              <button
                type="button"
                onClick={() => setRealtimeAlert(null)}
                className="text-spruce-700 hover:text-spruce-950 dark:text-spruce-300 dark:hover:text-white text-xs font-semibold px-2 py-0.5 rounded hover:bg-spruce-200/60 dark:hover:bg-spruce-800 transition-colors"
              >
                Dismiss
              </button>
            </div>
          )}


          {/* SECTION 1: DASHBOARD OVERVIEW */}
          {activeSection === "DASHBOARD" && (
            <div className="space-y-6">
              <AdminKpiGrid
                kpis={kpis}
                unassignedCount={unassignedTickets.length}
                myAssignedCount={myAssignedTickets.length}
                isLoading={showInitialSkeleton}
                onFilterUrgent={() => {
                  setPriorityFilter("URGENT");
                  setActiveSection("ALL_TICKETS");
                }}
                onFilterUnassigned={() => {
                  setAssignmentFilter("UNASSIGNED");
                  setActiveSection("ALL_TICKETS");
                }}
                onFilterMyAssigned={() => {
                  setAssignmentFilter("MINE");
                  setAssignedScope("MINE");
                  setActiveSection("ALL_TICKETS");
                }}
                onFilterAllTickets={() => {
                  setAssignmentFilter("ALL");
                  setActiveSection("ALL_TICKETS");
                }}
              />

              {isAdmin && (
                <AdminAgentWorkload
                  agents={agents}
                  assignedTickets={allAssignedTickets}
                  currentUserId={user?.id}
                  onViewAllAssigned={() => {
                    setAssignmentFilter("ASSIGNED");
                    setAssignedScope("ALL_ASSIGNED");
                    setActiveSection("ALL_TICKETS");
                  }}
                  onSelectAgentQueue={(scope) => {
                    setAssignmentFilter("ASSIGNED");
                    setAssignedScope(scope);
                    setActiveSection("ALL_TICKETS");
                  }}
                />
              )}

              {/* Compact Top-5 Needs Attention Preview */}
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-spruce-900 dark:text-white">
                      Needs attention ({displayedTickets.length})
                    </h2>
                    <p className="text-xs text-spruce-500">
                      Top urgent and unassigned incidents requiring immediate triage.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {unassignedTickets.length > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="default"
                        onClick={() => {
                          const next = unassignedTickets[0];
                          if (next && user?.id) {
                            updateTicketMutation.mutate({
                              id: next.id,
                              payload: {
                                assigneeId: user.id,
                                status:
                                  next.status === "OPEN"
                                    ? "IN_PROGRESS"
                                    : next.status,
                              },
                            });
                            setSelectedDrawerTicketId(next.id);
                            highlightTicket(next.id);
                          }
                        }}
                        className="text-xs h-8 whitespace-nowrap"
                      >
                        Claim next
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setAssignmentFilter("ALL");
                        setActiveSection("ALL_TICKETS");
                      }}
                      className="text-xs h-8 whitespace-nowrap"
                    >
                      Open full Tickets queue &rarr;
                    </Button>
                  </div>
                </div>

                {displayedTickets.length === 0 ? (
                  <Card className="border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900/40">
                    <CardContent className="p-6 text-center text-xs sm:text-sm text-spruce-500">
                      All urgent and unassigned tickets are triaged. Open the
                      Tickets queue to inspect ongoing conversations.
                    </CardContent>
                  </Card>
                ) : (
                  <div className="space-y-2.5">
                    {displayedTickets.slice(0, 5).map((ticket) => (
                      <TicketCard
                        key={ticket.id}
                        ticket={ticket}
                        isExpanded={false}
                        isViewed={Boolean(viewedTicketIds[ticket.id])}
                        isHighlighted={
                          highlightedTicketId === ticket.id ||
                          selectedDrawerTicketId === ticket.id
                        }
                        onToggleExpand={(id) => {
                          markTicketViewed(id);
                          setSelectedDrawerTicketId(id);
                          highlightTicket(id);
                          void ensureTicketAttachmentsLoaded(ticket);
                        }}
                        onToggleViewed={(id) => {
                          if (viewedTicketIds[id]) {
                            markTicketUnviewed(id);
                          } else {
                            markTicketViewed(id);
                          }
                        }}
                        showAssignee={true}
                        onAssignToMe={
                          !resolveTicketAssigneeId(ticket)
                            ? () => {
                                if (user?.id) {
                                  updateTicketMutation.mutate({
                                    id: ticket.id,
                                    payload: {
                                      assigneeId: user.id,
                                      status:
                                        ticket.status === "OPEN"
                                          ? "IN_PROGRESS"
                                          : ticket.status,
                                    },
                                  });
                                }
                              }
                            : undefined
                        }
                        decryptedAttachments={decryptedAttachments}
                        onInspectImage={setLightboxImage}
                      />
                    ))}
                    {displayedTickets.length > 5 && (
                      <div className="pt-1 flex justify-center">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setAssignmentFilter("UNASSIGNED");
                            setActiveSection("ALL_TICKETS");
                          }}
                          className="text-xs text-spruce-700 dark:text-spruce-300"
                        >
                          Showing top 5 of {displayedTickets.length} priority
                          items · View all in Tickets queue &rarr;
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SECTION 2: UNIFIED TICKETS QUEUE */}
          {activeSection === "ALL_TICKETS" && (
            <div className="space-y-4">
              <AdminTicketFilters
                statusFilter={statusFilter}
                onSelectStatus={setStatusFilter}
                priorityFilter={priorityFilter}
                onSelectPriority={setPriorityFilter}
                departmentFilter={departmentFilter}
                onSelectDepartment={setDepartmentFilter}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                assignmentFilter={assignmentFilter}
                onSelectAssignment={setAssignmentFilter}
                slaFilter={slaFilter}
                onSelectSlaFilter={setSlaFilter}
                totalCount={tickets.length}
                unassignedCount={unassignedTickets.length}
                allAssignedCount={allAssignedTickets.length}
                atRiskCount={atRiskTickets.length}
                assignedScope={assignedScope}
                onSelectAssignedScope={setAssignedScope}
                agents={agents}
                currentUserId={user?.id}
                myAssignedCount={myAssignedTickets.length}
                isAdmin={isAdmin}
              />

              <div className="space-y-3">
                {renderTicketList(
                  assignmentFilter === "MINE"
                    ? "You do not have any tickets assigned to you matching these filters."
                    : "No tickets match the current filter criteria.",
                )}
              </div>
            </div>
          )}

          {/* SECTION 4: CANNED RESPONSES */}
          {activeSection === "CANNED_RESPONSES" && (
            <AdminCannedResponses currentStaffName={user?.fullName} />
          )}

          {/* SECTION 5: TEAM & INVITES */}
          {activeSection === "TEAM_MANAGEMENT" && user?.role === "ADMIN" && (
            <AdminTeamManagement
              agents={agents}
              tickets={tickets}
              subtab={teamManagementSubtab}
              onSelectSubtab={setTeamManagementSubtab}
              invites={invites}
              onCreateInvite={(dto) => createInviteMutation.mutate(dto)}
              isCreatingInvite={createInviteMutation.isPending}
              inviteSuccessMessage={inviteSuccessMessage}
              inviteError={inviteError}
              generatedInviteCode={generatedInviteCode}
              onCopyInviteLink={handleCopyInviteLink}
              copiedLink={copiedLink}
              onRevokeInvite={(id) => revokeInviteMutation.mutate(id)}
              onResendInvite={(id) => resendInviteMutation.mutate(id)}
              isResendingId={resendingInviteId}
              onProvisionUser={(dto) => adminCreateUserMutation.mutate(dto)}
              isProvisioning={adminCreateUserMutation.isPending}
              provisionSuccessMessage={provisionSuccessMessage}
              provisionError={provisionError}
            />
          )}

          {/* SECTION 6: REPORTS & CSAT ANALYTICS STUDIO */}
          {activeSection === "REPORTS" && <AdminReports />}

          {/* SECTION 7: KNOWLEDGE BASE MANAGER */}
          {activeSection === "KNOWLEDGE_BASE" && (
            <AdminKnowledgeBase user={user} />
          )}

          {/* SECTION 8: GLOBAL INCIDENT OUTAGE BANNERS */}
          {activeSection === "INCIDENT_BANNERS" && isAdmin && (
            <AdminIncidentBanners />
          )}

          {/* SECTION 9: SYSTEM & AUDIT LOGS HUB */}
          {activeSection === "AUDIT_LOGS" && user?.role === "ADMIN" && (
            <AdminSystemLogs
              activeTab={systemLogsTab}
              onTabChange={setSystemLogsTab}
            />
          )}

          {/* SECTION 10: SLA POLICIES & CALENDARS */}
          {activeSection === "SLA_POLICIES" && user?.role === "ADMIN" && <AdminSlaPolicies />}

          {/* SECTION 11: OPERATIONAL SYSTEM SETTINGS */}
          {activeSection === "SETTINGS" && user?.role === "ADMIN" && (
            <AdminOperationalSettings />
          )}
        </main>
      </div>

      {/* 4. Slide-over Ticket Detail Drawer for Staff Triage */}
      <TicketDetailDrawer
        ticket={activeDrawerTicket}
        isOpen={Boolean(activeDrawerTicket)}
        onClose={() => {
          setSelectedDrawerTicketId(null);
          highlightTicket("");
          setAutoFocusDrawerReply(false);
        }}
        autoFocusReply={autoFocusDrawerReply}
        onConsumeAutoFocusReply={() => setAutoFocusDrawerReply(false)}
        onPrevTicket={handlePrevDrawerTicket}
        onNextTicket={handleNextDrawerTicket}
        hasPrev={currentDrawerIndex > 0}
        hasNext={
          currentDrawerIndex >= 0 &&
          currentDrawerIndex < displayedTickets.length - 1
        }
        currentIndex={currentDrawerIndex}
        totalTickets={displayedTickets.length}
        currentUserId={user?.id}
        currentUserRole={user?.role === "AGENT" ? "AGENT" : "ADMIN"}
        decryptedAttachments={decryptedAttachments}
        loadingAttachmentKeys={loadingAttachmentKeys}
        hiddenAttachmentKeys={hiddenAttachmentKeys}
        onToggleAttachmentVisibility={toggleAttachmentVisibility}
        onInspectImage={setLightboxImage}
        isHistoryExpanded={Boolean(
          activeDrawerTicket &&
            expandedCommentHistories[activeDrawerTicket.id],
        )}
        onToggleCommentHistory={toggleCommentHistory}
        onQuickUpdateStatus={(status, options) => {
          if (activeDrawerTicket) {
            updateTicketMutation.mutate({
              id: activeDrawerTicket.id,
              payload: {
                status,
                ...(options?.resolutionNote
                  ? { resolutionNote: options.resolutionNote }
                  : {}),
                ...(options?.amendmentNote
                  ? { amendmentNote: options.amendmentNote }
                  : {}),
              },
            });
          }
        }}
        onQuickUpdatePriority={(priority, options) => {
          if (activeDrawerTicket) {
            updateTicketMutation.mutate({
              id: activeDrawerTicket.id,
              payload: {
                priority,
                ...(options?.confirmEscalationOverride
                  ? {
                      confirmEscalationOverride: true,
                      overrideReason: options.overrideReason,
                    }
                  : {}),
              },
            });
          }
        }}
        onQuickAssign={(assigneeId, options) => {
          if (activeDrawerTicket) {
            updateTicketMutation.mutate({
              id: activeDrawerTicket.id,
              payload: {
                assigneeId: assigneeId || null,
                ...(assigneeId && activeDrawerTicket.status === "OPEN"
                  ? { status: "IN_PROGRESS" as const }
                  : {}),
                ...(options?.handoffReason
                  ? { handoffReason: options.handoffReason }
                  : {}),
              },
            });
          }
        }}
        onAssignToMe={() => {
          if (activeDrawerTicket && user?.id) {
            updateTicketMutation.mutate({
              id: activeDrawerTicket.id,
              payload: {
                assigneeId: user.id,
                status:
                  activeDrawerTicket.status === "OPEN"
                    ? "IN_PROGRESS"
                    : activeDrawerTicket.status,
              },
            });
          }
        }}
        onAutoAssign={() => {
          if (activeDrawerTicket) {
            autoAssignMutation.mutate(activeDrawerTicket.id);
          }
        }}
        assigneeOptions={agents}
        onDeleteTicket={(id) => deleteTicketMutation.mutate(id)}
        isDeleting={deleteTicketMutation.isPending}
        onPostStaffNote={async (ticketId, content, isInternal, file) => {
          const encryptedAttachment = file
            ? await compressAndEncryptImageFile(file)
            : undefined;
          await addCommentMutation.mutateAsync({
            ticketId,
            content,
            encryptedAttachment,
            isInternal,
          });
        }}
        isPostingStaffNote={addCommentMutation.isPending}
        onSendFollowUp={async (ticket, prompt, file) => {
          const cleanPrompt = sanitizeText(prompt);
          const followUpNote = cleanPrompt
            ? `[FOLLOW-UP REQUESTED] ${cleanPrompt}`
            : "[FOLLOW-UP REQUESTED] Additional information or screenshot requested by IT Support.";
          const encryptedAttachment = file
            ? await compressAndEncryptImageFile(file)
            : undefined;
          await updateTicketMutation.mutateAsync({
            id: ticket.id,
            payload: {
              status: "NEEDS_INFO",
              amendmentNote: followUpNote,
              actorId: user?.id,
              ...(encryptedAttachment ? { encryptedAttachment } : {}),
            },
          });
        }}
        isSendingFollowUp={updateTicketMutation.isPending}
      />

      {/* Full-Screen Image Lightbox Modal with Zoom & Pan */}
      <TicketLightbox
        image={lightboxImage}
        onClose={() => setLightboxImage(null)}
      />

      {/* 5. Mobile Bottom Navigation Bar */}
      <AdminBottomNav
        user={user}
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        unassignedCount={unassignedTickets.length}
        myAssignedCount={myAssignedTickets.length}
        urgentCount={kpis.urgentHigh}
        onOpenMobileDrawer={() => setIsMobileMenuOpen(true)}
        onRefresh={() => void handleManualSync()}
        onFilterUnassigned={() => {
          setActiveSection("ALL_TICKETS");
          setAssignmentFilter("UNASSIGNED");
        }}
        onFilterMyAssigned={() => {
          setActiveSection("ALL_TICKETS");
          setAssignmentFilter("MINE");
          setAssignedScope("MINE");
        }}
        onFilterUrgent={() => {
          setActiveSection("ALL_TICKETS");
          setPriorityFilter("URGENT");
        }}
        onOpenInviteSubtab={() => {
          setActiveSection("TEAM_MANAGEMENT");
          setTeamManagementSubtab("INVITE");
        }}
      />

      <QuickActionsModal
        isOpen={isQuickActionsOpen}
        onClose={() => setIsQuickActionsOpen(false)}
      />
    </div>
  );
}

export default function AdminDashboardPage() {
  return (
    <Suspense
      fallback={
        <ContextualLoader
          context="admin-auth"
          label="Loading Workspace"
          sublabel="Preparing service desk..."
        />
      }
    >
      <AdminDashboardContent />
    </Suspense>
  );
}
