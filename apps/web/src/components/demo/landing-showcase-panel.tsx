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
      text: "Instant knowledge base suggestions appear while describing an issue",
    },
    {
      icon: MessageSquareHeart,
      text: "Live status tracking, outage alerts & 1-click resolution ratings",
    },
    {
      icon: ShieldCheck,
      text: "Client-side encrypted screenshot attachments before upload",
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
      <div className="space-y-3">
        {isWakingCloud ? (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-amber-800 dark:text-amber-200 bg-amber-100/80 dark:bg-amber-950/60 rounded-full border border-amber-300/70 dark:border-amber-800">
            <Loader2 className="size-3 animate-spin" />
            Waking up demo backend...
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold text-emerald-900 dark:text-emerald-200 bg-emerald-100/90 dark:bg-emerald-950/80 rounded-full border border-emerald-300/80 dark:border-emerald-800">
            <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
            Interactive Demo
          </span>
        )}

        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-spruce-950 dark:text-white leading-tight">
          Experience TicketSupport from every seat
        </h1>
        <p className="text-sm text-spruce-600 dark:text-spruce-300 max-w-lg leading-relaxed">
          Pick any role below to jump straight into a pre-seeded workspace with
          live SLA tracking, queues, and notifications.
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
                <span
                  className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${persona.accentClass}`}
                >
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
                  Launch as {persona.name}
                </p>
                <p className="text-xs text-spruce-600 dark:text-spruce-400 line-clamp-1">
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
          className="inline-flex gap-1 p-0.5 rounded-lg bg-spruce-100/90 dark:bg-spruce-950/90 border border-spruce-200/70 dark:border-spruce-800"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "portal"}
            onClick={() => setActiveTab("portal")}
            className={`inline-flex items-center gap-1.5 py-1 px-2.5 rounded-md text-xs font-semibold transition-all cursor-pointer ${
              activeTab === "portal"
                ? "bg-white dark:bg-spruce-800 text-spruce-950 dark:text-white shadow-xs"
                : "text-spruce-600 dark:text-spruce-400 hover:text-spruce-900 dark:hover:text-spruce-200"
            }`}
          >
            <UserCheck className="size-3.5 text-emerald-600 dark:text-emerald-400" />
            Customer Self-Service
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "operations"}
            onClick={() => setActiveTab("operations")}
            className={`inline-flex items-center gap-1.5 py-1 px-2.5 rounded-md text-xs font-semibold transition-all cursor-pointer ${
              activeTab === "operations"
                ? "bg-white dark:bg-spruce-800 text-spruce-950 dark:text-white shadow-xs"
                : "text-spruce-600 dark:text-spruce-400 hover:text-spruce-900 dark:hover:text-spruce-200"
            }`}
          >
            <Code2 className="size-3.5 text-sky-600 dark:text-sky-400" />
            Service Desk &amp; Operations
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
