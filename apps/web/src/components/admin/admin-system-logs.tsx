'use client';

import { useState } from 'react';
import {
  ShieldCheck,
  Mail,
  Activity,
  Terminal,
  Clock,
  Server,
  Layers,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Zap,
  RotateCcw,
  Users,
  MailX,
  Loader2,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@ui/card';
import { Badge } from '@ui/badge';
import { Button } from '@ui/button';
import { AdminAuditLogs } from './admin-audit-logs';
import { EmailDeliveryOutbox } from './email-delivery-outbox';
import {
  useSystemTelemetryQuery,
  useSimulateDemoEventMutation,
} from '@lib/email-delivery-api';
import { toast } from '@store/toast.store';
import { extractApiErrorMessage } from '@lib/helpers';

export type SystemLogTab = 'audit' | 'email' | 'system';

export interface AdminSystemLogsProps {
  initialTab?: SystemLogTab;
  activeTab?: SystemLogTab;
  onTabChange?: (tab: SystemLogTab) => void;
}

export function AdminSystemLogs({
  initialTab = 'audit',
  activeTab: controlledTab,
  onTabChange,
}: AdminSystemLogsProps) {
  const [internalTab, setInternalTab] = useState<SystemLogTab>(initialTab);
  const [runningSim, setRunningSim] = useState<string | null>(null);
  const activeTab = controlledTab ?? internalTab;

  const {
    data: telemetry,
    isLoading: isTelemetryLoading,
    isFetching: isTelemetryFetching,
    refetch: refetchTelemetry,
  } = useSystemTelemetryQuery({
    enabled: activeTab === 'system',
    refetchInterval: 10000,
  });
  const simulateMutation = useSimulateDemoEventMutation();

  const handleTabChange = (tab: SystemLogTab) => {
    setInternalTab(tab);
    onTabChange?.(tab);
  };

  const handleTriggerSim = async (
    type:
      | 'URGENT_TICKET'
      | 'SLA_SWEEP'
      | 'AGENT_COLLISION'
      | 'EMAIL_SUPPRESSED'
      | 'RESET_DEMO',
  ) => {
    setRunningSim(type);
    try {
      const res = await simulateMutation.mutateAsync({ type });
      toast.success(res.message);
      await refetchTelemetry();
    } catch (err) {
      toast.error(
        extractApiErrorMessage(err, 'Unable to run simulation event right now.'),
      );
    } finally {
      setRunningSim(null);
    }
  };

  const mailQueue = telemetry?.mailQueue;
  const realtime = telemetry?.realtime;
  const slaWindow = telemetry?.slaWindow;
  const database = telemetry?.database;
  const maxDemoTickets = 40;
  const ticketCount = database?.tickets ?? 0;
  const fifoUsagePct = Math.min(100, Math.round((ticketCount / maxDemoTickets) * 100));

  return (
    <div className="space-y-6">
      {/* Tab Navigation Header */}
      <div className="border-b border-spruce-200 dark:border-spruce-800">
        <nav className="flex space-x-2 sm:space-x-4 overflow-x-auto" aria-label="System Log Categories">
          <button
            type="button"
            onClick={() => handleTabChange('audit')}
            className={`flex items-center gap-2 py-3 px-3.5 text-xs font-semibold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'audit'
                ? 'border-spruce-700 dark:border-spruce-300 text-spruce-950 dark:text-white'
                : 'border-transparent text-spruce-500 hover:text-spruce-800 dark:hover:text-spruce-200'
            }`}
          >
            <ShieldCheck className="size-4 text-spruce-600 dark:text-spruce-300" />
            <span>Audit Trail &amp; Compliance</span>
          </button>

          <button
            type="button"
            onClick={() => handleTabChange('email')}
            className={`flex items-center gap-2 py-3 px-3.5 text-xs font-semibold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'email'
                ? 'border-spruce-700 dark:border-spruce-300 text-spruce-950 dark:text-white'
                : 'border-transparent text-spruce-500 hover:text-spruce-800 dark:hover:text-spruce-200'
            }`}
          >
            <Mail className="size-4 text-spruce-600 dark:text-spruce-300" />
            <span>Email Delivery &amp; Outbox</span>
          </button>

          <button
            type="button"
            onClick={() => handleTabChange('system')}
            className={`flex items-center gap-2 py-3 px-3.5 text-xs font-semibold border-b-2 transition-all cursor-pointer whitespace-nowrap ${
              activeTab === 'system'
                ? 'border-spruce-700 dark:border-spruce-300 text-spruce-950 dark:text-white'
                : 'border-transparent text-spruce-500 hover:text-spruce-800 dark:hover:text-spruce-200'
            }`}
          >
            <Activity className="size-4 text-spruce-600 dark:text-spruce-300" />
            <span>Worker &amp; Event Stream</span>
            <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
              Live
            </span>
          </button>
        </nav>
      </div>

      {/* Tab 1: Security & Compliance Audit Logs */}
      {activeTab === 'audit' && (
        <div className="space-y-4">
          <AdminAuditLogs />
        </div>
      )}

      {/* Tab 2: Outbound Email Delivery & Outbox Logs */}
      {activeTab === 'email' && (
        <div className="space-y-4">
          <EmailDeliveryOutbox isActive={true} />
        </div>
      )}

      {/* Tab 3: Live System Worker, SLA Sweeper & Realtime Telemetry */}
      {activeTab === 'system' && (
        <div className="space-y-6">
          <Card className="border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900 shadow-xs">
            <CardHeader>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <CardTitle className="text-sm font-semibold flex items-center gap-2 text-spruce-900 dark:text-spruce-100">
                    <Terminal className="size-4 text-spruce-600 dark:text-spruce-300" />
                    System Workers &amp; Live Operational Telemetry
                  </CardTitle>
                  <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                    {telemetry?.generatedAt
                      ? `Last refreshed ${new Date(telemetry.generatedAt).toLocaleTimeString()} · Auto-polling every 10s`
                      : 'Polling BullMQ, Socket.IO Gateway, Manila SLA Calendar & PostgreSQL...'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge
                    variant="outline"
                    className={`text-[11px] ${
                      telemetry?.demoModeEnabled
                        ? 'border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300'
                        : ''
                    }`}
                  >
                    {telemetry?.demoModeEnabled ? 'Demo Sandbox Active' : 'Production Mode'}
                  </Badge>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => refetchTelemetry()}
                    disabled={isTelemetryFetching}
                    className="h-8 text-xs gap-1.5"
                  >
                    <RefreshCw
                      className={`size-3.5 ${isTelemetryFetching ? 'animate-spin' : ''}`}
                    />
                    Refresh
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-6">
              {isTelemetryLoading && !telemetry ? (
                <div className="flex items-center justify-center py-10 gap-2 text-xs text-spruce-500">
                  <Loader2 className="size-4 animate-spin" />
                  Loading live runtime telemetry...
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Card 1: BullMQ Background Queue */}
                  <div className="p-4 rounded-xl border border-spruce-200/80 dark:border-spruce-800 bg-spruce-50/60 dark:bg-spruce-950/40 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-spruce-800 dark:text-spruce-200">
                        <Server className="size-4 text-spruce-600 dark:text-spruce-400" />
                        <h3 className="text-xs font-bold">BullMQ Mail Queue</h3>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                          mailQueue?.enabled
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        <CheckCircle2 className="size-3.5" />
                        {mailQueue?.enabled ? `Queue: ${mailQueue.queueName}` : 'Console Fallback'}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-lg bg-white dark:bg-spruce-900 p-2 border border-spruce-200/70 dark:border-spruce-800">
                        <div className="text-sm font-bold text-spruce-950 dark:text-white">
                          {mailQueue?.waiting ?? 0}
                        </div>
                        <div className="text-[10px] text-spruce-500">Waiting</div>
                      </div>
                      <div className="rounded-lg bg-white dark:bg-spruce-900 p-2 border border-spruce-200/70 dark:border-spruce-800">
                        <div className="text-sm font-bold text-spruce-950 dark:text-white">
                          {mailQueue?.active ?? 0}
                        </div>
                        <div className="text-[10px] text-spruce-500">Active</div>
                      </div>
                      <div className="rounded-lg bg-white dark:bg-spruce-900 p-2 border border-spruce-200/70 dark:border-spruce-800">
                        <div className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                          {mailQueue?.completed ?? 0}
                        </div>
                        <div className="text-[10px] text-spruce-500">Completed</div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-spruce-500 dark:text-spruce-400">
                      <span>Delayed / Retrying: {mailQueue?.delayed ?? 0}</span>
                      <span>
                        Failed: {mailQueue?.failed ?? 0} · Suppressed: {database?.suppressedEmails ?? 0}
                      </span>
                    </div>
                  </div>

                  {/* Card 2: Socket.IO WebSocket Gateway */}
                  <div className="p-4 rounded-xl border border-spruce-200/80 dark:border-spruce-800 bg-spruce-50/60 dark:bg-spruce-950/40 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-spruce-800 dark:text-spruce-200">
                        <Layers className="size-4 text-spruce-600 dark:text-spruce-400" />
                        <h3 className="text-xs font-bold">WebSocket Gateway Stream</h3>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                        <CheckCircle2 className="size-3.5" />
                        Socket.IO Connected
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-lg bg-white dark:bg-spruce-900 p-2 border border-spruce-200/70 dark:border-spruce-800">
                        <div className="text-sm font-bold text-spruce-950 dark:text-white">
                          {realtime?.totalSocketConnections ?? 0}
                        </div>
                        <div className="text-[10px] text-spruce-500">Sockets</div>
                      </div>
                      <div className="rounded-lg bg-white dark:bg-spruce-900 p-2 border border-spruce-200/70 dark:border-spruce-800">
                        <div className="text-sm font-bold text-spruce-950 dark:text-white">
                          {realtime?.connectedUsersCount ?? 0}
                        </div>
                        <div className="text-[10px] text-spruce-500">Users Online</div>
                      </div>
                      <div className="rounded-lg bg-white dark:bg-spruce-900 p-2 border border-spruce-200/70 dark:border-spruce-800">
                        <div className="text-sm font-bold text-sky-700 dark:text-sky-400">
                          {realtime?.activeTicketRoomsCount ?? 0}
                        </div>
                        <div className="text-[10px] text-spruce-500">Ticket Rooms</div>
                      </div>
                    </div>
                    <p className="text-[11px] text-spruce-500 dark:text-spruce-400">
                      Tracks staff ticket-room presence to broadcast instant collision warnings before duplicate replies.
                    </p>
                  </div>

                  {/* Card 3: Manila SLA Policy Sweeper */}
                  <div className="p-4 rounded-xl border border-spruce-200/80 dark:border-spruce-800 bg-spruce-50/60 dark:bg-spruce-950/40 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-spruce-800 dark:text-spruce-200">
                        <Clock className="size-4 text-spruce-600 dark:text-spruce-400" />
                        <h3 className="text-xs font-bold">SLA Policy &amp; Working Window</h3>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                          slaWindow?.isOpen
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {slaWindow?.isOpen ? (
                          <CheckCircle2 className="size-3.5" />
                        ) : (
                          <AlertTriangle className="size-3.5" />
                        )}
                        {slaWindow?.isOpen ? 'Active Hours' : 'After Hours (Paused)'}
                      </span>
                    </div>
                    <div className="space-y-1 text-[11px] text-spruce-600 dark:text-spruce-300">
                      <div className="flex justify-between">
                        <span className="text-spruce-500">Calendar / TZ:</span>
                        <span className="font-mono font-medium">
                          {slaWindow?.calendarName ?? 'Standard'} ({slaWindow?.timezone ?? 'Asia/Manila'})
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-spruce-500">Next Shift Start:</span>
                        <span className="font-mono">
                          {slaWindow?.nextWindowStart
                            ? new Date(slaWindow.nextWindowStart).toLocaleString()
                            : 'Currently in business hours'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-spruce-500">Open / Breached Tickets:</span>
                        <span className="font-semibold text-rose-600 dark:text-rose-400">
                          {database?.openTickets ?? 0} open · {database?.breachedTickets ?? 0} breached
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Card 4: Database & FIFO Guardrails */}
                  <div className="p-4 rounded-xl border border-spruce-200/80 dark:border-spruce-800 bg-spruce-50/60 dark:bg-spruce-950/40 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-spruce-800 dark:text-spruce-200">
                        <ShieldCheck className="size-4 text-spruce-600 dark:text-spruce-400" />
                        <h3 className="text-xs font-bold">Sandbox Guardrails &amp; Store</h3>
                      </div>
                      <span className="text-[11px] font-semibold text-spruce-700 dark:text-spruce-300">
                        {ticketCount} / {maxDemoTickets} Tickets
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-spruce-200 dark:bg-spruce-800 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 transition-all"
                        style={{ width: `${fifoUsagePct}%` }}
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center pt-1">
                      <div className="rounded-lg bg-white dark:bg-spruce-900 p-2 border border-spruce-200/70 dark:border-spruce-800">
                        <div className="text-sm font-bold text-spruce-950 dark:text-white">
                          {database?.kbArticles ?? 0}
                        </div>
                        <div className="text-[10px] text-spruce-500">KB Guides</div>
                      </div>
                      <div className="rounded-lg bg-white dark:bg-spruce-900 p-2 border border-spruce-200/70 dark:border-spruce-800">
                        <div className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                          {database?.totalDeflections ?? 0}
                        </div>
                        <div className="text-[10px] text-spruce-500">Deflections</div>
                      </div>
                      <div className="rounded-lg bg-white dark:bg-spruce-900 p-2 border border-spruce-200/70 dark:border-spruce-800">
                        <div className="text-sm font-bold text-spruce-950 dark:text-white">
                          {database?.auditLogs ?? 0}
                        </div>
                        <div className="text-[10px] text-spruce-500">Audit Rows</div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Interactive Event Simulators */}
              {telemetry?.demoModeEnabled !== false && (
                <div className="rounded-xl border border-amber-200/80 dark:border-amber-800/70 bg-amber-50/50 dark:bg-amber-950/20 p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold text-spruce-900 dark:text-white flex items-center gap-1.5">
                        <Zap className="size-3.5 text-amber-500" />
                        Interactive Event Simulator
                      </h3>
                      <p className="text-[11px] text-spruce-600 dark:text-spruce-400">
                        Trigger safe showcase events to inspect WebSocket presence, SLA sweeps, suppressed outbox retries, or restore seeded data.
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={runningSim !== null}
                      onClick={() => handleTriggerSim('RESET_DEMO')}
                      className="h-8 text-xs gap-1.5 border-amber-300 dark:border-amber-700"
                    >
                      {runningSim === 'RESET_DEMO' ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <RotateCcw className="size-3.5" />
                      )}
                      Reset Demo Data
                    </Button>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={runningSim !== null}
                      onClick={() => handleTriggerSim('URGENT_TICKET')}
                      className="h-8 text-xs gap-1.5"
                    >
                      <Zap className="size-3.5 text-rose-500" />
                      Spawn Urgent Ticket
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={runningSim !== null}
                      onClick={() => handleTriggerSim('SLA_SWEEP')}
                      className="h-8 text-xs gap-1.5"
                    >
                      <Clock className="size-3.5 text-amber-500" />
                      Run SLA Sweep
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={runningSim !== null}
                      onClick={() => handleTriggerSim('AGENT_COLLISION')}
                      className="h-8 text-xs gap-1.5"
                    >
                      <Users className="size-3.5 text-sky-500" />
                      Simulate Agent Collision
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={runningSim !== null}
                      onClick={() => handleTriggerSim('EMAIL_SUPPRESSED')}
                      className="h-8 text-xs gap-1.5"
                    >
                      <MailX className="size-3.5 text-purple-500" />
                      Log Safe Email Suppression
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
