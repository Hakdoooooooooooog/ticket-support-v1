"use client";

import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import {
  ChevronUp,
  ChevronDown,
  RotateCcw,
  AlertTriangle,
  Zap,
  ShieldAlert,
  MailX,
  Loader2,
  CheckCircle2,
  Circle,
} from "lucide-react";
import { Button } from "@ui/button";
import { DOM_EVENTS } from "@constants/network.constants";
import { SANDBOX_CHECKLIST_ITEMS } from "@constants/sandbox.constants";
import {
  DEMO_PERSONAS,
  readCompletedChecklistSteps,
  recordSandboxChecklistStep,
  releaseDemoActionLock,
  tryAcquireDemoActionLock,
  useApiColdStartWarmup,
  useSandboxMode,
  useSwitchDemoPersona,
  type SandboxChecklistItem,
} from "@lib/demo-showcase";
import { useSimulateDemoEventMutation } from "@lib/email-delivery-api";
import { useAuthStore } from "@store/auth.store";
import { toast } from "@store/toast.store";
import { extractApiErrorMessage } from "@lib/helpers";

type DockTab = "roles" | "simulate" | "checklist";

function getPageHints(pathname: string): readonly string[] {
  if (pathname.startsWith("/portal")) {
    return [
      "Click any Sample Scenario chip above the form for instant KB answers.",
      "Check Jane's Needs Info or Resolved tickets for 1-click replies & CSAT.",
    ];
  }
  if (pathname.startsWith("/admin")) {
    return [
      "Compare Elena (Billing & General) vs Sam (Support Queue) or Alex (Operations Admin).",
      "Type '/' in any ticket reply box to insert canned response macros.",
    ];
  }
  return [
    "Demo account email and password edits are locked for public safety.",
    "Switch back to Portal or Admin anytime using Switch Role above.",
  ];
}

export interface DemoShowcaseDockProps {
  variant?: "sidebar" | "header";
  allowInsideOverlay?: boolean;
}

export function DemoShowcaseDock({
  variant = "sidebar",
  allowInsideOverlay = false,
}: DemoShowcaseDockProps) {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const { switchPersona, switchingEmail, isSwitching, isWakingCloud } =
    useSwitchDemoPersona();
  const { isSandboxEnabled } = useSandboxMode();
  const simulateMutation = useSimulateDemoEventMutation();

  const [hasMounted, setHasMounted] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [isOverlayOpen, setIsOverlayOpen] = useState(false);
  const [isCompactViewport, setIsCompactViewport] = useState(false);
  const [activeTab, setActiveTab] = useState<DockTab>("roles");
  const [runningSim, setRunningSim] = useState<string | null>(null);
  const [isSimCoolingDown, setIsSimCoolingDown] = useState(false);
  const [completedSteps, setCompletedSteps] = useState<
    Set<SandboxChecklistItem["id"]>
  >(() => new Set());
  const simCooldownTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setHasMounted(true);
    setCompletedSteps(readCompletedChecklistSteps());
    setIsOverlayOpen(Boolean(document.documentElement.dataset.overlayOpen));

    const compactMql = window.matchMedia("(max-width: 639px)");
    setIsCompactViewport(compactMql.matches);
    const handleViewportChange = (event: MediaQueryListEvent) => {
      setIsCompactViewport(event.matches);
    };
    if (typeof compactMql.addEventListener === "function") {
      compactMql.addEventListener("change", handleViewportChange);
    }

    const syncChecklist = () => {
      setCompletedSteps(readCompletedChecklistSteps());
    };
    const handleOverlayChange = (event: Event) => {
      const custom = event as CustomEvent<{ isOpen?: boolean }>;
      const overlayActive =
        typeof custom.detail?.isOpen === "boolean"
          ? custom.detail.isOpen
          : Boolean(document.documentElement.dataset.overlayOpen);
      setIsOverlayOpen(overlayActive);
      if (overlayActive && !allowInsideOverlay) {
        setIsOpen(false);
      }
    };
    window.addEventListener(DOM_EVENTS.SANDBOX_STEP_COMPLETED, syncChecklist);
    window.addEventListener("ticketsupport:overlay-change", handleOverlayChange);
    return () => {
      if (typeof compactMql.removeEventListener === "function") {
        compactMql.removeEventListener("change", handleViewportChange);
      }
      window.removeEventListener(
        DOM_EVENTS.SANDBOX_STEP_COMPLETED,
        syncChecklist,
      );
      window.removeEventListener(
        "ticketsupport:overlay-change",
        handleOverlayChange,
      );
    };
  }, [allowInsideOverlay]);

  useEffect(() => {
    return () => {
      if (simCooldownTimerRef.current) {
        clearTimeout(simCooldownTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const targetNode = e.target as Node | null;
      if (!targetNode) return;
      if (
        dockRef.current?.contains(targetNode) ||
        panelRef.current?.contains(targetNode)
      ) {
        return;
      }
      setIsOpen(false);
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside, { passive: true });
    window.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [isOpen]);

  useEffect(() => {
    useAuthStore.getState().setSwitchingPersona(false);
  }, [pathname]);

  useApiColdStartWarmup(true);

  const isWorkspaceRoute =
    pathname.startsWith("/portal") ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/settings") ||
    pathname.startsWith("/notifications");

  if (!hasMounted || !isSandboxEnabled || !isWorkspaceRoute) {
    return null;
  }

  const isStaff = user?.role === "ADMIN" || user?.role === "AGENT";
  const agentPersona = DEMO_PERSONAS.find((p) => p.role === "AGENT");
  const adminPersona = DEMO_PERSONAS.find((p) => p.role === "ADMIN");
  const isDemoBusy = isSwitching || Boolean(runningSim) || isSimCoolingDown;
  const displayFirstName =
    user?.fullName?.trim()?.split(" ")[0] ||
    user?.email?.split("@")[0] ||
    null;
  const hints = getPageHints(pathname);

  const handleSimulate = async (
    type:
      | "AGENT_COLLISION"
      | "URGENT_TICKET"
      | "SLA_SWEEP"
      | "EMAIL_SUPPRESSED"
      | "RESET_DEMO",
  ) => {
    if (!tryAcquireDemoActionLock()) {
      return;
    }
    if (simCooldownTimerRef.current) {
      clearTimeout(simCooldownTimerRef.current);
      simCooldownTimerRef.current = null;
    }
    setIsSimCoolingDown(true);
    setRunningSim(type);
    try {
      const res = await simulateMutation.mutateAsync({ type });
      toast.success(res.message);

      if (type === "AGENT_COLLISION") {
        recordSandboxChecklistStep("agent-collision");
      } else if (type === "SLA_SWEEP") {
        recordSandboxChecklistStep("sla-sweep");
      } else if (type === "RESET_DEMO") {
        recordSandboxChecklistStep("reset-demo");
      }

      if (type === "AGENT_COLLISION" && res.ticketId) {
        router.push(`/admin?tab=tickets&ticketId=${res.ticketId}`);
      } else if (type === "URGENT_TICKET" && res.ticketId) {
        router.push(`/admin?tab=tickets&ticketId=${res.ticketId}`);
      } else if (type === "EMAIL_SUPPRESSED") {
        router.push(`/admin?tab=logs&logTab=email`);
      } else if (type === "RESET_DEMO" && typeof window !== "undefined") {
        const url = new URL(window.location.href);
        if (url.searchParams.has("ticketId") || url.searchParams.has("ticket")) {
          url.searchParams.delete("ticketId");
          url.searchParams.delete("ticket");
          router.replace(`${url.pathname}${url.search}`);
        }
      }
    } catch (err) {
      toast.error(
        extractApiErrorMessage(err, "Unable to execute demo simulation right now."),
      );
    } finally {
      const remainingMs = releaseDemoActionLock();
      setRunningSim(null);
      simCooldownTimerRef.current = setTimeout(() => {
        setIsSimCoolingDown(false);
        simCooldownTimerRef.current = null;
      }, remainingMs);
    }
  };

  const shouldUsePortal = isCompactViewport || allowInsideOverlay;
  const panelPositionClass = shouldUsePortal
    ? "fixed inset-x-3 bottom-4 z-[80] max-h-[80dvh] overflow-y-auto sm:max-w-md sm:mx-auto"
    : variant === "sidebar"
      ? "absolute bottom-full left-0 mb-2 w-[300px] max-w-[calc(100vw-2rem)] max-h-[80vh] overflow-y-auto z-50"
      : "absolute right-0 top-full mt-2 w-[300px] max-w-[calc(100vw-2rem)] max-h-[80vh] overflow-y-auto z-50";

  const panelNode = isOpen ? (
    <div
      ref={panelRef}
      data-testid="demo-showcase-panel"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      className={`${panelPositionClass} rounded-2xl border border-spruce-200 dark:border-spruce-700 bg-white/95 dark:bg-spruce-900/95 backdrop-blur-md shadow-2xl p-3.5 space-y-3 text-left`}
    >
          {/* Compact Header */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <span className="text-xs font-bold text-spruce-900 dark:text-white">
                Demo Guide
              </span>
              <p className="text-[11px] text-spruce-500 dark:text-spruce-400 truncate mt-0.5">
                {user
                  ? `${user.fullName || user.email || "Demo User"} (${user.role || "USER"})`
                  : "Signed out"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Collapse demo guide"
              className="p-1 rounded-md text-spruce-500 hover:text-spruce-800 hover:bg-spruce-100 dark:hover:bg-spruce-800 dark:text-spruce-400 cursor-pointer shrink-0"
            >
              <ChevronDown className="size-4" />
            </button>
          </div>

          {isWakingCloud && (
            <div className="px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-200 font-medium">
              Connecting to workspace backend...
            </div>
          )}

          {/* Segmented Tab Bar */}
          <div
            role="tablist"
            aria-label="Demo guide sections"
            className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-spruce-100 dark:bg-spruce-800"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "roles"}
              onClick={() => setActiveTab("roles")}
              className={`py-1 px-1.5 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                activeTab === "roles"
                  ? "bg-white dark:bg-spruce-950 text-spruce-900 dark:text-white shadow-xs"
                  : "text-spruce-600 dark:text-spruce-400 hover:text-spruce-900 dark:hover:text-spruce-200"
              }`}
            >
              Roles
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "simulate"}
              onClick={() => setActiveTab("simulate")}
              className={`py-1 px-1.5 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                activeTab === "simulate"
                  ? "bg-white dark:bg-spruce-950 text-spruce-900 dark:text-white shadow-xs"
                  : "text-spruce-600 dark:text-spruce-400 hover:text-spruce-900 dark:hover:text-spruce-200"
              }`}
            >
              Simulate
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "checklist"}
              onClick={() => setActiveTab("checklist")}
              className={`py-1 px-1.5 rounded-md text-[11px] font-semibold transition-all cursor-pointer ${
                activeTab === "checklist"
                  ? "bg-white dark:bg-spruce-950 text-spruce-900 dark:text-white shadow-xs"
                  : "text-spruce-600 dark:text-spruce-400 hover:text-spruce-900 dark:hover:text-spruce-200"
              }`}
            >
              Tour {completedSteps.size}/{SANDBOX_CHECKLIST_ITEMS.length}
            </button>
          </div>

          {activeTab === "checklist" ? (
            <div className="space-y-2">
              <ul className="space-y-1.5">
                {SANDBOX_CHECKLIST_ITEMS.map((item) => {
                  const done = completedSteps.has(item.id);
                  return (
                    <li
                      key={item.id}
                      className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-[11px] leading-snug ${
                        done
                          ? "border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200"
                          : "border-spruce-200/80 dark:border-spruce-800 bg-spruce-50/60 dark:bg-spruce-950/40 text-spruce-700 dark:text-spruce-300"
                      }`}
                    >
                      {done ? (
                        <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <Circle className="size-3.5 text-spruce-400 shrink-0 mt-0.5" />
                      )}
                      <span className={done ? "line-through opacity-80" : ""}>
                        {item.label}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {isStaff && (
                <div className="text-right">
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      router.push("/admin?tab=settings&settingsTab=integrations");
                    }}
                    className="text-[11px] font-semibold text-spruce-600 dark:text-spruce-300 hover:underline cursor-pointer"
                  >
                    Open Integration Sandbox &rarr;
                  </button>
                </div>
              )}
            </div>
          ) : activeTab === "roles" ? (
            <div className="space-y-3">
              {/* 2x2 Role Picker */}
              <div className="grid grid-cols-2 gap-1.5">
                {DEMO_PERSONAS.map((persona) => {
                  const isCurrent =
                    user?.email?.toLowerCase() === persona.email.toLowerCase();
                  const isLoading = switchingEmail === persona.email;
                  return (
                    <button
                      key={persona.email}
                      type="button"
                      disabled={isDemoBusy || isCurrent}
                      onClick={() => {
                        if (isDemoBusy || isCurrent) return;
                        void switchPersona(persona.email).then((switched) => {
                          if (switched) {
                            setIsOpen(false);
                          }
                        });
                      }}
                      className={`flex flex-col items-start gap-0.5 p-2 rounded-lg border text-left transition-all cursor-pointer disabled:cursor-not-allowed ${
                        isCurrent
                          ? "border-spruce-600 bg-spruce-100/80 dark:border-spruce-400 dark:bg-spruce-800/80 shadow-xs"
                          : "border-spruce-200 dark:border-spruce-800 hover:bg-spruce-50 dark:hover:bg-spruce-800/40 disabled:opacity-60"
                      }`}
                    >
                      <div className="flex items-center justify-between w-full gap-1">
                        <span className="text-[11px] font-bold text-spruce-900 dark:text-white truncate">
                          {persona.name}
                        </span>
                        {isLoading && (
                          <Loader2 className="size-3 animate-spin shrink-0" />
                        )}
                      </div>
                      <span className="text-[10px] text-spruce-500 dark:text-spruce-400 truncate w-full">
                        {persona.roleLabel}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Compact Page Hints */}
              <div className="rounded-xl bg-spruce-50/80 dark:bg-spruce-950/60 border border-spruce-200/70 dark:border-spruce-800 p-2.5 space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-spruce-500 dark:text-spruce-400">
                  Try on this page
                </p>
                <ul className="space-y-1 text-[11px] text-spruce-600 dark:text-spruce-300">
                  {hints.map((hint) => (
                    <li
                      key={hint}
                      className="flex items-start gap-1.5 leading-snug"
                    >
                      <span className="size-1 rounded-full bg-spruce-500 mt-1.5 shrink-0" />
                      <span>{hint}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : isStaff ? (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isDemoBusy}
                  onClick={() => handleSimulate("AGENT_COLLISION")}
                  className="h-auto py-1.5 px-2 text-[11px] justify-start gap-1.5 text-left"
                >
                  {runningSim === "AGENT_COLLISION" ? (
                    <Loader2 className="size-3 animate-spin shrink-0" />
                  ) : (
                    <AlertTriangle className="size-3 text-amber-500 shrink-0" />
                  )}
                  <span className="truncate">Agent Collision</span>
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isDemoBusy}
                  onClick={() => handleSimulate("URGENT_TICKET")}
                  className="h-auto py-1.5 px-2 text-[11px] justify-start gap-1.5 text-left"
                >
                  {runningSim === "URGENT_TICKET" ? (
                    <Loader2 className="size-3 animate-spin shrink-0" />
                  ) : (
                    <Zap className="size-3 text-rose-500 shrink-0" />
                  )}
                  <span className="truncate">Urgent Ticket</span>
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isDemoBusy}
                  onClick={() => handleSimulate("SLA_SWEEP")}
                  className="h-auto py-1.5 px-2 text-[11px] justify-start gap-1.5 text-left"
                >
                  {runningSim === "SLA_SWEEP" ? (
                    <Loader2 className="size-3 animate-spin shrink-0" />
                  ) : (
                    <ShieldAlert className="size-3 text-sky-500 shrink-0" />
                  )}
                  <span className="truncate">SLA Sweep</span>
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isDemoBusy}
                  onClick={() => handleSimulate("EMAIL_SUPPRESSED")}
                  className="h-auto py-1.5 px-2 text-[11px] justify-start gap-1.5 text-left"
                >
                  {runningSim === "EMAIL_SUPPRESSED" ? (
                    <Loader2 className="size-3 animate-spin shrink-0" />
                  ) : (
                    <MailX className="size-3 text-orange-500 shrink-0" />
                  )}
                  <span className="truncate">Bounce Guard</span>
                </Button>
              </div>

              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isDemoBusy || user?.role !== "ADMIN"}
                onClick={() => handleSimulate("RESET_DEMO")}
                className="w-full h-7 text-[11px] justify-center gap-1.5 border-dashed border-spruce-300 dark:border-spruce-700 disabled:opacity-50"
                title={user?.role !== "ADMIN" ? "Admin only" : undefined}
              >
                {runningSim === "RESET_DEMO" ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <RotateCcw className="size-3" />
                )}
                <span>Reset Demo Data</span>
                {user?.role !== "ADMIN" && (
                  <span className="ml-1 text-[9px] font-semibold text-spruce-400 dark:text-spruce-500">
                    (Admin only)
                  </span>
                )}
              </Button>

              {user?.role === "ADMIN" && (
                <div className="text-right pt-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      router.push("/admin?tab=logs&logTab=worker")
                    }
                    className="text-[11px] font-semibold text-spruce-600 dark:text-spruce-300 hover:underline cursor-pointer"
                  >
                    Open Telemetry →
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="p-2.5 rounded-xl bg-spruce-50 dark:bg-spruce-950/60 border border-spruce-200/70 dark:border-spruce-800 space-y-2">
              <p className="text-[11px] text-spruce-600 dark:text-spruce-400 leading-snug">
                Switch to an engineer or admin role to trigger live ops events.
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {agentPersona && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isDemoBusy}
                    onClick={() => {
                      if (isDemoBusy) return;
                      void switchPersona(agentPersona.email);
                    }}
                    className="h-7 text-[11px]"
                  >
                    {agentPersona.name} (Agent)
                  </Button>
                )}
                {adminPersona && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isDemoBusy}
                    onClick={() => {
                      if (isDemoBusy) return;
                      void switchPersona(adminPersona.email);
                    }}
                    className="h-7 text-[11px]"
                  >
                    {adminPersona.name} (Admin)
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
  ) : null;

  return (
    <div
      ref={dockRef}
      className={`relative ${variant === "sidebar" ? "w-full" : "inline-flex items-center"} ${
        isOverlayOpen && !allowInsideOverlay ? "opacity-50 pointer-events-none" : "opacity-100"
      }`}
    >
      {isOpen && (
        shouldUsePortal && typeof document !== "undefined" ? (
          createPortal(
            <>
              <div
                aria-hidden="true"
                onClick={() => setIsOpen(false)}
                className="fixed inset-0 z-[75] bg-spruce-950/35 backdrop-blur-[1px]"
              />
              {panelNode}
            </>,
            document.body,
          )
        ) : (
          panelNode
        )
      )}

      {/* Docked Trigger Button */}
      <button
        ref={triggerRef}
        type="button"
        data-testid="demo-showcase-toggle"
        aria-label="Demo Guide"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((prev) => !prev)}
        className={
          variant === "sidebar"
            ? "w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-semibold border border-amber-300/80 dark:border-amber-700/80 bg-amber-50/90 dark:bg-amber-950/50 text-amber-950 dark:text-amber-100 hover:bg-amber-100/80 dark:hover:bg-amber-900/60 transition-colors cursor-pointer"
            : "h-8 inline-flex items-center gap-1.5 px-2 sm:px-2.5 rounded-lg text-xs font-semibold border border-amber-300/80 dark:border-amber-700/80 bg-amber-50/90 dark:bg-amber-950/50 text-amber-950 dark:text-amber-100 hover:bg-amber-100/80 dark:hover:bg-amber-900/60 transition-colors cursor-pointer shrink-0"
        }
      >
        <span className="inline-flex items-center gap-1.5 sm:gap-2 min-w-0">
          <span className="size-2 rounded-full bg-amber-500 shrink-0" aria-hidden="true" />
          {variant === "sidebar" ? (
            <span className="truncate">
              {displayFirstName ? `Demo Guide · ${displayFirstName}` : "Demo Guide"}
            </span>
          ) : (
            <>
              <span className="sm:hidden">Demo</span>
              <span className="hidden sm:inline">Demo Guide</span>
            </>
          )}
        </span>
        {isOpen ? (
          variant === "sidebar" ? (
            <ChevronDown className="size-3.5 opacity-70 shrink-0" />
          ) : (
            <ChevronUp className="size-3.5 opacity-70 shrink-0" />
          )
        ) : variant === "sidebar" ? (
          <ChevronUp className="size-3.5 opacity-70 shrink-0" />
        ) : (
          <ChevronDown className="size-3.5 opacity-70 shrink-0" />
        )}
      </button>
    </div>
  );
}
