import {
  DEMO_BASELINE_BANNER_TITLE,
  DEMO_BASELINE_KB_SLUGS,
  DEMO_BASELINE_TICKET_COUNT,
  DEMO_BASELINE_TICKET_TITLES,
  DEMO_MAX_CUSTOM_TICKETS_DEFAULT,
  DEMO_SWEEP_TTL_MINUTES_DEFAULT,
} from '../../constants/sandbox.constants.js';

export {
  DEMO_BASELINE_BANNER_TITLE,
  DEMO_BASELINE_KB_SLUGS,
  DEMO_BASELINE_TICKET_TITLES,
};

/**
 * Returns true when interactive demo login and simulation endpoints are permitted.
 */
export function isDemoModeEnabled(): boolean {
  return process.env.DEMO_MODE === 'true';
}

/**
 * Returns true when anti-griefing sandbox guardrails (credential locks,
 * baseline content preservation, and rolling FIFO ticket caps) should be enforced.
 */
export function isDemoSandboxEnforced(): boolean {
  return process.env.DEMO_MODE === 'true';
}

/**
 * Resolves the maximum total tickets retained in sandbox mode (15 seeded + custom buffer).
 */
export function getDemoMaxTotalTickets(): number {
  const customCap = Number(process.env.DEMO_MAX_CUSTOM_TICKETS);
  const resolvedCustomCap =
    Number.isFinite(customCap) && customCap > 0
      ? Math.floor(customCap)
      : DEMO_MAX_CUSTOM_TICKETS_DEFAULT;
  return DEMO_BASELINE_TICKET_COUNT + resolvedCustomCap;
}

/**
 * Returns the TTL window (in milliseconds) after which visitor-generated demo
 * records are swept automatically by the background sweeper. Defaults to 30m.
 */
export function getDemoSweepTtlMs(): number {
  const configuredMinutes = Number(process.env.DEMO_SWEEP_TTL_MINUTES);
  const minutes =
    Number.isFinite(configuredMinutes) && configuredMinutes > 0
      ? Math.floor(configuredMinutes)
      : DEMO_SWEEP_TTL_MINUTES_DEFAULT;
  return minutes * 60_000;
}

/**
 * Enforces a rolling FIFO cap on total tickets in Demo Mode so spam never
 * accumulates unboundedly in PostgreSQL, keeping the newest records and `keepTicketId`.
 */
export async function enforceDemoTicketFifoCap(
  prisma: {
    ticket?: {
      count?: () => Promise<number>;
      findMany?: (args: any) => Promise<Array<{ id: string }>>;
      deleteMany?: (args: any) => Promise<unknown>;
    };
  },
  keepTicketId: string,
): Promise<void> {
  if (
    !isDemoSandboxEnforced() ||
    typeof prisma?.ticket?.count !== 'function' ||
    typeof prisma?.ticket?.findMany !== 'function' ||
    typeof prisma?.ticket?.deleteMany !== 'function'
  ) {
    return;
  }

  const maxTickets = getDemoMaxTotalTickets();
  const total = await prisma.ticket.count().catch(() => 0);
  if (total <= maxTickets) {
    return;
  }

  const overflow = total - maxTickets;
  const oldest = await prisma.ticket
    .findMany({
      where: {
        id: { not: keepTicketId },
        title: { notIn: Array.from(DEMO_BASELINE_TICKET_TITLES) },
      },
      orderBy: { createdAt: 'asc' },
      take: overflow,
      select: { id: true },
    })
    .catch(() => []);

  if (oldest.length > 0) {
    await prisma.ticket
      .deleteMany({
        where: { id: { in: oldest.map((t) => t.id) } },
      })
      .catch(() => {});
  }
}
