import { Injectable, ForbiddenException, Optional } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { TicketActorContext } from '../tickets/tickets.service.js';
import { RedisCacheService } from '../common/cache/redis-cache.service.js';
import {
  buildPerformanceSummary,
  type ScorableAgentRow,
  type ScorableTicketRow,
} from './performance-scoring.util.js';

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
      throw new ForbiddenException(
        'Only staff members can access operational reports and exports',
      );
    }
  }

  protected assertAdminAccess(actor?: TicketActorContext): void {
    if (actor && actor.role !== 'ADMIN') {
      throw new ForbiddenException(
        'Only administrators can export raw CSV reports',
      );
    }
  }

  /**
   * Aggregates operational KPIs, SLA adherence, multi-dimensional CSAT,
   * Bayesian-adjusted satisfaction, and composite agent performance scores.
   * Agents receive team-wide benchmarks alongside their own performance row only.
   */
  async getSummary(actor?: TicketActorContext) {
    this.assertStaffAccess(actor);

    const computeTeamSummary = () => this.computeSummaryFromRows();

    const teamSummary = this.redisCache
      ? await this.redisCache.remember('reports:summary', 30, computeTeamSummary)
      : await computeTeamSummary();

    if (actor?.role === 'AGENT') {
      return {
        ...teamSummary,
        agents: teamSummary.agents.filter((agent) => agent.id === actor.id),
      };
    }

    return teamSummary;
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
          creatorId: true,
          assigneeId: true,
          resolvedById: true,
          firstRespondedAt: true,
          firstResponseDueAt: true,
          firstResponseBreachedAt: true,
          resolvedAt: true,
          resolutionDueAt: true,
          resolutionBreachedAt: true,
          slaPausedTotalMinutes: true,
          reopenCount: true,
          csatRating: true,
          csatResponseRating: true,
          csatCommunicationRating: true,
          csatResolutionRating: true,
          csatRatedAt: true,
          comments: {
            select: {
              content: true,
            },
          },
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

    return buildPerformanceSummary(
      tickets as unknown as ScorableTicketRow[],
      agents as unknown as ScorableAgentRow[],
    );
  }

  /**
   * Generates formatted CSV for all tickets matching criteria. Admin only.
   */
  async exportTicketsCsv(
    filters?: ReportFilterOptions,
    actor?: TicketActorContext,
  ): Promise<string> {
    this.assertStaffAccess(actor);
    this.assertAdminAccess(actor);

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
      'First Responded At',
      'Resolved At',
      'Resolution SLA Due',
      'Reopen Count',
      'Updated At',
      'Customer Name',
      'Customer Email',
      'Assignee Name',
      'Assignee Email',
      'CSAT Rating',
      'Response Rating',
      'Communication Rating',
      'Resolution Quality Rating',
      'CSAT Comment',
    ];

    const rows = tickets.map((t: any) => [
      escapeCsvField(t.id),
      escapeCsvField(t.title),
      escapeCsvField(t.department),
      escapeCsvField(t.priority),
      escapeCsvField(t.status),
      escapeCsvField(t.createdAt.toISOString()),
      escapeCsvField(t.firstRespondedAt ? t.firstRespondedAt.toISOString() : ''),
      escapeCsvField(t.resolvedAt ? t.resolvedAt.toISOString() : ''),
      escapeCsvField(t.resolutionDueAt ? t.resolutionDueAt.toISOString() : ''),
      escapeCsvField(t.reopenCount ?? 0),
      escapeCsvField(t.updatedAt.toISOString()),
      escapeCsvField(t.creator?.fullName || 'Anonymous'),
      escapeCsvField(t.creator?.email || ''),
      escapeCsvField(t.assignee?.fullName || 'Unassigned'),
      escapeCsvField(t.assignee?.email || ''),
      escapeCsvField(t.csatRating !== null && t.csatRating !== undefined ? t.csatRating : ''),
      escapeCsvField(
        t.csatResponseRating !== null && t.csatResponseRating !== undefined
          ? t.csatResponseRating
          : '',
      ),
      escapeCsvField(
        t.csatCommunicationRating !== null && t.csatCommunicationRating !== undefined
          ? t.csatCommunicationRating
          : '',
      ),
      escapeCsvField(
        t.csatResolutionRating !== null && t.csatResolutionRating !== undefined
          ? t.csatResolutionRating
          : '',
      ),
      escapeCsvField(t.csatComment || ''),
    ]);

    const csvContent = [
      headers.map(escapeCsvField).join(','),
      ...rows.map((row) => row.join(',')),
    ].join('\r\n');

    return csvContent;
  }

  /**
   * Generates formatted CSV for CSAT customer survey feedback. Admin only.
   */
  async exportCsatCsv(actor?: TicketActorContext): Promise<string> {
    this.assertStaffAccess(actor);
    this.assertAdminAccess(actor);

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
      'Response Rating',
      'Communication Rating',
      'Resolution Quality Rating',
      'Customer Feedback',
      'Rated At',
      'Customer Name',
      'Customer Email',
      'Resolved By Agent',
    ];

    const rows = tickets.map((t: any) => [
      escapeCsvField(t.id),
      escapeCsvField(t.title),
      escapeCsvField(t.department),
      escapeCsvField(t.csatRating),
      escapeCsvField(
        t.csatResponseRating !== null && t.csatResponseRating !== undefined
          ? t.csatResponseRating
          : '',
      ),
      escapeCsvField(
        t.csatCommunicationRating !== null && t.csatCommunicationRating !== undefined
          ? t.csatCommunicationRating
          : '',
      ),
      escapeCsvField(
        t.csatResolutionRating !== null && t.csatResolutionRating !== undefined
          ? t.csatResolutionRating
          : '',
      ),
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
