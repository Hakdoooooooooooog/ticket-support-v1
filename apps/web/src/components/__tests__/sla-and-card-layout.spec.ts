import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  SLA_WORKFLOW_PRESETS,
  exportWorkflowToJson,
  exportHolidaysToIcs,
  parseImportedWorkflowFile,
} from '../../lib/sla-workflow';
import {
  computeTicketSlaStatus,
  formatTargetResolutionDate,
  sortTicketsByUrgency,
} from '../../lib/helpers';
import type { Ticket } from '../../components/ticket-list';

describe('SLA resolution visibility, ticket card layout, and workflow import/export', () => {
  it('computes human-friendly target resolution text, health percent, and urgency ordering', () => {
    const now = Date.now();
    const lowLater: Ticket = {
      id: 't-low',
      title: 'Low later',
      description: 'desc',
      status: 'OPEN',
      priority: 'LOW',
      createdAt: new Date(now - 3600_000).toISOString(),
      resolutionDueAt: new Date(now + 48 * 3600_000).toISOString(),
    };
    const urgentSoon: Ticket = {
      id: 't-urgent',
      title: 'Urgent soon',
      description: 'desc',
      status: 'IN_PROGRESS',
      priority: 'URGENT',
      createdAt: new Date(now - 3 * 3600_000).toISOString(),
      resolutionDueAt: new Date(now + 30 * 60_000).toISOString(),
    };
    const breached: Ticket = {
      id: 't-breached',
      title: 'Breached',
      description: 'desc',
      status: 'OPEN',
      priority: 'HIGH',
      createdAt: new Date(now - 12 * 3600_000).toISOString(),
      resolutionDueAt: new Date(now - 2 * 3600_000).toISOString(),
    };
    const resolved: Ticket = {
      id: 't-resolved',
      title: 'Resolved',
      description: 'desc',
      status: 'RESOLVED',
      priority: 'URGENT',
      createdAt: new Date(now - 24 * 3600_000).toISOString(),
      resolvedAt: new Date(now - 1000).toISOString(),
    };

    const urgentSla = computeTicketSlaStatus(urgentSoon);
    expect(urgentSla.remainingFormatted).toBe('30m');
    expect(urgentSla.targetResolutionText).toContain('Target ');
    expect(urgentSla.healthPercent).toBeGreaterThan(75);
    expect(formatTargetResolutionDate(urgentSoon.resolutionDueAt)).toMatch(/Today|Tomorrow|,/);

    const sorted = sortTicketsByUrgency([lowLater, resolved, urgentSoon, breached]);
    expect(sorted.map((t) => t.id)).toEqual([
      't-breached',
      't-urgent',
      't-low',
      't-resolved',
    ]);
  });

  it('streamlines TicketCardHeader by color-coding cards and keeping only Status + SLA resolution readout', () => {
    const headerSrc = fs.readFileSync(
      path.resolve(__dirname, '../tickets/ticket-card-header.tsx'),
      'utf8',
    );
    expect(headerSrc).toContain('border-l-4');
    expect(headerSrc).toContain('<StatusTag');
    expect(headerSrc).toContain('slaStatus.targetResolutionText');
    expect(headerSrc).not.toContain('<DepartmentTag');
    expect(headerSrc).not.toContain('<PriorityTag');
    expect(headerSrc).not.toContain('Auto-escalated');
  });

  it('supports exporting and parsing JSON, CSV, and ICS workflow files', () => {
    const preset = SLA_WORKFLOW_PRESETS[0].buildBundle('Asia/Manila');
    const json = exportWorkflowToJson(
      {
        name: preset.calendar?.name,
        timezone: preset.calendar?.timezone,
        workingWindows: preset.calendar?.workingWindows,
        holidays: [{ date: '2026-12-25', name: 'Christmas Day', isMovable: false }],
      },
      preset.policies || [],
    );

    const parsedJson = parseImportedWorkflowFile('workflow.json', json);
    expect(parsedJson.bundle.policies).toHaveLength(4);
    expect(parsedJson.bundle.calendar?.holidays).toHaveLength(1);

    const ics = exportHolidaysToIcs('Company Calendar', [
      { date: '2026-12-25', name: 'Christmas Day', isMovable: false },
    ]);
    const parsedIcs = parseImportedWorkflowFile('holidays.ics', ics);
    expect(parsedIcs.bundle.calendar?.holidays).toEqual([
      { date: '2026-12-25', name: 'Christmas Day', isMovable: false },
    ]);

    const csv = 'priority,firstResponseMinutes,resolutionMinutes,warnAtPercent,is24x7\nHIGH,60,360,75,false\n';
    const parsedCsv = parseImportedWorkflowFile('slas.csv', csv);
    expect(parsedCsv.bundle.policies?.[0]).toMatchObject({
      priority: 'HIGH',
      firstResponseMinutes: 60,
      resolutionMinutes: 360,
      is24x7: false,
    });
  });
});
