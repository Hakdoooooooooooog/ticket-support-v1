"use client";

import { Card, CardHeader, CardTitle, CardDescription } from "@ui/card";
import { ReactNode } from "react";
import { ShieldCheck, Mail, KeyRound } from "lucide-react";

export type AuthMode = "login" | "register" | "verify-email" | "forgot-password";

export interface AuthCardProps {
  mode: AuthMode;
  onModeChange: (mode: AuthMode) => void;
  isStaffInvite?: boolean;
  staffRole?: "ADMIN" | "AGENT";
  children: ReactNode;
}

export function AuthCard({
  mode,
  onModeChange,
  isStaffInvite,
  staffRole,
  children,
}: AuthCardProps) {
  const isAuthTab = mode === "login" || mode === "register";

  return (
    <Card className="shadow-2xl shadow-spruce-950/60 border-spruce-200/90 dark:border-spruce-700/80 dark:border-t-spruce-600/40 dark:bg-spruce-900/95 backdrop-blur-md">
      <CardHeader className="space-y-4 pb-4">
        {/* Tab switcher for login / register */}
        {isAuthTab ? (
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-spruce-100/90 dark:bg-spruce-950/90 border border-spruce-200 dark:border-spruce-800/90 shadow-inner">
            <button
              type="button"
              onClick={() => onModeChange("login")}
              className={`py-2 px-3 text-xs sm:text-sm rounded-lg transition-all duration-150 ${
                mode === "login"
                  ? "bg-white text-spruce-950 shadow-sm border border-spruce-200/60 dark:bg-spruce-800 dark:text-white dark:border dark:border-spruce-600/80 dark:shadow-[0_2px_8px_rgba(0,0,0,0.4)] font-semibold"
                  : "text-spruce-600 hover:text-spruce-950 dark:text-spruce-400 dark:hover:text-spruce-200 font-medium"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => onModeChange("register")}
              className={`py-2 px-3 text-xs sm:text-sm rounded-lg transition-all duration-150 ${
                mode === "register"
                  ? "bg-white text-spruce-950 shadow-sm border border-spruce-200/60 dark:bg-spruce-800 dark:text-white dark:border dark:border-spruce-600/80 dark:shadow-[0_2px_8px_rgba(0,0,0,0.4)] font-semibold"
                  : "text-spruce-600 hover:text-spruce-950 dark:text-spruce-400 dark:hover:text-spruce-200 font-medium"
              }`}
            >
              Create Account
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between pb-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-spruce-100 dark:bg-spruce-950 text-spruce-700 dark:text-spruce-300 border border-spruce-200 dark:border-spruce-800">
              {mode === "verify-email" ? (
                <>
                  <Mail className="h-3.5 w-3.5 text-emerald-500" />
                  <span>Email Verification</span>
                </>
              ) : (
                <>
                  <KeyRound className="h-3.5 w-3.5 text-spruce-500" />
                  <span>Account Recovery</span>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => onModeChange("login")}
              className="text-xs text-spruce-600 dark:text-spruce-400 hover:underline"
            >
              Sign In Instead
            </button>
          </div>
        )}

        <div>
          <CardTitle className="text-xl font-bold tracking-tight text-spruce-950 dark:text-white">
            {mode === "login"
              ? "Welcome back"
              : mode === "register"
                ? "Register an account"
                : mode === "verify-email"
                  ? "Verify your identity"
                  : "Reset your password"}
          </CardTitle>
          <CardDescription className="text-xs sm:text-sm text-spruce-600 dark:text-spruce-300/90 mt-1">
            {mode === "login"
              ? "Enter your email and password to continue."
              : mode === "register"
                ? isStaffInvite
                  ? `Staff Invitation: Registering as ${staffRole === "ADMIN" ? "Administrator" : "Support Engineer"}.`
                  : "Register as a customer to submit and track support tickets."
                : mode === "verify-email"
                  ? "Enter the 6-digit verification code to activate your account."
                  : "Follow the steps to regain access to your account."}
          </CardDescription>
        </div>
      </CardHeader>

      {children}
    </Card>
  );
}
