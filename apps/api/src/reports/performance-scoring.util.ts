export type PerformanceTier =
  | 'TOP_PERFORMER'
  | 'STRONG'
  | 'NEEDS_COACHING'
  | 'CALIBRATING';

export interface ScorableTicketRow {
  id: string;
  status: string;
  priority: string;
  department: string;
  createdAt: Date;
  creatorId?: string | null;
  assigneeId?: string | null;
  resolvedById?: string | null;
  firstRespondedAt?: Date | null;
  firstResponseDueAt?: Date | null;
  firstResponseBreachedAt?: Date | null;
  resolvedAt?: Date | null;
  resolutionDueAt?: Date | null;
  resolutionBreachedAt?: Date | null;
  slaPausedTotalMinutes?: number | null;
  reopenCount?: number | null;
  csatRating?: number | null;
  csatResponseRating?: number | null;
  csatCommunicationRating?: number | null;
  csatResolutionRating?: number | null;
  comments?: Array<{ content?: string | null }> | null;
}

export interface ScorableAgentRow {
  id: string;
  fullName: string;
  email: string;
  role: string;
  department?: string | null;
  lastAssignedAt?: Date | null;
}

export interface DimensionAverages {
  responsiveness: number | null;
  communication: number | null;
  resolution: number | null;
}

const BAYESIAN_PRIOR_WEIGHT = 3;
const DEFAULT_PRIOR_MEAN = 4.0;
const CALIBRATION_MIN_TICKETS = 3;

function round1(val: number): number {
  return Number(val.toFixed(1));
}

function round0(val: number): number {
  return Math.round(val);
}

function isCancelledTicket(ticket: ScorableTicketRow): boolean {
  return Boolean(
    ticket.comments?.some((c) =>
      c?.content?.startsWith('[CUSTOMER CANCELLED]'),
    ),
  );
}

function isSelfDealtTicket(ticket: ScorableTicketRow): boolean {
  const owner = ticket.resolvedById || ticket.assigneeId;
  return Boolean(owner && ticket.creatorId && owner === ticket.creatorId);
}

function computeDimensions(rows: ScorableTicketRow[]): DimensionAverages {
  const avgField = (
    getter: (t: ScorableTicketRow) => number | null | undefined,
  ): number | null => {
    const vals = rows
      .map(getter)
      .filter((v): v is number => typeof v === 'number' && v >= 1 && v <= 5);
    if (vals.length === 0) return null;
    return round1(vals.reduce((s, v) => s + v, 0) / vals.length);
  };

  return {
    responsiveness: avgField((t) => t.csatResponseRating),
    communication: avgField((t) => t.csatCommunicationRating),
    resolution: avgField((t) => t.csatResolutionRating),
  };
}

function computeSlaAdherenceForRows(rows: ScorableTicketRow[]): {
  slaAdherenceRate: number | null;
  firstResponseComplianceRate: number | null;
  resolutionComplianceRate: number | null;
  avgFirstResponseMinutes: number | null;
  avgResolutionMinutes: number | null;
} {
  const frtEvaluated = rows.filter(
    (t) => t.firstRespondedAt || t.firstResponseBreachedAt,
  );
  const frtMet = frtEvaluated.filter((t) => {
    if (t.firstResponseBreachedAt) return false;
    if (t.firstRespondedAt && t.firstResponseDueAt) {
      return (
        new Date(t.firstRespondedAt).getTime() <=
        new Date(t.firstResponseDueAt).getTime()
      );
    }
    return Boolean(t.firstRespondedAt);
  });

  const resEvaluated = rows.filter(
    (t) =>
      t.status === 'RESOLVED' ||
      t.status === 'CLOSED' ||
      Boolean(t.resolutionBreachedAt),
  );
  const resMet = resEvaluated.filter((t) => {
    if (t.resolutionBreachedAt) return false;
    if (t.resolvedAt && t.resolutionDueAt) {
      return (
        new Date(t.resolvedAt).getTime() <=
        new Date(t.resolutionDueAt).getTime()
      );
    }
    return t.status === 'RESOLVED' || t.status === 'CLOSED';
  });

  const firstResponseComplianceRate =
    frtEvaluated.length > 0
      ? round1((frtMet.length / frtEvaluated.length) * 100)
      : null;

  const resolutionComplianceRate =
    resEvaluated.length > 0
      ? round1((resMet.length / resEvaluated.length) * 100)
      : null;

  const combinedChecks = frtEvaluated.length + resEvaluated.length;
  const combinedMet = frtMet.length + resMet.length;
  const slaAdherenceRate =
    combinedChecks > 0 ? round1((combinedMet / combinedChecks) * 100) : null;

  const frtMinutesList = rows
    .filter((t) => t.firstRespondedAt)
    .map((t) =>
      Math.max(
        0,
        (new Date(t.firstRespondedAt!).getTime() -
          new Date(t.createdAt).getTime()) /
          60000,
      ),
    );
  const avgFirstResponseMinutes =
    frtMinutesList.length > 0
      ? round0(
          frtMinutesList.reduce((s, v) => s + v, 0) / frtMinutesList.length,
        )
      : null;

  const resMinutesList = rows
    .filter((t) => t.resolvedAt)
    .map((t) => {
      const rawMins =
        (new Date(t.resolvedAt!).getTime() -
          new Date(t.createdAt).getTime()) /
        60000;
      const pausedMins = t.slaPausedTotalMinutes ?? 0;
      return Math.max(0, rawMins - pausedMins);
    });
  const avgResolutionMinutes =
    resMinutesList.length > 0
      ? round0(
          resMinutesList.reduce((s, v) => s + v, 0) / resMinutesList.length,
        )
      : null;

  return {
    slaAdherenceRate,
    firstResponseComplianceRate,
    resolutionComplianceRate,
    avgFirstResponseMinutes,
    avgResolutionMinutes,
  };
}

export function computeBayesianCsat(
  ratingSum: number,
  ratingCount: number,
  teamMean: number,
  priorWeight = BAYESIAN_PRIOR_WEIGHT,
): number | null {
  if (ratingCount <= 0) return null;
  const adjusted =
    (ratingSum + priorWeight * teamMean) / (ratingCount + priorWeight);
  return round1(adjusted);
}

export function buildPerformanceSummary(
  tickets: ScorableTicketRow[],
  agents: ScorableAgentRow[],
) {
  const nonCancelled = tickets.filter((t) => !isCancelledTicket(t));

  const totalTickets = tickets.length;
  const openTickets = tickets.filter((t) => t.status === 'OPEN').length;
  const inProgressTickets = tickets.filter(
    (t) => t.status === 'IN_PROGRESS',
  ).length;
  const needsInfoTickets = tickets.filter(
    (t) => t.status === 'NEEDS_INFO',
  ).length;
  const resolvedTickets = tickets.filter((t) => t.status === 'RESOLVED').length;
  const closedTickets = tickets.filter((t) => t.status === 'CLOSED').length;
  const unassignedTickets = tickets.filter((t) => !t.assigneeId).length;

  const techSupportTickets = tickets.filter(
    (t) => t.department === 'TECHNICAL_SUPPORT',
  ).length;
  const generalTickets = tickets.filter((t) => t.department === 'GENERAL').length;

  const ratedTickets = nonCancelled.filter(
    (t) => typeof t.csatRating === 'number' && t.csatRating > 0,
  );
  const csatTotalRatings = ratedTickets.length;
  const csatSum = ratedTickets.reduce((acc, t) => acc + (t.csatRating || 0), 0);
  const csatAverage =
    csatTotalRatings > 0 ? round1(csatSum / csatTotalRatings) : null;
  const teamMean = csatAverage ?? DEFAULT_PRIOR_MEAN;
  const csatBayesianAverage =
    csatTotalRatings > 0
      ? computeBayesianCsat(csatSum, csatTotalRatings, teamMean)
      : null;
  const positiveRatingsCount = ratedTickets.filter(
    (t) => (t.csatRating || 0) >= 4,
  ).length;
  const csatPositiveRate =
    csatTotalRatings > 0
      ? round1((positiveRatingsCount / csatTotalRatings) * 100)
      : null;
  const teamDimensions = computeDimensions(ratedTickets);

  const teamSla = computeSlaAdherenceForRows(nonCancelled);
  const resolvedOrClosedNonCancelled = nonCancelled.filter(
    (t) => t.status === 'RESOLVED' || t.status === 'CLOSED',
  );
  const reopenedAmongResolved = resolvedOrClosedNonCancelled.filter(
    (t) => (t.reopenCount ?? 0) > 0,
  ).length;
  const teamReopenRate =
    resolvedOrClosedNonCancelled.length > 0
      ? round1(
          (reopenedAmongResolved / resolvedOrClosedNonCancelled.length) * 100,
        )
      : 0;

  const agentStats = agents.map((agent) => {
    const validTickets = nonCancelled.filter((t) => !isSelfDealtTicket(t));
    const assigned = validTickets.filter((t) => t.assigneeId === agent.id);
    const resolved = validTickets.filter(
      (t) =>
        (t.status === 'RESOLVED' || t.status === 'CLOSED') &&
        (t.resolvedById ? t.resolvedById === agent.id : t.assigneeId === agent.id),
    );
    const agentRated = resolved.filter(
      (t) => typeof t.csatRating === 'number' && t.csatRating > 0,
    );
    // Include rated active/closed tickets assigned to agent if resolvedById wasn't set
    const ratedFallback =
      agentRated.length > 0
        ? agentRated
        : validTickets.filter(
            (t) =>
              (t.resolvedById ?? t.assigneeId) === agent.id &&
              typeof t.csatRating === 'number' &&
              t.csatRating > 0,
          );

    const agentCsatSum = ratedFallback.reduce(
      (acc, t) => acc + (t.csatRating || 0),
      0,
    );
    const agentCsatAvg =
      ratedFallback.length > 0
        ? round1(agentCsatSum / ratedFallback.length)
        : null;
    const agentBayesian = computeBayesianCsat(
      agentCsatSum,
      ratedFallback.length,
      teamMean,
    );
    const agentPositiveCount = ratedFallback.filter(
      (t) => (t.csatRating || 0) >= 4,
    ).length;
    const agentPositiveRate =
      ratedFallback.length > 0
        ? round1((agentPositiveCount / ratedFallback.length) * 100)
        : null;
    const agentDimensions = computeDimensions(ratedFallback);

    const agentOwnedTickets = validTickets.filter(
      (t) => (t.resolvedById ?? t.assigneeId) === agent.id,
    );
    const agentSla = computeSlaAdherenceForRows(agentOwnedTickets);

    const firstPassCount = resolved.filter(
      (t) => (t.reopenCount ?? 0) === 0,
    ).length;
    const firstPassResolutionRate =
      resolved.length > 0
        ? round1((firstPassCount / resolved.length) * 100)
        : null;

    // Composite Score (0-100):
    // 40% Customer Interaction (Bayesian CSAT blended 60/40 with dimension average when present)
    // 30% SLA Adherence
    // 20% First-Pass Resolution Rate (zero reopens)
    // 10% First Response Compliance
    let compositeScore: number | null = null;
    const isCalibrating =
      resolved.length < CALIBRATION_MIN_TICKETS &&
      ratedFallback.length < CALIBRATION_MIN_TICKETS;

    if (
      agentBayesian !== null ||
      agentSla.slaAdherenceRate !== null ||
      firstPassResolutionRate !== null
    ) {
      const dimValues = [
        agentDimensions.responsiveness,
        agentDimensions.communication,
        agentDimensions.resolution,
      ].filter((v): v is number => v !== null);
      const dimMean =
        dimValues.length > 0
          ? dimValues.reduce((s, v) => s + v, 0) / dimValues.length
          : null;
      const effectiveCsat5 =
        agentBayesian !== null && dimMean !== null
          ? agentBayesian * 0.6 + dimMean * 0.4
          : agentBayesian ?? dimMean ?? teamMean;
      const csatPct = ((effectiveCsat5 - 1) / 4) * 100;
      const slaPct = agentSla.slaAdherenceRate ?? 80;
      const fcrPct = firstPassResolutionRate ?? 85;
      const frtPct = agentSla.firstResponseComplianceRate ?? slaPct;

      compositeScore = round1(
        Math.min(
          100,
          Math.max(
            0,
            csatPct * 0.4 + slaPct * 0.3 + fcrPct * 0.2 + frtPct * 0.1,
          ),
        ),
      );
    }

    const performanceTier: PerformanceTier =
      isCalibrating || compositeScore === null
        ? 'CALIBRATING'
        : compositeScore >= 85
          ? 'TOP_PERFORMER'
          : compositeScore >= 70
            ? 'STRONG'
            : 'NEEDS_COACHING';

    return {
      id: agent.id,
      fullName: agent.fullName,
      email: agent.email,
      role: agent.role,
      department: agent.department || 'TECHNICAL_SUPPORT',
      lastAssignedAt: agent.lastAssignedAt
        ? agent.lastAssignedAt.toISOString()
        : null,
      assignedCount: assigned.length,
      resolvedCount: resolved.length,
      csatAverage: agentCsatAvg,
      csatBayesian: agentBayesian,
      csatPositiveRate: agentPositiveRate,
      csatRatingsCount: ratedFallback.length,
      dimensions: agentDimensions,
      slaAdherenceRate: agentSla.slaAdherenceRate,
      firstPassResolutionRate,
      avgFirstResponseMinutes: agentSla.avgFirstResponseMinutes,
      avgResolutionMinutes: agentSla.avgResolutionMinutes,
      compositeScore,
      performanceTier,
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
          ? round1(((resolvedTickets + closedTickets) / totalTickets) * 100)
          : 0,
    },
    departments: {
      technicalSupport: techSupportTickets,
      general: generalTickets,
    },
    csat: {
      totalRatings: csatTotalRatings,
      average: csatAverage,
      bayesianAverage: csatBayesianAverage,
      positiveRate: csatPositiveRate,
      dimensions: teamDimensions,
      distribution: {
        fiveStar: ratedTickets.filter((t) => t.csatRating === 5).length,
        fourStar: ratedTickets.filter((t) => t.csatRating === 4).length,
        threeStar: ratedTickets.filter((t) => t.csatRating === 3).length,
        twoStar: ratedTickets.filter((t) => t.csatRating === 2).length,
        oneStar: ratedTickets.filter((t) => t.csatRating === 1).length,
      },
    },
    sla: {
      adherenceRate: teamSla.slaAdherenceRate,
      firstResponseComplianceRate: teamSla.firstResponseComplianceRate,
      resolutionComplianceRate: teamSla.resolutionComplianceRate,
      avgFirstResponseMinutes: teamSla.avgFirstResponseMinutes,
      avgResolutionMinutes: teamSla.avgResolutionMinutes,
      reopenRate: teamReopenRate,
    },
    agents: agentStats,
  };
}
