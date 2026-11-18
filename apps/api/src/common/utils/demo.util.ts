/**
 * Returns true when interactive demo login and simulation endpoints are permitted.
 */
export function isDemoModeEnabled(): boolean {
  if (process.env.DEMO_MODE === 'false') return false;
  if (process.env.DEMO_MODE === 'true') return true;
  return process.env.NODE_ENV !== 'production';
}

/**
 * Returns true when anti-griefing sandbox guardrails (credential locks,
 * baseline content preservation, and rolling FIFO ticket caps) should be enforced.
 *
 * In automated unit tests (NODE_ENV=test), guardrails are opt-in via DEMO_MODE=true
 * so pre-existing test suites remain unaffected while demo-specific tests can exercise locks.
 */
export function isDemoSandboxEnforced(): boolean {
  if (process.env.DEMO_MODE === 'false') {
    return false;
  }
  if (process.env.DEMO_MODE === 'true') {
    return true;
  }
  return process.env.NODE_ENV !== 'test';
}

/**
 * Resolves the maximum total tickets retained in sandbox mode (15 seeded + custom buffer).
 */
export function getDemoMaxTotalTickets(): number {
  const customCap = Number(process.env.DEMO_MAX_CUSTOM_TICKETS);
  const resolvedCustomCap =
    Number.isFinite(customCap) && customCap > 0 ? Math.floor(customCap) : 25;
  return 15 + resolvedCustomCap;
}

export const DEMO_BASELINE_TICKET_TITLES: readonly string[] = [
  'Production SSO SAML Assertion Failing (HTTP 401) for EU Workspace',
  'VPN Gateway Disconnects Every 10 Minutes on macOS Sequoia',
  'Webhook HMAC SHA-256 Signature Verification Timeout on Payment Events',
  'Duplicate Enterprise Seat Charge on November Tax Invoice',
  'Unable to Sign In After Replacing My Mobile Phone (2FA Lockout)',
  'Need PO Number Added to Annual Enterprise Renewal Quote',
  'Docker WSL2 Container OOM Crash During Prisma Schema Build',
  'Requesting Guest Wi-Fi Voucher Pass for Visiting Auditor on Thursday',
  'Download VAT-Compliant PDF Receipts for Q3 Team Subscriptions',
  'Provision GitHub Copilot & Figma Editor Seats for Design Onboarding',
  'Rotate MinIO S3 Vault Encryption Keys & Verify Object Checksums',
  'Fix Dual Monitor Flicker on Dell Thunderbolt USB-C Dock',
  'Investigate Redis Rate-Limiter Burst Threshold on Auth Endpoints',
  'Outlook Shared Mailbox Permissions Not Updating for Support Alias',
  'PostgreSQL Connection Pool Saturation Alert on Staging Read Replica',
];

export const DEMO_BASELINE_KB_SLUGS: readonly string[] = [
  'vpn-connection-gateway-troubleshooting',
  'sso-2fa-reset-authentication-guide',
  'email-sync-outlook-client-connection-errors',
  'docker-desktop-memory-allocation-wsl-troubleshooting',
  'external-monitor-and-usb-c-docking-station-setup',
  'invoice-and-billing-receipt-retrieval-guide',
  'software-license-and-saas-tool-provisioning',
  'account-role-permissions-and-access-escalation',
  'office-guest-wifi-pass-and-network-policy',
  'it-hardware-refresh-and-equipment-return-policy',
];

export const DEMO_BASELINE_BANNER_TITLE =
  'Elevated latency on EU-West Webhook Delivery Cluster';

/**
 * Returns the TTL window (in milliseconds) after which visitor-generated demo
 * records are swept automatically by the background sweeper. Defaults to 30m.
 */
export function getDemoSweepTtlMs(): number {
  const configuredMinutes = Number(process.env.DEMO_SWEEP_TTL_MINUTES);
  const minutes =
    Number.isFinite(configuredMinutes) && configuredMinutes > 0
      ? Math.floor(configuredMinutes)
      : 30;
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
