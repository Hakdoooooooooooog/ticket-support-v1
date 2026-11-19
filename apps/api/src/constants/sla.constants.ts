import { TicketPriority } from '@prisma/client';

export const OFFICIAL_2026_PH_HOLIDAYS = [
  { date: '2026-01-01', name: "New Year's Day" },
  { date: '2026-02-17', name: 'Chinese New Year' },
  { date: '2026-04-02', name: 'Maundy Thursday' },
  { date: '2026-04-03', name: 'Good Friday' },
  { date: '2026-04-04', name: 'Black Saturday' },
  { date: '2026-04-09', name: 'Araw ng Kagitingan' },
  { date: '2026-05-01', name: 'Labor Day' },
  { date: '2026-06-12', name: 'Independence Day' },
  { date: '2026-08-21', name: 'Ninoy Aquino Day' },
  { date: '2026-08-31', name: 'National Heroes Day' },
  { date: '2026-11-01', name: "All Saints' Day" },
  { date: '2026-11-02', name: "All Saints' Day Eve" },
  { date: '2026-11-30', name: 'Bonifacio Day' },
  { date: '2026-12-08', name: 'Feast of the Immaculate Conception' },
  { date: '2026-12-24', name: 'Christmas Eve' },
  { date: '2026-12-25', name: 'Christmas Day' },
  { date: '2026-12-30', name: 'Rizal Day' },
  { date: '2026-12-31', name: 'Last Day of the Year' },
] as const;

export const DEFAULT_BUSINESS_CALENDAR = {
  NAME: 'Philippines Standard',
  TIMEZONE: 'Asia/Manila',
  WEEKDAYS: [1, 2, 3, 4, 5] as const,
  MORNING_WINDOW: { startMinute: 480, endMinute: 720 },
  AFTERNOON_WINDOW: { startMinute: 780, endMinute: 1020 },
} as const;

export const SLA_DEFAULT_WARN_PERCENT = 75;
export const SLA_SWEEP_BATCH_SIZE = 200;

export const DEFAULT_SLA_POLICIES = [
  {
    name: 'Urgent Priority (24/7)',
    priority: TicketPriority.URGENT,
    department: null,
    firstResponseMinutes: 30,
    resolutionMinutes: 240,
    warnAtPercent: SLA_DEFAULT_WARN_PERCENT,
    is24x7: true,
    enabled: true,
  },
  {
    name: 'High Priority (Business Hours)',
    priority: TicketPriority.HIGH,
    department: null,
    firstResponseMinutes: 120,
    resolutionMinutes: 480,
    warnAtPercent: SLA_DEFAULT_WARN_PERCENT,
    is24x7: false,
    enabled: true,
  },
  {
    name: 'Medium Priority (Business Hours)',
    priority: TicketPriority.MEDIUM,
    department: null,
    firstResponseMinutes: 480,
    resolutionMinutes: 1440,
    warnAtPercent: SLA_DEFAULT_WARN_PERCENT,
    is24x7: false,
    enabled: true,
  },
  {
    name: 'Low Priority (Business Hours)',
    priority: TicketPriority.LOW,
    department: null,
    firstResponseMinutes: 1440,
    resolutionMinutes: 4320,
    warnAtPercent: SLA_DEFAULT_WARN_PERCENT,
    is24x7: false,
    enabled: true,
  },
] as const;
