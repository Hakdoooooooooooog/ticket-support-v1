export interface DemoPersonaMeta {
  email: string;
  name: string;
  shortLabel: string;
  roleLabel: string;
  role: 'CUSTOMER' | 'AGENT' | 'ADMIN';
  category: 'portal' | 'operations';
  tagline: string;
}

export const DEMO_PERSONAS: DemoPersonaMeta[] = [
  {
    email: 'customer@ticketsupport.local',
    name: 'Jane Doe',
    shortLabel: 'Jane (Customer)',
    roleLabel: 'Customer',
    role: 'CUSTOMER',
    category: 'portal',
    tagline: 'Submit requests, check KB answers, and rate resolved tickets',
  },
  {
    email: 'agent@ticketsupport.local',
    name: 'Sam Chen',
    shortLabel: 'Sam (Support Agent)',
    roleLabel: 'Support Agent',
    role: 'AGENT',
    category: 'operations',
    tagline: 'Triage incidents, post internal notes, and apply canned replies',
  },
  {
    email: 'elena@ticketsupport.local',
    name: 'Elena Rostova',
    shortLabel: 'Elena (Billing Agent)',
    roleLabel: 'Billing Agent',
    role: 'AGENT',
    category: 'portal',
    tagline: 'Handle billing inquiries, quotes, and customer follow-ups',
  },
  {
    email: 'admin@ticketsupport.local',
    name: 'Alex Rivera',
    shortLabel: 'Alex (Admin)',
    roleLabel: 'Admin',
    role: 'ADMIN',
    category: 'operations',
    tagline: 'Configure SLA policies, reports, audit logs, and sandboxes',
  },
];

export const DEMO_BASELINE_KB_SLUGS = new Set<string>([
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
]);

export const DEMO_BASELINE_BANNER_TITLE =
  'Elevated latency on EU-West Webhook Delivery Cluster';

export const DEMO_ACTION_COOLDOWN_MS = 800;
export const DEMO_POST_RESPONSE_SETTLE_MS = 400;
export const DEMO_COLD_START_NOTICE_MS = 2_500;
export const DEMO_MAX_TOTAL_TICKETS_FALLBACK = 40;

export const SAMPLE_TICKET_SCENARIOS: ReadonlyArray<{
  label: string;
  title: string;
  description: string;
  department: 'TECHNICAL_SUPPORT' | 'GENERAL';
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
}> = [
  {
    label: 'Locked out after 2FA reset',
    title: 'Locked out after 2FA reset',
    description:
      'Switched phones this morning and my authenticator codes are rejected when signing into SSO. Need help resetting MFA.',
    department: 'TECHNICAL_SUPPORT',
    priority: 'HIGH',
  },
  {
    label: 'Production webhook 401 timeout',
    title: 'Production webhook 401 timeout',
    description:
      'Inbound billing webhooks from our gateway began returning HTTP 401 after timing out at 5000ms. API keys verified unchanged.',
    department: 'TECHNICAL_SUPPORT',
    priority: 'URGENT',
  },
  {
    label: 'Duplicate invoice charge',
    title: 'Duplicate invoice charge',
    description:
      'We see two identical monthly card charges on our latest October statement and need an updated receipt or refund credit.',
    department: 'GENERAL',
    priority: 'MEDIUM',
  },
];

export interface SandboxChecklistItem {
  id: 'switch-persona' | 'agent-collision' | 'sla-sweep' | 'inspect-sandbox' | 'reset-demo';
  label: string;
}

export const SANDBOX_CHECKLIST_ITEMS: readonly SandboxChecklistItem[] = [
  { id: 'switch-persona', label: 'Switch between customer and staff roles' },
  { id: 'agent-collision', label: 'Simulate live agent ticket collision' },
  { id: 'sla-sweep', label: 'Run SLA deadline evaluation sweep' },
  { id: 'inspect-sandbox', label: 'Inspect virtual email or webhook preview' },
  { id: 'reset-demo', label: 'Restore baseline workspace state' },
];
