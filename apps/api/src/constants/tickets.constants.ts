export const ACTIVE_TICKET_STATUSES = ['OPEN', 'IN_PROGRESS', 'NEEDS_INFO'] as const;

export const URGENCY_CRITICAL_KEYWORDS: readonly string[] = [
  'production down',
  'outage',
  'crash',
  'security breach',
  'data loss',
  'sev-1',
  'sev1',
  'p1',
  'system offline',
  'emergency',
  'critical bug',
  'database down',
  'urgent',
];

export const SPECIALTY_PATTERNS: ReadonlyArray<{ specialty: string; pattern: RegExp }> = [
  {
    specialty: 'NETWORK',
    pattern:
      /\b(network|dns|vpn|firewall|connectivity|latency|wifi|router|ip address|packet loss|ssl cert)\b/i,
  },
  {
    specialty: 'IDENTITY',
    pattern:
      /\b(auth|login|sso|mfa|password|saml|jwt|token|account lockout|permission|unauthorized|2fa)\b/i,
  },
  {
    specialty: 'BILLING',
    pattern: /\b(billing|invoice|payment|charge|refund|credit card|pricing|subscription|receipt|stripe)\b/i,
  },
  {
    specialty: 'HARDWARE',
    pattern: /\b(laptop|monitor|printer|keyboard|mouse|headset|hardware|dock|macbook|workstation)\b/i,
  },
  {
    specialty: 'SOFTWARE',
    pattern:
      /\b(bug|crash|deploy|api|database|postgres|frontend|backend|500 error|exception|unhandled|null pointer)\b/i,
  },
];

export const COMMENT_PREFIXES = {
  CUSTOMER_AMENDMENT: '[CUSTOMER AMENDMENT]',
  FOLLOW_UP: '[FOLLOW-UP',
} as const;

export const DEFAULT_MAX_ACTIVE_TICKETS_PER_AGENT = 5;

export const COALESCIBLE_NOTIFICATION_TYPES: ReadonlySet<string> = new Set([
  'TICKET_ASSIGNED',
  'TICKET_STATUS_CHANGED',
  'TICKET_NOTE_POSTED',
  'TICKET_FOLLOW_UP_REQUESTED',
  'TICKET_CUSTOMER_AMENDED',
]);

export const NOTIFICATION_COALESCE_WINDOW_MS = 2 * 60 * 1000;

export const DEFAULT_NOTIFICATION_PREFERENCES = {
  emailOnAssigned: true,
  emailOnStatusChanged: true,
  emailOnNewNote: true,
  emailOnSlaBreach: true,
  inAppEnabled: true,
} as const;
