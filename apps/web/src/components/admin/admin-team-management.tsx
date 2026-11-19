"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Card, CardHeader, CardTitle, CardContent } from "@ui/card";
import { Button } from "@ui/button";
import { Input } from "@ui/input";
import { Badge } from "@ui/badge";
import {
  authControllerGetAgentsPaginated,
  authControllerListInvitesPaginated,
} from "@api/endpoints/authentication/authentication";
import { AuthUser, resolveTicketAssigneeId, formatEnumLabel } from "@lib/helpers";
import type { Ticket } from "@components/ticket-list";
import { Lock, ShieldAlert, UserCheck } from "lucide-react";
import { useSandboxMode, useSwitchDemoPersona } from "@lib/demo-showcase";
import { useAuthStore } from "@store/auth.store";
import {
  COLLECTION_PAGE_SIZE_OPTIONS,
  DEFAULT_COLLECTION_PAGE_SIZE,
  computeClientPaginationSlice,
} from "@hooks/use-client-pagination";
import { usePreferredPageSize } from "@hooks/use-preferred-page-size";
import { PaginationBar } from "@ui/pagination-bar";

export interface StaffInviteRecord {
  id: string;
  code: string;
  email: string;
  role: "AGENT" | "ADMIN";
  expiresAt: string;
  accepted: boolean;
  acceptedAt?: string | null;
  createdAt: string;
}

const inviteFormSchema = z.object({
  email: z.email({ message: "Must be a valid email address" }),
  role: z.enum(["AGENT", "ADMIN"]),
});

type InviteFormValues = z.infer<typeof inviteFormSchema>;

const provisionFormSchema = z.object({
  fullName: z.string().trim().min(2, { message: "Full name must be at least 2 characters" }),
  email: z.email({ message: "Must be a valid email address" }),
  password: z.string().min(6, { message: "Password must be at least 6 characters" }),
  role: z.enum(["AGENT", "ADMIN"]),
});

type ProvisionFormValues = z.infer<typeof provisionFormSchema>;

interface AdminTeamManagementProps {
  agents: AuthUser[];
  tickets: Ticket[];
  subtab: "MEMBERS" | "INVITE" | "PROVISION";
  onSelectSubtab: (subtab: "MEMBERS" | "INVITE" | "PROVISION") => void;
  invites: StaffInviteRecord[];
  onCreateInvite: (data: { email: string; role: "AGENT" | "ADMIN" }) => void;
  isCreatingInvite: boolean;
  inviteSuccessMessage: string | null;
  inviteError: string | null;
  generatedInviteCode: string | null;
  onCopyInviteLink: (code: string) => void;
  copiedLink: boolean;
  onRevokeInvite: (id: string) => void;
  onResendInvite?: (id: string) => void;
  isResendingId?: string | null;
  onProvisionUser: (data: {
    fullName: string;
    email: string;
    password: string;
    role: "AGENT" | "ADMIN";
  }) => void;
  isProvisioning: boolean;
  provisionSuccessMessage: string | null;
  provisionError: string | null;
}

export function AdminTeamManagement({
  agents,
  tickets,
  subtab,
  onSelectSubtab,
  invites,
  onCreateInvite,
  isCreatingInvite,
  inviteSuccessMessage,
  inviteError,
  generatedInviteCode,
  onCopyInviteLink,
  copiedLink,
  onRevokeInvite,
  onResendInvite,
  isResendingId,
  onProvisionUser,
  isProvisioning,
  provisionSuccessMessage,
  provisionError,
}: AdminTeamManagementProps) {
  const { isSandboxEnabled: isDemoMode } = useSandboxMode();
  const currentUser = useAuthStore((s) => s.user);
  const { switchPersona, isSwitching, switchingEmail } = useSwitchDemoPersona();

  const [membersPage, setMembersPage] = useState(1);
  const [membersLimit, setMembersLimit] = usePreferredPageSize(
    "admin:team:members",
    DEFAULT_COLLECTION_PAGE_SIZE,
    COLLECTION_PAGE_SIZE_OPTIONS,
  );
  const [invitesPage, setInvitesPage] = useState(1);
  const [invitesLimit, setInvitesLimit] = usePreferredPageSize(
    "admin:team:invites",
    DEFAULT_COLLECTION_PAGE_SIZE,
    COLLECTION_PAGE_SIZE_OPTIONS,
  );

  const fallbackMembers = computeClientPaginationSlice(
    agents,
    membersPage,
    membersLimit,
  );
  const { data: paginatedAgentsRes, isFetching: isFetchingMembers } = useQuery<{
    items: AuthUser[];
    total: number;
    totalPages: number;
  }>({
    queryKey: ["admin-agents-paginated", membersPage, membersLimit],
    enabled: subtab === "MEMBERS",
    queryFn: async ({ signal }) =>
      (await authControllerGetAgentsPaginated(
        { page: membersPage, limit: membersLimit },
        { signal },
        signal,
      )) as any,
    placeholderData: (prev) => prev,
  });

  const paginatedAgents =
    paginatedAgentsRes?.items ?? fallbackMembers.paginatedItems;
  const membersTotal = paginatedAgentsRes?.total ?? fallbackMembers.total;
  const membersTotalPages =
    paginatedAgentsRes?.totalPages ?? fallbackMembers.totalPages;
  const setMembersLimitAndReset = (nextLimit: number) => {
    setMembersLimit(nextLimit);
    setMembersPage(1);
  };

  const fallbackInvites = computeClientPaginationSlice(
    invites,
    invitesPage,
    invitesLimit,
  );
  const { data: paginatedInvitesRes, isFetching: isFetchingInvites } =
    useQuery<{
      items: StaffInviteRecord[];
      total: number;
      totalPages: number;
    }>({
      queryKey: [
        "admin-invites-paginated",
        invitesPage,
        invitesLimit,
        invites.length,
      ],
      enabled: subtab === "INVITE",
      queryFn: async ({ signal }) =>
        (await authControllerListInvitesPaginated(
          { page: invitesPage, limit: invitesLimit },
          { signal },
          signal,
        )) as any,
      placeholderData: (prev) => prev,
    });

  const paginatedInvites =
    paginatedInvitesRes?.items ?? fallbackInvites.paginatedItems;
  const invitesTotal = paginatedInvitesRes?.total ?? fallbackInvites.total;
  const invitesTotalPages =
    paginatedInvitesRes?.totalPages ?? fallbackInvites.totalPages;
  const setInvitesLimitAndReset = (nextLimit: number) => {
    setInvitesLimit(nextLimit);
    setInvitesPage(1);
  };

  const inviteForm = useForm<InviteFormValues>({
    resolver: zodResolver(inviteFormSchema),
    defaultValues: {
      email: "",
      role: "AGENT",
    },
  });

  const provisionForm = useForm<ProvisionFormValues>({
    resolver: zodResolver(provisionFormSchema),
    defaultValues: {
      fullName: "",
      email: "",
      password: "",
      role: "AGENT",
    },
  });

  const handleInviteSubmit = (values: InviteFormValues) => {
    onCreateInvite(values);
  };

  const handleProvisionSubmit = (values: ProvisionFormValues) => {
    onProvisionUser(values);
  };

  return (
    <div className="space-y-6">
      {isDemoMode && (
        <div
          role="status"
          className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/40 p-3.5 flex items-start gap-3 text-amber-950 dark:text-amber-200"
        >
          <ShieldAlert className="size-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
          <div className="space-y-0.5 text-xs">
            <strong className="font-semibold text-amber-950 dark:text-amber-100">
              Demo Showcase Sandbox Active
            </strong>
            <p className="text-[11px] text-amber-800 dark:text-amber-300/90 leading-relaxed">
              Staff account provisioning and outbound email invitations are read-only to preserve preset showcase personas and baseline test queues. You can switch between active staff personas directly on this page.
            </p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 border-b border-spruce-200 dark:border-spruce-800 pb-3">
        <Button
          type="button"
          size="sm"
          variant={subtab === "MEMBERS" ? "default" : "outline"}
          onClick={() => onSelectSubtab("MEMBERS")}
          className="text-xs h-8"
        >
          Active team members ({membersTotal || agents.length})
        </Button>
        <Button
          type="button"
          size="sm"
          variant={subtab === "INVITE" ? "default" : "outline"}
          onClick={() => onSelectSubtab("INVITE")}
          className="text-xs h-8"
        >
          Staff invitations ({invitesTotal || invites.length})
        </Button>
        <Button
          type="button"
          size="sm"
          variant={subtab === "PROVISION" ? "default" : "outline"}
          onClick={() => onSelectSubtab("PROVISION")}
          className="text-xs h-8"
        >
          Direct account provisioning
        </Button>
      </div>

      {subtab === "MEMBERS" && (
        <Card className="border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900/60 shadow-sm">
          <CardHeader>
            <CardTitle className="text-base font-bold text-spruce-950 dark:text-white">
              IT Support &amp; Administration Team
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <PaginationBar
              page={membersPage}
              limit={membersLimit}
              total={membersTotal}
              totalPages={membersTotalPages}
              itemLabel="members"
              isFetching={isFetchingMembers}
              onPageChange={setMembersPage}
              onLimitChange={setMembersLimitAndReset}
              testId="team-members-pagination-bar"
              className="rounded-none border-x-0 border-t-0 border-b"
            />
            <div className="divide-y divide-spruce-100 dark:divide-spruce-800/80 overflow-x-auto">
              {paginatedAgents.map((agent) => {
                const activeCount = tickets.filter(
                  (t) =>
                    resolveTicketAssigneeId(t.assignee) === agent.id &&
                    t.status !== "RESOLVED",
                ).length;
                const isCurrent = currentUser?.email === agent.email;

                return (
                  <div
                    key={agent.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <strong className="text-sm font-bold text-spruce-950 dark:text-white">
                          {agent.fullName}
                        </strong>
                        <Badge
                          variant={
                            agent.role === "ADMIN" ? "default" : "secondary"
                          }
                        >
                          {formatEnumLabel(agent.role)}
                        </Badge>
                      </div>
                      <p className="text-spruce-600 dark:text-spruce-300">
                        {agent.email}
                      </p>
                    </div>

                    <div className="flex items-center gap-3">
                      {isDemoMode && (
                        <div>
                          {isCurrent ? (
                            <Badge
                              variant="outline"
                              className="text-[11px] bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 flex items-center gap-1 font-semibold"
                            >
                              <UserCheck className="size-3" />
                              Current Persona
                            </Badge>
                          ) : (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={isSwitching}
                              onClick={() => switchPersona(agent.email)}
                              className="text-xs h-7 border-spruce-300 dark:border-spruce-700 bg-white dark:bg-spruce-800 hover:bg-spruce-100 dark:hover:bg-spruce-700 text-spruce-800 dark:text-spruce-200"
                            >
                              {switchingEmail === agent.email ? "Switching..." : "Switch to Persona"}
                            </Button>
                          )}
                        </div>
                      )}
                      <div className="text-right">
                        <span className="text-[11px] text-spruce-500 dark:text-spruce-400 block">
                          Active Assigned
                        </span>
                        <strong
                          className={`text-sm ${
                            activeCount >= 5
                              ? "text-amber-600 dark:text-amber-400 font-bold"
                              : "text-spruce-900 dark:text-spruce-100"
                          }`}
                        >
                          {activeCount} tickets
                        </strong>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {subtab === "INVITE" && (
        <div className="space-y-6">
          <Card className="border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900/60 shadow-sm">
            <CardHeader>
              <CardTitle className="text-base font-bold text-spruce-950 dark:text-white">
                Generate staff invitation link &amp; email
              </CardTitle>
              <p className="text-xs text-spruce-600 dark:text-spruce-300 leading-relaxed mt-1">
                Generate a secure invitation code and automatically dispatch an invitation email.
              </p>
            </CardHeader>
            <CardContent className="space-y-4">
              {isDemoMode && (
                <div
                  role="status"
                  className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/40 p-3.5 flex items-start gap-3 text-amber-950 dark:text-amber-200"
                >
                  <ShieldAlert className="size-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold text-xs text-amber-950 dark:text-amber-100">
                      Staff invitations are locked in Demo Mode
                    </p>
                    <p className="text-[11px] text-amber-800 dark:text-amber-300/90 leading-relaxed">
                      To preserve consistent tech showcase personas, new email invitations cannot be generated in this showcase sandbox. Switch between preset staff personas using the demo dock or the Active Team Members tab.
                    </p>
                  </div>
                </div>
              )}
              {inviteSuccessMessage && (
                <div className="p-3 text-xs rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300">
                  {inviteSuccessMessage}
                </div>
              )}
              {inviteError && (
                <div className="p-3 text-xs rounded-md bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300">
                  {inviteError}
                </div>
              )}

              <form
                onSubmit={inviteForm.handleSubmit(handleInviteSubmit)}
                className="space-y-4 max-w-xl"
              >
                <fieldset
                  disabled={isDemoMode}
                  className={`space-y-4 ${
                    isDemoMode
                      ? "opacity-75 [&_input]:cursor-not-allowed [&_button]:cursor-not-allowed [&_select]:cursor-not-allowed [&_label]:cursor-not-allowed"
                      : ""
                  }`}
                >
                  <div className="space-y-1.5">
                    <label
                      htmlFor="invite-email"
                      className="text-xs font-bold text-spruce-800 dark:text-spruce-200"
                    >
                      Staff email address
                    </label>
                    <Input
                      id="invite-email"
                      type="email"
                      placeholder="engineer@company.com"
                      {...inviteForm.register("email")}
                      className="text-xs h-9 bg-white dark:bg-spruce-950 text-spruce-950 dark:text-spruce-100 border-spruce-300 dark:border-spruce-700"
                    />
                    {inviteForm.formState.errors.email?.message && (
                      <p className="text-[11px] text-rose-600">
                        {inviteForm.formState.errors.email.message}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="invite-role"
                      className="text-xs font-bold text-spruce-800 dark:text-spruce-200"
                    >
                      Staff role
                    </label>
                    <select
                      id="invite-role"
                      {...inviteForm.register("role")}
                      className="flex h-9 w-full rounded-md border border-spruce-300 bg-white px-3 py-1 text-xs shadow-sm text-spruce-900 focus:outline-none focus:ring-1 focus:ring-spruce-500 dark:border-spruce-700/80 dark:bg-spruce-950 dark:text-spruce-100 dark:focus:ring-spruce-300"
                    >
                      <option value="AGENT">Support engineer (Agent)</option>
                      <option value="ADMIN">Administrator (Admin)</option>
                    </select>
                  </div>

                  <Button
                    type="submit"
                    size="sm"
                    disabled={isCreatingInvite || isDemoMode}
                    className="text-xs"
                  >
                    {isDemoMode
                      ? "Invitations Locked (Demo Mode)"
                      : isCreatingInvite
                      ? "Generating..."
                      : "Generate invitation link"}
                  </Button>
                </fieldset>
              </form>

              {generatedInviteCode && (
                <div className="p-4 rounded-lg bg-spruce-50 dark:bg-spruce-950/80 border border-spruce-300 dark:border-spruce-700 space-y-2">
                  <span className="text-xs font-semibold text-spruce-900 dark:text-spruce-200">
                    Active invitation link generated
                  </span>
                  <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                    <Input
                      readOnly
                      value={
                        typeof window !== "undefined"
                          ? `${window.location.origin}?invite=${generatedInviteCode}`
                          : generatedInviteCode
                      }
                      className="text-xs font-mono h-9 bg-white dark:bg-spruce-900 text-spruce-950 dark:text-white border-spruce-300 dark:border-spruce-700 flex-1"
                    />
                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      onClick={() => onCopyInviteLink(generatedInviteCode)}
                      className="text-xs shrink-0 bg-spruce-800 hover:bg-spruce-900 text-white dark:bg-spruce-300 dark:hover:bg-spruce-200 dark:text-spruce-950 font-semibold"
                    >
                      {copiedLink ? "Copied to clipboard!" : "Copy invite link"}
                    </Button>
                  </div>
                  <p className="text-[11px] text-spruce-600 dark:text-spruce-300">
                    The recipient can open this link to register their staff
                    account directly. An invitation email was also sent automatically.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900/60 shadow-sm">
            <CardHeader>
              <CardTitle className="text-base font-bold text-spruce-950 dark:text-white">
                Staff invitations ({invites.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {invitesTotal > 0 && (
                <PaginationBar
                  page={invitesPage}
                  limit={invitesLimit}
                  total={invitesTotal}
                  totalPages={invitesTotalPages}
                  itemLabel="invitations"
                  isFetching={isFetchingInvites}
                  onPageChange={setInvitesPage}
                  onLimitChange={setInvitesLimitAndReset}
                  testId="team-invites-pagination-bar"
                  className="rounded-none border-x-0 border-t-0 border-b"
                />
              )}
              {invites.length === 0 ? (
                <p className="p-6 text-center text-xs text-spruce-600 dark:text-spruce-400">
                  No staff invitations issued yet.
                </p>
              ) : (
                <div className="divide-y divide-spruce-100 dark:divide-spruce-800/80 overflow-x-auto">
                  {paginatedInvites.map((invite) => {
                    const isExpired = new Date() > new Date(invite.expiresAt);
                    return (
                      <div
                        key={invite.id}
                        className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <strong className="text-sm font-bold text-spruce-950 dark:text-white">
                              {invite.email}
                            </strong>
                            <Badge
                              variant={
                                invite.role === "ADMIN"
                                  ? "default"
                                  : "secondary"
                              }
                            >
                              {formatEnumLabel(invite.role)}
                            </Badge>
                            {invite.accepted ? (
                              <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 font-semibold">
                                Redeemed
                              </span>
                            ) : isExpired ? (
                              <span className="px-1.5 py-0.5 rounded text-[10px] bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/20 font-semibold">
                                Expired
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.5 rounded text-[10px] bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20 font-semibold">
                                Pending
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-spruce-600 dark:text-spruce-300 font-mono">
                            Code:{" "}
                            <span className="font-semibold text-spruce-900 dark:text-spruce-100">
                              {invite.code}
                            </span>{" "}
                            • Expires{" "}
                            {new Date(invite.expiresAt).toLocaleDateString()}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          {!invite.accepted && !isExpired && (
                            <>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => onCopyInviteLink(invite.code)}
                                className="h-7 text-[11px] border-spruce-300 dark:border-spruce-700 bg-white dark:bg-spruce-800 hover:bg-spruce-100 dark:hover:bg-spruce-700 text-spruce-800 dark:text-spruce-200 shadow-xs"
                              >
                                Copy link
                              </Button>
                              {onResendInvite && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={isResendingId === invite.id || isDemoMode}
                                  onClick={() => onResendInvite(invite.id)}
                                  className="h-7 text-[11px] border-spruce-300 dark:border-spruce-700 bg-white dark:bg-spruce-800 hover:bg-spruce-100 dark:hover:bg-spruce-700 text-spruce-800 dark:text-spruce-200 shadow-xs"
                                >
                                  {isResendingId === invite.id ? (
                                    <span className="flex items-center gap-1.5">
                                      <span className="h-3 w-3 rounded-full border-2 border-spruce-400 border-t-transparent animate-orbit" />
                                      <span>Sending...</span>
                                    </span>
                                  ) : (
                                    "Resend email"
                                  )}
                                </Button>
                              )}
                            </>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={isDemoMode}
                            onClick={() => onRevokeInvite(invite.id)}
                            className="h-7 text-[11px] text-rose-600 hover:text-rose-700 dark:text-rose-400 dark:hover:text-rose-300"
                          >
                            Revoke
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {subtab === "PROVISION" && (
        <Card className="border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900/60 shadow-sm max-w-xl">
          <CardHeader>
            <CardTitle className="text-base font-bold text-spruce-950 dark:text-white">
              Directly provision staff account
            </CardTitle>
            <p className="text-xs text-spruce-600 dark:text-spruce-300 leading-relaxed mt-1">
              Create an IT Support Engineer or Administrator account immediately
              with an initial password.
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            {isDemoMode && (
              <div
                role="status"
                className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/40 p-3.5 flex items-start gap-3 text-amber-950 dark:text-amber-200"
              >
                <ShieldAlert className="size-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold text-xs text-amber-950 dark:text-amber-100">
                    Direct account provisioning is locked in Demo Mode
                  </p>
                  <p className="text-[11px] text-amber-800 dark:text-amber-300/90 leading-relaxed">
                    Account provisioning is disabled in this showcase sandbox to maintain pre-seeded ticket workloads and predictable test personas. Switch between pre-configured admin and agent accounts using the demo dock or Active team members tab.
                  </p>
                </div>
              </div>
            )}
            {provisionSuccessMessage && (
              <div className="p-3 text-xs rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300">
                {provisionSuccessMessage}
              </div>
            )}
            {provisionError && (
              <div className="p-3 text-xs rounded-md bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-300">
                {provisionError}
              </div>
            )}

            <form
              onSubmit={provisionForm.handleSubmit(handleProvisionSubmit)}
              className="space-y-4"
            >
              <fieldset
                disabled={isDemoMode}
                className={`space-y-4 ${
                  isDemoMode
                    ? "opacity-75 [&_input]:cursor-not-allowed [&_button]:cursor-not-allowed [&_select]:cursor-not-allowed [&_label]:cursor-not-allowed"
                    : ""
                }`}
              >
                <div className="space-y-1.5">
                  <label
                    htmlFor="provision-name"
                    className="text-xs font-bold text-spruce-800 dark:text-spruce-200"
                  >
                    Full name
                  </label>
                  <Input
                    id="provision-name"
                    placeholder="e.g. Alex Rivera"
                    {...provisionForm.register("fullName")}
                    className="text-xs h-9 bg-white dark:bg-spruce-950 text-spruce-950 dark:text-spruce-100 border-spruce-300 dark:border-spruce-700"
                  />
                  {provisionForm.formState.errors.fullName?.message && (
                    <p className="text-[11px] text-rose-600">
                      {provisionForm.formState.errors.fullName.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="provision-email"
                    className="text-xs font-bold text-spruce-800 dark:text-spruce-200"
                  >
                    Email address
                  </label>
                  <Input
                    id="provision-email"
                    type="email"
                    placeholder="alex.rivera@company.com"
                    {...provisionForm.register("email")}
                    className="text-xs h-9 bg-white dark:bg-spruce-950 text-spruce-950 dark:text-spruce-100 border-spruce-300 dark:border-spruce-700"
                  />
                  {provisionForm.formState.errors.email?.message && (
                    <p className="text-[11px] text-rose-600">
                      {provisionForm.formState.errors.email.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="provision-password"
                    className="text-xs font-bold text-spruce-800 dark:text-spruce-200"
                  >
                    Initial password
                  </label>
                  <Input
                    id="provision-password"
                    type="password"
                    placeholder="Minimum 6 characters"
                    {...provisionForm.register("password")}
                    className="text-xs h-9 bg-white dark:bg-spruce-950 text-spruce-950 dark:text-spruce-100 border-spruce-300 dark:border-spruce-700"
                  />
                  {provisionForm.formState.errors.password?.message && (
                    <p className="text-[11px] text-rose-600">
                      {provisionForm.formState.errors.password.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="provision-role"
                    className="text-xs font-bold text-spruce-800 dark:text-spruce-200"
                  >
                    Account role
                  </label>
                  <select
                    id="provision-role"
                    {...provisionForm.register("role")}
                    className="flex h-9 w-full rounded-md border border-spruce-300 bg-white px-3 py-1 text-xs shadow-sm text-spruce-900 focus:outline-none focus:ring-1 focus:ring-spruce-500 dark:border-spruce-700/80 dark:bg-spruce-950 dark:text-spruce-100 dark:focus:ring-spruce-300"
                  >
                    <option value="AGENT">Support engineer (Agent)</option>
                    <option value="ADMIN">Administrator (Admin)</option>
                  </select>
                </div>

                <Button
                  type="submit"
                  size="sm"
                  disabled={isProvisioning || isDemoMode}
                  className="text-xs"
                >
                  {isDemoMode
                    ? "Provisioning Locked (Demo Mode)"
                    : isProvisioning
                    ? "Provisioning..."
                    : "Provision staff account"}
                </Button>
              </fieldset>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
