import { Injectable, ForbiddenException, Optional } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { TicketActorContext } from '../tickets/tickets.service.js';
import { RedisCacheService } from '../common/cache/redis-cache.service.js';

export interface ReportFilterOptions {
  status?: string;
  priority?: string;
  department?: string;
  dateFrom?: string;
  dateTo?: string;
}

export function escapeCsvField(val: unknown): string {
  if (val === null || val === undefined) return '""';
  const str = String(val);
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
  const safeStr = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safeStr.replace(/"/g, '""')}"`;
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly redisCache?: RedisCacheService,
  ) {}

  protected assertStaffAccess(actor?: TicketActorContext): void {
    if (actor && actor.role === 'CUSTOMER') {
      throw new ForbiddenException('Only staff members can access operational reports and exports');
    }
  }

  /**
   * Aggregates key helpdesk metrics, department volumes, CSAT distribution,
   * and per-agent resolution performance via SQL groupBy/count aggregations.
   */
  async getSummary(actor?: TicketActorContext) {
    this.assertStaffAccess(actor);

    const computeSummary = async () => {
      const canUseSqlAggregation =
        typeof (this.prisma.ticket as any).groupBy === 'function' &&
        typeof (this.prisma.ticket as any).count === 'function';

      if (!canUseSqlAggregation) {
        return this.computeSummaryFromRows();
      }

      const [
        statusGroups,
        departmentGroups,
        csatGroups,
        assigneeStatusGroups,
        assigneeCsatGroups,
        unassignedTickets,
        agents,
      ] = await Promise.all([
        this.prisma.ticket.groupBy({
          by: ['status'],
          _count: { _all: true },
        }),
        this.prisma.ticket.groupBy({
          by: ['department'],
          _count: { _all: true },
        }),
        this.prisma.ticket.groupBy({
          by: ['csatRating'],
          where: { csatRating: { gt: 0 } },
          _count: { _all: true },
        }),
        this.prisma.ticket.groupBy({
          by: ['assigneeId', 'status'],
          where: { assigneeId: { not: null } },
          _count: { _all: true },
        }),
        this.prisma.ticket.groupBy({
          by: ['assigneeId'],
          where: { assigneeId: { not: null }, csatRating: { gt: 0 } },
          _count: { _all: true },
          _sum: { csatRating: true },
        }),
        this.prisma.ticket.count({
          where: { assigneeId: null },
        }),
        this.prisma.user.findMany({
          where: {
            role: { in: ['AGENT', 'ADMIN'] },
          },
          select: {
            id: true,
            fullName: true,
            email: true,
            role: true,
            department: true,
            lastAssignedAt: true,
          },
          orderBy: [{ fullName: 'asc' }],
        }),
      ]);

      const statusCounts: Record<string, number> = {};
      let totalTickets = 0;
      for (const row of statusGroups) {
        const count = row._count._all;
        statusCounts[row.status] = count;
        totalTickets += count;
      }

      const openTickets = statusCounts['OPEN'] || 0;
      const inProgressTickets = statusCounts['IN_PROGRESS'] || 0;
      const needsInfoTickets = statusCounts['NEEDS_INFO'] || 0;
      const resolvedTickets = statusCounts['RESOLVED'] || 0;
      const closedTickets = statusCounts['CLOSED'] || 0;

      const deptCounts: Record<string, number> = {};
      for (const row of departmentGroups) {
        deptCounts[String(row.department)] = row._count._all;
      }

      const csatMap: Record<number, number> = {};
      let csatTotalRatings = 0;
      let csatSum = 0;
      for (const row of csatGroups) {
        if (typeof row.csatRating === 'number') {
          const count = row._count._all;
          csatMap[row.csatRating] = count;
          csatTotalRatings += count;
          csatSum += row.csatRating * count;
        }
      }

      const csatAverage =
        csatTotalRatings > 0 ? Number((csatSum / csatTotalRatings).toFixed(1)) : null;

      const assigneeTotals = new Map<string, { assigned: number; resolved: number }>();
      for (const row of assigneeStatusGroups) {
        if (!row.assigneeId) continue;
        const entry = assigneeTotals.get(row.assigneeId) || { assigned: 0, resolved: 0 };
        const count = row._count._all;
        entry.assigned += count;
        if (row.status === 'RESOLVED' || row.status === 'CLOSED') {
          entry.resolved += count;
        }
        assigneeTotals.set(row.assigneeId, entry);
      }

      const assigneeCsatMap = new Map<string, { count: number; sum: number }>();
      for (const row of assigneeCsatGroups) {
        if (!row.assigneeId) continue;
        assigneeCsatMap.set(row.assigneeId, {
          count: row._count._all,
          sum: row._sum.csatRating || 0,
        });
      }

      const agentStats = agents.map((agent) => {
        const totals = assigneeTotals.get(agent.id) || { assigned: 0, resolved: 0 };
        const csat = assigneeCsatMap.get(agent.id);
        const agentCsatAvg =
          csat && csat.count > 0 ? Number((csat.sum / csat.count).toFixed(1)) : null;

        return {
          id: agent.id,
          fullName: agent.fullName,
          email: agent.email,
          role: agent.role,
          department: agent.department || 'TECHNICAL_SUPPORT',
          lastAssignedAt: agent.lastAssignedAt ? agent.lastAssignedAt.toISOString() : null,
          assignedCount: totals.assigned,
          resolvedCount: totals.resolved,
          csatAverage: agentCsatAvg,
          csatRatingsCount: csat?.count || 0,
        };
      });

      return {
        kpis: {
          totalTickets,
          openTickets,
          inProgressTickets,
          needsInfoTickets,
          resolvedTickets,
          closedTickets,
          unassignedTickets,
          resolutionRate:
            totalTickets > 0
              ? Number((((resolvedTickets + closedTickets) / totalTickets) * 100).toFixed(1))
              : 0,
        },
        departments: {
          technicalSupport: deptCounts['TECHNICAL_SUPPORT'] || 0,
          general: deptCounts['GENERAL'] || 0,
        },
        csat: {
          totalRatings: csatTotalRatings,
          average: csatAverage,
          distribution: {
            fiveStar: csatMap[5] || 0,
            fourStar: csatMap[4] || 0,
            threeStar: csatMap[3] || 0,
            twoStar: csatMap[2] || 0,
            oneStar: csatMap[1] || 0,
          },
        },
        agents: agentStats,
      };
    };

    if (this.redisCache) {
      return this.redisCache.remember('reports:summary', 30, computeSummary);
    }

    return computeSummary();
  }

  private async computeSummaryFromRows() {
    const [tickets, agents] = await Promise.all([
      this.prisma.ticket.findMany({
        select: {
          id: true,
          status: true,
          priority: true,
          department: true,
          createdAt: true,
          assigneeId: true,
          csatRating: true,
          csatRatedAt: true,
        },
      }),
      this.prisma.user.findMany({
        where: {
          role: { in: ['AGENT', 'ADMIN'] },
        },
        select: {
          id: true,
          fullName: true,
          email: true,
          role: true,
          department: true,
          lastAssignedAt: true,
        },
        orderBy: [{ fullName: 'asc' }],
      }),
    ]);

    const totalTickets = tickets.length;
    const openTickets = tickets.filter((t) => t.status === 'OPEN').length;
    const inProgressTickets = tickets.filter((t) => t.status === 'IN_PROGRESS').length;
    const needsInfoTickets = tickets.filter((t) => t.status === 'NEEDS_INFO').length;
    const resolvedTickets = tickets.filter((t) => t.status === 'RESOLVED').length;
    const closedTickets = tickets.filter((t) => t.status === 'CLOSED').length;

    const techSupportTickets = tickets.filter(
      (t) => (t.department as string) === 'TECHNICAL_SUPPORT',
    ).length;
    const generalTickets = tickets.filter((t) => (t.department as string) === 'GENERAL').length;

    const ratedTickets = tickets.filter(
      (t) => typeof t.csatRating === 'number' && t.csatRating > 0,
    );
    const csatTotalRatings = ratedTickets.length;
    const csatSum = ratedTickets.reduce((acc, t) => acc + (t.csatRating || 0), 0);
    const csatAverage =
      csatTotalRatings > 0 ? Number((csatSum / csatTotalRatings).toFixed(1)) : null;

    const agentStats = agents.map((agent) => {
      const assigned = tickets.filter((t) => t.assigneeId === agent.id);
      const resolved = assigned.filter((t) => t.status === 'RESOLVED' || t.status === 'CLOSED');
      const agentRated = assigned.filter(
        (t) => typeof t.csatRating === 'number' && t.csatRating > 0,
      );
      const agentCsatSum = agentRated.reduce((acc, t) => acc + (t.csatRating || 0), 0);
      const agentCsatAvg =
        agentRated.length > 0 ? Number((agentCsatSum / agentRated.length).toFixed(1)) : null;

      return {
        id: agent.id,
        fullName: agent.fullName,
        email: agent.email,
        role: agent.role,
        department: agent.department || 'TECHNICAL_SUPPORT',
        lastAssignedAt: agent.lastAssignedAt ? agent.lastAssignedAt.toISOString() : null,
        assignedCount: assigned.length,
        resolvedCount: resolved.length,
        csatAverage: agentCsatAvg,
        csatRatingsCount: agentRated.length,
      };
    });

    return {
      kpis: {
        totalTickets,
        openTickets,
        inProgressTickets,
        needsInfoTickets,
        resolvedTickets,
        closedTickets,
        unassignedTickets: tickets.filter((t) => !t.assigneeId).length,
        resolutionRate:
          totalTickets > 0
            ? Number((((resolvedTickets + closedTickets) / totalTickets) * 100).toFixed(1))
            : 0,
      },
      departments: {
        technicalSupport: techSupportTickets,
        general: generalTickets,
      },
      csat: {
        totalRatings: csatTotalRatings,
        average: csatAverage,
        distribution: {
          fiveStar: ratedTickets.filter((t) => t.csatRating === 5).length,
          fourStar: ratedTickets.filter((t) => t.csatRating === 4).length,
          threeStar: ratedTickets.filter((t) => t.csatRating === 3).length,
          twoStar: ratedTickets.filter((t) => t.csatRating === 2).length,
          oneStar: ratedTickets.filter((t) => t.csatRating === 1).length,
        },
      },
      agents: agentStats,
    };
  }

  /**
   * Generates formatted CSV for all tickets matching criteria.
   */
  async exportTicketsCsv(filters?: ReportFilterOptions, actor?: TicketActorContext): Promise<string> {
    this.assertStaffAccess(actor);

    const where: Record<string, unknown> = {};

    if (filters?.status && filters.status !== 'ALL') {
      where.status = filters.status;
    }
    if (filters?.priority && filters.priority !== 'ALL') {
      where.priority = filters.priority;
    }
    if (filters?.department && filters.department !== 'ALL') {
      where.department = filters.department;
    }
    if (filters?.dateFrom || filters?.dateTo) {
      where.createdAt = {
        ...(filters.dateFrom ? { gte: new Date(filters.dateFrom) } : {}),
        ...(filters.dateTo ? { lte: new Date(filters.dateTo) } : {}),
      };
    }

    const tickets = await this.prisma.ticket.findMany({
      where: Object.keys(where).length > 0 ? where : undefined,
      include: {
        creator: { select: { id: true, fullName: true, email: true } },
        assignee: { select: { id: true, fullName: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const headers = [
      'Ticket ID',
      'Title',
      'Department',
      'Priority',
      'Status',
      'Created At',
      'Updated At',
      'Customer Name',
      'Customer Email',
      'Assignee Name',
      'Assignee Email',
      'CSAT Rating',
      'CSAT Comment',
    ];

    const rows = tickets.map((t) => [
      escapeCsvField(t.id),
      escapeCsvField(t.title),
      escapeCsvField(t.department),
      escapeCsvField(t.priority),
      escapeCsvField(t.status),
      escapeCsvField(t.createdAt.toISOString()),
      escapeCsvField(t.updatedAt.toISOString()),
      escapeCsvField(t.creator?.fullName || 'Anonymous'),
      escapeCsvField(t.creator?.email || ''),
      escapeCsvField(t.assignee?.fullName || 'Unassigned'),
      escapeCsvField(t.assignee?.email || ''),
      escapeCsvField(t.csatRating !== null ? t.csatRating : ''),
      escapeCsvField(t.csatComment || ''),
    ]);

    const csvContent = [
      headers.map(escapeCsvField).join(','),
      ...rows.map((row) => row.join(',')),
    ].join('\r\n');

    return csvContent;
  }

  /**
   * Generates formatted CSV for CSAT customer survey feedback.
   */
  async exportCsatCsv(actor?: TicketActorContext): Promise<string> {
    this.assertStaffAccess(actor);

    const tickets = await this.prisma.ticket.findMany({
      where: {
        csatRating: { not: null },
      },
      include: {
        creator: { select: { fullName: true, email: true } },
        assignee: { select: { fullName: true, email: true } },
      },
      orderBy: { csatRatedAt: 'desc' },
    });

    const headers = [
      'Ticket ID',
      'Title',
      'Department',
      'CSAT Rating',
      'Customer Feedback',
      'Rated At',
      'Customer Name',
      'Customer Email',
      'Resolved By Agent',
    ];

    const rows = tickets.map((t) => [
      escapeCsvField(t.id),
      escapeCsvField(t.title),
      escapeCsvField(t.department),
      escapeCsvField(t.csatRating),
      escapeCsvField(t.csatComment || ''),
      escapeCsvField(t.csatRatedAt ? t.csatRatedAt.toISOString() : ''),
      escapeCsvField(t.creator?.fullName || 'Customer'),
      escapeCsvField(t.creator?.email || ''),
      escapeCsvField(t.assignee?.fullName || 'Unassigned'),
    ]);

    const csvContent = [
      headers.map(escapeCsvField).join(','),
      ...rows.map((row) => row.join(',')),
    ].join('\r\n');

    return csvContent;
  }
}
