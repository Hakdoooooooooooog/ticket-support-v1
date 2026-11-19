export const CANONICAL_DEMO_EMAILS: ReadonlySet<string> = new Set([
  'admin@ticketsupport.local',
  'agent@ticketsupport.local',
  'marco@ticketsupport.local',
  'elena@ticketsupport.local',
  'priya@ticketsupport.local',
  'customer@ticketsupport.local',
  'david@ticketsupport.local',
]);

export const DEMO_BASELINE_TICKET_COUNT = 15;
export const DEMO_MAX_CUSTOM_TICKETS_DEFAULT = 25;
export const DEMO_SWEEP_TTL_MINUTES_DEFAULT = 30;
export const DEMO_RESET_COOLDOWN_MS = 5_000;
export const DEMO_SEED_TIMEOUT_MS = 60_000;
export const DEMO_ADVISORY_LOCK_ID = 849201;
export const DEMO_SWEEP_CRON = '*/15 * * * *';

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

export const SIMULATED_COLLISION_PEERS = [
  {
    id: 'sim-agent-marco',
    name: 'Marco Santos',
    email: 'marco@ticketsupport.local',
    role: 'AGENT',
  },
  {
    id: 'sim-agent-elena',
    name: 'Elena Rostova',
    email: 'elena@ticketsupport.local',
    role: 'AGENT',
  },
] as const;

export const DEMO_DEFAULT_MAIL_TRANSPORTS = {
  SANDBOX: 'demo-sandbox',
} as const;
