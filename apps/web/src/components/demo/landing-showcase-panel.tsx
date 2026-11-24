"use client";

import { useState } from "react";
import {
  Sparkles,
  Code2,
  UserCheck,
  ShieldCheck,
  Clock,
  MessageSquareHeart,
  Radio,
  MailCheck,
  ArrowRight,
  Loader2,
} from "lucide-react";
import {
  DEMO_PERSONAS,
  useApiColdStartWarmup,
  useSwitchDemoPersona,
} from "@lib/demo-showcase";

type PerspectiveTab = "portal" | "operations";

const PERSPECTIVE_CONTENT: Record<
  PerspectiveTab,
  ReadonlyArray<{
    icon: typeof Sparkles;
    text: string;
  }>
> = {
  portal: [
    {
      icon: Sparkles,
      text: "Instant help guide suggestions appear while describing an issue",
    },
    {
      icon: MessageSquareHeart,
      text: "Live status updates, outage alerts, and 1-click satisfaction ratings",
    },
  ],
  operations: [
    {
      icon: Clock,
      text: "Business-hours SLA tracking with automatic pause on customer follow-up",
    },
    {
      icon: Radio,
      text: "Real-time agent presence & collision alerts on active tickets",
    },
    {
      icon: MailCheck,
      text: "Automated email delivery retries, bounce suppression & audit logs",
    },
  ],
};

export function LandingShowcasePanel() {
  const [activeTab, setActiveTab] = useState<PerspectiveTab>("portal");
  const { switchPersona, switchingEmail, isSwitching, isWakingCloud } =
    useSwitchDemoPersona();
  useApiColdStartWarmup(true);
  const bullets = PERSPECTIVE_CONTENT[activeTab];

  return (
    <section
      aria-label="Interactive TicketSupport Showcase"
      className="space-y-6 text-left"
    >
      {/* Compact Header */}
      <div className="space-y-2.5">
        {isWakingCloud ? (
          <p className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">
            <Loader2 className="size-3 animate-spin" />
            Connecting to demo workspace...
          </p>
        ) : (
          <p className="text-xs font-semibold uppercase tracking-wider text-spruce-600 dark:text-spruce-400">
            Interactive Sandbox
          </p>
        )}

        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-spruce-950 dark:text-white leading-tight">
          TicketSupport Workspace Demo
        </h1>
        <p className="text-sm text-spruce-600 dark:text-spruce-300 max-w-lg leading-relaxed">
          Select a role below to open the pre-seeded workspace and test ticket
          routing, SLA tracking, and integration sandboxes.
        </p>
      </div>

      {/* Primary 2x2 1-Click Role Picker */}
      <div className="grid sm:grid-cols-2 gap-3">
        {DEMO_PERSONAS.map((persona) => {
          const isSwitchingThis = switchingEmail === persona.email;
          return (
            <button
              key={persona.email}
              type="button"
              disabled={isSwitching}
              onClick={() => void switchPersona(persona.email)}
              className="group flex flex-col justify-between gap-2.5 rounded-xl border border-spruce-200 dark:border-spruce-800 bg-white/90 dark:bg-spruce-900/75 p-3.5 text-left transition-all hover:border-spruce-400 dark:hover:border-spruce-600 hover:shadow-sm disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2 w-full">
                <span className="inline-flex items-center rounded border border-spruce-200/90 dark:border-spruce-700 bg-spruce-50 dark:bg-spruce-800/70 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-spruce-700 dark:text-spruce-300">
                  {persona.roleLabel}
                </span>
                {isSwitchingThis ? (
                  <Loader2 className="size-3.5 animate-spin text-spruce-600 dark:text-spruce-300 shrink-0" />
                ) : (
                  <ArrowRight className="size-3.5 text-spruce-400 group-hover:translate-x-0.5 group-hover:text-spruce-800 dark:group-hover:text-spruce-200 transition-transform shrink-0" />
                )}
              </div>
              <div className="space-y-0.5">
                <p className="text-sm font-bold text-spruce-950 dark:text-white">
                  {persona.name}
                </p>
                <p className="text-xs text-spruce-600 dark:text-spruce-400 leading-relaxed">
                  {persona.tagline}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Compact Perspective Strip */}
      <div className="rounded-xl border border-spruce-200/80 dark:border-spruce-800/80 bg-white/70 dark:bg-spruce-900/50 backdrop-blur-sm p-3.5 space-y-3">
        <div
          role="tablist"
          aria-label="Showcase perspective"
          className="grid grid-cols-2 sm:inline-flex w-full sm:w-auto gap-1 p-0.5 rounded-lg bg-spruce-100/90 dark:bg-spruce-950/90 border border-spruce-200/70 dark:border-spruce-800"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "portal"}
            onClick={() => setActiveTab("portal")}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 sm:py-1 px-2 sm:px-2.5 rounded-md text-xs font-semibold text-center leading-tight transition-all cursor-pointer ${
              activeTab === "portal"
                ? "bg-white dark:bg-spruce-800 text-spruce-950 dark:text-white shadow-xs"
                : "text-spruce-600 dark:text-spruce-400 hover:text-spruce-900 dark:hover:text-spruce-200"
            }`}
          >
            <UserCheck className="size-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>Customer Self-Service</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "operations"}
            onClick={() => setActiveTab("operations")}
            className={`inline-flex items-center justify-center gap-1.5 py-1.5 sm:py-1 px-2 sm:px-2.5 rounded-md text-xs font-semibold text-center leading-tight transition-all cursor-pointer ${
              activeTab === "operations"
                ? "bg-white dark:bg-spruce-800 text-spruce-950 dark:text-white shadow-xs"
                : "text-spruce-600 dark:text-spruce-400 hover:text-spruce-900 dark:hover:text-spruce-200"
            }`}
          >
            <Code2 className="size-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
            <span>Service Desk &amp; Operations</span>
          </button>
        </div>

        <ul className="space-y-1.5">
          {bullets.map((item) => {
            const Icon = item.icon;
            return (
              <li
                key={item.text}
                className="flex items-center gap-2 text-xs text-spruce-700 dark:text-spruce-300"
              >
                <Icon className="size-3.5 text-spruce-500 dark:text-spruce-400 shrink-0" />
                <span>{item.text}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
