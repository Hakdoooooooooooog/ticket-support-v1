"use client";

import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { TicketForm } from "@components/forms/ticket-form";
import { TicketList } from "@components/ticket-list";
import { AppHeader } from "@components/navigation/app-header";
import { ContextualLoader } from "@ui/contextual-loader";
import { APP_VERSION } from "@lib/constants";
import { useAuthStore } from "@store/auth.store";
import { useTicketsStore } from "@store/tickets.store";
import { usePortalStore } from "@store/portal.store";
import { useRealtimeEvents } from "@hooks/use-realtime-events";
import { useMounted } from "@hooks/use-mounted";
import { PortalQuickStats } from "@components/portal/portal-quick-stats";
import { PortalKnowledgeBase } from "@components/portal/portal-knowledge-base";
import { GlobalIncidentBanner } from "@components/incident-banner";
import { ConnectivityBar } from "@components/navigation/connectivity-bar";
import { useWorkspaceSync } from "@hooks/use-workspace-sync";
import { QuickReportDrawer } from "@components/tickets/quick-report-drawer";
import { useKeyHoldRateLimit } from "@hooks/use-key-hold-rate-limit";
import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { ArrowRight, BookOpen, Layers, AlertCircle, RefreshCw } from "lucide-react";
import { Button } from "@ui/button";

export default function CustomerPortalPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const isMounted = useMounted();
  const { tickets, clearTickets, highlightTicket } = useTicketsStore();
  const { status: realtimeStatus } = useRealtimeEvents({
    onTicketUpdated: (payload) => {
      if (payload?.reason === "DEMO_RESET" || payload?.reason === "DEMO_SWEEP") {
        clearTickets();
        void queryClient.invalidateQueries();
      }
    },
  });
  const {
    user,
    isSessionVerified,
    isVerifyingSession,
    isSwitchingPersona,
    ensureSessionVerified,
    clearSession,
  } = useAuthStore();
  const { activeTab, setActiveTab } = usePortalStore();

  const {
    syncPhase,
    coreError,
    degradedModules,
    isResyncing,
    resyncWorkspace,
    retryModule,
  } = useWorkspaceSync({
    scope: "portal",
    enabled: isSessionVerified && Boolean(user),
  });

  const [isReportDrawerOpen, setIsReportDrawerOpen] = useState(false);
  const [selectedDrawerTicketId, setSelectedDrawerTicketId] = useState<
    string | null
  >(null);

  // Portal keyboard shortcuts for route /portal
  useKeyHoldRateLimit({
    enabled: true,
    activeRoutes: ['/portal'],
    shortcuts: [
      {
        key: '1',
        repeatable: false,
        handler: () => setActiveTab('tickets'),
      },
      {
        key: '2',
        repeatable: false,
        handler: () => setActiveTab('knowledge-base'),
      },
      {
        key: 'c',
        repeatable: false,
        handler: () => setIsReportDrawerOpen(true),
      },
    ],
  });

  const handleSelectTicket = useCallback(
    (ticketId: string) => {
      setActiveTab("tickets");
      highlightTicket(ticketId);
      setSelectedDrawerTicketId(ticketId);
    },
    [highlightTicket, setActiveTab],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const targetTicketId = params.get("ticketId") || params.get("ticket");
    if (targetTicketId) {
      const timer = setTimeout(() => {
        handleSelectTicket(targetTicketId);
      }, 400);
      return () => clearTimeout(timer);
    }
  }, [handleSelectTicket]);

  useEffect(() => {
    if (useAuthStore.getState().isSigningOut || (isSessionVerified && user)) {
      return;
    }

    ensureSessionVerified().then((verified) => {
      if (!verified) {
        router.replace("/");
      }
    });
  }, [isSessionVerified, user, ensureSessionVerified, router]);

  const handleSignOut = async () => {
    await clearSession();
    clearTickets();
    router.replace("/");
  };

  if (
    !user?.fullName ||
    isVerifyingSession ||
    !isSessionVerified ||
    isSwitchingPersona
  ) {
    return (
      <ContextualLoader
        context={
          user?.role === "ADMIN" || user?.role === "AGENT"
            ? "admin-auth"
            : "portal-auth"
        }
      />
    );
  }

  const activeTicketsCount = tickets.filter(
    (t) => t.status === "OPEN" || t.status === "IN_PROGRESS",
  ).length;

  return (
    <div className="min-h-screen flex flex-col bg-spruce-50 dark:bg-spruce-950 text-spruce-950 dark:text-spruce-50">
      <AppHeader
        user={user}
        realtimeStatus={realtimeStatus}
        onSignOut={handleSignOut}
        onSelectTicket={handleSelectTicket}
        onOpenReportTicket={() => setIsReportDrawerOpen(true)}
        titleBadge="Customer portal"
        showAdminSwitch={user?.role === "ADMIN" || user?.role === "AGENT"}
      />

      <main className="flex-1 py-5 sm:py-8 pb-24 sm:pb-24 px-3 sm:px-6 lg:px-8 overflow-x-hidden">
        <div className="max-w-7xl mx-auto space-y-5 sm:space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
            <div className="space-y-1">
              <h1 className="text-xl sm:text-3xl font-extrabold tracking-tight text-spruce-950 dark:text-white">
                Customer support portal
              </h1>
              <p className="text-xs sm:text-sm text-spruce-600 dark:text-spruce-300">
                Welcome back,{" "}
                <span className="font-semibold" suppressHydrationWarning>
                  {user?.fullName || "Customer"}
                </span>
                . Submit helpdesk requests, track status in real-time, or
                resolve common issues instantly.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setActiveTab(
                    activeTab === "tickets" ? "knowledge-base" : "tickets",
                  )
                }
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold bg-spruce-800 hover:bg-spruce-900 text-white dark:bg-spruce-100 dark:text-spruce-950 dark:hover:bg-white shadow-xs transition-all cursor-pointer"
              >
                {activeTab === "tickets" ? (
                  <>
                    <span>Browse self-service guides</span>
                    <ArrowRight className="size-3.5" />
                  </>
                ) : (
                  <>
                    <span>View my tickets</span>
                    <ArrowRight className="size-3.5" />
                  </>
                )}
              </button>
            </div>
          </div>

          <ConnectivityBar
            degradedModules={degradedModules}
            isResyncing={isResyncing}
            realtimeStatus={realtimeStatus}
            onResync={() => void resyncWorkspace()}
            onRetryModule={(key) => void retryModule(key)}
          />

          {syncPhase === "core-error" && tickets.length === 0 && coreError && (
            <div
              data-testid="portal-critical-error"
              className="rounded-xl border border-rose-300 dark:border-rose-900/60 bg-rose-50/80 dark:bg-rose-950/30 p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3">
                <AlertCircle className="size-5 text-rose-600 dark:text-rose-400 shrink-0" />
                <div>
                  <p className="text-xs sm:text-sm font-bold text-rose-950 dark:text-rose-100">
                    {coreError.userMessage}
                  </p>
                  <p className="text-[11px] font-mono text-rose-700 dark:text-rose-300">
                    {coreError.diagnosticTag}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                disabled={isResyncing}
                onClick={() => void resyncWorkspace()}
                className="gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`size-3.5 ${isResyncing ? "animate-spin" : ""}`} />
                <span>{isResyncing ? "Reloading..." : "Reload Workspace"}</span>
              </Button>
            </div>
          )}

          <GlobalIncidentBanner />
          <PortalQuickStats />

          {/* Module Tab Navigation with Animated Indicator */}
          <div className="border-b border-spruce-200 dark:border-spruce-800">
            <nav
              className="-mb-px flex space-x-4 sm:space-x-8 relative min-w-max"
              aria-label="Portal Navigation Tabs"
            >
              <button
                type="button"
                onClick={() => setActiveTab("tickets")}
                className={`py-3 sm:py-3.5 px-1 relative text-xs sm:text-sm font-semibold transition-all cursor-pointer flex items-center gap-2 ${
                  activeTab === "tickets"
                    ? "text-spruce-950 dark:text-white font-bold"
                    : "text-spruce-600 hover:text-spruce-950 dark:text-spruce-400 dark:hover:text-white"
                }`}
              >
                <span>Tickets & requests</span>
                <kbd className="hidden sm:inline font-mono text-[10px] px-1.5 py-0.2 rounded bg-spruce-100 dark:bg-spruce-800 text-spruce-600 dark:text-spruce-300 border border-spruce-200 dark:border-spruce-700">
                  1
                </kbd>
                {activeTicketsCount > 0 && (
                  <span
                    suppressHydrationWarning
                    className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-spruce-200 text-spruce-900 dark:bg-spruce-800 dark:text-spruce-200"
                  >
                    {activeTicketsCount} active
                  </span>
                )}
                {activeTab === "tickets" && (
                  <motion.div
                    layoutId="portal-tab-indicator"
                    className="absolute bottom-0 left-0 right-0 h-0.5 bg-spruce-800 dark:bg-spruce-300"
                    transition={{ type: "spring", stiffness: 400, damping: 30 }}
                  />
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("knowledge-base")}
                className={`py-3 sm:py-3.5 px-1 relative text-xs sm:text-sm font-semibold transition-all cursor-pointer flex items-center gap-1.5 sm:gap-2 ${
                  activeTab === "knowledge-base"
                    ? "text-spruce-950 dark:text-white font-bold"
                    : "text-spruce-600 hover:text-spruce-950 dark:text-spruce-400 dark:hover:text-white"
                }`}
              >
                <span>Knowledge base</span>
                <span className="hidden xs:inline">&amp; FAQs</span>
                <kbd className="hidden sm:inline font-mono text-[10px] px-1.5 py-0.2 rounded bg-spruce-100 dark:bg-spruce-800 text-spruce-600 dark:text-spruce-300 border border-spruce-200 dark:border-spruce-700">
                  2
                </kbd>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-spruce-100 text-spruce-700 dark:bg-spruce-800 dark:text-spruce-300">
                  10 guides
                </span>
                {activeTab === "knowledge-base" && (
                  <motion.div
                    layoutId="portal-tab-indicator"
                    className="absolute bottom-0 left-0 right-0 h-0.5 bg-spruce-800 dark:bg-spruce-300"
                    transition={{ type: "spring", stiffness: 400, damping: 30 }}
                  />
                )}
              </button>
            </nav>
          </div>

          {activeTab === "tickets" && (
            <div className="space-y-6">
              <div className="bg-white dark:bg-spruce-900/90 border border-spruce-200 dark:border-spruce-800 border-l-4 border-l-spruce-600 dark:border-l-spruce-400 rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
                <div className="space-y-0.5">
                  <p className="text-xs sm:text-sm font-bold text-spruce-950 dark:text-white">
                    Need an immediate resolution without waiting for an
                    engineer?
                  </p>
                  <p className="text-xs text-spruce-600 dark:text-spruce-300">
                    Self-service fixes are available for VPN gateway timeouts,
                    SSO 2FA locks, Outlook sync, and billing receipts.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab("knowledge-base")}
                  className="w-full sm:w-auto text-center shrink-0 text-xs font-semibold px-3 py-1.5 rounded-lg border border-spruce-300 dark:border-spruce-700 bg-spruce-50 hover:bg-spruce-100 dark:bg-spruce-800 dark:hover:bg-spruce-700 text-spruce-900 dark:text-spruce-100 transition-colors cursor-pointer"
                >
                  Explore knowledge base &rarr;
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
                <div className="order-2 lg:order-1 lg:col-span-5">
                  <TicketForm creatorId={user?.id} />
                </div>
                <div className="order-1 lg:order-2 lg:col-span-7">
                  <TicketList
                    selectedTicketId={selectedDrawerTicketId}
                    onSelectDrawerTicket={(t) =>
                      setSelectedDrawerTicketId(t ? t.id : null)
                    }
                  />
                </div>
              </div>
            </div>
          )}

          {activeTab === "knowledge-base" && <PortalKnowledgeBase />}
        </div>
      </main>

      {/* Global Quick Report Drawer */}
      <QuickReportDrawer
        isOpen={isReportDrawerOpen}
        onClose={() => setIsReportDrawerOpen(false)}
        creatorId={user?.id}
      />

      <footer className="border-t border-spruce-200 dark:border-spruce-800 py-6 px-4 sm:px-6 lg:px-8 text-xs text-spruce-600 dark:text-spruce-400">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
          <p>TicketSupport helpdesk platform</p>
          <p className="font-mono text-[11px] text-spruce-500/80 dark:text-spruce-400/70">
            Version {APP_VERSION}
          </p>
        </div>
      </footer>
    </div>
  );
}
