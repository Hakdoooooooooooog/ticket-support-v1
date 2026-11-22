import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('Portal pagination, WAF search handling & ticket email delivery log (D-05, D-08, D-16)', () => {
  it('removes unpaginated GET /tickets calls from portal TicketList and WorkspaceSync portal scope (D-05)', () => {
    const ticketListSrc = fs.readFileSync(
      path.resolve(__dirname, '../ticket-list.tsx'),
      'utf8',
    );
    expect(ticketListSrc).not.toContain('ticketsControllerFindAll');
    expect(ticketListSrc).toContain('usePaginatedTickets');
    expect(ticketListSrc).toContain('setPortalSummary');
    expect(ticketListSrc).toContain('Unsupported search characters');

    const syncSrc = fs.readFileSync(
      path.resolve(__dirname, '../../hooks/use-workspace-sync.ts'),
      'utf8',
    );
    expect(syncSrc).toContain("scope === 'portal'");
    expect(syncSrc).toContain('ticketsControllerFindPaginated');

    const quickStatsSrc = fs.readFileSync(
      path.resolve(__dirname, '../portal/portal-quick-stats.tsx'),
      'utf8',
    );
    expect(quickStatsSrc).toContain('portalSummary');
  });

  it('turns the static Email Delivered badge into an expandable per-ticket delivery log in TicketDetailDrawer (D-08)', () => {
    const drawerSrc = fs.readFileSync(
      path.resolve(__dirname, '../tickets/ticket-detail-drawer.tsx'),
      'utf8',
    );
    expect(drawerSrc).toContain('ticket-email-delivery-toggle');
    expect(drawerSrc).toContain('ticket-email-delivery-log');
    expect(drawerSrc).toContain('Ticket email delivery log');
    expect(drawerSrc).toContain('Bounce / error:');
    expect(drawerSrc).toContain('Retries:');
  });
});
