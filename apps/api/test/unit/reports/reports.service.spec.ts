import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { ReportsService, escapeCsvField } from '../../../src/reports/reports.service.js';

describe('ReportsService', () => {
  let service: ReportsService;
  let prisma: {
    ticket: {
      findMany: ReturnType<typeof vi.fn>;
    };
    user: {
      findMany: ReturnType<typeof vi.fn>;
    };
  };

  const mockDate = new Date('2026-10-28T10:00:00.000Z');

  const mockTickets = [
    {
      id: 'ticket-1',
      title: 'Server Outage',
      status: 'RESOLVED',
      priority: 'HIGH',
      department: 'TECHNICAL_SUPPORT',
      createdAt: mockDate,
      updatedAt: mockDate,
      assigneeId: 'agent-1',
      creator: { id: 'u1', fullName: 'Alice Customer', email: 'alice@example.com' },
      assignee: { id: 'agent-1', fullName: 'Agent Bob', email: 'bob@ticketsupport.local' },
      csatRating: 5,
      csatComment: 'Fast fix!',
      csatRatedAt: mockDate,
    },
    {
      id: 'ticket-2',
      title: 'General Question',
      status: 'OPEN',
      priority: 'LOW',
      department: 'GENERAL',
      createdAt: mockDate,
      updatedAt: mockDate,
      assigneeId: null,
      creator: { id: 'u2', fullName: 'Charlie Customer', email: 'charlie@example.com' },
      assignee: null,
      csatRating: null,
      csatComment: null,
      csatRatedAt: null,
    },
  ];

  const mockAgents = [
    {
      id: 'agent-1',
      fullName: 'Agent Bob',
      email: 'bob@ticketsupport.local',
      role: 'AGENT',
      department: 'TECHNICAL_SUPPORT',
      lastAssignedAt: mockDate,
    },
  ];

  beforeEach(() => {
    prisma = {
      ticket: {
        findMany: vi.fn(),
      },
      user: {
        findMany: vi.fn(),
      },
    };

    service = new ReportsService(prisma as any);
  });

  describe('getSummary', () => {
    it('should aggregate metrics, department volumes, and CSAT breakdown', async () => {
      prisma.ticket.findMany.mockResolvedValue(mockTickets);
      prisma.user.findMany.mockResolvedValue(mockAgents);

      const summary = await service.getSummary({ id: 'staff-1', role: 'ADMIN' });

      expect(summary.kpis.totalTickets).toBe(2);
      expect(summary.kpis.resolvedTickets).toBe(1);
      expect(summary.kpis.openTickets).toBe(1);
      expect(summary.departments.technicalSupport).toBe(1);
      expect(summary.departments.general).toBe(1);
      expect(summary.csat.totalRatings).toBe(1);
      expect(summary.csat.average).toBe(5);
      expect(summary.agents.length).toBe(1);
      expect(summary.agents[0].fullName).toBe('Agent Bob');
      expect(summary.agents[0].resolvedCount).toBe(1);
    });

    it('should throw ForbiddenException if a CUSTOMER accesses reports', async () => {
      await expect(
        service.getSummary({ id: 'cust-1', role: 'CUSTOMER' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('uses SQL groupBy and count aggregations when available instead of scanning all ticket rows', async () => {
      const sqlPrisma = {
        ticket: {
          findMany: vi.fn(),
          groupBy: vi
            .fn()
            .mockResolvedValueOnce([
              { status: 'OPEN', _count: { _all: 2 } },
              { status: 'RESOLVED', _count: { _all: 3 } },
            ])
            .mockResolvedValueOnce([
              { department: 'TECHNICAL_SUPPORT', _count: { _all: 4 } },
              { department: 'GENERAL', _count: { _all: 1 } },
            ])
            .mockResolvedValueOnce([
              { csatRating: 5, _count: { _all: 2 } },
              { csatRating: 4, _count: { _all: 1 } },
            ])
            .mockResolvedValueOnce([
              { assigneeId: 'agent-1', status: 'OPEN', _count: { _all: 1 } },
              { assigneeId: 'agent-1', status: 'RESOLVED', _count: { _all: 3 } },
            ])
            .mockResolvedValueOnce([
              { assigneeId: 'agent-1', _count: { _all: 3 }, _sum: { csatRating: 14 } },
            ]),
          count: vi.fn().mockResolvedValue(1),
        },
        user: {
          findMany: vi.fn().mockResolvedValue(mockAgents),
        },
      };

      const sqlService = new ReportsService(sqlPrisma as any);
      const summary = await sqlService.getSummary({ id: 'staff-1', role: 'ADMIN' });

      expect(sqlPrisma.ticket.findMany).not.toHaveBeenCalled();
      expect(sqlPrisma.ticket.groupBy).toHaveBeenCalledTimes(5);
      expect(sqlPrisma.ticket.count).toHaveBeenCalledTimes(1);
      expect(summary.kpis.totalTickets).toBe(5);
      expect(summary.kpis.openTickets).toBe(2);
      expect(summary.kpis.resolvedTickets).toBe(3);
      expect(summary.kpis.unassignedTickets).toBe(1);
      expect(summary.kpis.resolutionRate).toBe(60);
      expect(summary.departments).toEqual({ technicalSupport: 4, general: 1 });
      expect(summary.csat.totalRatings).toBe(3);
      expect(summary.csat.average).toBe(4.7);
      expect(summary.csat.distribution.fiveStar).toBe(2);
      expect(summary.agents[0].assignedCount).toBe(4);
      expect(summary.agents[0].resolvedCount).toBe(3);
      expect(summary.agents[0].csatAverage).toBe(4.7);
    });
  });

  describe('exportTicketsCsv', () => {
    it('should format CSV with correct headers and escaped fields', async () => {
      prisma.ticket.findMany.mockResolvedValue(mockTickets);

      const csv = await service.exportTicketsCsv(
        { department: 'TECHNICAL_SUPPORT' },
        { id: 'admin-1', role: 'ADMIN' },
      );

      expect(csv).toContain('"Ticket ID","Title","Department","Priority","Status"');
      expect(csv).toContain('"ticket-1","Server Outage","TECHNICAL_SUPPORT","HIGH","RESOLVED"');
      expect(csv).toContain('"Alice Customer"');
      expect(csv).toContain('"Fast fix!"');
    });

    it('should escape internal double quotes according to RFC 4180', () => {
      expect(escapeCsvField('Hello "World"')).toBe('"Hello ""World"""');
      expect(escapeCsvField(null)).toBe('""');
    });

    it('should neutralize CSV formula injection characters (=, +, -, @, tab, CR)', () => {
      expect(escapeCsvField('=CMD()')).toBe('"\'=CMD()"');
      expect(escapeCsvField('+1234')).toBe('"\'+1234"');
      expect(escapeCsvField('-1+1')).toBe('"\'-1+1"');
      expect(escapeCsvField('@SUM(A1:A2)')).toBe('"\'@SUM(A1:A2)"');
    });
  });

  describe('exportCsatCsv', () => {
    it('should export only tickets with CSAT ratings', async () => {
      prisma.ticket.findMany.mockResolvedValue([mockTickets[0]]);

      const csv = await service.exportCsatCsv({ id: 'agent-1', role: 'AGENT' });

      expect(csv).toContain('"Ticket ID","Title","Department","CSAT Rating"');
      expect(csv).toContain('"ticket-1","Server Outage","TECHNICAL_SUPPORT","5","Fast fix!"');
    });
  });
});
