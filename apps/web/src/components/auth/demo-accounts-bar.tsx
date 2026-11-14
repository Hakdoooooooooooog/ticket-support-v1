"use client";

import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@ui/button";
import {
  DEMO_PERSONAS,
  isDemoModeUiVisible,
  useSwitchDemoPersona,
} from "@lib/demo-showcase";

interface DemoAccountsBarProps {
  onSelectAccount?: (email: string, pass: string) => void;
  disabled?: boolean;
}

/**
 * 1-Click Passwordless Demo Persona Switcher Bar.
 * Uses POST /auth/demo-login without exposing any credentials in client bundles.
 */
export function DemoAccountsBar({
  disabled,
}: DemoAccountsBarProps) {
  if (!isDemoModeUiVisible()) {
    return null;
  }

  return <DemoAccountsBarContent disabled={disabled} />;
}

function DemoAccountsBarContent({ disabled }: DemoAccountsBarProps) {
  const { switchPersona, switchingEmail, isSwitching, isWakingCloud } =
    useSwitchDemoPersona();

  return (
    <div className="pt-3 border-t border-spruce-200/80 dark:border-spruce-800/80 text-center space-y-2">
      <div className="flex items-center justify-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-spruce-600 dark:text-spruce-400">
        <Sparkles className="size-3 text-amber-500" />
        <span>1-Click Instant Showcase Sign-In</span>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        {DEMO_PERSONAS.map((persona) => {
          const isThisLoading = switchingEmail === persona.email;
          return (
            <Button
              key={persona.email}
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled || isSwitching}
              onClick={() => switchPersona(persona.email)}
              className="text-[11px] h-7 px-2.5 rounded-md bg-spruce-100/70 hover:bg-spruce-200/80 text-spruce-800 dark:bg-spruce-950/60 dark:hover:bg-spruce-800 dark:text-spruce-200 border-spruce-300/70 dark:border-spruce-700/60 gap-1"
            >
              {isThisLoading && <Loader2 className="size-3 animate-spin" />}
              <span>{persona.shortLabel}</span>
            </Button>
          );
        })}
      </div>
      {isWakingCloud && (
        <p className="text-[11px] text-amber-700 dark:text-amber-300 animate-pulse font-medium">
          Waking up Render cloud sandbox (~20–40s on cold start)...
        </p>
      )}
    </div>
  );
}
