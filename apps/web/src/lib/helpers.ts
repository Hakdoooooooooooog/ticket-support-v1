import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { Ticket } from '@components/ticket-list';
import { UPLOADS_DISABLED_MESSAGE } from '@constants/env.constants';
import { RAW_OPAQUE_FIELDS, STORAGE_KEYS } from '@constants/admin.constants';
import { SLA_TARGET_HOURS_BY_PRIORITY } from '@constants/tickets.constants';
import {
  storageControllerUploadSealed,
  storageControllerUnsealAttachment,
} from '../api/endpoints/storage/storage';
import {
  authControllerGetProfile,
  authControllerLogout,
} from '../api/endpoints/authentication/authentication';
import { refreshSessionSingleFlight } from './api-client';
import { parseClientError } from './status-dictionary';
import {
  ticketsControllerGetAttachment,
  ticketsControllerGetCommentAttachment,
} from '../api/endpoints/tickets/tickets';

// ============================================================================
// 1. UI Class Name Helper
// ============================================================================

/**
 * Merges conditional Tailwind CSS classes cleanly without style conflicts.
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function sanitizeText(value: string, fieldKey?: string): string {
  if (fieldKey && RAW_OPAQUE_FIELDS.has(fieldKey)) {
    return value;
  }

  return value
    .normalize('NFC')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/\b(javascript|vbscript|data\s*:\s*text\/html)\s*:/gi, '')
    .replace(/\bon[a-z]+\s*=/gi, '')
    .trim();
}

/**
 * Recursively sanitizes all string fields in an outbound request payload or inbound API response.
 */
export function sanitizePayload<T>(payload: T, fieldKey?: string): T {
  if (payload === null || payload === undefined) {
    return payload;
  }

  if (typeof payload === 'string') {
    return sanitizeText(payload, fieldKey) as unknown as T;
  }

  if (payload instanceof Date) {
    return payload;
  }

  if (typeof Blob !== 'undefined' && payload instanceof Blob) {
    return payload;
  }
  if (typeof ArrayBuffer !== 'undefined' && (payload instanceof ArrayBuffer || ArrayBuffer.isView(payload))) {
    return payload;
  }
  if (typeof FormData !== 'undefined' && payload instanceof FormData) {
    return payload;
  }

  if (Array.isArray(payload)) {
    return payload.map((item) => sanitizePayload(item, fieldKey)) as unknown as T;
  }

  if (typeof payload === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(payload as Record<string, unknown>)) {
      out[k] = sanitizePayload(v, k);
    }
    return out as T;
  }

  return payload;
}

// ============================================================================
// 2. Authentication, Session Storage & API Error Helpers
// ============================================================================

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: 'ADMIN' | 'AGENT' | 'CUSTOMER';
  createdAt?: string;
  isDemo?: boolean;
  pendingEmail?: string | null;
}

export interface AuthSession {
  accessToken: string;
  user: AuthUser;
}

export function sanitizeAuthUser(user: Partial<AuthUser> | null | undefined): AuthUser | null {
  if (!user || !user.id || !user.email) return null;
  const email = String(user.email).toLowerCase().trim();
  const isDemo = user.isDemo === true || email.endsWith('@ticketsupport.local');
  return {
    id: String(user.id),
    email: String(user.email),
    fullName: String(user.fullName || ''),
    role: (user.role as AuthUser['role']) || 'CUSTOMER',
    ...(user.createdAt ? { createdAt: String(user.createdAt) } : {}),
    isDemo,
    pendingEmail: user.pendingEmail ?? null,
  };
}

/**
 * Safely extracts user initial (single uppercase character) with full null/undefined safety.
 * Handles missing fullName, missing email, missing role, or completely empty/undefined user objects.
 */
export function getUserInitial(user?: Partial<AuthUser> | null, defaultChar: string = 'U'): string {
  if (!user) return defaultChar.toUpperCase();
  const candidate = (user.fullName || user.email || user.role || defaultChar).trim();
  return candidate.length > 0 ? candidate.charAt(0).toUpperCase() : defaultChar.toUpperCase();
}

/**
 * Safely extracts user display name with full null/undefined safety.
 */
export function getUserDisplayName(user?: Partial<AuthUser> | null, fallback: string = 'Staff Member'): string {
  if (!user) return fallback;
  return (user.fullName && user.fullName.trim().length > 0)
    ? user.fullName.trim()
    : (user.email && user.email.trim().length > 0)
      ? user.email.trim()
      : fallback;
}

/**
 * Strips parenthetical role titles (e.g. "Sam Chen (Senior Support Engineer)" -> "Sam Chen")
 * for clean inline pills and workload rows while preserving full title in tooltips.
 */
export function formatShortStaffName(name?: string | null, fallback: string = 'Staff Member'): string {
  const trimmed = name?.trim();
  if (!trimmed) return fallback;
  const idx = trimmed.indexOf(' (');
  return idx > 0 ? trimmed.slice(0, idx).trim() : trimmed;
}

export const SESSION_HINT_COOKIE_NAME = 'ts_session';

export function hasSessionHintCookie(): boolean {
  if (typeof document === 'undefined' || !document.cookie) return false;
  return document.cookie
    .split(';')
    .some((part) => part.trim().startsWith(`${SESSION_HINT_COOKIE_NAME}=1`));
}

export function setClientSessionHint(): void {
  if (typeof document === 'undefined') return;
  try {
    const isHttps =
      typeof window !== 'undefined' && window.location?.protocol === 'https:';
    const secureFlag = isHttps ? '; Secure' : '';
    document.cookie = `${SESSION_HINT_COOKIE_NAME}=1; Path=/; Max-Age=604800; SameSite=Lax${secureFlag}`;
  } catch {
    // Ignore cookie write errors in restricted browsing contexts
  }
}

export function clearClientSessionHint(): void {
  if (typeof document === 'undefined') return;
  try {
    const isHttps =
      typeof window !== 'undefined' && window.location?.protocol === 'https:';
    const secureFlag = isHttps ? '; Secure' : '';
    document.cookie = `${SESSION_HINT_COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax${secureFlag}`;
  } catch {
    // Ignore cookie write errors in restricted browsing contexts
  }
}

export function clearStoredSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEYS.LEGACY_AUTH);
    window.sessionStorage.removeItem(STORAGE_KEYS.AUTH_STORE);
    window.sessionStorage.removeItem(STORAGE_KEYS.ADMIN_STORE);
    window.sessionStorage.removeItem(STORAGE_KEYS.TICKETS_STORE);
    window.localStorage.removeItem(STORAGE_KEYS.LEGACY_AUTH);
  } catch {
    // Ignore storage clear errors
  }
}

export async function verifyPassportSession(
  accessToken: string,
): Promise<AuthUser | null> {
  try {
    const res = (await authControllerGetProfile({
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    })) as any;
    return sanitizeAuthUser(res);
  } catch (err: any) {
    const status = err?.response?.status ?? err?.status;
    if (!status || status >= 500) {
      throw err;
    }
    return null;
  }
}

export async function refreshPassportSession(): Promise<AuthSession | null> {
  try {
    const res = await refreshSessionSingleFlight();
    if (res?.accessToken && res?.user) {
      const sanitized = sanitizeAuthUser(res.user);
      if (sanitized) {
        return {
          accessToken: res.accessToken,
          user: sanitized,
        };
      }
    }
    return null;
  } catch (err: any) {
    const status = err?.response?.status ?? err?.status;
    if (!status || status >= 500) {
      throw err;
    }
    return null;
  }
}

export async function logoutPassportSession(): Promise<void> {
  try {
    await authControllerLogout();
  } catch {
    // Ignore network errors during logout
  }
}

export function getWorkspacePathForRole(
  role?: AuthUser['role'],
): '/admin' | '/portal' {
  return role === 'ADMIN' || role === 'AGENT' ? '/admin' : '/portal';
}

export function extractApiErrorMessage(
  err: unknown,
  fallbackMessage = 'Request failed.',
): string {
  return parseClientError(err, fallbackMessage).userMessage;
}

// ============================================================================
// 3. Badge Variant Mapping Helpers
// ============================================================================

export type PriorityBadgeVariant =
  | 'destructive'
  | 'warning'
  | 'secondary'
  | 'outline';

export type StatusBadgeVariant = 'success' | 'warning' | 'default' | 'destructive' | 'info';

export function getPriorityBadgeVariant(priority: string): PriorityBadgeVariant {
  switch (priority) {
    case 'URGENT':
      return 'destructive';
    case 'HIGH':
      return 'warning';
    case 'MEDIUM':
      return 'secondary';
    default:
      return 'outline';
  }
}

export function getStatusBadgeVariant(status: string): StatusBadgeVariant {
  switch (status) {
    case 'RESOLVED':
    case 'CLOSED':
      return 'success';
    case 'IN_PROGRESS':
      return 'warning';
    case 'NEEDS_INFO':
      return 'destructive';
    case 'OPEN':
      return 'info';
    default:
      return 'default';
  }
}

/**
 * Formats an uppercase snake_case or raw enum value into sentence case with only the first letter capitalized.
 * Example: 'IN_PROGRESS' -> 'In progress', 'TECHNICAL_SUPPORT' -> 'Technical support'
 */
export function formatEnumLabel(raw?: string | null): string {
  if (!raw) return '';
  const normalized = String(raw).trim().replace(/_/g, ' ').toLowerCase();
  if (normalized.length === 0) return '';
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

export type TagSkinVariant = 'submitted' | 'progress' | 'pending' | 'failed' | 'success' | 'neutral' | 'outline';

export interface TagMeta {
  variant: TagSkinVariant;
  label: string;
  iconName: string;
}

export function getStatusTagMeta(status: string): TagMeta {
  switch (status) {
    case 'OPEN':
      return { variant: 'submitted', label: 'Open', iconName: 'Send' };
    case 'IN_PROGRESS':
      return { variant: 'progress', label: 'In progress', iconName: 'Loader' };
    case 'NEEDS_INFO':
      return { variant: 'pending', label: 'Needs info', iconName: 'Eye' };
    case 'RESOLVED':
      return { variant: 'success', label: 'Resolved', iconName: 'BadgeCheck' };
    case 'CLOSED':
      return { variant: 'neutral', label: 'Closed', iconName: 'Clock' };
    default:
      return { variant: 'neutral', label: formatEnumLabel(status), iconName: 'HelpCircle' };
  }
}

export function getPriorityTagMeta(priority: string): TagMeta {
  switch (priority) {
    case 'URGENT':
      return { variant: 'failed', label: 'Urgent', iconName: 'AlertOctagon' };
    case 'HIGH':
      return { variant: 'pending', label: 'High', iconName: 'AlertTriangle' };
    case 'MEDIUM':
      return { variant: 'progress', label: 'Medium', iconName: 'SlidersHorizontal' };
    case 'LOW':
      return { variant: 'neutral', label: 'Low', iconName: 'ArrowDownCircle' };
    default:
      return { variant: 'neutral', label: formatEnumLabel(priority), iconName: 'CircleDot' };
  }
}

export function getDepartmentTagMeta(department: string): TagMeta {
  switch (department) {
    case 'TECHNICAL_SUPPORT':
      return { variant: 'submitted', label: 'Technical support', iconName: 'Wrench' };
    case 'GENERAL':
      return { variant: 'neutral', label: 'General', iconName: 'Layers' };
    default:
      return { variant: 'neutral', label: formatEnumLabel(department), iconName: 'Layers' };
  }
}

/**
 * Compact relative time formatter for timestamps (e.g. 'Just now', '5m ago', '2h ago', '3d ago').
 */
export function formatRelativeTime(dateInput?: string | number | Date | null): string {
  if (!dateInput) return '';
  const date = new Date(dateInput);
  const time = date.getTime();
  if (Number.isNaN(time)) return '';

  const diffMs = Date.now() - time;
  if (diffMs < 0) return 'Just now';

  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return 'Just now';

  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;

  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;

  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
}

// ============================================================================
// 4. Date, Timestamp, Timezone Auto-Detection & Byte Formatting Helpers
// ============================================================================

export function detectUserTimezone(): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (resolved && typeof resolved === 'string') {
      return resolved;
    }
  } catch {
    // Fallback to UTC when Intl timezone resolution is unavailable
  }
  return 'UTC';
}

export function getTimezoneOffsetLabel(
  timeZone: string = detectUserTimezone(),
  date: Date = new Date(),
): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'shortOffset',
    }).formatToParts(date);
    const tzPart = parts.find((p) => p.type === 'timeZoneName')?.value || 'GMT';
    return tzPart.replace(/^GMT/, 'UTC');
  } catch {
    return 'UTC';
  }
}

export function getTimezoneShortAbbr(
  timeZone: string = detectUserTimezone(),
  date: Date = new Date(),
): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'short',
    }).formatToParts(date);
    const tzPart = parts.find((p) => p.type === 'timeZoneName')?.value;
    if (tzPart) {
      return tzPart.replace(/^GMT/, 'UTC');
    }
  } catch {
    // Fallback to offset label
  }
  return getTimezoneOffsetLabel(timeZone, date);
}

export function getDetectedTimezoneInfo(date: Date = new Date()): {
  timeZone: string;
  abbr: string;
  offsetLabel: string;
  badgeLabel: string;
} {
  const timeZone = detectUserTimezone();
  const offsetLabel = getTimezoneOffsetLabel(timeZone, date);
  const abbr = getTimezoneShortAbbr(timeZone, date);
  return {
    timeZone,
    abbr,
    offsetLabel,
    badgeLabel: `${offsetLabel} / Local`,
  };
}

export const DISPLAY_TIMEZONE = detectUserTimezone();
export const DISPLAY_TIMEZONE_ABBR = getTimezoneShortAbbr(DISPLAY_TIMEZONE);
export const DISPLAY_TIMEZONE_LABEL = getDetectedTimezoneInfo().badgeLabel;

export function formatLastUpdatedTimestamp(
  dataUpdatedAt?: number | string | null,
  lastUpdatedAt?: string | null,
): string | null {
  let rawTimestamp: Date | null = null;
  if (typeof dataUpdatedAt === 'number' && dataUpdatedAt > 0) {
    rawTimestamp = new Date(dataUpdatedAt);
  } else if (typeof dataUpdatedAt === 'string' && dataUpdatedAt) {
    rawTimestamp = new Date(dataUpdatedAt);
  } else if (lastUpdatedAt) {
    rawTimestamp = new Date(lastUpdatedAt);
  }

  if (!rawTimestamp || Number.isNaN(rawTimestamp.getTime())) {
    return null;
  }

  const timeZone = detectUserTimezone();
  const abbr = getTimezoneShortAbbr(timeZone, rawTimestamp);
  const formatted = rawTimestamp.toLocaleString(undefined, {
    timeZone,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  return `${formatted} ${abbr}`;
}

export function formatTicketDateTime(isoString?: string | null): string {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  const timeZone = detectUserTimezone();
  const abbr = getTimezoneShortAbbr(timeZone, date);
  return `${date.toLocaleString(undefined, {
    timeZone,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })} ${abbr}`;
}

export function formatTicketDate(isoString?: string | null): string {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  const timeZone = detectUserTimezone();
  return date.toLocaleDateString(undefined, {
    timeZone,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatCommentTime(isoString?: string | null): string {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  const timeZone = detectUserTimezone();
  const abbr = getTimezoneShortAbbr(timeZone, date);
  const timeStr = date.toLocaleTimeString([], {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${timeStr} ${abbr}`;
}

export function formatTimeWithSeconds(isoString?: string | null): string {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  const timeZone = detectUserTimezone();
  const abbr = getTimezoneShortAbbr(timeZone, date);
  const timeStr = date.toLocaleTimeString([], {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  return `${timeStr} ${abbr}`;
}

function getDateKeyInTimezone(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/**
 * Formats a deadline into a human-friendly day and time in the user's detected timezone
 * (e.g., "Today · 5:00 PM", "Tomorrow · 10:30 AM", or "Tue, Nov 24 · 2:30 PM").
 */
export function formatTargetResolutionDate(isoString?: string | null): string {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';

  const timeZone = detectUserTimezone();
  const now = new Date();
  const todayKey = getDateKeyInTimezone(now, timeZone);
  const tomorrowDate = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const tomorrowKey = getDateKeyInTimezone(tomorrowDate, timeZone);
  const targetKey = getDateKeyInTimezone(date, timeZone);

  const timePart = date.toLocaleTimeString([], {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
  });

  if (targetKey === todayKey) {
    return `Today · ${timePart}`;
  }
  if (targetKey === tomorrowKey) {
    return `Tomorrow · ${timePart}`;
  }

  const sameYear = targetKey.slice(0, 4) === todayKey.slice(0, 4);
  const dayPart = date.toLocaleDateString('en-US', {
    timeZone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });

  return `${dayPart} · ${timePart}`;
}

export function formatByteSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

// ============================================================================
// 5. Ticket Filtering (Including ID Search), KPI Calculation & Display Helpers
// ============================================================================

export interface TicketKpiSummary {
  total: number;
  open: number;
  inProgress: number;
  needsInfo: number;
  urgentHigh: number;
  resolvedClosed: number;
  csatAverage: number | null;
  csatCount: number;
}

/**
 * Filters tickets by status, priority, and free-text query matching
 * Ticket ID (with or without leading `#`), title, description, or creator name/email.
 */
export function filterTickets(
  tickets: Ticket[],
  statusFilter = 'ALL',
  priorityFilter = 'ALL',
  searchQuery = '',
  departmentFilter = 'ALL',
): Ticket[] {
  const normalizedQuery = (searchQuery || '').trim().toLowerCase();
  const idQuery = normalizedQuery.replace(/^#/, '');

  return tickets.filter((ticket) => {
    if (statusFilter !== 'ALL' && ticket.status !== statusFilter) return false;
    if (priorityFilter !== 'ALL' && ticket.priority !== priorityFilter) return false;
    if (departmentFilter !== 'ALL' && (ticket.department || 'TECHNICAL_SUPPORT') !== departmentFilter) {
      return false;
    }
    if (normalizedQuery) {
      const matchId =
        idQuery.length > 0 && ticket.id.toLowerCase().includes(idQuery);
      const matchTitle = ticket.title.toLowerCase().includes(normalizedQuery);
      const matchDesc = ticket.description.toLowerCase().includes(normalizedQuery);
      const matchAuthor = ticket.creator?.fullName
        ?.toLowerCase()
        .includes(normalizedQuery);
      const matchEmail = ticket.creator?.email
        ?.toLowerCase()
        .includes(normalizedQuery);
      if (!matchId && !matchTitle && !matchDesc && !matchAuthor && !matchEmail) {
        return false;
      }
    }
    return true;
  });
}

export function computeTicketKpis(tickets: Ticket[]): TicketKpiSummary {
  const ratedTickets = tickets.filter(
    (t) => typeof t.csatRating === 'number' && t.csatRating > 0,
  );
  const csatSum = ratedTickets.reduce((sum, t) => sum + (t.csatRating || 0), 0);
  const csatAverage =
    ratedTickets.length > 0 ? Number((csatSum / ratedTickets.length).toFixed(1)) : null;

  return {
    total: tickets.length,
    open: tickets.filter((t) => t.status === 'OPEN').length,
    inProgress: tickets.filter((t) => t.status === 'IN_PROGRESS').length,
    needsInfo: tickets.filter((t) => t.status === 'NEEDS_INFO').length,
    urgentHigh: tickets.filter(
      (t) => t.priority === 'URGENT' || t.priority === 'HIGH',
    ).length,
    resolvedClosed: tickets.filter(
      (t) => t.status === 'RESOLVED' || t.status === 'CLOSED',
    ).length,
    csatAverage,
    csatCount: ratedTickets.length,
  };
}

export function formatShortTicketId(id?: string): string {
  const trimmed = id?.trim();
  return `#${trimmed ? trimmed.slice(-8) : 'new'}`;
}

export function resolveTicketAssigneeId(ticket?: Partial<Ticket> | null): string {
  if (!ticket) return '';
  return ticket.assigneeId || ticket.assignee?.id || '';
}

export function computeAgentTicketCounts(
  tickets: Ticket[],
  agentId: string,
): { activeCount: number; resolvedCount: number } {
  let activeCount = 0;
  let resolvedCount = 0;

  for (const ticket of tickets) {
    if (resolveTicketAssigneeId(ticket) !== agentId) continue;
    if (ticket.status === 'RESOLVED' || ticket.status === 'CLOSED') {
      resolvedCount += 1;
    } else {
      activeCount += 1;
    }
  }

  return { activeCount, resolvedCount };
}

export type AdminQueueDisplayState = 'skeleton' | 'empty' | 'list';

export function resolveAdminQueueDisplayState({
  isLoading,
  isFetching,
  ticketCount,
}: {
  isLoading: boolean;
  isFetching: boolean;
  ticketCount: number;
}): AdminQueueDisplayState {
  if (isLoading || (isFetching && ticketCount === 0)) {
    return 'skeleton';
  }
  if (!isLoading && !isFetching && ticketCount === 0) {
    return 'empty';
  }
  return 'list';
}

export interface ParsedTimelineComment {
  kind:
    | 'FOLLOW_UP'
    | 'CUSTOMER_REPLY'
    | 'AMENDMENT'
    | 'REOPENED'
    | 'CONFIRMED'
    | 'CANCELLED'
    | 'HANDOFF'
    | 'OVERRIDE'
    | 'ADMIN_CLOSED'
    | 'NOTE';
  badgeLabel: string;
  cleanText: string;
}

export function parseTimelineComment(content: string): ParsedTimelineComment {
  const trimmed = (content || '').trim();
  if (trimmed.startsWith('[FOLLOW-UP REQUESTED]')) {
    return {
      kind: 'FOLLOW_UP',
      badgeLabel: 'Follow-up',
      cleanText:
        trimmed.replace(/^\[FOLLOW-UP REQUESTED\]\s*/i, '').trim() ||
        'Additional details or screenshot requested.',
    };
  }
  if (trimmed.startsWith('[CUSTOMER REPLY]')) {
    return {
      kind: 'CUSTOMER_REPLY',
      badgeLabel: 'Customer reply',
      cleanText:
        trimmed.replace(/^\[CUSTOMER REPLY\]\s*/i, '').trim() ||
        'Added follow-up reply.',
    };
  }
  if (trimmed.startsWith('[CUSTOMER AMENDMENT]')) {
    return {
      kind: 'AMENDMENT',
      badgeLabel: 'Details amended',
      cleanText:
        trimmed.replace(/^\[CUSTOMER AMENDMENT\]\s*/i, '').trim() ||
        'Submitted updated details.',
    };
  }
  if (trimmed.startsWith('[CUSTOMER RE-OPEN]')) {
    return {
      kind: 'REOPENED',
      badgeLabel: 'Reopened',
      cleanText:
        trimmed.replace(/^\[CUSTOMER RE-OPEN\]\s*/i, '').trim() ||
        'Ticket reopened by customer.',
    };
  }
  if (trimmed.startsWith('[CUSTOMER CONFIRMATION]')) {
    return {
      kind: 'CONFIRMED',
      badgeLabel: 'Confirmed',
      cleanText:
        trimmed.replace(/^\[CUSTOMER CONFIRMATION\]\s*/i, '').trim() ||
        'Customer confirmed resolution.',
    };
  }
  if (trimmed.startsWith('[CUSTOMER CANCELLED]')) {
    return {
      kind: 'CANCELLED',
      badgeLabel: 'Cancelled',
      cleanText:
        trimmed.replace(/^\[CUSTOMER CANCELLED\]\s*/i, '').trim() ||
        'Ticket cancelled by customer.',
    };
  }
  if (trimmed.startsWith('[HANDOFF]')) {
    return {
      kind: 'HANDOFF',
      badgeLabel: 'Handoff',
      cleanText:
        trimmed.replace(/^\[HANDOFF\]\s*/i, '').trim() ||
        'Ticket handed off for reassignment.',
    };
  }
  if (trimmed.startsWith('[ESCALATION OVERRIDE]')) {
    return {
      kind: 'OVERRIDE',
      badgeLabel: 'Override',
      cleanText:
        trimmed.replace(/^\[ESCALATION OVERRIDE\]\s*/i, '').trim() ||
        'Priority escalation overridden by admin.',
    };
  }
  if (trimmed.startsWith('[ADMIN CLOSED]')) {
    return {
      kind: 'ADMIN_CLOSED',
      badgeLabel: 'Admin closed',
      cleanText:
        trimmed.replace(/^\[ADMIN CLOSED\]\s*/i, '').trim() ||
        'Ticket closed by administrator.',
    };
  }
  return {
    kind: 'NOTE',
    badgeLabel: 'Support Note',
    cleanText: trimmed,
  };
}

export function countTicketAttachments(ticket: Ticket): number {
  let total = ticket.hasAttachment ? 1 : 0;
  if (Array.isArray(ticket.comments)) {
    for (const c of ticket.comments) {
      if (c.hasAttachment) total += 1;
    }
  }
  return total;
}

export interface TicketSlaStatus {
  label: string;
  isBreached: boolean;
  isResolved: boolean;
  hasSla: boolean;
  isMet: boolean;
  isPaused: boolean;
  isWarning: boolean;
  remainingFormatted: string;
  targetDueAtIso: string | null;
  firstResponseDueAtIso: string | null;
  targetResolutionText: string;
  firstResponseText: string | null;
  healthPercent: number;
  urgencyScore: number;
}

function formatDurationShort(ms: number): string {
  const absMs = Math.abs(ms);
  const totalMinutes = Math.max(1, Math.ceil(absMs / 60000));
  if (totalMinutes < 60) {
    return `${totalMinutes}m`;
  }
  const totalHours = Math.ceil(absMs / (60 * 60 * 1000));
  if (totalHours < 24) {
    return `${totalHours}h`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

export function computeTicketSlaStatus(ticket: Ticket): TicketSlaStatus {
  const targetHours = SLA_TARGET_HOURS_BY_PRIORITY[ticket.priority] ?? 24;
  const createdMs = new Date(ticket.createdAt).getTime();
  const priorityWeight =
    ticket.priority === 'URGENT'
      ? 400
      : ticket.priority === 'HIGH'
        ? 300
        : ticket.priority === 'MEDIUM'
          ? 200
          : 100;

  const rawDueIso: string | null =
    ticket.resolutionDueAt ||
    (!Number.isNaN(createdMs)
      ? new Date(createdMs + targetHours * 60 * 60 * 1000).toISOString()
      : null);

  const firstRespDueIso: string | null = ticket.firstResponseDueAt || null;
  const firstResponseText = ticket.firstRespondedAt
    ? `First reply sent ${formatTargetResolutionDate(ticket.firstRespondedAt)}`
    : firstRespDueIso
      ? new Date(firstRespDueIso).getTime() <= Date.now()
        ? 'First reply overdue'
        : `First reply by ${formatTargetResolutionDate(firstRespDueIso)}`
      : null;

  const isCancelled = Boolean(
    ticket.comments?.some((c) => c.content?.startsWith('[CUSTOMER CANCELLED]')),
  );

  if (isCancelled) {
    return {
      label: 'Cancelled by customer',
      isBreached: false,
      isResolved: true,
      hasSla: false,
      isMet: false,
      isPaused: false,
      isWarning: false,
      remainingFormatted: 'Cancelled',
      targetDueAtIso: rawDueIso,
      firstResponseDueAtIso: firstRespDueIso,
      targetResolutionText: 'Cancelled',
      firstResponseText: null,
      healthPercent: 0,
      urgencyScore: 0,
    };
  }

  if (ticket.status === 'RESOLVED' || ticket.status === 'CLOSED') {
    const resolvedAtMs = ticket.resolvedAt ? new Date(ticket.resolvedAt).getTime() : NaN;
    const dueMs = rawDueIso ? new Date(rawDueIso).getTime() : NaN;
    const wasResolutionBreached =
      Boolean(ticket.resolutionBreachedAt) ||
      (!Number.isNaN(resolvedAtMs) && !Number.isNaN(dueMs) && resolvedAtMs > dueMs);

    const resolvedAtText = ticket.resolvedAt
      ? `Resolved ${formatTargetResolutionDate(ticket.resolvedAt)}`
      : 'Resolved';

    if (wasResolutionBreached) {
      return {
        label: `Resolved after SLA target (${targetHours}h target)`,
        isBreached: true,
        isResolved: true,
        hasSla: true,
        isMet: false,
        isPaused: false,
        isWarning: false,
        remainingFormatted: 'Resolved late',
        targetDueAtIso: rawDueIso,
        firstResponseDueAtIso: firstRespDueIso,
        targetResolutionText: `${resolvedAtText} (past SLA)`,
        firstResponseText,
        healthPercent: 100,
        urgencyScore: 0,
      };
    }

    return {
      label: `SLA Met (${targetHours}h target)`,
      isBreached: false,
      isResolved: true,
      hasSla: true,
      isMet: true,
      isPaused: false,
      isWarning: false,
      remainingFormatted: 'Met',
      targetDueAtIso: rawDueIso,
      firstResponseDueAtIso: firstRespDueIso,
      targetResolutionText: resolvedAtText,
      firstResponseText,
      healthPercent: 100,
      urgencyScore: 0,
    };
  }

  if (ticket.status === 'NEEDS_INFO') {
    return {
      label: `SLA Paused (${targetHours}h target)`,
      isBreached: false,
      isResolved: false,
      hasSla: true,
      isMet: false,
      isPaused: true,
      isWarning: false,
      remainingFormatted: 'Paused',
      targetDueAtIso: rawDueIso,
      firstResponseDueAtIso: firstRespDueIso,
      targetResolutionText: 'Paused — awaiting reply',
      firstResponseText,
      healthPercent: 50,
      urgencyScore: priorityWeight * 0.25,
    };
  }

  const deadlineMs = rawDueIso ? new Date(rawDueIso).getTime() : Number.NaN;

  if (Number.isNaN(deadlineMs)) {
    return {
      label: `${targetHours}h SLA`,
      isBreached: false,
      isResolved: false,
      hasSla: true,
      isMet: false,
      isPaused: false,
      isWarning: false,
      remainingFormatted: `${targetHours}h`,
      targetDueAtIso: null,
      firstResponseDueAtIso: firstRespDueIso,
      targetResolutionText: `${targetHours}h target window`,
      firstResponseText,
      healthPercent: 20,
      urgencyScore: priorityWeight,
    };
  }

  const nowMs = Date.now();
  const isServerBreached = Boolean(
    ticket.resolutionBreachedAt || ticket.firstResponseBreachedAt,
  );
  const remainingMs = deadlineMs - nowMs;
  const formattedDueDay = formatTargetResolutionDate(rawDueIso);

  if (isServerBreached || remainingMs <= 0) {
    const overdueStr =
      remainingMs <= 0
        ? formatDurationShort(remainingMs)
        : '1h';
    return {
      label: `SLA Breached (${overdueStr} overdue)`,
      isBreached: true,
      isResolved: false,
      hasSla: true,
      isMet: false,
      isPaused: false,
      isWarning: false,
      remainingFormatted: `${overdueStr} overdue`,
      targetDueAtIso: rawDueIso,
      firstResponseDueAtIso: firstRespDueIso,
      targetResolutionText: formattedDueDay
        ? `Past target (${formattedDueDay})`
        : 'Past target deadline',
      firstResponseText,
      healthPercent: 100,
      urgencyScore: 10000 + priorityWeight + Math.min(5000, Math.abs(remainingMs) / 60000),
    };
  }

  const remainingShort = formatDurationShort(remainingMs);
  const remainingHours = Math.ceil(remainingMs / (60 * 60 * 1000));
  const totalSpanMs = Math.max(
    60 * 60 * 1000,
    !Number.isNaN(createdMs) ? deadlineMs - createdMs : targetHours * 60 * 60 * 1000,
  );
  const elapsedPercent = Math.min(
    99,
    Math.max(4, Math.round(((totalSpanMs - remainingMs) / totalSpanMs) * 100)),
  );

  const isServerWarning = Boolean(
    ticket.resolutionWarnedAt || ticket.firstResponseWarnedAt,
  );
  const isWarning =
    isServerWarning ||
    elapsedPercent >= 75 ||
    remainingHours <= Math.max(1, Math.floor(targetHours * 0.25));

  const hoursUntilDeadline = Math.max(0.1, remainingMs / (60 * 60 * 1000));
  const urgencyScore =
    (isWarning ? 2000 : 500) +
    priorityWeight +
    Math.max(0, 1000 / hoursUntilDeadline);

  return {
    label: `SLA: ${remainingShort} left`,
    isBreached: false,
    isResolved: false,
    hasSla: true,
    isMet: false,
    isPaused: false,
    isWarning,
    remainingFormatted: remainingShort,
    targetDueAtIso: rawDueIso,
    firstResponseDueAtIso: firstRespDueIso,
    targetResolutionText: formattedDueDay
      ? `Target ${formattedDueDay}`
      : `${remainingShort} left`,
    firstResponseText,
    healthPercent: elapsedPercent,
    urgencyScore,
  };
}

/**
 * Sorts tickets so the most urgent SLA-risk and highest-priority items appear first.
 */
export function sortTicketsByUrgency(tickets: Ticket[]): Ticket[] {
  return [...tickets].sort((a, b) => {
    const scoreDiff =
      computeTicketSlaStatus(b).urgencyScore -
      computeTicketSlaStatus(a).urgencyScore;
    if (Math.abs(scoreDiff) > 0.01) {
      return scoreDiff;
    }
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}

// ============================================================================
// 6. Image Attachment Compression, In-Transit AES-256-GCM Encryption & On-Demand Decryption
// ============================================================================

export interface EncryptedAttachmentPayload {
  ciphertext?: string;
  iv?: string;
  storageType?: 'BASE64' | 'S3';
  storageKey?: string;
  bucket?: string;
  fileName: string;
  mimeType: string;
  originalSize: number;
  compressedSize?: number;
}

/**
 * Validates that a decrypted data URL represents a safe image scheme (data:image/... or blob:),
 * preventing script/payload execution or dangerous URI schemes (javascript:, data:text/html, etc.).
 */
export function isSafeImageDataUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  return trimmed.startsWith('data:image/') || trimmed.startsWith('blob:');
}

export interface DecryptedAttachmentResult {
  ticketId: string;
  fileName: string;
  mimeType: string;
  originalSize: number;
  dataUrl: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return window.btoa(binary);
}

/**
 * Downscales and compresses an image file on an offscreen HTML5 canvas (WebP/JPEG)
 * before encrypting it in-transit with AES-256-GCM via the Web Crypto API.
 */
async function compressImageToDataUrl(
  file: File,
): Promise<{ dataUrl: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const maxDim = 1280;
        let width = img.width;
        let height = img.height;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({
            dataUrl: String(reader.result),
            mimeType: file.type || 'image/png',
          });
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const targetMime = 'image/webp';
        const compressedDataUrl = canvas.toDataURL(targetMime, 0.8);
        resolve({
          dataUrl: compressedDataUrl,
          mimeType: compressedDataUrl.startsWith('data:image/webp')
            ? 'image/webp'
            : file.type || 'image/jpeg',
        });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Downscales and compresses an image file on an offscreen HTML5 canvas (WebP/JPEG),
 * then streams it over TLS to `POST /tickets/attachments/upload-sealed` for
 * server-only per-object HKDF-SHA256 AES-256-GCM sealing (`TSENC2`).
 */
export async function compressAndEncryptImageFile(
  file: File,
): Promise<EncryptedAttachmentPayload> {
  const { dataUrl, mimeType } = await compressImageToDataUrl(file);
  const commaIdx = dataUrl.indexOf(',');
  const base64Payload =
    commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : window.btoa(dataUrl);

  try {
    const sealedRes = (await storageControllerUploadSealed({
      fileName: file.name,
      mimeType,
      data: base64Payload,
    })) as any;

    return {
      storageType: 'S3',
      storageKey: sealedRes.storageKey,
      bucket: sealedRes.bucket,
      fileName: file.name,
      mimeType,
      originalSize: file.size,
      compressedSize:
        sealedRes.fileSize ?? Math.ceil((base64Payload.length * 3) / 4),
    };
  } catch (err: any) {
    const status = err?.response?.status;
    if (status === 503) {
      throw new Error(UPLOADS_DISABLED_MESSAGE);
    }
    throw new Error('Failed to upload attachment.');
  }
}

async function resolveAndDecryptAttachment(
  res: any,
  ticketId: string,
  errorContext: string,
  signal?: AbortSignal,
): Promise<DecryptedAttachmentResult> {
  const { fileName, mimeType, originalSize } = res;

  if (typeof res?.dataUrl === 'string') {
    if (!isSafeImageDataUrl(res.dataUrl)) {
      throw new Error(`Unsealed ${errorContext} contains an invalid or unsafe media format`);
    }
    return {
      ticketId,
      fileName,
      mimeType,
      originalSize,
      dataUrl: res.dataUrl,
    };
  }

  if (res?.storageType === 'S3' && res?.storageKey) {
    try {
      const buffer = (await storageControllerUnsealAttachment(
        { key: res.storageKey },
        { responseType: 'arraybuffer' as any, signal },
        signal,
      )) as unknown as ArrayBuffer;

      const bytes = new Uint8Array(buffer);
      let dataUrl: string;
      const decodedPrefix = new TextDecoder().decode(bytes.subarray(0, 11));
      if (decodedPrefix.startsWith('data:image/')) {
        dataUrl = new TextDecoder().decode(bytes);
      } else {
        const safeMime =
          typeof mimeType === 'string' && mimeType.startsWith('image/')
            ? mimeType
            : 'image/webp';
        dataUrl = `data:${safeMime};base64,${bytesToBase64(bytes)}`;
      }

      if (!isSafeImageDataUrl(dataUrl)) {
        throw new Error(`Unsealed ${errorContext} contains an invalid or unsafe media format`);
      }

      return {
        ticketId,
        fileName,
        mimeType,
        originalSize,
        dataUrl,
      };
    } catch (err: any) {
      if (signal?.aborted || err?.name === 'AbortError' || err?.code === 'ERR_CANCELED') {
        throw new DOMException('Aborted', 'AbortError');
      }
      throw new Error(`Unable to retrieve ${errorContext}`);
    }
  }

  throw new Error(`Unable to retrieve ${errorContext}`);
}

/**
 * Requests on-demand attachment data from `GET /tickets/:id/attachment`
 * (resolving presigned S3 download or API stream) and decrypts the AES-256-GCM payload in the browser.
 */
export async function fetchAndDecryptTicketAttachment(
  ticketId: string,
  signal?: AbortSignal,
): Promise<DecryptedAttachmentResult> {
  const res = (await ticketsControllerGetAttachment(ticketId, { signal }, signal)) as any;
  return resolveAndDecryptAttachment(res, ticketId, 'attachment payload', signal);
}

export async function fetchAndDecryptCommentAttachment(
  ticketId: string,
  commentId: string,
  signal?: AbortSignal,
): Promise<DecryptedAttachmentResult> {
  const res = (await ticketsControllerGetCommentAttachment(ticketId, commentId, { signal }, signal)) as any;
  return resolveAndDecryptAttachment(res, ticketId, 'comment attachment payload', signal);
}

// ============================================================================
// 10. In-App Notifications & Canned Responses
// ============================================================================

export interface AppNotification {
  id: string;
  userId: string;
  ticketId: string;
  type:
    | 'TICKET_CREATED'
    | 'TICKET_FOLLOW_UP_REQUESTED'
    | 'TICKET_CUSTOMER_AMENDED'
    | 'TICKET_NOTE_POSTED'
    | 'TICKET_ASSIGNED'
    | 'TICKET_STATUS_CHANGED'
    | 'SLA_WARNING'
    | 'SLA_BREACHED';
  title: string;
  message: string;
  read: boolean;
  readAt?: string | null;
  createdAt: string;
}

export interface NotificationListResponse {
  notifications: AppNotification[];
  unreadCount: number;
}

export function formatNotificationTime(isoString: string): string {
  try {
    const diffMs = Date.now() - new Date(isoString).getTime();
    const diffSec = Math.floor(diffMs / 1000);
    if (diffSec < 60) return 'Just now';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    const diffDays = Math.floor(diffHr / 24);
    return `${diffDays}d ago`;
  } catch {
    return 'Recent';
  }
}

export function getNotificationBadge(type: AppNotification['type']): {
  label: string;
  badgeClass: string;
} {
  switch (type) {
    case 'TICKET_CREATED':
      return {
        label: 'NEW TICKET',
        badgeClass: 'border-spruce-400/40 bg-spruce-400/15 text-spruce-300 font-bold',
      };
    case 'TICKET_FOLLOW_UP_REQUESTED':
      return {
        label: 'NEEDS INFO',
        badgeClass: 'border-amber-500/40 bg-amber-500/15 text-amber-300 font-bold',
      };
    case 'TICKET_CUSTOMER_AMENDED':
      return {
        label: 'CUSTOMER',
        badgeClass: 'border-spruce-400/40 bg-spruce-400/15 text-spruce-300 font-bold',
      };
    case 'TICKET_NOTE_POSTED':
      return {
        label: 'NOTE',
        badgeClass: 'border-purple-500/40 bg-purple-500/15 text-purple-300 font-bold',
      };
    case 'TICKET_ASSIGNED':
      return {
        label: 'ASSIGNED',
        badgeClass: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 font-bold',
      };
    case 'SLA_WARNING':
      return {
        label: 'SLA RISK',
        badgeClass: 'border-amber-500/40 bg-amber-500/15 text-amber-300 font-bold',
      };
    case 'SLA_BREACHED':
      return {
        label: 'SLA BREACH',
        badgeClass: 'border-rose-500/40 bg-rose-500/15 text-rose-300 font-bold',
      };
    case 'TICKET_STATUS_CHANGED':
    default:
      return {
        label: 'STATUS',
        badgeClass: 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300 font-bold',
      };
  }
}

export interface CannedResponseTemplate {
  id: string;
  category: string;
  label: string;
  content: string;
  isSystem?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface CannedResponseInterpolationContext {
  customerName?: string | null;
  ticketId?: string | null;
  ticketTitle?: string | null;
  agentName?: string | null;
}

/**
 * Replaces dynamic variables in canned response templates:
 * - {{customer_name}}: Ticket author or customer name
 * - {{ticket_id}}: Formatted ticket ID
 * - {{ticket_title}}: Ticket title
 * - {{agent_name}}: Current staff member's name
 */
export function interpolateCannedResponse(
  content: string,
  context?: CannedResponseInterpolationContext,
): string {
  if (!content) return '';
  if (!context) return content;

  const customerName = context.customerName?.trim() || 'Customer';
  const ticketId = context.ticketId
    ? context.ticketId.startsWith('#')
      ? context.ticketId
      : formatShortTicketId(context.ticketId)
    : '#TICKET';
  const ticketTitle = context.ticketTitle?.trim() || 'your support request';
  const agentName = context.agentName?.trim() || 'IT Support Team';

  return content
    .replace(/\{\{\s*customer_name\s*\}\}/gi, customerName)
    .replace(/\{\{\s*ticket_id\s*\}\}/gi, ticketId)
    .replace(/\{\{\s*ticket_title\s*\}\}/gi, ticketTitle)
    .replace(/\{\{\s*agent_name\s*\}\}/gi, agentName);
}

export const CANNED_RESPONSES: CannedResponseTemplate[] = [
  {
    id: 'power-cycle',
    category: 'Troubleshooting',
    label: 'Hardware Power Cycle',
    content:
      'Hello {{customer_name}},\n\nPlease perform a full power cycle on your device: shut down the system, disconnect the power cable for 30 seconds, reconnect, and restart. Please confirm if ticket {{ticket_id}} persists after reboot.',
    isSystem: true,
  },
  {
    id: 'vpn-dns',
    category: 'Troubleshooting',
    label: 'VPN & DNS Cache Flush',
    content:
      'Hello {{customer_name}},\n\nPlease disconnect from the corporate VPN, open Command Prompt or Terminal, execute "ipconfig /flushdns" (or "sudo dscacheutil -flushcache" on macOS), and reconnect. Let us know if internal services are accessible.',
    isSystem: true,
  },
  {
    id: 'browser-cache',
    category: 'Troubleshooting',
    label: 'Clear Browser Cache & Cookies',
    content:
      'Please clear your browser cookies and cached images/files (or try in a private/incognito browsing window). Afterwards, refresh the page to see if the issue with "{{ticket_title}}" clears.',
    isSystem: true,
  },
  {
    id: 'req-screenshot',
    category: 'Information Request',
    label: 'Request Screenshot / Error Log',
    content:
      'Hello {{customer_name}},\n\nCould you please attach a full-screen screenshot showing the exact error message or dialogue for ticket {{ticket_id}}, along with the browser console log (F12 > Console tab) if applicable?',
    isSystem: true,
  },
  {
    id: 'req-reproduction',
    category: 'Information Request',
    label: 'Request Step-by-Step Reproduction',
    content:
      'To help us isolate the root cause of "{{ticket_title}}", could you share the exact steps to reproduce this behavior (e.g., URL visited, buttons clicked, expected vs actual outcome)?',
    isSystem: true,
  },
  {
    id: 'escalate-tier2',
    category: 'Status & Escalation',
    label: 'Escalate to Tier 2 Engineering',
    content:
      'Hello {{customer_name}},\n\nTicket {{ticket_id}} has been escalated to Tier 2 Infrastructure & Backend Engineering for detailed telemetry and log analysis. We will follow up with an update within 4 hours.\n\nBest regards,\n{{agent_name}}',
    isSystem: true,
  },
  {
    id: 'vendor-ticket',
    category: 'Status & Escalation',
    label: 'Upstream Vendor / Provider Escalation',
    content:
      'We have opened an urgent upstream support incident with the service provider regarding ticket {{ticket_id}}. We are monitoring the vendor SLA and will update you as soon as new status is reported.',
    isSystem: true,
  },
  {
    id: 'resolution-applied',
    category: 'Resolution',
    label: 'Resolution Applied / Verification',
    content:
      'Hello {{customer_name}},\n\nWe have applied the configuration fix for "{{ticket_title}}". Please verify normal operation and let us know if everything is functioning as expected!\n\nBest regards,\n{{agent_name}}',
    isSystem: true,
  },
  {
    id: 'resolution-closing',
    category: 'Resolution',
    label: 'Issue Resolved / Ready to Close',
    content:
      'The reported issue on ticket {{ticket_id}} has been diagnosed and resolved. If no further issues occur, you may confirm resolution in the customer portal. Feel free to reply if you need any further assistance!\n\nThank you,\n{{agent_name}}',
    isSystem: true,
  },
];
