'use client';

import { useState, useEffect, useRef, type ChangeEvent, type SubmitEvent } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useQueryClient } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle } from '@ui/card';
import { Button } from '@ui/button';
import { Badge, PriorityTag } from '@ui/badge';
import { Input } from '@ui/input';
import { TimezoneBadge } from '@ui/timezone-badge';
import {
  ShieldAlert,
  Upload,
  Download,
  CalendarDays,
  Sparkles,
  Check,
  Globe,
} from 'lucide-react';
import {
  formatEnumLabel,
  extractApiErrorMessage,
  detectUserTimezone,
} from '@lib/helpers';
import {
  SLA_WORKFLOW_PRESETS,
  COMMON_IANA_TIMEZONES,
  exportWorkflowToJson,
  exportHolidaysToIcs,
  parseImportedWorkflowFile,
  type SlaWorkflowBundle,
  type WorkflowPreset,
} from '@lib/sla-workflow';
import { useSandboxMode } from '@lib/demo-showcase';
import { toast } from '@store/toast.store';
import {
  useSlaControllerGetAllPolicies,
  useSlaControllerGetAllCalendars,
  useSlaControllerUpdatePolicy,
  useSlaControllerUpdateCalendar,
  useSlaControllerAddHoliday,
  useSlaControllerRemoveHoliday,
  useSlaControllerImportWorkflow,
  getSlaControllerGetAllPoliciesQueryKey,
  getSlaControllerGetAllCalendarsQueryKey,
} from '@api/endpoints/sla/sla';

interface SlaPolicyItem {
  id: string;
  name: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  department?: 'TECHNICAL_SUPPORT' | 'GENERAL' | null;
  firstResponseMinutes: number;
  resolutionMinutes: number;
  warnAtPercent: number;
  is24x7: boolean;
  enabled: boolean;
  calendar?: {
    id: string;
    name: string;
    timezone: string;
  } | null;
}

interface HolidayItem {
  id: string;
  date: string;
  name: string;
  isMovable: boolean;
}

interface CalendarItem {
  id: string;
  name: string;
  timezone: string;
  isDefault: boolean;
  workingWindows?: Array<{
    id: string;
    weekday: number;
    startMinute: number;
    endMinute: number;
  }>;
  holidays?: HolidayItem[];
}

const WEEKDAYS = [
  { value: 0, short: 'Sun', full: 'Sunday' },
  { value: 1, short: 'Mon', full: 'Monday' },
  { value: 2, short: 'Tue', full: 'Tuesday' },
  { value: 3, short: 'Wed', full: 'Wednesday' },
  { value: 4, short: 'Thu', full: 'Thursday' },
  { value: 5, short: 'Fri', full: 'Friday' },
  { value: 6, short: 'Sat', full: 'Saturday' },
] as const;

function formatMinutesDuration(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const hours = minutes / 60;
  if (hours < 24) {
    return Number.isInteger(hours) ? `${hours}h` : `${Math.floor(hours)}h ${minutes % 60}m`;
  }
  const days = hours / 24;
  return Number.isInteger(days) ? `${days}d (${hours}h)` : `${hours}h`;
}

function formatWeekday(weekday: number): string {
  return WEEKDAYS.find((d) => d.value === weekday)?.full || `Day ${weekday}`;
}

function formatMinuteTime(minute: number): string {
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${pad(h)}:${pad(m)}`;
}

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function AdminSlaPolicies() {
  const { isSandboxEnabled: isDemoMode } = useSandboxMode();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'POLICIES' | 'CALENDAR'>('POLICIES');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Queries
  const { data: policiesData, isLoading: isLoadingPolicies } = useSlaControllerGetAllPolicies();
  const { data: calendarsData, isLoading: isLoadingCalendars } = useSlaControllerGetAllCalendars();

  const policies = (policiesData as unknown as SlaPolicyItem[]) || [];
  const calendars = (calendarsData as unknown as CalendarItem[]) || [];
  const defaultCalendar = calendars.find((c) => c.isDefault) || calendars[0];

  // Edit Policy State
  const [editingPolicy, setEditingPolicy] = useState<SlaPolicyItem | null>(null);
  const [cachedPolicy, setCachedPolicy] = useState<SlaPolicyItem | null>(null);

  useEffect(() => {
    if (editingPolicy) setCachedPolicy(editingPolicy);
  }, [editingPolicy]);

  const activePolicy = editingPolicy || cachedPolicy;
  const [firstResponseMins, setFirstResponseMins] = useState(60);
  const [resolutionMins, setResolutionMins] = useState(480);
  const [warnPercent, setWarnPercent] = useState(75);
  const [is24x7, setIs24x7] = useState(false);
  const [policyEnabled, setPolicyEnabled] = useState(true);

  // Add Holiday State
  const [newHolidayDate, setNewHolidayDate] = useState('');
  const [newHolidayName, setNewHolidayName] = useState('');

  // Workflow Import Preview State
  const [pendingImport, setPendingImport] = useState<{
    fileName: string;
    summary: string;
    bundle: SlaWorkflowBundle;
    replaceHolidays: boolean;
  } | null>(null);

  // Working Hours & Timezone Editor State
  const [isEditingWindows, setIsEditingWindows] = useState(false);
  const [calendarTimezone, setCalendarTimezone] = useState(() => detectUserTimezone());
  const [selectedWeekdays, setSelectedWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [morningStart, setMorningStart] = useState('08:00');
  const [morningEnd, setMorningEnd] = useState('12:00');
  const [hasSecondShift, setHasSecondShift] = useState(true);
  const [afternoonStart, setAfternoonStart] = useState('13:00');
  const [afternoonEnd, setAfternoonEnd] = useState('17:00');

  // Mutations
  const updatePolicyMutation = useSlaControllerUpdatePolicy({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getSlaControllerGetAllPoliciesQueryKey() });
        setEditingPolicy(null);
      },
    },
  });

  const addHolidayMutation = useSlaControllerAddHoliday({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getSlaControllerGetAllCalendarsQueryKey() });
        setNewHolidayDate('');
        setNewHolidayName('');
      },
    },
  });

  const removeHolidayMutation = useSlaControllerRemoveHoliday({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getSlaControllerGetAllCalendarsQueryKey() });
      },
    },
  });

  const updateCalendarMutation = useSlaControllerUpdateCalendar({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getSlaControllerGetAllCalendarsQueryKey() });
        queryClient.invalidateQueries({ queryKey: getSlaControllerGetAllPoliciesQueryKey() });
        setIsEditingWindows(false);
      },
    },
  });

  const importWorkflowMutation = useSlaControllerImportWorkflow({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getSlaControllerGetAllPoliciesQueryKey() });
        queryClient.invalidateQueries({ queryKey: getSlaControllerGetAllCalendarsQueryKey() });
        setPendingImport(null);
      },
    },
  });

  const openWorkingHoursModal = () => {
    if (!defaultCalendar) return;
    const windows = defaultCalendar.workingWindows || [];
    const activeDays = Array.from(new Set(windows.map((w) => w.weekday))).sort((a, b) => a - b);
    setSelectedWeekdays(activeDays.length > 0 ? activeDays : [1, 2, 3, 4, 5]);
    setCalendarTimezone(defaultCalendar.timezone || detectUserTimezone());

    const firstDay = activeDays[0] ?? 1;
    const dayWindows = windows
      .filter((w) => w.weekday === firstDay)
      .sort((a, b) => a.startMinute - b.startMinute);

    if (dayWindows.length >= 2) {
      setMorningStart(formatMinuteTime(dayWindows[0].startMinute));
      setMorningEnd(formatMinuteTime(dayWindows[0].endMinute));
      setHasSecondShift(true);
      setAfternoonStart(formatMinuteTime(dayWindows[1].startMinute));
      setAfternoonEnd(formatMinuteTime(dayWindows[1].endMinute));
    } else if (dayWindows.length === 1) {
      setMorningStart(formatMinuteTime(dayWindows[0].startMinute));
      setMorningEnd(formatMinuteTime(dayWindows[0].endMinute));
      setHasSecondShift(false);
    }
    setIsEditingWindows(true);
  };

  const toggleWeekday = (day: number) => {
    setSelectedWeekdays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b),
    );
  };

  const handleSaveWorkingWindows = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!defaultCalendar) return;
    if (selectedWeekdays.length === 0) {
      toast.error('Select at least one working weekday.');
      return;
    }

    const timeToMins = (t: string) => {
      const [h, m] = t.split(':').map((v) => parseInt(v, 10));
      return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
    };

    const mStart = timeToMins(morningStart);
    const mEnd = timeToMins(morningEnd);
    const aStart = timeToMins(afternoonStart);
    const aEnd = timeToMins(afternoonEnd);

    if (mStart >= mEnd) {
      toast.error('Primary shift start must be earlier than end.');
      return;
    }
    if (hasSecondShift) {
      if (aStart >= aEnd) {
        toast.error('Second shift start must be earlier than end.');
        return;
      }
      if (mEnd > aStart) {
        toast.error('Primary shift cannot overlap the second shift.');
        return;
      }
    }

    const newWindows = selectedWeekdays.flatMap((weekday) =>
      hasSecondShift
        ? [
            { weekday, startMinute: mStart, endMinute: mEnd },
            { weekday, startMinute: aStart, endMinute: aEnd },
          ]
        : [{ weekday, startMinute: mStart, endMinute: mEnd }],
    );

    try {
      await updateCalendarMutation.mutateAsync({
        id: defaultCalendar.id,
        data: {
          timezone: calendarTimezone,
          workingWindows: newWindows,
        },
      });
      toast.success('Working schedule and timezone updated.');
    } catch (err) {
      toast.error(
        extractApiErrorMessage(err, 'Failed to update business calendar hours.'),
      );
    }
  };

  const handleApplyPreset = async (preset: WorkflowPreset) => {
    const targetTz = defaultCalendar?.timezone || detectUserTimezone();
    const bundle = preset.buildBundle(targetTz);
    try {
      await importWorkflowMutation.mutateAsync({ data: bundle as any });
      toast.success(`Applied "${preset.label}" workflow.`);
    } catch (err) {
      toast.error(extractApiErrorMessage(err, 'Failed to apply workflow preset.'));
    }
  };

  const handleSyncToDetectedTimezone = async () => {
    if (!defaultCalendar) return;
    const localTz = detectUserTimezone();
    try {
      await updateCalendarMutation.mutateAsync({
        id: defaultCalendar.id,
        data: { timezone: localTz },
      });
      toast.success(`Calendar timezone synced to ${localTz}.`);
    } catch (err) {
      toast.error(extractApiErrorMessage(err, 'Unable to update calendar timezone.'));
    }
  };

  const handleImportFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const content = await file.text();
      const parsed = parseImportedWorkflowFile(file.name, content);
      setPendingImport({
        fileName: file.name,
        summary: parsed.summary,
        bundle: parsed.bundle,
        replaceHolidays: Boolean(parsed.bundle.calendar?.replaceHolidays),
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to read workflow file.');
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingImport) return;
    const payload: SlaWorkflowBundle = {
      ...pendingImport.bundle,
      ...(pendingImport.bundle.calendar
        ? {
            calendar: {
              ...pendingImport.bundle.calendar,
              replaceHolidays: pendingImport.replaceHolidays,
            },
          }
        : {}),
    };

    try {
      await importWorkflowMutation.mutateAsync({ data: payload as any });
      toast.success(`Imported workflow from ${pendingImport.fileName}.`);
    } catch (err) {
      toast.error(extractApiErrorMessage(err, 'Failed to import SLA & calendar workflow.'));
    }
  };

  const handleStartEdit = (policy: SlaPolicyItem) => {
    setEditingPolicy(policy);
    setFirstResponseMins(policy.firstResponseMinutes);
    setResolutionMins(policy.resolutionMinutes);
    setWarnPercent(policy.warnAtPercent);
    setIs24x7(policy.is24x7);
    setPolicyEnabled(policy.enabled);
  };

  const handleSavePolicy = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingPolicy) return;

    const firstResp = Number(firstResponseMins);
    const resolution = Number(resolutionMins);
    const warn = Number(warnPercent);

    if (!Number.isFinite(firstResp) || firstResp < 1) {
      toast.error('First response target must be at least 1 minute.');
      return;
    }
    if (!Number.isFinite(resolution) || resolution < firstResp) {
      toast.error('Resolution target must be greater than or equal to first response time.');
      return;
    }
    if (!Number.isFinite(warn) || warn < 1 || warn > 99) {
      toast.error('Warning threshold must be between 1% and 99%.');
      return;
    }

    updatePolicyMutation.mutate({
      id: editingPolicy.id,
      data: {
        firstResponseMinutes: firstResp,
        resolutionMinutes: resolution,
        warnAtPercent: warn,
        is24x7,
        enabled: policyEnabled,
      },
    });
  };

  const handleAddHoliday = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!defaultCalendar || !newHolidayDate || !newHolidayName) return;

    addHolidayMutation.mutate({
      id: defaultCalendar.id,
      data: {
        date: newHolidayDate,
        name: newHolidayName,
      },
    });
  };

  const handleRemoveHoliday = (holidayId: string) => {
    if (!defaultCalendar) return;
    removeHolidayMutation.mutate({
      id: defaultCalendar.id,
      holidayId,
    });
  };

  const detectedTz = detectUserTimezone();
  const timezoneOptions = Array.from(
    new Set([detectedTz, defaultCalendar?.timezone || detectedTz, ...COMMON_IANA_TIMEZONES]),
  );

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
              Live SLA simulation
            </strong>
            <p className="text-[11px] text-amber-800 dark:text-amber-300/90 leading-relaxed">
              Changes you make to response targets, schedules, or holidays immediately affect newly created tickets and breach checks.
            </p>
          </div>
        </div>
      )}

      {/* Header Tabs + Timezone + Workflow Import/Export */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-spruce-200 dark:border-spruce-800 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={activeTab === 'POLICIES' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setActiveTab('POLICIES')}
            className="text-xs"
          >
            Response targets ({policies.length})
          </Button>
          <Button
            type="button"
            variant={activeTab === 'CALENDAR' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setActiveTab('CALENDAR')}
            className="text-xs"
          >
            Working hours &amp; holidays
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <TimezoneBadge />
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.csv,.ics,application/json,text/csv,text/calendar"
            onChange={handleImportFileChange}
            className="hidden"
            data-testid="sla-workflow-file-input"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            className="h-7 text-xs gap-1.5"
            data-testid="import-sla-workflow-btn"
          >
            <Upload className="size-3.5" />
            <span>Import workflow</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const json = exportWorkflowToJson(defaultCalendar, policies);
              downloadTextFile('ticketsupport-sla-workflow.json', json, 'application/json');
              toast.success('Exported SLA & calendar workflow JSON.');
            }}
            className="h-7 text-xs gap-1.5"
          >
            <Download className="size-3.5" />
            <span>Export JSON</span>
          </Button>
          {defaultCalendar && (defaultCalendar.holidays?.length ?? 0) > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const ics = exportHolidaysToIcs(
                  defaultCalendar.name,
                  defaultCalendar.holidays || [],
                );
                downloadTextFile('ticketsupport-holidays.ics', ics, 'text/calendar');
                toast.success('Exported holidays (.ics).');
              }}
              className="h-7 text-xs gap-1.5"
            >
              <CalendarDays className="size-3.5" />
              <span>Export .ics</span>
            </Button>
          )}
        </div>
      </div>

      {/* Pending Workflow Import Confirmation Banner */}
      {pendingImport && (
        <div
          data-testid="sla-import-preview"
          className="rounded-xl border border-spruce-300 dark:border-spruce-700 bg-spruce-50 dark:bg-spruce-900/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="space-y-1 text-xs">
            <p className="font-bold text-spruce-950 dark:text-white">
              Import preview: {pendingImport.fileName}
            </p>
            <p className="text-spruce-600 dark:text-spruce-300">{pendingImport.summary}</p>
            {Boolean(pendingImport.bundle.calendar?.holidays?.length) && (
              <label className="inline-flex items-center gap-1.5 pt-1 text-[11px] text-spruce-700 dark:text-spruce-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pendingImport.replaceHolidays}
                  onChange={(e) =>
                    setPendingImport((prev) =>
                      prev ? { ...prev, replaceHolidays: e.target.checked } : prev,
                    )
                  }
                  className="rounded border-spruce-300"
                />
                <span>Replace existing holidays instead of merging</span>
              </label>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setPendingImport(null)}
              disabled={importWorkflowMutation.isPending}
              className="h-8 text-xs"
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleConfirmImport}
              disabled={importWorkflowMutation.isPending}
              className="h-8 text-xs gap-1.5"
              data-testid="confirm-sla-import-btn"
            >
              <Check className="size-3.5" />
              <span>{importWorkflowMutation.isPending ? 'Importing...' : 'Apply workflow'}</span>
            </Button>
          </div>
        </div>
      )}

      {/* Quick Workflow Presets */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-spruce-800 dark:text-spruce-200">
            <Sparkles className="size-3.5 text-spruce-500" />
            <span>Quick workflow presets</span>
          </div>
          <span className="text-[11px] text-spruce-500 dark:text-spruce-400">
            Import .json, .csv, or .ics schedules anytime
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {SLA_WORKFLOW_PRESETS.map((preset) => (
            <div
              key={preset.id}
              className="p-3 rounded-xl border border-spruce-200/90 dark:border-spruce-800 bg-white dark:bg-spruce-900/50 flex flex-col justify-between gap-2.5"
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-spruce-900 dark:text-white">
                    {preset.label}
                  </span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded ts-tag-outline">
                    {preset.badge}
                  </span>
                </div>
                <p className="text-[11px] text-spruce-500 dark:text-spruce-400 leading-snug">
                  {preset.description}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={importWorkflowMutation.isPending}
                onClick={() => handleApplyPreset(preset)}
                className="h-7 text-xs w-full"
              >
                Use this workflow
              </Button>
            </div>
          ))}
        </div>
      </div>

      {activeTab === 'POLICIES' ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-spruce-900 dark:text-white">
                Resolution &amp; first-reply targets
              </h3>
              <p className="text-xs text-spruce-500 dark:text-spruce-400">
                Deadlines are set automatically when a ticket arrives and pause whenever a ticket is waiting on the customer.
              </p>
            </div>
          </div>

          {isLoadingPolicies ? (
            <div className="p-8 text-center text-xs text-spruce-400">Loading SLA policies...</div>
          ) : policies.length === 0 ? (
            <div className="p-8 text-center text-xs text-spruce-400">No SLA policies configured.</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {policies.map((policy) => {
                const isUrgent = policy.priority === 'URGENT';
                const isHigh = policy.priority === 'HIGH';

                return (
                  <Card
                    key={policy.id}
                    className={`border transition-shadow ${
                      isUrgent
                        ? 'border-rose-300 dark:border-rose-900/60 bg-rose-50/20 dark:bg-rose-950/10'
                        : isHigh
                          ? 'border-amber-300 dark:border-amber-900/60 bg-amber-50/20 dark:bg-amber-950/10'
                          : 'border-spruce-200 dark:border-spruce-800'
                    }`}
                  >
                    <CardHeader className="p-4 pb-2 flex flex-row items-center justify-between space-y-0">
                      <div className="flex items-center gap-2">
                        <PriorityTag priority={policy.priority} />
                        <CardTitle className="text-sm font-bold text-spruce-950 dark:text-white">
                          {policy.name}
                        </CardTitle>
                      </div>
                      <Badge variant={policy.enabled ? 'outline' : 'secondary'} className="text-[10px]">
                        {policy.enabled ? 'Active' : 'Disabled'}
                      </Badge>
                    </CardHeader>
                    <CardContent className="p-4 pt-2 space-y-3">
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="p-2.5 rounded-lg bg-spruce-100/60 dark:bg-spruce-900/40 border border-spruce-200/60 dark:border-spruce-800">
                          <span className="text-[10px] text-spruce-500 font-semibold block">
                            First reply
                          </span>
                          <span className="font-semibold text-spruce-900 dark:text-white text-sm">
                            {formatMinutesDuration(policy.firstResponseMinutes)}
                          </span>
                        </div>
                        <div className="p-2.5 rounded-lg bg-spruce-100/60 dark:bg-spruce-900/40 border border-spruce-200/60 dark:border-spruce-800">
                          <span className="text-[10px] text-spruce-500 font-semibold block">
                            Resolution target
                          </span>
                          <span className="font-semibold text-spruce-900 dark:text-white text-sm">
                            {formatMinutesDuration(policy.resolutionMinutes)}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between text-[11px] text-spruce-600 dark:text-spruce-400 pt-1">
                        <span className="flex items-center gap-1">
                          Schedule:{' '}
                          <strong className="text-spruce-800 dark:text-spruce-200">
                            {policy.is24x7 ? '24/7 Continuous' : 'Business Hours'}
                          </strong>
                        </span>
                        <span>
                          Alert at:{' '}
                          <strong className="text-amber-600 dark:text-amber-400">
                            {policy.warnAtPercent}% elapsed
                          </strong>
                        </span>
                      </div>

                      <div className="pt-2 border-t border-spruce-200/60 dark:border-spruce-800/80 flex justify-end">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleStartEdit(policy)}
                          className="text-xs h-7 px-3"
                        >
                          Edit target
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}

          <AnimatePresence>
            {Boolean(editingPolicy && activePolicy) && (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                <motion.div
                  key="sla-modal-backdrop"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  onClick={() => setEditingPolicy(null)}
                  className="absolute inset-0 bg-spruce-950/60 backdrop-blur-xs cursor-pointer z-0"
                />

                <motion.div
                  key="sla-modal-card"
                  initial={{ opacity: 0, scale: 0.95, y: 8 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: 8 }}
                  transition={{ duration: 0.18, ease: 'easeOut' }}
                  onClick={(e) => e.stopPropagation()}
                  className="relative z-10 w-full max-w-md bg-white dark:bg-spruce-950 rounded-xl shadow-2xl border border-spruce-200 dark:border-spruce-800 p-6 space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold text-spruce-950 dark:text-white">
                      Edit SLA policy ({formatEnumLabel(activePolicy?.priority || '')})
                    </h3>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setEditingPolicy(null)}
                      className="h-8 w-8 p-0"
                    >
                      ✕
                    </Button>
                  </div>

                  <form onSubmit={handleSavePolicy} className="space-y-4">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-spruce-700 dark:text-spruce-300">
                        First reply target (minutes)
                      </label>
                      <Input
                        type="number"
                        min={1}
                        value={firstResponseMins}
                        onChange={(e) => setFirstResponseMins(Number(e.target.value))}
                        className="text-xs"
                        required
                      />
                      <span className="text-[11px] text-spruce-500">
                        Duration: {formatMinutesDuration(firstResponseMins)}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-spruce-700 dark:text-spruce-300">
                        Resolution target (minutes)
                      </label>
                      <Input
                        type="number"
                        min={1}
                        value={resolutionMins}
                        onChange={(e) => setResolutionMins(Number(e.target.value))}
                        className="text-xs"
                        required
                      />
                      <span className="text-[11px] text-spruce-500">
                        Duration: {formatMinutesDuration(resolutionMins)}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-spruce-700 dark:text-spruce-300">
                        Warning threshold (%)
                      </label>
                      <Input
                        type="number"
                        min={1}
                        max={99}
                        value={warnPercent}
                        onChange={(e) => setWarnPercent(Number(e.target.value))}
                        className="text-xs"
                        required
                      />
                      <span className="text-[11px] text-spruce-500">
                        Notifies assigned staff at {warnPercent}% of elapsed window.
                      </span>
                    </div>

                    <div className="flex items-center gap-2 pt-2">
                      <input
                        type="checkbox"
                        id="is24x7Check"
                        checked={is24x7}
                        onChange={(e) => setIs24x7(e.target.checked)}
                        className="rounded border-spruce-300 text-spruce-600 focus:ring-spruce-500"
                      />
                      <label htmlFor="is24x7Check" className="text-xs font-medium text-spruce-800 dark:text-spruce-200">
                        Run 24/7 (count nights, weekends, and holidays)
                      </label>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        id="enabledCheck"
                        checked={policyEnabled}
                        onChange={(e) => setPolicyEnabled(e.target.checked)}
                        className="rounded border-spruce-300 text-spruce-600 focus:ring-spruce-500"
                      />
                      <label htmlFor="enabledCheck" className="text-xs font-medium text-spruce-800 dark:text-spruce-200">
                        Policy active
                      </label>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-4 border-t border-spruce-200 dark:border-spruce-800">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setEditingPolicy(null)}
                        disabled={updatePolicyMutation.isPending}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="submit"
                        size="sm"
                        disabled={updatePolicyMutation.isPending}
                      >
                        {updatePolicyMutation.isPending ? 'Saving...' : 'Save target'}
                      </Button>
                    </div>
                  </form>
                </motion.div>
              </div>
            )}
          </AnimatePresence>
        </div>
      ) : (
        /* Calendar & Holidays View */
        <div className="space-y-6">
          {isLoadingCalendars ? (
            <div className="p-8 text-center text-xs text-spruce-400">Loading business calendar...</div>
          ) : !defaultCalendar ? (
            <div className="p-8 text-center text-xs text-spruce-400">No calendar found.</div>
          ) : (
            <>
              {/* Working Hours Card */}
              <Card className="border-spruce-200 dark:border-spruce-800">
                <CardHeader className="p-4 pb-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardTitle className="text-sm font-bold text-spruce-900 dark:text-white">
                        {defaultCalendar.name}
                      </CardTitle>
                      <p className="text-xs text-spruce-500 dark:text-spruce-400">
                        Calendar timezone: <span className="font-mono font-semibold">{defaultCalendar.timezone}</span>
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {defaultCalendar.timezone !== detectedTz && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleSyncToDetectedTimezone}
                          disabled={updateCalendarMutation.isPending}
                          className="h-7 text-xs gap-1"
                        >
                          <Globe className="size-3.5" />
                          <span>Sync to {detectedTz}</span>
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={openWorkingHoursModal}
                        className="h-7 text-xs font-semibold text-spruce-700 dark:text-spruce-300"
                      >
                        Edit schedule &amp; days
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="p-4 pt-2 space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-xs">
                    {WEEKDAYS.map((day) => {
                      const windows = (defaultCalendar.workingWindows || []).filter(
                        (w) => w.weekday === day.value,
                      );
                      return (
                        <div
                          key={day.value}
                          className={`p-3 rounded-lg border space-y-1.5 ${
                            windows.length > 0
                              ? 'bg-spruce-50 dark:bg-spruce-900/40 border-spruce-200/70 dark:border-spruce-800'
                              : 'bg-slate-50/60 dark:bg-slate-900/20 border-slate-200/60 dark:border-slate-800/60 opacity-75'
                          }`}
                        >
                          <span className="font-bold text-spruce-900 dark:text-white block">
                            {formatWeekday(day.value)}
                          </span>
                          {windows.length > 0 ? (
                            windows.map((w, i) => (
                              <div
                                key={i}
                                className="text-[11px] font-mono text-spruce-600 dark:text-spruce-400"
                              >
                                {formatMinuteTime(w.startMinute)} – {formatMinuteTime(w.endMinute)}
                              </div>
                            ))
                          ) : (
                            <span className="text-[11px] text-spruce-400">Closed</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>

              {/* Holidays Card */}
              <Card className="border-spruce-200 dark:border-spruce-800">
                <CardHeader className="p-4 pb-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <CardTitle className="text-sm font-bold text-spruce-900 dark:text-white">
                        Observed Holidays ({defaultCalendar.holidays?.length ?? 0})
                      </CardTitle>
                      <p className="text-xs text-spruce-500 dark:text-spruce-400">
                        Non-working dates when business-hours SLA clocks are paused automatically.
                      </p>
                    </div>

                    <form onSubmit={handleAddHoliday} className="flex flex-wrap items-center gap-2">
                      <Input
                        type="date"
                        value={newHolidayDate}
                        onChange={(e) => setNewHolidayDate(e.target.value)}
                        className="text-xs h-8 w-36"
                        required
                      />
                      <Input
                        type="text"
                        placeholder="Holiday name"
                        value={newHolidayName}
                        onChange={(e) => setNewHolidayName(e.target.value)}
                        className="text-xs h-8 w-44"
                        required
                      />
                      <Button
                        type="submit"
                        size="sm"
                        disabled={addHolidayMutation.isPending}
                        className="h-8 text-xs"
                      >
                        Add holiday
                      </Button>
                    </form>
                  </div>
                </CardHeader>
                <CardContent className="p-4 pt-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 max-h-96 overflow-y-auto pr-1">
                    {(defaultCalendar.holidays || []).map((holiday) => (
                      <div
                        key={holiday.id}
                        className="flex items-center justify-between p-2.5 rounded-lg border border-spruce-200/80 dark:border-spruce-800 bg-white dark:bg-spruce-950 hover:bg-spruce-50/50 dark:hover:bg-spruce-900/30 transition-colors"
                      >
                        <div className="min-w-0 pr-2">
                          <span className="font-mono text-[11px] font-bold text-spruce-600 dark:text-spruce-400 block">
                            {holiday.date}
                          </span>
                          <span className="text-xs font-semibold text-spruce-900 dark:text-white truncate block">
                            {holiday.name}
                          </span>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRemoveHoliday(holiday.id)}
                          disabled={removeHolidayMutation.isPending}
                          className="h-7 w-7 p-0 text-spruce-400 hover:text-rose-500 shrink-0"
                          title="Remove holiday"
                        >
                          ✕
                        </Button>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </>
          )}
        </div>
      )}

      {/* Edit Working Hours & Days Modal */}
      <AnimatePresence>
        {isEditingWindows && defaultCalendar && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/60 backdrop-blur-xs cursor-pointer z-0"
              onClick={() => setIsEditingWindows(false)}
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="relative w-full max-w-md bg-white dark:bg-spruce-900 rounded-xl border border-spruce-200 dark:border-spruce-800 shadow-2xl p-6 z-10 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-spruce-100 dark:border-spruce-800 pb-3">
                <h3 className="text-sm font-bold text-spruce-900 dark:text-white">
                  Customize working schedule
                </h3>
                <button
                  type="button"
                  onClick={() => setIsEditingWindows(false)}
                  className="text-spruce-400 hover:text-spruce-600 text-sm cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <form onSubmit={handleSaveWorkingWindows} className="space-y-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-spruce-800 dark:text-spruce-200">
                      Calendar timezone
                    </label>
                    <button
                      type="button"
                      onClick={() => setCalendarTimezone(detectedTz)}
                      className="text-[11px] font-medium text-spruce-600 dark:text-spruce-300 hover:underline cursor-pointer"
                    >
                      Use detected ({detectedTz})
                    </button>
                  </div>
                  <select
                    value={calendarTimezone}
                    onChange={(e) => setCalendarTimezone(e.target.value)}
                    className="ts-select w-full h-8 text-xs"
                  >
                    {timezoneOptions.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-spruce-800 dark:text-spruce-200 block">
                    Active working days
                  </label>
                  <div className="grid grid-cols-7 gap-1">
                    {WEEKDAYS.map((day) => {
                      const active = selectedWeekdays.includes(day.value);
                      return (
                        <button
                          key={day.value}
                          type="button"
                          onClick={() => toggleWeekday(day.value)}
                          className={`py-1.5 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-spruce-800 text-white border-spruce-800 dark:bg-spruce-200 dark:text-spruce-950 dark:border-spruce-200'
                              : 'bg-white dark:bg-spruce-950 text-spruce-600 dark:text-spruce-400 border-spruce-200 dark:border-spruce-800'
                          }`}
                        >
                          {day.short}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold text-spruce-800 dark:text-spruce-200 block">
                    Primary shift
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-[10px] text-spruce-500 block mb-1">Start time</span>
                      <Input
                        type="time"
                        value={morningStart}
                        onChange={(e) => setMorningStart(e.target.value)}
                        className="text-xs font-mono h-8"
                        required
                      />
                    </div>
                    <div>
                      <span className="text-[10px] text-spruce-500 block mb-1">End time</span>
                      <Input
                        type="time"
                        value={morningEnd}
                        onChange={(e) => setMorningEnd(e.target.value)}
                        className="text-xs font-mono h-8"
                        required
                      />
                    </div>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs font-medium text-spruce-800 dark:text-spruce-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hasSecondShift}
                    onChange={(e) => setHasSecondShift(e.target.checked)}
                    className="rounded border-spruce-300"
                  />
                  <span>Include afternoon shift (with lunch break gap)</span>
                </label>

                {hasSecondShift && (
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-spruce-800 dark:text-spruce-200 block">
                      Afternoon shift
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <span className="text-[10px] text-spruce-500 block mb-1">Start time</span>
                        <Input
                          type="time"
                          value={afternoonStart}
                          onChange={(e) => setAfternoonStart(e.target.value)}
                          className="text-xs font-mono h-8"
                          required
                        />
                      </div>
                      <div>
                        <span className="text-[10px] text-spruce-500 block mb-1">End time</span>
                        <Input
                          type="time"
                          value={afternoonEnd}
                          onChange={(e) => setAfternoonEnd(e.target.value)}
                          className="text-xs font-mono h-8"
                          required
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-spruce-100 dark:border-spruce-800">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsEditingWindows(false)}
                    disabled={updateCalendarMutation.isPending}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={updateCalendarMutation.isPending}
                    className="bg-spruce-600 hover:bg-spruce-700 text-white font-semibold"
                  >
                    {updateCalendarMutation.isPending ? 'Saving...' : 'Save schedule'}
                  </Button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
