"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { ThemeToggle } from "@components/theme-toggle";
import { LandingShowcasePanel } from "@components/demo/landing-showcase-panel";
import { APP_VERSION } from "@constants/env.constants";
import { useSandboxMode } from "@lib/demo-showcase";

export default function DemoShowcasePage() {
  const router = useRouter();
  const { isSandboxEnabled, isLoading } = useSandboxMode();

  useEffect(() => {
    if (!isLoading && !isSandboxEnabled) {
      router.replace("/");
    }
  }, [isLoading, isSandboxEnabled, router]);

  if (!isSandboxEnabled && !isLoading) {
    return null;
  }

  return (
    <main className="min-h-screen flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8 bg-spruce-50 dark:bg-spruce-950 text-spruce-950 dark:text-spruce-50 relative overflow-x-clip">
      <div className="absolute top-4 right-4 z-30">
        <ThemeToggle />
      </div>

      <div className="max-w-4xl w-full mx-auto space-y-6 relative z-10">
        <LandingShowcasePanel />

        <p className="text-center font-mono text-[11px] text-spruce-500/80 dark:text-spruce-400/60">
          TicketSupport · {APP_VERSION}
        </p>
      </div>
    </main>
  );
}
