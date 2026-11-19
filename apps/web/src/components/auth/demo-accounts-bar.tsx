"use client";

import { Loader2, Sparkles, Terminal } from "lucide-react";
import { Button } from "@ui/button";
import {
  DEMO_PERSONAS,
  useSwitchDemoPersona,
} from "@lib/demo-showcase";

export interface DevSeedAccountOption {
  email: string;
  fullName?: string;
  role?: string;
  password?: string;
}

interface DemoAccountsBarProps {
  onSelectAccount?: (email: string, pass: string) => void;
  devAccounts?: ReadonlyArray<DevSeedAccountOption>;
  isDemoMode?: boolean;
  disabled?: boolean;
}

/**
 * 1-Click Passwordless Demo Persona Switcher Bar & Local Dev Account Quick-Fill Bar.
 * Uses POST /auth/demo-login in demo mode, or prefills form inputs when local dev accounts are provided.
 */
export function DemoAccountsBar({
  onSelectAccount,
  devAccounts,
  isDemoMode = false,
  disabled,
}: DemoAccountsBarProps) {
  const hasDevAccounts = Boolean(devAccounts && devAccounts.length > 0);
  if (!isDemoMode && !hasDevAccounts) {
    return null;
  }

  return (
    <DemoAccountsBarContent
      onSelectAccount={onSelectAccount}
      devAccounts={devAccounts}
      disabled={disabled}
    />
  );
}

function DemoAccountsBarContent({
  onSelectAccount,
  devAccounts,
  disabled,
}: DemoAccountsBarProps) {
  const { switchPersona, switchingEmail, isSwitching, isWakingCloud } =
    useSwitchDemoPersona();

  const isQuickFillMode = Boolean(onSelectAccount);

  return (
    <div className="pt-3 border-t border-spruce-200/80 dark:border-spruce-800/80 text-center space-y-2">
      <div className="flex items-center justify-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-spruce-600 dark:text-spruce-400">
        {isQuickFillMode ? (
          <>
            <Terminal className="size-3 text-spruce-500" />
            <span>Local Dev Quick Fill</span>
          </>
        ) : (
          <>
            <Sparkles className="size-3 text-amber-500" />
            <span>1-Click Instant Showcase Sign-In</span>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-1.5">
        {DEMO_PERSONAS.map((persona) => {
          const isThisLoading = !isQuickFillMode && switchingEmail === persona.email;
          const matchedDevAccount = devAccounts?.find(
            (acc) => acc.email.toLowerCase() === persona.email.toLowerCase(),
          );
          return (
            <Button
              key={persona.email}
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled || isSwitching}
              onClick={() => {
                if (onSelectAccount) {
                  onSelectAccount(persona.email, matchedDevAccount?.password ?? "");
                } else {
                  switchPersona(persona.email);
                }
              }}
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
