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
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@ui/card';
import { Badge } from '@ui/badge';
import { AdminAuditLogs } from './admin-audit-logs';
import { EmailDeliveryOutbox } from './email-delivery-outbox';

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
  const activeTab = controlledTab ?? internalTab;

  const handleTabChange = (tab: SystemLogTab) => {
    setInternalTab(tab);
    onTabChange?.(tab);
  };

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
            <span className="text-[9px] font-semibold px-1.5 py-0.2 rounded-full bg-spruce-200 dark:bg-spruce-800 text-spruce-700 dark:text-spruce-300">
              Future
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

      {/* Tab 3: System Worker, SLA Sweeper & Integration Events (Extensible future logs hub) */}
      {activeTab === 'system' && (
        <div className="space-y-6">
          <Card className="border-spruce-200 dark:border-spruce-800 bg-white dark:bg-spruce-900 shadow-xs">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-semibold flex items-center gap-2 text-spruce-900 dark:text-spruce-100">
                  <Terminal className="size-4 text-spruce-600 dark:text-spruce-300" />
                  System Workers &amp; Operational Events Stream
                </CardTitle>
                <Badge variant="outline" className="text-xs">
                  Event Pipeline Architecture
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-6">
              <p className="text-xs text-spruce-600 dark:text-spruce-400 leading-relaxed">
                Centralized stream for platform telemetry, background workers, and SLA sweepers. Designed to aggregate runtime diagnostics alongside security audit events and outbound email delivery outboxes.
              </p>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl border border-spruce-200/80 dark:border-spruce-800 bg-spruce-50/60 dark:bg-spruce-950/40 space-y-2">
                  <div className="flex items-center gap-2 text-spruce-800 dark:text-spruce-200">
                    <Server className="size-4 text-spruce-600 dark:text-spruce-400" />
                    <h3 className="text-xs font-bold">BullMQ Background Queue</h3>
                  </div>
                  <p className="text-[11px] text-spruce-500 dark:text-spruce-400 leading-relaxed">
                    Monitors BullMQ worker concurrency, job delays, exponential backoff retries, and dead-letter queues.
                  </p>
                  <div className="pt-2 flex items-center gap-1.5 text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                    <CheckCircle2 className="size-3.5" />
                    Operational &amp; Active
                  </div>
                </div>

                <div className="p-4 rounded-xl border border-spruce-200/80 dark:border-spruce-800 bg-spruce-50/60 dark:bg-spruce-950/40 space-y-2">
                  <div className="flex items-center gap-2 text-spruce-800 dark:text-spruce-200">
                    <Clock className="size-4 text-spruce-600 dark:text-spruce-400" />
                    <h3 className="text-xs font-bold">SLA Policy Sweeper</h3>
                  </div>
                  <p className="text-[11px] text-spruce-500 dark:text-spruce-400 leading-relaxed">
                    Tracks automated first-response and resolution sweeps, breach warning alerts, and auto-escalations.
                  </p>
                  <div className="pt-2 flex items-center gap-1.5 text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                    <CheckCircle2 className="size-3.5" />
                    Active Schedule (Every 60s)
                  </div>
                </div>

                <div className="p-4 rounded-xl border border-spruce-200/80 dark:border-spruce-800 bg-spruce-50/60 dark:bg-spruce-950/40 space-y-2">
                  <div className="flex items-center gap-2 text-spruce-800 dark:text-spruce-200">
                    <Layers className="size-4 text-spruce-600 dark:text-spruce-400" />
                    <h3 className="text-xs font-bold">WebSocket Gateway Stream</h3>
                  </div>
                  <p className="text-[11px] text-spruce-500 dark:text-spruce-400 leading-relaxed">
                    Maintains real-time staff presence, ticket dispatch notifications, and heartbeat synchronization.
                  </p>
                  <div className="pt-2 flex items-center gap-1.5 text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                    <CheckCircle2 className="size-3.5" />
                    Realtime Gateway Connected
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
