export interface WorkflowWorkingWindow {
  weekday: number;
  startMinute: number;
  endMinute: number;
}

export interface WorkflowHoliday {
  date: string;
  name: string;
  isMovable?: boolean;
}

export interface WorkflowPolicyItem {
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  department?: 'TECHNICAL_SUPPORT' | 'GENERAL' | null;
  name?: string;
  firstResponseMinutes: number;
  resolutionMinutes: number;
  warnAtPercent: number;
  is24x7: boolean;
  enabled: boolean;
}

export interface SlaWorkflowBundle {
  calendar?: {
    name?: string;
    timezone?: string;
    workingWindows?: WorkflowWorkingWindow[];
    holidays?: WorkflowHoliday[];
    replaceHolidays?: boolean;
  };
  policies?: WorkflowPolicyItem[];
}

export interface WorkflowPreset {
  id: string;
  label: string;
  description: string;
  badge: string;
  buildBundle: (timezone: string) => SlaWorkflowBundle;
}

export const COMMON_IANA_TIMEZONES = [
  'Asia/Manila',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
  'Europe/London',
  'Europe/Berlin',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'UTC',
] as const;

export const SLA_WORKFLOW_PRESETS: readonly WorkflowPreset[] = [
  {
    id: 'standard-8x5',
    label: 'Standard 8×5 Business Hours',
    description: 'Mon–Fri (08:00–12:00 & 13:00–17:00) with 24/7 Urgent escalation.',
    badge: '8×5',
    buildBundle: (timezone: string) => ({
      calendar: {
        name: 'Standard 8×5 Business Hours',
        timezone,
        workingWindows: [1, 2, 3, 4, 5].flatMap((weekday) => [
          { weekday, startMinute: 480, endMinute: 720 },
          { weekday, startMinute: 780, endMinute: 1020 },
        ]),
      },
      policies: [
        {
          priority: 'URGENT',
          name: 'Urgent Priority SLA',
          firstResponseMinutes: 30,
          resolutionMinutes: 240,
          warnAtPercent: 75,
          is24x7: true,
          enabled: true,
        },
        {
          priority: 'HIGH',
          name: 'High Priority SLA',
          firstResponseMinutes: 120,
          resolutionMinutes: 480,
          warnAtPercent: 75,
          is24x7: false,
          enabled: true,
        },
        {
          priority: 'MEDIUM',
          name: 'Medium Priority SLA',
          firstResponseMinutes: 480,
          resolutionMinutes: 1440,
          warnAtPercent: 75,
          is24x7: false,
          enabled: true,
        },
        {
          priority: 'LOW',
          name: 'Low Priority SLA',
          firstResponseMinutes: 1440,
          resolutionMinutes: 4320,
          warnAtPercent: 80,
          is24x7: false,
          enabled: true,
        },
      ],
    }),
  },
  {
    id: 'extended-12x6',
    label: 'Extended Support 12×6',
    description: 'Mon–Sat continuous shift (08:00–20:00) for faster next-day turnaround.',
    badge: '12×6',
    buildBundle: (timezone: string) => ({
      calendar: {
        name: 'Extended Support 12×6',
        timezone,
        workingWindows: [1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          startMinute: 480,
          endMinute: 1200,
        })),
      },
      policies: [
        {
          priority: 'URGENT',
          name: 'Urgent Priority SLA',
          firstResponseMinutes: 15,
          resolutionMinutes: 120,
          warnAtPercent: 75,
          is24x7: true,
          enabled: true,
        },
        {
          priority: 'HIGH',
          name: 'High Priority SLA',
          firstResponseMinutes: 60,
          resolutionMinutes: 360,
          warnAtPercent: 75,
          is24x7: false,
          enabled: true,
        },
        {
          priority: 'MEDIUM',
          name: 'Medium Priority SLA',
          firstResponseMinutes: 240,
          resolutionMinutes: 960,
          warnAtPercent: 75,
          is24x7: false,
          enabled: true,
        },
        {
          priority: 'LOW',
          name: 'Low Priority SLA',
          firstResponseMinutes: 720,
          resolutionMinutes: 2880,
          warnAtPercent: 80,
          is24x7: false,
          enabled: true,
        },
      ],
    }),
  },
  {
    id: 'operations-24x7',
    label: '24/7 Continuous Operations',
    description: 'Round-the-clock Sun–Sat coverage with 24/7 clocks on every priority.',
    badge: '24/7',
    buildBundle: (timezone: string) => ({
      calendar: {
        name: '24/7 Continuous Operations',
        timezone,
        workingWindows: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          startMinute: 0,
          endMinute: 1440,
        })),
      },
      policies: [
        {
          priority: 'URGENT',
          name: 'Urgent Priority SLA',
          firstResponseMinutes: 15,
          resolutionMinutes: 120,
          warnAtPercent: 75,
          is24x7: true,
          enabled: true,
        },
        {
          priority: 'HIGH',
          name: 'High Priority SLA',
          firstResponseMinutes: 30,
          resolutionMinutes: 240,
          warnAtPercent: 75,
          is24x7: true,
          enabled: true,
        },
        {
          priority: 'MEDIUM',
          name: 'Medium Priority SLA',
          firstResponseMinutes: 120,
          resolutionMinutes: 720,
          warnAtPercent: 75,
          is24x7: true,
          enabled: true,
        },
        {
          priority: 'LOW',
          name: 'Low Priority SLA',
          firstResponseMinutes: 240,
          resolutionMinutes: 1440,
          warnAtPercent: 80,
          is24x7: true,
          enabled: true,
        },
      ],
    }),
  },
];

export function exportWorkflowToJson(
  calendar: {
    name?: string;
    timezone?: string;
    workingWindows?: WorkflowWorkingWindow[];
    holidays?: WorkflowHoliday[];
  } | null | undefined,
  policies: WorkflowPolicyItem[],
): string {
  const payload: SlaWorkflowBundle = {
    calendar: calendar
      ? {
          name: calendar.name,
          timezone: calendar.timezone,
          workingWindows: (calendar.workingWindows || []).map((w) => ({
            weekday: w.weekday,
            startMinute: w.startMinute,
            endMinute: w.endMinute,
          })),
          holidays: (calendar.holidays || []).map((h) => ({
            date: h.date,
            name: h.name,
            isMovable: Boolean(h.isMovable),
          })),
        }
      : undefined,
    policies: policies.map((p) => ({
      priority: p.priority,
      department: p.department ?? null,
      name: p.name,
      firstResponseMinutes: p.firstResponseMinutes,
      resolutionMinutes: p.resolutionMinutes,
      warnAtPercent: p.warnAtPercent,
      is24x7: p.is24x7,
      enabled: p.enabled,
    })),
  };

  return JSON.stringify(payload, null, 2);
}

export function exportHolidaysToIcs(
  calendarName: string,
  holidays: WorkflowHoliday[],
): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TicketSupport//SLA Business Calendar//EN',
    `X-WR-CALNAME:${calendarName}`,
  ];

  for (const h of holidays) {
    const yyyymmdd = h.date.replaceAll('-', '');
    if (!/^\d{8}$/.test(yyyymmdd)) continue;
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:holiday-${yyyymmdd}@ticketsupport.local`);
    lines.push(`DTSTART;VALUE=DATE:${yyyymmdd}`);
    lines.push(`SUMMARY:${h.name.replace(/[\r\n]/g, ' ')}`);
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

function normalizePriority(raw: string): WorkflowPolicyItem['priority'] | null {
  const upper = raw.trim().toUpperCase();
  if (upper === 'LOW' || upper === 'MEDIUM' || upper === 'HIGH' || upper === 'URGENT') {
    return upper;
  }
  return null;
}

export function parseImportedWorkflowFile(
  fileName: string,
  content: string,
): { bundle: SlaWorkflowBundle; summary: string } {
  const lower = fileName.toLowerCase();
  const trimmed = content.trim();
  if (!trimmed) {
    throw new Error('The selected file is empty.');
  }

  if (lower.endsWith('.json') || trimmed.startsWith('{')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error('Invalid JSON file. Please check the syntax and try again.');
    }
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Workflow JSON must be an object with calendar or policies.');
    }
    const obj = parsed as Record<string, unknown>;
    const bundle: SlaWorkflowBundle = {};

    if (obj.calendar && typeof obj.calendar === 'object') {
      const cal = obj.calendar as Record<string, unknown>;
      bundle.calendar = {
        name: typeof cal.name === 'string' ? cal.name.trim() : undefined,
        timezone: typeof cal.timezone === 'string' ? cal.timezone.trim() : undefined,
        replaceHolidays: Boolean(cal.replaceHolidays),
        workingWindows: Array.isArray(cal.workingWindows)
          ? cal.workingWindows
              .filter(
                (w): w is WorkflowWorkingWindow =>
                  Boolean(w) &&
                  typeof (w as any).weekday === 'number' &&
                  typeof (w as any).startMinute === 'number' &&
                  typeof (w as any).endMinute === 'number',
              )
              .map((w) => ({
                weekday: w.weekday,
                startMinute: w.startMinute,
                endMinute: w.endMinute,
              }))
          : undefined,
        holidays: Array.isArray(cal.holidays)
          ? cal.holidays
              .filter(
                (h): h is WorkflowHoliday =>
                  Boolean(h) &&
                  typeof (h as any).date === 'string' &&
                  /^\d{4}-\d{2}-\d{2}$/.test((h as any).date) &&
                  typeof (h as any).name === 'string' &&
                  (h as any).name.trim().length > 0,
              )
              .map((h) => ({
                date: h.date,
                name: h.name.trim().slice(0, 100),
                isMovable: Boolean(h.isMovable),
              }))
          : undefined,
      };
    }

    if (Array.isArray(obj.policies)) {
      const validPolicies: WorkflowPolicyItem[] = [];
      for (const rawPolicy of obj.policies) {
        if (!rawPolicy || typeof rawPolicy !== 'object') continue;
        const p = rawPolicy as Record<string, unknown>;
        const priority = typeof p.priority === 'string' ? normalizePriority(p.priority) : null;
        if (!priority) continue;
        const firstResponseMinutes = Number(p.firstResponseMinutes);
        const resolutionMinutes = Number(p.resolutionMinutes);
        if (!Number.isFinite(firstResponseMinutes) || firstResponseMinutes < 1) continue;
        if (!Number.isFinite(resolutionMinutes) || resolutionMinutes < firstResponseMinutes) continue;
        validPolicies.push({
          priority,
          department:
            p.department === 'TECHNICAL_SUPPORT' || p.department === 'GENERAL'
              ? p.department
              : null,
          name: typeof p.name === 'string' ? p.name.trim().slice(0, 100) : undefined,
          firstResponseMinutes: Math.round(firstResponseMinutes),
          resolutionMinutes: Math.round(resolutionMinutes),
          warnAtPercent: Math.min(99, Math.max(1, Math.round(Number(p.warnAtPercent ?? 75)))),
          is24x7: Boolean(p.is24x7),
          enabled: p.enabled !== false,
        });
      }
      if (validPolicies.length > 0) {
        bundle.policies = validPolicies;
      }
    }

    if (!bundle.calendar && (!bundle.policies || bundle.policies.length === 0)) {
      throw new Error('No valid calendar or SLA policy configuration was found in the JSON file.');
    }

    const parts: string[] = [];
    if (bundle.policies?.length) parts.push(`${bundle.policies.length} SLA policies`);
    if (bundle.calendar?.workingWindows?.length) parts.push(`${bundle.calendar.workingWindows.length} working shifts`);
    if (bundle.calendar?.holidays?.length) parts.push(`${bundle.calendar.holidays.length} holidays`);
    return {
      bundle,
      summary: `Ready to import ${parts.join(', ') || 'calendar configuration'}.`,
    };
  }

  if (lower.endsWith('.ics') || trimmed.includes('BEGIN:VCALENDAR')) {
    const holidays: WorkflowHoliday[] = [];
    const blocks = trimmed.split(/BEGIN:VEVENT/i).slice(1);
    for (const block of blocks) {
      const endIdx = block.search(/END:VEVENT/i);
      const body = endIdx >= 0 ? block.slice(0, endIdx) : block;
      const dtMatch = body.match(/DTSTART(?:;[^:\r\n]*)?:(\d{4})(\d{2})(\d{2})/i);
      const summaryMatch = body.match(/SUMMARY(?:;[^:\r\n]*)?:([^\r\n]+)/i);
      if (dtMatch && summaryMatch) {
        const date = `${dtMatch[1]}-${dtMatch[2]}-${dtMatch[3]}`;
        const name = summaryMatch[1].replace(/\\,/g, ',').trim().slice(0, 100);
        if (name) {
          holidays.push({ date, name, isMovable: false });
        }
      }
    }

    if (holidays.length === 0) {
      throw new Error('No VEVENT holidays with DTSTART and SUMMARY were found in this .ics file.');
    }

    return {
      bundle: {
        calendar: { holidays },
      },
      summary: `Ready to import ${holidays.length} holiday${holidays.length === 1 ? '' : 's'} from iCalendar.`,
    };
  }

  if (lower.endsWith('.csv') || trimmed.includes(',')) {
    const lines = trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length === 0) {
      throw new Error('CSV file has no rows.');
    }

    const holidays: WorkflowHoliday[] = [];
    const policies: WorkflowPolicyItem[] = [];

    for (const line of lines) {
      const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      if (cols.length < 2) continue;

      // Skip header row
      if (
        cols[0].toLowerCase() === 'date' ||
        cols[0].toLowerCase() === 'priority'
      ) {
        continue;
      }

      if (/^\d{4}-\d{2}-\d{2}$/.test(cols[0])) {
        const name = cols[1].slice(0, 100);
        if (name) {
          holidays.push({
            date: cols[0],
            name,
            isMovable: cols[2]?.toLowerCase() === 'true',
          });
        }
        continue;
      }

      const priority = normalizePriority(cols[0]);
      if (priority && cols.length >= 3) {
        const firstResponseMinutes = Number(cols[1]);
        const resolutionMinutes = Number(cols[2]);
        if (
          Number.isFinite(firstResponseMinutes) &&
          firstResponseMinutes >= 1 &&
          Number.isFinite(resolutionMinutes) &&
          resolutionMinutes >= firstResponseMinutes
        ) {
          policies.push({
            priority,
            firstResponseMinutes: Math.round(firstResponseMinutes),
            resolutionMinutes: Math.round(resolutionMinutes),
            warnAtPercent: Math.min(99, Math.max(1, Math.round(Number(cols[3] || 75)))),
            is24x7: cols[4]?.toLowerCase() === 'true',
            enabled: cols[5] ? cols[5].toLowerCase() !== 'false' : true,
          });
        }
      }
    }

    if (holidays.length === 0 && policies.length === 0) {
      throw new Error(
        'Could not parse CSV rows. Expected "date,name" (YYYY-MM-DD,Name) or "priority,firstResponseMinutes,resolutionMinutes,warnAtPercent,is24x7".',
      );
    }

    const parts: string[] = [];
    if (policies.length) parts.push(`${policies.length} SLA policies`);
    if (holidays.length) parts.push(`${holidays.length} holidays`);
    return {
      bundle: {
        ...(holidays.length ? { calendar: { holidays } } : {}),
        ...(policies.length ? { policies } : {}),
      },
      summary: `Ready to import ${parts.join(' and ')} from CSV.`,
    };
  }

  throw new Error('Unsupported file format. Please upload a .json, .csv, or .ics file.');
}
