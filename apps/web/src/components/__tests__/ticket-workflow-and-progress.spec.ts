import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { computeTicketSlaStatus } from '../../lib/helpers';

describe('Workflow Hardening, Unified Progress & Safeguard UI Invariants', () => {
  it('distinguishes late-resolved and customer-cancelled tickets from green SLA Met', () => {
    const base = '2026-11-01T10:00:00.000Z';
    const due = '2026-11-01T12:00:00.000Z';

    const resolvedOnTime = computeTicketSlaStatus({
      id: 't1',
      title: 'Test ticket',
      description: 'Test ticket description',
      status: 'RESOLVED',
      priority: 'MEDIUM',
      createdAt: base,
      resolutionDueAt: due,
      resolvedAt: '2026-11-01T11:30:00.000Z',
    });
    expect(resolvedOnTime.label).toContain('SLA Met');
    expect(resolvedOnTime.isBreached).toBe(false);

    const resolvedLate = computeTicketSlaStatus({
      id: 't2',
      title: 'Test ticket late',
      description: 'Test ticket description',
      status: 'RESOLVED',
      priority: 'MEDIUM',
      createdAt: base,
      resolutionDueAt: due,
      resolvedAt: '2026-11-01T15:00:00.000Z',
      resolutionBreachedAt: '2026-11-01T12:01:00.000Z',
    });
    expect(resolvedLate.remainingFormatted).toBe('Resolved late');
    expect(resolvedLate.isBreached).toBe(true);

    const cancelled = computeTicketSlaStatus({
      id: 't3',
      title: 'Test ticket cancelled',
      description: 'Test ticket description',
      status: 'CLOSED',
      priority: 'MEDIUM',
      createdAt: base,
      resolutionDueAt: due,
      comments: [
        {
          id: 'c-cancel',
          createdAt: base,
          content: '[CUSTOMER CANCELLED] No longer needed',
        },
      ],
    });
    expect(cancelled.label).toBe('Cancelled by customer');
    expect(cancelled.isBreached).toBe(false);
  });

  it('renders unified TicketProgressTracker inside TicketDetailDrawer without duplicate progress bars', () => {
    const trackerSrc = fs.readFileSync(
      path.resolve(__dirname, '../tickets/ticket-progress-tracker.tsx'),
      'utf8',
    );
    expect(trackerSrc).toContain('unified-ticket-progress');
    expect(trackerSrc).toContain('steps.map');
    expect(trackerSrc).toContain('Target resolution');

    const drawerSrc = fs.readFileSync(
      path.resolve(__dirname, '../tickets/ticket-detail-drawer.tsx'),
      'utf8',
    );
    expect(drawerSrc).toContain('<TicketProgressTracker');
    expect(drawerSrc).toContain('<EscalationOverrideModal');
    expect(drawerSrc).not.toContain('Resolution Timeline & SLA Health');
  });

  it('enforces multi-dimensional immutable CSAT feedback and Admin-only CSV exports', () => {
    const csatSrc = fs.readFileSync(
      path.resolve(__dirname, '../csat-rating-widget.tsx'),
      'utf8',
    );
    expect(csatSrc).toContain('Responsiveness');
    expect(csatSrc).toContain('Communication');
    expect(csatSrc).toContain('Resolution quality');
    expect(csatSrc).not.toContain('Edit feedback');

    const reportsSrc = fs.readFileSync(
      path.resolve(__dirname, '../admin/admin-reports.tsx'),
      'utf8',
    );
    expect(reportsSrc).toContain('isAdmin');
    expect(reportsSrc).toContain('Team SLA adherence');
    expect(reportsSrc).toContain('Staff composite performance');
  });

  it('consolidates Tickets nav and hides Customer portal link from AGENT role', () => {
    const sidebarSrc = fs.readFileSync(
      path.resolve(__dirname, '../admin/admin-sidebar.tsx'),
      'utf8',
    );
    expect(sidebarSrc).toContain('<span>Tickets</span>');
    expect(sidebarSrc).not.toContain('ASSIGNED_TICKETS');
    expect(sidebarSrc).toContain('user?.role === "ADMIN"');

    const portalSrc = fs.readFileSync(
      path.resolve(__dirname, '../../app/portal/page.tsx'),
      'utf8',
    );
    expect(portalSrc).toContain('user?.role === "AGENT"');
    expect(portalSrc).toContain('router.replace("/admin")');
  });
});
