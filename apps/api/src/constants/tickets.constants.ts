export const ACTIVE_TICKET_STATUSES = ['OPEN', 'IN_PROGRESS', 'NEEDS_INFO'] as const;

export const PRIORITY_RANK: Record<'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT', number> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  URGENT: 4,
};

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

export const URGENCY_NEGATION_PREFIX =
  '(?:not|no|never|without|non[-\\s]?|isn\'t|is\\s+not|aren\'t|are\\s+not|hardly|neither)\\s+';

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
  CUSTOMER_REPLY: '[CUSTOMER REPLY]',
  CUSTOMER_REOPEN: '[CUSTOMER RE-OPEN]',
  CUSTOMER_CONFIRMATION: '[CUSTOMER CONFIRMATION]',
  CUSTOMER_CANCELLED: '[CUSTOMER CANCELLED]',
  FOLLOW_UP: '[FOLLOW-UP',
  FOLLOW_UP_REQUESTED: '[FOLLOW-UP REQUESTED]',
  HANDOFF: '[HANDOFF]',
  ESCALATION_OVERRIDE: '[ESCALATION OVERRIDE]',
  ADMIN_CLOSED: '[ADMIN CLOSED]',
} as const;

export const DEFAULT_MAX_ACTIVE_TICKETS_PER_AGENT = 5;
export const DEFAULT_MAX_ACTIVE_TICKETS_PER_CUSTOMER = 5;
export const CUSTOMER_TICKET_BURST_LIMIT = 3;
export const CUSTOMER_TICKET_BURST_WINDOW_MS = 10 * 60 * 1000;
export const MAX_SLA_EXTENDING_PAUSES = 2;
export const MAX_CUSTOMER_REOPENS = 2;
export const CUSTOMER_REOPEN_WINDOW_DAYS = 7;

export const WORKFLOW_MIN_LENGTHS = {
  FOLLOW_UP_NOTE: 15,
  RESOLUTION_NOTE: 15,
  REOPEN_REASON: 10,
  LOW_CSAT_COMMENT: 15,
  ESCALATION_OVERRIDE_REASON: 15,
  FORCE_CLOSE_REASON: 10,
  HANDOFF_REASON: 10,
} as const;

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
