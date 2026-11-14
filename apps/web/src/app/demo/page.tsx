"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { ThemeToggle } from "@components/theme-toggle";
import { DemoAccountsBar } from "@components/auth/demo-accounts-bar";
import { LandingShowcasePanel } from "@components/demo/landing-showcase-panel";
import { APP_VERSION } from "@lib/constants";
import { isDemoModeUiVisible } from "@lib/demo-showcase";

export default function DemoShowcasePage() {
  const router = useRouter();
  const showDemoUi = isDemoModeUiVisible();

  useEffect(() => {
    if (!showDemoUi) {
      router.replace("/");
    }
  }, [showDemoUi, router]);

  if (!showDemoUi) {
    return null;
  }

  return (
    <main className="min-h-screen flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8 bg-spruce-50 dark:bg-spruce-950 text-spruce-950 dark:text-spruce-50 relative overflow-x-clip">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 -top-40 -z-10 transform-gpu overflow-hidden blur-3xl sm:-top-80"
      >
        <div
          style={{
            clipPath:
              "polygon(74.1% 44.1%, 100% 61.6%, 97.5% 26.9%, 85.5% 0.1%, 80.7% 2%, 72.5% 32.5%, 60.2% 62.4%, 52.4% 68.1%, 47.5% 58.3%, 45.2% 34.5%, 27.5% 76.7%, 0.1% 64.9%, 17.9% 100%, 27.6% 76.8%, 76.1% 97.7%, 74.1% 44.1%)",
          }}
          className="relative left-[calc(50%-11rem)] aspect-[1155/678] w-[36.125rem] -translate-x-1/2 rotate-[30deg] bg-gradient-to-tr from-spruce-400/20 to-spruce-600/30 opacity-40 sm:left-[calc(50%-30rem)] sm:w-[72.1875rem]"
        />
      </div>

      <div className="absolute top-4 left-4 z-10">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-lg border border-spruce-200 dark:border-spruce-800 bg-white/80 dark:bg-spruce-900/80 px-3 py-1.5 text-xs font-medium text-spruce-700 dark:text-spruce-200 hover:bg-spruce-100 dark:hover:bg-spruce-800 transition-colors"
        >
          <ArrowLeft className="size-3.5" />
          Standard Sign-In
        </Link>
      </div>

      <div className="absolute top-4 right-4 z-10">
        <ThemeToggle />
      </div>

      <div className="max-w-4xl w-full mx-auto space-y-6 relative z-10">
        <LandingShowcasePanel />

        <div className="rounded-xl border border-spruce-200/80 dark:border-spruce-800/80 bg-white/80 dark:bg-spruce-900/60 p-4">
          <DemoAccountsBar />
        </div>

        <p className="text-center font-mono text-[11px] text-spruce-500/80 dark:text-spruce-400/60">
          TicketSupport · {APP_VERSION}
        </p>
      </div>
    </main>
  );
}
