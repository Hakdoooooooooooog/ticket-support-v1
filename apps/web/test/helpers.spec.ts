import { describe, it, expect } from 'vitest';
import {
  sanitizeText,
  sanitizePayload,
  computeTicketKpis,
  computeTicketSlaStatus,
  parseTimelineComment,
  filterTickets,
  formatByteSize,
  formatShortTicketId,
  getPriorityBadgeVariant,
  getStatusBadgeVariant,
  formatEnumLabel,
  formatRelativeTime,
  getStatusTagMeta,
  getPriorityTagMeta,
  getDepartmentTagMeta,
  formatNotificationTime,
  getNotificationBadge,
  sanitizeAuthUser,
  clearStoredSession,
  interpolateCannedResponse,
  isSafeImageDataUrl,
  detectUserTimezone,
  getDetectedTimezoneInfo,
  formatTicketDateTime,
  formatTicketDate,
  formatTimeWithSeconds,
} from '../src/lib/helpers';
import type { Ticket } from '../src/components/ticket-list';

describe('Web Helpers & Domain Functions', () => {
  describe('sanitizeText', () => {
    it('strips <script> and dangerous DOM events', () => {
      const malicious = '<script>alert("pwned")</script>Hello <img src="x" onerror="alert(1)" /> World';
      const clean = sanitizeText(malicious);
      expect(clean).not.toContain('<script>');
      expect(clean).not.toContain('onerror');
      expect(clean).toBe('Hello  World');
    });

    it('strips javascript: and data: URIs', () => {
      const input = 'Check this link: javascript:stealToken() or data:text/html,<script>evil</script>';
      const clean = sanitizeText(input);
      expect(clean).not.toContain('javascript:');
      expect(clean).not.toContain('data:text/html:');
    });

    it('preserves opaque crypto fields without modification', () => {
      const rawIv = '1234567890abcdef';
      expect(sanitizeText(rawIv, 'iv')).toBe(rawIv);
      const rawCipher = 'encrypted-ciphertext-string==';
      expect(sanitizeText(rawCipher, 'ciphertext')).toBe(rawCipher);
    });
  });

  describe('sanitizePayload', () => {
    it('recursively cleans nested string values in payload objects', () => {
      const payload = {
        title: 'Crash report <script>alert(1)</script>',
        metadata: {
          note: 'Follow-up <style>body{display:none}</style>urgent',
          count: 5,
          active: true,
        },
      };

      const cleaned = sanitizePayload(payload);
      expect(cleaned.title).toBe('Crash report');
      expect(cleaned.metadata.note).toBe('Follow-up urgent');
      expect(cleaned.metadata.count).toBe(5);
      expect(cleaned.metadata.active).toBe(true);
    });

    it('preserves rich html and emailHtml fields for live preview rendering', () => {
      const emailResponse = {
        subject: 'TicketSupport Verification Code',
        html: '<!DOCTYPE html><html><head><style>body{color:#000}</style></head><body><h1>Hello</h1><table role="presentation"><tr><td>Code</td></tr></table></body></html>',
        text: 'Hello Code',
      };

      const cleaned = sanitizePayload(emailResponse);
      expect(cleaned.html).toBe(emailResponse.html);
      expect(cleaned.html).toContain('<table role="presentation">');
      expect(cleaned.html).toContain('<style>');
      expect(cleaned.subject).toBe('TicketSupport Verification Code');
    });
  });

  describe('computeTicketKpis', () => {
    const mockTickets: Ticket[] = [
      {
        id: 't-1',
        title: 'Server down',
        description: 'Server not responding',
        status: 'OPEN',
        priority: 'URGENT',
        createdAt: '2026-10-27T10:00:00Z',
        updatedAt: '2026-10-27T10:00:00Z',
        creatorId: 'u-1',
        csatRating: null,
      },
      {
        id: 't-2',
        title: 'VPN issue',
        description: 'Cannot connect to VPN',
        status: 'IN_PROGRESS',
        priority: 'HIGH',
        createdAt: '2026-10-27T10:00:00Z',
        updatedAt: '2026-10-27T10:00:00Z',
        creatorId: 'u-2',
        csatRating: null,
      },
      {
        id: 't-3',
        title: 'Password reset',
        description: 'Forgot password',
        status: 'RESOLVED',
        priority: 'LOW',
        createdAt: '2026-10-27T10:00:00Z',
        updatedAt: '2026-10-27T10:00:00Z',
        creatorId: 'u-3',
        csatRating: 5,
      },
      {
        id: 't-4',
        title: 'Hardware replacement',
        description: 'Monitor broken',
        status: 'CLOSED',
        priority: 'MEDIUM',
        createdAt: '2026-10-27T10:00:00Z',
        updatedAt: '2026-10-27T10:00:00Z',
        creatorId: 'u-4',
        csatRating: 4,
      },
    ];

    it('accurately aggregates ticket queue metrics and CSAT telemetry', () => {
      const kpis = computeTicketKpis(mockTickets);
      expect(kpis.total).toBe(4);
      expect(kpis.open).toBe(1);
      expect(kpis.inProgress).toBe(1);
      expect(kpis.urgentHigh).toBe(2);
      expect(kpis.resolvedClosed).toBe(2);
      expect(kpis.csatCount).toBe(2);
      expect(kpis.csatAverage).toBe(4.5); // (5 + 4) / 2
    });

    it('handles empty ticket arrays gracefully', () => {
      const kpis = computeTicketKpis([]);
      expect(kpis.total).toBe(0);
      expect(kpis.csatAverage).toBeNull();
      expect(kpis.csatCount).toBe(0);
    });
  });

  describe('computeTicketSlaStatus', () => {
    it('marks resolved or closed tickets as resolved regardless of elapsed time', () => {
      const ticket: Ticket = {
        id: 't-1',
        title: 'Resolved ticket',
        description: 'desc',
        status: 'RESOLVED',
        priority: 'URGENT',
        createdAt: new Date(Date.now() - 100 * 3600 * 1000).toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const sla = computeTicketSlaStatus(ticket);
      expect(sla.isResolved).toBe(true);
      expect(sla.isBreached).toBe(false);
      expect(sla.label).toBe('SLA Met (4h target)');
    });

    it('detects SLA breach on urgent tickets exceeding 4 hours', () => {
      const ticket: Ticket = {
        id: 't-2',
        title: 'Urgent ticket',
        description: 'desc',
        status: 'OPEN',
        priority: 'URGENT',
        createdAt: new Date(Date.now() - 5 * 3600 * 1000).toISOString(), // 5 hours ago
        updatedAt: new Date().toISOString(),
      };

      const sla = computeTicketSlaStatus(ticket);
      expect(sla.isBreached).toBe(true);
      expect(sla.label).toContain('SLA Breached');
    });

    it('indicates remaining SLA time when within target window', () => {
      const ticket: Ticket = {
        id: 't-3',
        title: 'Medium ticket',
        description: 'desc',
        status: 'OPEN',
        priority: 'MEDIUM',
        createdAt: new Date(Date.now() - 1 * 3600 * 1000).toISOString(), // 1 hour ago (SLA is 24h)
        updatedAt: new Date().toISOString(),
      };

      const sla = computeTicketSlaStatus(ticket);
      expect(sla.isBreached).toBe(false);
      expect(sla.label).toContain('left');
    });

    it('uses resolutionDueAt from backend when provided', () => {
      const dueAt = new Date(Date.now() + 5 * 3600 * 1000).toISOString();
      const ticket: any = {
        id: 't-4',
        title: 'Ticket with custom dueAt',
        description: 'desc',
        status: 'OPEN',
        priority: 'MEDIUM',
        createdAt: new Date(Date.now() - 20 * 3600 * 1000).toISOString(),
        updatedAt: new Date().toISOString(),
        resolutionDueAt: dueAt,
      };

      const sla = computeTicketSlaStatus(ticket);
      expect(sla.isBreached).toBe(false);
      expect(sla.remainingFormatted).toBe('5h');
    });

    it('marks breached immediately if server stamped firstResponseBreachedAt or resolutionBreachedAt', () => {
      const ticket: any = {
        id: 't-5',
        title: 'Breached ticket',
        description: 'desc',
        status: 'OPEN',
        priority: 'MEDIUM',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        firstResponseBreachedAt: new Date().toISOString(),
      };

      const sla = computeTicketSlaStatus(ticket);
      expect(sla.isBreached).toBe(true);
      expect(sla.label).toContain('SLA Breached');
    });
  });

  describe('parseTimelineComment', () => {
    it('parses [FOLLOW-UP REQUESTED] comments correctly', () => {
      const content = '[FOLLOW-UP REQUESTED] Please attach your network trace logs.';
      const parsed = parseTimelineComment(content);
      expect(parsed.kind).toBe('FOLLOW_UP');
      expect(parsed.badgeLabel).toBe('Follow-Up Requested');
      expect(parsed.cleanText).toBe('Please attach your network trace logs.');
    });

    it('parses [CUSTOMER REPLY] comments separately from [CUSTOMER AMENDMENT] comments', () => {
      const replyContent = '[CUSTOMER REPLY] I tried flushing DNS and still get 401.';
      const parsedReply = parseTimelineComment(replyContent);
      expect(parsedReply.kind).toBe('CUSTOMER_REPLY');
      expect(parsedReply.badgeLabel).toBe('Customer reply');
      expect(parsedReply.cleanText).toBe('I tried flushing DNS and still get 401.');
    });

    it('parses [CUSTOMER AMENDMENT] comments correctly', () => {
      const content = '[CUSTOMER AMENDMENT] Added error logs from terminal.';
      const parsed = parseTimelineComment(content);
      expect(parsed.kind).toBe('AMENDMENT');
      expect(parsed.badgeLabel).toBe('Details amended');
      expect(parsed.cleanText).toBe('Added error logs from terminal.');
    });

    it('defaults to standard support note', () => {
      const content = 'Investigating the database query latency now.';
      const parsed = parseTimelineComment(content);
      expect(parsed.kind).toBe('NOTE');
      expect(parsed.badgeLabel).toBe('Support Note');
      expect(parsed.cleanText).toBe('Investigating the database query latency now.');
    });
  });

  describe('filterTickets', () => {
    const sampleTickets: Ticket[] = [
      {
        id: 't-101',
        title: 'Printer offline',
        description: 'Second floor printer won\'t turn on',
        status: 'OPEN',
        priority: 'LOW',
        assigneeId: 'agent-1',
        createdAt: '2026-10-27T10:00:00Z',
        updatedAt: '2026-10-27T10:00:00Z',
      },
      {
        id: 't-102',
        title: 'Database connection timeout',
        description: 'Postgres rejecting connections',
        status: 'IN_PROGRESS',
        priority: 'URGENT',
        assigneeId: null,
        createdAt: '2026-10-27T10:00:00Z',
        updatedAt: '2026-10-27T10:00:00Z',
      },
    ];

    it('filters tickets by search query across title and description', () => {
      const results = filterTickets(sampleTickets, 'ALL', 'ALL', 'postgres');
      expect(results).toHaveLength(1);
      expect(results[0].id).toBe('t-102');
    });

    it('filters tickets by status and priority', () => {
      const results = filterTickets(sampleTickets, 'IN_PROGRESS', 'URGENT');
      expect(results).toHaveLength(1);
      expect(results[0].id).toBe('t-102');
    });

    it('filters tickets by department (TECHNICAL_SUPPORT vs GENERAL)', () => {
      const ticketsWithDepts: Ticket[] = [
        {
          id: 't-101',
          title: 'Printer offline',
          description: "Second floor printer won't turn on",
          status: 'OPEN',
          priority: 'LOW',
          department: 'TECHNICAL_SUPPORT',
          createdAt: '2026-10-27T10:00:00Z',
          updatedAt: '2026-10-27T10:00:00Z',
        },
        {
          id: 't-102',
          title: 'General inquiry about hours',
          description: 'What time is support open?',
          status: 'OPEN',
          priority: 'LOW',
          department: 'GENERAL',
          createdAt: '2026-10-27T10:00:00Z',
          updatedAt: '2026-10-27T10:00:00Z',
        },
      ];

      const techOnly = filterTickets(ticketsWithDepts, 'ALL', 'ALL', '', 'TECHNICAL_SUPPORT');
      expect(techOnly).toHaveLength(1);
      expect(techOnly[0].id).toBe('t-101');

      const genOnly = filterTickets(ticketsWithDepts, 'ALL', 'ALL', '', 'GENERAL');
      expect(genOnly).toHaveLength(1);
      expect(genOnly[0].id).toBe('t-102');

      const allDepts = filterTickets(ticketsWithDepts, 'ALL', 'ALL', '', 'ALL');
      expect(allDepts).toHaveLength(2);
    });

    it('filters tickets with default parameters', () => {
      const results = filterTickets(sampleTickets);
      expect(results).toHaveLength(2);
    });
  });

  describe('formatByteSize & formatShortTicketId', () => {
    it('formats bytes into KB and MB cleanly', () => {
      expect(formatByteSize(500)).toBe('500 B');
      expect(formatByteSize(2048)).toBe('2.0 KB');
      expect(formatByteSize(5 * 1024 * 1024)).toBe('5.00 MB');
    });

    it('formats ticket short IDs using trailing 8 characters with # prefix', () => {
      expect(formatShortTicketId('c8f12345-6789-abcd-ef01-234567890abc')).toBe('#67890abc');
      expect(formatShortTicketId('cmwrk7y30001abc12345')).toBe('#abc12345');
      expect(formatShortTicketId('cmwrk7y30002xyz67890')).toBe('#xyz67890');
      expect(formatShortTicketId('short')).toBe('#short');
      expect(formatShortTicketId(undefined)).toBe('#new');
    });
  });

  describe('Badge variant mapping', () => {
    it('maps priorities to correct badge variants', () => {
      expect(getPriorityBadgeVariant('URGENT')).toBe('destructive');
      expect(getPriorityBadgeVariant('HIGH')).toBe('warning');
      expect(getPriorityBadgeVariant('MEDIUM')).toBe('secondary');
      expect(getPriorityBadgeVariant('LOW')).toBe('outline');
    });

    it('maps statuses to correct badge variants', () => {
      expect(getStatusBadgeVariant('OPEN')).toBe('info');
      expect(getStatusBadgeVariant('IN_PROGRESS')).toBe('warning');
      expect(getStatusBadgeVariant('NEEDS_INFO')).toBe('destructive');
      expect(getStatusBadgeVariant('RESOLVED')).toBe('success');
      expect(getStatusBadgeVariant('CLOSED')).toBe('success');
    });
  });

  describe('Sentence-case formatting and Tag Metadata helpers', () => {
    it('formats enum labels to sentence case with only first letter capitalized', () => {
      expect(formatEnumLabel('IN_PROGRESS')).toBe('In progress');
      expect(formatEnumLabel('TECHNICAL_SUPPORT')).toBe('Technical support');
      expect(formatEnumLabel('NEEDS_INFO')).toBe('Needs info');
      expect(formatEnumLabel('URGENT')).toBe('Urgent');
      expect(formatEnumLabel('OPEN')).toBe('Open');
      expect(formatEnumLabel('RESOLVED')).toBe('Resolved');
      expect(formatEnumLabel('CLOSED')).toBe('Closed');
      expect(formatEnumLabel('GENERAL')).toBe('General');
      expect(formatEnumLabel('')).toBe('');
      expect(formatEnumLabel(undefined)).toBe('');
    });

    it('returns consistent status tag metadata', () => {
      expect(getStatusTagMeta('OPEN')).toEqual({
        variant: 'submitted',
        label: 'Open',
        iconName: 'Send',
      });
      expect(getStatusTagMeta('IN_PROGRESS')).toEqual({
        variant: 'progress',
        label: 'In progress',
        iconName: 'Loader',
      });
      expect(getStatusTagMeta('NEEDS_INFO')).toEqual({
        variant: 'pending',
        label: 'Needs info',
        iconName: 'Eye',
      });
      expect(getStatusTagMeta('RESOLVED')).toEqual({
        variant: 'success',
        label: 'Resolved',
        iconName: 'BadgeCheck',
      });
      expect(getStatusTagMeta('CLOSED')).toEqual({
        variant: 'neutral',
        label: 'Closed',
        iconName: 'Clock',
      });
    });

    it('returns consistent priority tag metadata', () => {
      expect(getPriorityTagMeta('URGENT')).toEqual({
        variant: 'failed',
        label: 'Urgent',
        iconName: 'AlertOctagon',
      });
      expect(getPriorityTagMeta('HIGH')).toEqual({
        variant: 'pending',
        label: 'High',
        iconName: 'AlertTriangle',
      });
      expect(getPriorityTagMeta('MEDIUM')).toEqual({
        variant: 'progress',
        label: 'Medium',
        iconName: 'SlidersHorizontal',
      });
      expect(getPriorityTagMeta('LOW')).toEqual({
        variant: 'neutral',
        label: 'Low',
        iconName: 'ArrowDownCircle',
      });
    });

    it('returns consistent department tag metadata', () => {
      expect(getDepartmentTagMeta('TECHNICAL_SUPPORT')).toEqual({
        variant: 'submitted',
        label: 'Technical support',
        iconName: 'Wrench',
      });
      expect(getDepartmentTagMeta('GENERAL')).toEqual({
        variant: 'neutral',
        label: 'General',
        iconName: 'Layers',
      });
    });

    it('formats relative time across different intervals', () => {
      const now = Date.now();
      expect(formatRelativeTime(new Date(now - 1000 * 10))).toBe('Just now');
      expect(formatRelativeTime(new Date(now - 1000 * 60 * 5))).toBe('5m ago');
      expect(formatRelativeTime(new Date(now - 1000 * 60 * 60 * 3))).toBe('3h ago');
      expect(formatRelativeTime(new Date(now - 1000 * 60 * 60 * 24 * 2))).toBe('2d ago');
      expect(formatRelativeTime(null)).toBe('');
    });
  });

  describe('Notifications formatting & badge helpers', () => {
    it('formats notification relative time correctly', () => {
      const now = new Date().toISOString();
      expect(formatNotificationTime(now)).toBe('Just now');

      const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
      expect(formatNotificationTime(tenMinutesAgo)).toBe('10m ago');

      const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
      expect(formatNotificationTime(twoHoursAgo)).toBe('2h ago');

      const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
      expect(formatNotificationTime(twoDaysAgo)).toBe('2d ago');
    });

    it('returns appropriate badge metadata for all notification types', () => {
      expect(getNotificationBadge('TICKET_CREATED').label).toBe('NEW TICKET');
      expect(getNotificationBadge('TICKET_FOLLOW_UP_REQUESTED').label).toBe('NEEDS INFO');
      expect(getNotificationBadge('TICKET_CUSTOMER_AMENDED').label).toBe('CUSTOMER');
      expect(getNotificationBadge('TICKET_NOTE_POSTED').label).toBe('NOTE');
      expect(getNotificationBadge('TICKET_ASSIGNED').label).toBe('ASSIGNED');
      expect(getNotificationBadge('TICKET_STATUS_CHANGED').label).toBe('STATUS');
    });
  });

  describe('Session vault security and sanitization', () => {
    it('sanitizes auth user object and strips unauthorized keys', () => {
      const unsafeUser = {
        id: 'user-xyz',
        email: 'user@test.local',
        fullName: 'Test User',
        role: 'AGENT' as const,
        accessToken: 'should-not-be-in-user-object',
        passwordHash: 'secret-hash',
      };
      const clean = sanitizeAuthUser(unsafeUser);
      expect(clean).not.toBeNull();
      expect(clean?.id).toBe('user-xyz');
      expect(clean?.email).toBe('user@test.local');
      expect(clean?.fullName).toBe('Test User');
      expect(clean?.role).toBe('AGENT');
      expect((clean as any).accessToken).toBeUndefined();
      expect((clean as any).passwordHash).toBeUndefined();
    });

    it('scrubs legacy vault keys and Zustand persisted storage cleanly via clearStoredSession', () => {
      const mockStorage: Record<string, string> = { ts_auth_s: 'legacy-vault' };
      const mockSessionStorage: Record<string, string> = {
        ts_auth_s: 'legacy-vault',
        ts_auth: '{"state":{"user":{"id":"u-1"}}}',
        ts_admin: '{}',
        ts_tickets: '{}',
      };
      (globalThis as any).window = {
        localStorage: {
          getItem: (k: string) => mockStorage[k] || null,
          setItem: (k: string, v: string) => {
            mockStorage[k] = v;
          },
          removeItem: (k: string) => {
            delete mockStorage[k];
          },
        },
        sessionStorage: {
          getItem: (k: string) => mockSessionStorage[k] || null,
          setItem: (k: string, v: string) => {
            mockSessionStorage[k] = v;
          },
          removeItem: (k: string) => {
            delete mockSessionStorage[k];
          },
        },
      };

      clearStoredSession();
      expect(mockStorage['ts_auth_s']).toBeUndefined();
      expect(mockSessionStorage['ts_auth_s']).toBeUndefined();
      expect(mockSessionStorage['ts_auth']).toBeUndefined();
      expect(mockSessionStorage['ts_admin']).toBeUndefined();
      expect(mockSessionStorage['ts_tickets']).toBeUndefined();
    });
  });

  describe('interpolateCannedResponse', () => {
    it('interpolates all dynamic placeholder tokens correctly', () => {
      const template =
        'Hello {{customer_name}},\n\nRegarding ticket {{ticket_id}} ("{{ticket_title}}"), we are investigating.\n\nBest regards,\n{{agent_name}}';

      const interpolated = interpolateCannedResponse(template, {
        customerName: 'Sarah Connor',
        ticketId: '12345678-abcd',
        ticketTitle: 'Network latency spike',
        agentName: 'Alex Mercer',
      });

      expect(interpolated).toContain('Hello Sarah Connor,');
      expect(interpolated).toContain('Regarding ticket #678-abcd ("Network latency spike")');
      expect(interpolated).toContain('Best regards,\nAlex Mercer');
    });

    it('falls back to sensible defaults when context fields are missing or empty', () => {
      const template =
        'Hello {{customer_name}}, regarding {{ticket_id}} ("{{ticket_title}}") from {{agent_name}}.';

      const interpolated = interpolateCannedResponse(template, {});

      expect(interpolated).toBe('Hello Customer, regarding #TICKET ("your support request") from IT Support Team.');
    });

    it('returns original template if no context is provided', () => {
      const template = 'Generic response text without parameters.';
      expect(interpolateCannedResponse(template)).toBe(template);
    });

    it('handles empty template string gracefully', () => {
      expect(interpolateCannedResponse('')).toBe('');
    });
  });

  describe('isSafeImageDataUrl', () => {
    it('accepts valid data:image/ URIs and blob URIs', () => {
      expect(isSafeImageDataUrl('data:image/png;base64,iVBORw0KGgo=')).toBe(true);
      expect(isSafeImageDataUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg==')).toBe(true);
      expect(isSafeImageDataUrl('data:image/webp;base64,UklGR')).toBe(true);
      expect(isSafeImageDataUrl('blob:http://localhost:3000/1234-5678')).toBe(true);
    });

    it('rejects dangerous and non-image URI schemes', () => {
      expect(isSafeImageDataUrl('javascript:alert(1)')).toBe(false);
      expect(isSafeImageDataUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
      expect(isSafeImageDataUrl('data:text/plain;base64,SGVsbG8=')).toBe(false);
      expect(isSafeImageDataUrl('http://malicious.com/evil.exe')).toBe(false);
      expect(isSafeImageDataUrl('')).toBe(false);
      expect(isSafeImageDataUrl(null)).toBe(false);
      expect(isSafeImageDataUrl(undefined)).toBe(false);
    });
  });

  describe('Timezone auto-detection & date formatting', () => {
    it('detects browser timezone and formats dates consistently with the detected zone', () => {
      const tz = detectUserTimezone();
      expect(typeof tz).toBe('string');
      expect(tz.length).toBeGreaterThan(0);

      const info = getDetectedTimezoneInfo(new Date('2026-11-22T12:00:00.000Z'));
      expect(info.timeZone).toBe(tz);
      expect(info.offsetLabel).toMatch(/^UTC([+-]\d+(?::\d{2})?)?$/);
      expect(info.badgeLabel).toBe(`${info.offsetLabel} / Local`);

      const iso = '2026-11-22T12:00:00.000Z';
      expect(formatTicketDateTime(iso)).toContain(info.abbr);
      expect(formatTicketDate(iso)).toBeTruthy();
      expect(formatTimeWithSeconds(iso)).toContain(info.abbr);
    });
  });
});
