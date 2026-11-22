import { describe, it, expect } from 'vitest';
import {
  filterTickets,
  formatShortTicketId,
  computeAgentTicketCounts,
  resolveAdminQueueDisplayState,
} from '@lib/helpers';
import type { Ticket } from '@components/ticket-list';

describe('Admin queue, ticket ID badge, and team workload helpers', () => {
  describe('D-22: formatShortTicketId collision prevention', () => {
    it('uses trailing 8 characters so CUIDs sharing a timestamp prefix stay unique', () => {
      const cuids = [
        'cmwrk7y30000108l4a1b2c3d4',
        'cmwrk7y30000208l4e5f6g7h8',
        'cmwrk7y30000308l4i9j0k1l2',
        'cmwrk7y30000408l4m3n4o5p6',
      ];

      const formatted = cuids.map((id) => formatShortTicketId(id));
      expect(formatted).toEqual([
        '#a1b2c3d4',
        '#e5f6g7h8',
        '#i9j0k1l2',
        '#m3n4o5p6',
      ]);
      expect(new Set(formatted).size).toBe(cuids.length);
    });
  });

  describe('D-21: filterTickets search matching', () => {
    const queueTickets: Ticket[] = [
      {
        id: 'cmwrk7y30000108l4saml9901',
        title: 'SAML SSO login redirect loop',
        description: 'Okta assertion fails on /portal callback',
        status: 'OPEN',
        priority: 'URGENT',
        assigneeId: null,
        createdAt: '2026-11-22T08:00:00Z',
        updatedAt: '2026-11-22T08:00:00Z',
      },
      {
        id: 'cmwrk7y30000208l4vpn0002',
        title: 'VPN gateway timeout',
        description: 'Cannot reach internal staging subnet',
        status: 'IN_PROGRESS',
        priority: 'HIGH',
        assigneeId: 'agent-1',
        createdAt: '2026-11-22T08:05:00Z',
        updatedAt: '2026-11-22T08:05:00Z',
      },
    ];

    it('matches keyword queries like SAML case-insensitively', () => {
      const results = filterTickets(queueTickets, 'ALL', 'ALL', 'SAML');
      expect(results).toHaveLength(1);
      expect(results[0].id).toBe('cmwrk7y30000108l4saml9901');
    });

    it('matches trailing 8-char #ID badges', () => {
      const badge = formatShortTicketId('cmwrk7y30000208l4vpn0002');
      expect(badge).toBe('#4vpn0002');
      const results = filterTickets(queueTickets, 'ALL', 'ALL', badge);
      expect(results).toHaveLength(1);
      expect(results[0].id).toBe('cmwrk7y30000208l4vpn0002');
    });
  });

  describe('D-06: resolveAdminQueueDisplayState', () => {
    it('shows skeleton while initial load or refetch with zero visible items is in flight', () => {
      expect(
        resolveAdminQueueDisplayState({ isLoading: true, isFetching: true, ticketCount: 0 }),
      ).toBe('skeleton');
      expect(
        resolveAdminQueueDisplayState({ isLoading: false, isFetching: true, ticketCount: 0 }),
      ).toBe('skeleton');
    });

    it('shows list when tickets exist even during background refetch', () => {
      expect(
        resolveAdminQueueDisplayState({ isLoading: false, isFetching: true, ticketCount: 5 }),
      ).toBe('list');
      expect(
        resolveAdminQueueDisplayState({ isLoading: false, isFetching: false, ticketCount: 5 }),
      ).toBe('list');
    });

    it('shows empty state only when neither loading nor fetching and count is zero', () => {
      expect(
        resolveAdminQueueDisplayState({ isLoading: false, isFetching: false, ticketCount: 0 }),
      ).toBe('empty');
    });
  });

  describe('D-23: computeAgentTicketCounts', () => {
    const sampleTickets: Ticket[] = [
      {
        id: 't-1',
        title: 'Open assigned via assigneeId',
        description: 'desc',
        status: 'OPEN',
        priority: 'HIGH',
        assigneeId: 'agent-1',
        createdAt: '2026-11-22T08:00:00Z',
        updatedAt: '2026-11-22T08:00:00Z',
      },
      {
        id: 't-2',
        title: 'In progress assigned via nested assignee object',
        description: 'desc',
        status: 'IN_PROGRESS',
        priority: 'MEDIUM',
        assignee: { id: 'agent-1', fullName: 'Sam Chen', email: 'sam@test.local', role: 'AGENT' },
        createdAt: '2026-11-22T08:00:00Z',
        updatedAt: '2026-11-22T08:00:00Z',
      },
      {
        id: 't-3',
        title: 'Needs info counts as active',
        description: 'desc',
        status: 'NEEDS_INFO',
        priority: 'LOW',
        assigneeId: 'agent-1',
        createdAt: '2026-11-22T08:00:00Z',
        updatedAt: '2026-11-22T08:00:00Z',
      },
      {
        id: 't-4',
        title: 'Resolved ticket',
        description: 'desc',
        status: 'RESOLVED',
        priority: 'LOW',
        assigneeId: 'agent-1',
        createdAt: '2026-11-22T08:00:00Z',
        updatedAt: '2026-11-22T08:00:00Z',
      },
      {
        id: 't-5',
        title: 'Closed ticket',
        description: 'desc',
        status: 'CLOSED',
        priority: 'LOW',
        assigneeId: 'agent-1',
        createdAt: '2026-11-22T08:00:00Z',
        updatedAt: '2026-11-22T08:00:00Z',
      },
      {
        id: 't-6',
        title: 'Other agent ticket',
        description: 'desc',
        status: 'OPEN',
        priority: 'URGENT',
        assigneeId: 'agent-2',
        createdAt: '2026-11-22T08:00:00Z',
        updatedAt: '2026-11-22T08:00:00Z',
      },
    ];

    it('counts OPEN, IN_PROGRESS, and NEEDS_INFO as active and excludes RESOLVED/CLOSED', () => {
      expect(computeAgentTicketCounts(sampleTickets, 'agent-1')).toEqual({
        activeCount: 3,
        resolvedCount: 2,
      });
      expect(computeAgentTicketCounts(sampleTickets, 'agent-2')).toEqual({
        activeCount: 1,
        resolvedCount: 0,
      });
      expect(computeAgentTicketCounts(sampleTickets, 'agent-3')).toEqual({
        activeCount: 0,
        resolvedCount: 0,
      });
    });
  });
});
