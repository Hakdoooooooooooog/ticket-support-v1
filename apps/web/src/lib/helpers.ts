import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { Ticket } from '@components/ticket-list';
import {
  storageControllerPresignUpload,
  storageControllerUploadFallback,
  storageControllerStreamAttachment,
} from '../api/endpoints/storage/storage';
import {
  authControllerGetProfile,
  authControllerLogout,
} from '../api/endpoints/authentication/authentication';
import { refreshSessionSingleFlight } from './api-client';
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

const RAW_OPAQUE_FIELDS = new Set([
  'password',
  'passwordHash',
  'ciphertext',
  'iv',
  'accessToken',
  'attachmentCompressed',
  'html',
  'rawHtml',
  'emailHtml',
  'smtpFrom',
  'smtpPass',
  'sendgridApiKey',
  'turnstileSecretKey',
  'body',
]);

/**
 * Sanitizes a user or API string by stripping control characters, <script>/<style> blocks,
 * HTML tags, dangerous URI schemes, and inline DOM event handlers.
 */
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

const AUTH_STORAGE_KEY = 'ts_auth_s';
const VAULT_SALT = 'ts_sec_k9u28_v1';

function encodeSessionVault(session: AuthSession): string {
  try {
    const payload = JSON.stringify({
      t: session.accessToken,
      // Minimal non-PII identity (id and role only, email and fullName omitted)
      u: {
        id: session.user.id,
        role: session.user.role,
      },
      ts: Date.now(),
    });
    let masked = '';
    for (let i = 0; i < payload.length; i++) {
      masked += String.fromCharCode(payload.charCodeAt(i) ^ VAULT_SALT.charCodeAt(i % VAULT_SALT.length));
    }
    return `sec_v1:${btoa(masked)}`;
  } catch {
    return '';
  }
}

function decodeSessionVault(vaultStr: string): AuthSession | null {
  try {
    if (!vaultStr) return null;
    let rawStr = vaultStr;
    if (vaultStr.startsWith('sec_v1:')) {
      const base64Data = vaultStr.slice(7);
      const decoded = atob(base64Data);
      let unmasked = '';
      for (let i = 0; i < decoded.length; i++) {
        unmasked += String.fromCharCode(decoded.charCodeAt(i) ^ VAULT_SALT.charCodeAt(i % VAULT_SALT.length));
      }
      rawStr = unmasked;
    }
    const parsed = JSON.parse(rawStr);
    if (parsed?.t && parsed?.u?.id) {
      return {
        accessToken: parsed.t,
        user: {
          id: String(parsed.u.id),
          email: String(parsed.u.email || ''),
          fullName: String(parsed.u.fullName || ''),
          role: parsed.u.role || 'CUSTOMER',
        },
      };
    }
    if (parsed?.accessToken && parsed?.user) {
      const sanitized = sanitizeAuthUser(parsed.user);
      if (!sanitized) return null;
      return {
        accessToken: parsed.accessToken,
        user: sanitized,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function getStoredSession(): AuthSession | null {
  if (typeof window === 'undefined') return null;
  try {
    // 1. Check tab-isolated sessionStorage first to prevent cross-session bleeding
    const sessionRaw = window.sessionStorage.getItem(AUTH_STORAGE_KEY);
    if (sessionRaw) {
      const session = decodeSessionVault(sessionRaw);
      if (session) return session;
    }

    // 2. Fall back to localStorage for cross-tab or initial boot
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const session = decodeSessionVault(raw);
    if (session) {
      // Initialize this tab's sessionStorage from localStorage
      window.sessionStorage.setItem(AUTH_STORAGE_KEY, raw);
      if (raw.startsWith('{')) {
        setStoredSession(session);
      }
      return session;
    }
    return null;
  } catch {
    return null;
  }
}

export function setStoredSession(session: AuthSession): void {
  if (typeof window === 'undefined') return;
  const sanitizedUser = sanitizeAuthUser(session.user);
  if (!sanitizedUser) return;
  const vault = encodeSessionVault({
    accessToken: session.accessToken,
    user: sanitizedUser,
  });
  if (vault) {
    try {
      window.sessionStorage.setItem(AUTH_STORAGE_KEY, vault);
      window.localStorage.setItem(AUTH_STORAGE_KEY, vault);
    } catch {}
  }
}

export function clearStoredSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(AUTH_STORAGE_KEY);
    window.sessionStorage.removeItem('ts_auth');
    window.sessionStorage.removeItem('ts_admin');
    window.sessionStorage.removeItem('ts_tickets');
    window.localStorage.removeItem(AUTH_STORAGE_KEY);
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
  } catch {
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
  } catch {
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
  fallbackMessage = 'An unexpected error occurred',
): string {
  const apiErr = (
    err as {
      response?: {
        data?: { message?: string; errors?: Array<{ message: string }> };
      };
    }
  )?.response?.data;
  if (apiErr?.errors && Array.isArray(apiErr.errors)) {
    return apiErr.errors.map((e) => e.message).join('. ');
  }
  return apiErr?.message || fallbackMessage;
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
// 4. Date, Timestamp & Byte Formatting Helpers
// ============================================================================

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

  return rawTimestamp.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatTicketDateTime(isoString: string): string {
  return new Date(isoString).toLocaleString();
}

export function formatTicketDate(isoString: string): string {
  return new Date(isoString).toLocaleDateString();
}

export function formatCommentTime(isoString: string): string {
  return new Date(isoString).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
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
  return `#${id?.slice(0, 8) || 'new'}`;
}

export function resolveTicketAssigneeId(ticket?: Partial<Ticket> | null): string {
  if (!ticket) return '';
  return ticket.assigneeId || ticket.assignee?.id || '';
}

export interface ParsedTimelineComment {
  kind: 'FOLLOW_UP' | 'AMENDMENT' | 'NOTE';
  badgeLabel: string;
  cleanText: string;
}

export function parseTimelineComment(content: string): ParsedTimelineComment {
  const trimmed = (content || '').trim();
  if (trimmed.startsWith('[FOLLOW-UP REQUESTED]')) {
    return {
      kind: 'FOLLOW_UP',
      badgeLabel: 'Follow-Up Requested',
      cleanText:
        trimmed.replace(/^\[FOLLOW-UP REQUESTED\]\s*/i, '').trim() ||
        'Additional details or screenshot requested.',
    };
  }
  if (trimmed.startsWith('[CUSTOMER AMENDMENT]')) {
    return {
      kind: 'AMENDMENT',
      badgeLabel: 'Customer Follow-Up / Amendment',
      cleanText:
        trimmed.replace(/^\[CUSTOMER AMENDMENT\]\s*/i, '').trim() ||
        'Submitted updated details.',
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
}

export function computeTicketSlaStatus(ticket: Ticket): TicketSlaStatus {
  const slaHoursByPriority: Record<Ticket['priority'], number> = {
    URGENT: 2,
    HIGH: 8,
    MEDIUM: 24,
    LOW: 72,
  };
  const targetHours = slaHoursByPriority[ticket.priority] ?? 24;

  if (ticket.status === 'RESOLVED' || ticket.status === 'CLOSED') {
    return {
      label: `SLA Met (${targetHours}h target)`,
      isBreached: false,
      isResolved: true,
      hasSla: true,
      isMet: true,
      isPaused: false,
      isWarning: false,
      remainingFormatted: 'Met',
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
    };
  }

  const deadlineMs = (ticket as any).resolutionDueAt
    ? new Date((ticket as any).resolutionDueAt).getTime()
    : new Date(ticket.createdAt).getTime() + targetHours * 60 * 60 * 1000;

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
    };
  }

  const isServerBreached = Boolean(
    (ticket as any).resolutionBreachedAt ||
      (ticket as any).firstResponseBreachedAt,
  );
  const remainingMs = deadlineMs - Date.now();

  if (isServerBreached || remainingMs <= 0) {
    const overdueHours = Math.max(1, Math.round(Math.abs(remainingMs) / (60 * 60 * 1000)));
    return {
      label: `SLA Breached (${overdueHours}h overdue)`,
      isBreached: true,
      isResolved: false,
      hasSla: true,
      isMet: false,
      isPaused: false,
      isWarning: false,
      remainingFormatted: `${overdueHours}h overdue`,
    };
  }

  const remainingHours = Math.ceil(remainingMs / (60 * 60 * 1000));
  const isServerWarning = Boolean(
    (ticket as any).resolutionWarnedAt ||
      (ticket as any).firstResponseWarnedAt,
  );
  const isWarning =
    isServerWarning ||
    remainingHours <= Math.max(1, Math.floor(targetHours * 0.25));

  return {
    label: `SLA: ${remainingHours}h left`,
    isBreached: false,
    isResolved: false,
    hasSla: true,
    isMet: false,
    isPaused: false,
    isWarning,
    remainingFormatted: `${remainingHours}h`,
  };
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

function getAttachmentKey(): string {
  const secret = process.env.NEXT_PUBLIC_ATTACHMENT_KEY;
  return secret?.trim() || '';
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return window.btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveBrowserAesKey(): Promise<CryptoKey> {
  const secret = getAttachmentKey();
  if (!secret) {
    throw new Error(
      'NEXT_PUBLIC_ATTACHMENT_KEY environment variable is required and not configured',
    );
  }
  const encoder = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.digest(
    'SHA-256',
    encoder.encode(secret),
  );
  return window.crypto.subtle.importKey(
    'raw',
    keyMaterial,
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt'],
  );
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
 * Compresses a user-selected image on the client, encrypts the resulting payload
 * using AES-256-GCM, and uploads directly to MinIO/S3 via a pre-signed URL.
 * Automatically falls back to API streaming proxy upload or inline payload if direct S3 is blocked.
 */
export async function compressAndEncryptImageFile(
  file: File,
): Promise<EncryptedAttachmentPayload> {
  const { dataUrl, mimeType } = await compressImageToDataUrl(file);
  const key = await deriveBrowserAesKey();
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const plainBytes = new TextEncoder().encode(dataUrl);

  const encryptedBuffer = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    plainBytes,
  );

  const ciphertext = bytesToBase64(new Uint8Array(encryptedBuffer));
  const ivBase64 = bytesToBase64(iv);
  const payloadString = JSON.stringify({ ciphertext, iv: ivBase64 });

  // 1. Attempt S3/MinIO direct pre-signed upload
  try {
    const presignRes = (await storageControllerPresignUpload({
      fileName: file.name,
      mimeType: 'application/json',
      fileSize: payloadString.length,
    })) as any;

    const { uploadUrl, storageKey, bucket } = presignRes;

    const s3PutRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: payloadString,
    });

    if (s3PutRes.ok) {
      return {
        storageType: 'S3',
        storageKey,
        bucket,
        fileName: file.name,
        mimeType,
        originalSize: file.size,
        compressedSize: payloadString.length,
      };
    }
  } catch {
    // S3 direct connection blocked by network or CORS, attempt API fallback
  }

  // 2. Fallback: API proxy upload
  try {
    const fallbackRes = (await storageControllerUploadFallback({
      fileName: file.name,
      mimeType: 'application/json',
      data: window.btoa(payloadString),
    })) as any;

    return {
      storageType: 'S3',
      storageKey: fallbackRes.storageKey,
      bucket: fallbackRes.bucket,
      fileName: file.name,
      mimeType,
      originalSize: file.size,
      compressedSize: payloadString.length,
    };
  } catch {
    // 3. Ultimate Fallback: Legacy inline base64
    return {
      storageType: 'BASE64',
      ciphertext,
      iv: ivBase64,
      fileName: file.name,
      mimeType,
      originalSize: file.size,
      compressedSize: payloadString.length,
    };
  }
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

  let encrypted = res.encrypted;

  if (res.storageType === 'S3') {
    let payloadText: string | null = null;
    if (res.downloadUrl) {
      try {
        const s3Get = await fetch(res.downloadUrl, { signal });
        if (s3Get.ok) {
          payloadText = await s3Get.text();
        }
      } catch {
        payloadText = null;
      }
    }

    if (!payloadText && res.storageKey) {
      try {
        const streamRes = (await storageControllerStreamAttachment(
          { key: res.storageKey },
          { responseType: 'text' as any, signal },
        )) as any;
        payloadText = typeof streamRes === 'string' ? streamRes : JSON.stringify(streamRes);
      } catch {
        payloadText = null;
      }
    }

    if (payloadText) {
      try {
        encrypted = JSON.parse(payloadText);
      } catch {
        // payloadText might already be JSON
      }
    }
  }

  if (!encrypted?.ciphertext || !encrypted?.iv) {
    throw new Error('Unable to decrypt attachment payload');
  }

  const { fileName, mimeType, originalSize } = res;
  const key = await deriveBrowserAesKey();
  const iv = base64ToBytes(encrypted.iv);
  const cipherBytes = base64ToBytes(encrypted.ciphertext);

  const decryptedBuffer = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    cipherBytes as BufferSource,
  );

  const dataUrl = new TextDecoder().decode(decryptedBuffer);
  if (!isSafeImageDataUrl(dataUrl)) {
    throw new Error('Decrypted attachment payload contains an invalid or unsafe media format');
  }

  return {
    ticketId,
    fileName,
    mimeType,
    originalSize,
    dataUrl,
  };
}

export async function fetchAndDecryptCommentAttachment(
  ticketId: string,
  commentId: string,
  signal?: AbortSignal,
): Promise<DecryptedAttachmentResult> {
  const res = (await ticketsControllerGetCommentAttachment(ticketId, commentId, { signal }, signal)) as any;

  let encrypted = res.encrypted;

  if (res.storageType === 'S3') {
    let payloadText: string | null = null;
    if (res.downloadUrl) {
      try {
        const s3Get = await fetch(res.downloadUrl, { signal });
        if (s3Get.ok) {
          payloadText = await s3Get.text();
        }
      } catch {
        payloadText = null;
      }
    }

    if (!payloadText && res.storageKey) {
      try {
        const streamRes = (await storageControllerStreamAttachment(
          { key: res.storageKey },
          { responseType: 'text' as any, signal },
        )) as any;
        payloadText = typeof streamRes === 'string' ? streamRes : JSON.stringify(streamRes);
      } catch {
        payloadText = null;
      }
    }

    if (payloadText) {
      try {
        encrypted = JSON.parse(payloadText);
      } catch {
        // payloadText might already be JSON
      }
    }
  }

  if (!encrypted?.ciphertext || !encrypted?.iv) {
    throw new Error('Unable to decrypt comment attachment payload');
  }

  const { fileName, mimeType, originalSize } = res;
  const key = await deriveBrowserAesKey();
  const iv = base64ToBytes(encrypted.iv);
  const cipherBytes = base64ToBytes(encrypted.ciphertext);

  const decryptedBuffer = await window.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    cipherBytes as BufferSource,
  );

  const dataUrl = new TextDecoder().decode(decryptedBuffer);
  if (!isSafeImageDataUrl(dataUrl)) {
    throw new Error('Decrypted comment attachment payload contains an invalid or unsafe media format');
  }

  return {
    ticketId,
    fileName,
    mimeType,
    originalSize,
    dataUrl,
  };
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
      : `#${context.ticketId.slice(0, 8)}`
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
