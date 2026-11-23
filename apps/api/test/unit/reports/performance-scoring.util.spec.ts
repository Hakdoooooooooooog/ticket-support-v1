import { describe, it, expect } from 'vitest';
import {
  buildPerformanceSummary,
  computeBayesianCsat,
  type ScorableAgentRow,
  type ScorableTicketRow,
} from '../../../src/reports/performance-scoring.util.js';

describe('performance-scoring.util', () => {
  const baseDate = new Date('2026-11-01T10:00:00.000Z');
  const agents: ScorableAgentRow[] = [
    {
      id: 'agent-1',
      fullName: 'Senior Agent',
      email: 'senior@ticketsupport.local',
      role: 'AGENT',
      department: 'TECHNICAL_SUPPORT',
      lastAssignedAt: baseDate,
    },
    {
      id: 'agent-2',
      fullName: 'New Agent',
      email: 'new@ticketsupport.local',
      role: 'AGENT',
      department: 'GENERAL',
      lastAssignedAt: null,
    },
  ];

  it('smooths low-sample ratings with Bayesian prior m=3 toward team mean', () => {
    // 1 single 5-star review when team mean is 4.0 -> (5 + 3*4.0) / (1 + 3) = 4.25 -> 4.3
    expect(computeBayesianCsat(5, 1, 4.0, 3)).toBe(4.3);
    // 10 consecutive 5-star reviews -> (50 + 12) / 13 = 4.769 -> 4.8
    expect(computeBayesianCsat(50, 10, 4.0, 3)).toBe(4.8);
    expect(computeBayesianCsat(0, 0, 4.0, 3)).toBeNull();
  });

  it('computes composite score, SLA adherence, FCR, and excludes self-dealt/cancelled tickets', () => {
    const makeSolvedTicket = (
      id: string,
      overrides: Partial<ScorableTicketRow> = {},
    ): ScorableTicketRow => ({
      id,
      status: 'RESOLVED',
      priority: 'HIGH',
      department: 'TECHNICAL_SUPPORT',
      createdAt: baseDate,
      creatorId: 'cust-1',
      assigneeId: 'agent-1',
      resolvedById: 'agent-1',
      firstRespondedAt: new Date(baseDate.getTime() + 10 * 60000),
      firstResponseDueAt: new Date(baseDate.getTime() + 60 * 60000),
      resolvedAt: new Date(baseDate.getTime() + 60 * 60000),
      resolutionDueAt: new Date(baseDate.getTime() + 240 * 60000),
      reopenCount: 0,
      csatRating: 5,
      csatResponseRating: 5,
      csatCommunicationRating: 5,
      csatResolutionRating: 5,
      comments: [],
      ...overrides,
    });

    const tickets: ScorableTicketRow[] = [
      makeSolvedTicket('t1'),
      makeSolvedTicket('t2'),
      makeSolvedTicket('t3'),
      // Cancelled ticket should not hurt SLA or count in CSAT numerator
      makeSolvedTicket('t4', {
        status: 'CLOSED',
        csatRating: null,
        comments: [{ content: '[CUSTOMER CANCELLED] Duplicate request' }],
      }),
      // Self-dealt ticket (creator == resolvedById) excluded from agent score
      makeSolvedTicket('t5', {
        creatorId: 'agent-1',
      }),
      // Calibration agent with only 1 solved ticket
      makeSolvedTicket('t6', {
        assigneeId: 'agent-2',
        resolvedById: 'agent-2',
      }),
    ];

    const summary = buildPerformanceSummary(tickets, agents);

    expect(summary.sla.adherenceRate).toBe(100);
    expect(summary.csat.dimensions).toEqual({
      responsiveness: 5,
      communication: 5,
      resolution: 5,
    });

    const senior = summary.agents.find((a) => a.id === 'agent-1')!;
    expect(senior.resolvedCount).toBe(3); // t4 cancelled & t5 self-dealt excluded
    expect(senior.slaAdherenceRate).toBe(100);
    expect(senior.firstPassResolutionRate).toBe(100);
    expect(senior.compositeScore).toBe(100);
    expect(senior.performanceTier).toBe('TOP_PERFORMER');

    const junior = summary.agents.find((a) => a.id === 'agent-2')!;
    expect(junior.resolvedCount).toBe(1);
    expect(junior.performanceTier).toBe('CALIBRATING');
  });
});
