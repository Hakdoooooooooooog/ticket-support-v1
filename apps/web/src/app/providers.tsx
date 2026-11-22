"use client";

import dynamic from "next/dynamic";
import { QueryClientProvider } from "@tanstack/react-query";
import { LazyMotion, domAnimation } from "framer-motion";
import { useEffect, type ReactNode } from "react";
import { getQueryClient } from "@lib/query-client";
import { useConnectivityStore } from "@lib/http-transport";
import { useSandboxMode } from "@lib/demo-showcase";
import { BackToTopCta } from "@/components/ui/back-to-top-cta";
import { Toaster } from "@/components/ui/toaster";

const DemoShowcaseDock = dynamic(
  () =>
    import("@components/demo/demo-showcase-dock").then(
      (mod) => mod.DemoShowcaseDock,
    ),
  { ssr: false },
);

function SandboxDockGate() {
  const { isSandboxEnabled } = useSandboxMode();
  return isSandboxEnabled ? <DemoShowcaseDock /> : null;
}

const ReactQueryDevtools =
  process.env.NODE_ENV === "development"
    ? dynamic(
        () =>
          import("@tanstack/react-query-devtools").then(
            (mod) => mod.ReactQueryDevtools,
          ),
        { ssr: false },
      )
    : () => null;

export function Providers({ children }: { children: ReactNode }) {
  const queryClient = getQueryClient();

  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncOnlineStatus = () => {
      useConnectivityStore.getState().setOnline(navigator.onLine);
    };
    syncOnlineStatus();
    window.addEventListener("online", syncOnlineStatus);
    window.addEventListener("offline", syncOnlineStatus);
    return () => {
      window.removeEventListener("online", syncOnlineStatus);
      window.removeEventListener("offline", syncOnlineStatus);
    };
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <LazyMotion features={domAnimation}>
        {children}
        <BackToTopCta />
        <SandboxDockGate />
        <Toaster />
      </LazyMotion>
      <ReactQueryDevtools initialIsOpen={false} />
    </QueryClientProvider>
  );
}
