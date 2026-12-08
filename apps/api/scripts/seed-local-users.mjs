import dotenv from 'dotenv';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import bcrypt from 'bcrypt';
import { PrismaClient, Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';
import { readFileSync, existsSync } from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load root or local .env
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const connectionString = process.env.DATABASE_URL?.trim();
if (!connectionString) {
  throw new Error('DATABASE_URL environment variable is required and not configured');
}

function normalizePgConnectionString(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return rawUrl;
  }
  const hostname = parsed.hostname.toLowerCase();
  const isSupabaseHost =
    hostname.endsWith('.supabase.co') || hostname.endsWith('.supabase.com');
  const sslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
  if (
    parsed.searchParams.has('ssl') ||
    parsed.searchParams.has('sslrootcert') ||
    sslMode === 'disable' ||
    sslMode === 'verify-full' ||
    sslMode === 'verify-ca' ||
    sslMode === 'no-verify'
  ) {
    return rawUrl;
  }
  if ((sslMode === 'require' || sslMode === 'prefer') && !parsed.searchParams.has('uselibpqcompat')) {
    parsed.searchParams.set('uselibpqcompat', 'true');
    return parsed.toString();
  }
  if (!sslMode && isSupabaseHost) {
    parsed.searchParams.set('sslmode', 'require');
    parsed.searchParams.set('uselibpqcompat', 'true');
    return parsed.toString();
  }
  return rawUrl;
}

const pool = new pg.Pool({ connectionString: normalizePgConnectionString(connectionString) });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

export const OFFICIAL_2026_PH_HOLIDAYS = [
  { date: '2026-01-01', name: "New Year's Day" },
  { date: '2026-02-17', name: 'Chinese New Year' },
  { date: '2026-04-02', name: 'Maundy Thursday' },
  { date: '2026-04-03', name: 'Good Friday' },
  { date: '2026-04-04', name: 'Black Saturday' },
  { date: '2026-04-09', name: 'Araw ng Kagitingan' },
  { date: '2026-05-01', name: 'Labor Day' },
  { date: '2026-06-12', name: 'Independence Day' },
  { date: '2026-08-21', name: 'Ninoy Aquino Day' },
  { date: '2026-08-31', name: 'National Heroes Day' },
  { date: '2026-11-01', name: "All Saints' Day" },
  { date: '2026-11-02', name: "All Saints' Day Eve" },
  { date: '2026-11-30', name: 'Bonifacio Day' },
  { date: '2026-12-08', name: 'Feast of the Immaculate Conception' },
  { date: '2026-12-24', name: 'Christmas Eve' },
  { date: '2026-12-25', name: 'Christmas Day' },
  { date: '2026-12-30', name: 'Rizal Day' },
  { date: '2026-12-31', name: 'Last Day of the Year' },
];

export const SHOWCASE_PERSONAS = [
  {
    email: 'admin@ticketsupport.local',
    fullName: 'Alex Rivera (Operations Lead)',
    role: 'ADMIN',
    department: 'TECHNICAL_SUPPORT',
    specialties: ['NETWORK', 'IDENTITY', 'BILLING', 'HARDWARE', 'SOFTWARE'],
  },
  {
    email: 'agent@ticketsupport.local',
    fullName: 'Sam Chen (Senior Support Engineer)',
    role: 'AGENT',
    department: 'TECHNICAL_SUPPORT',
    specialties: ['IDENTITY', 'SOFTWARE', 'NETWORK'],
  },
  {
    email: 'marco@ticketsupport.local',
    fullName: 'Marco Santos (Infra Specialist)',
    role: 'AGENT',
    department: 'TECHNICAL_SUPPORT',
    specialties: ['NETWORK', 'HARDWARE', 'SOFTWARE'],
  },
  {
    email: 'elena@ticketsupport.local',
    fullName: 'Elena Rostova (Billing & Account Specialist)',
    role: 'AGENT',
    department: 'GENERAL',
    specialties: ['BILLING', 'SOFTWARE'],
  },
  {
    email: 'priya@ticketsupport.local',
    fullName: 'Priya Nair (Security Engineer)',
    role: 'AGENT',
    department: 'TECHNICAL_SUPPORT',
    specialties: ['IDENTITY', 'NETWORK', 'HARDWARE'],
  },
  {
    email: 'customer@ticketsupport.local',
    fullName: 'Jane Doe',
    role: 'CUSTOMER',
    department: 'GENERAL',
    specialties: [],
  },
  {
    email: 'david@ticketsupport.local',
    fullName: 'David Kim',
    role: 'CUSTOMER',
    department: 'TECHNICAL_SUPPORT',
    specialties: [],
  },
];

export const KNOWLEDGE_ARTICLES_SEED = [
  {
    slug: 'webhook-401-unauthorized-and-timeout-troubleshooting',
    title: 'Webhook 401 Unauthorized & Delivery Timeout Troubleshooting',
    department: 'TECHNICAL_SUPPORT',
    summary:
      'Diagnose and resolve production webhook 401 Unauthorized errors, HMAC signature verification failures, and callback delivery timeouts.',
    tags: ['Webhooks', 'API', 'Authentication', '401'],
    keywords: [
      'webhook',
      'webhooks',
      '401',
      'unauthorized',
      'timeout',
      'hmac',
      'signature',
      'bearer',
      'callback',
      'endpoint',
      'production',
      'retry',
    ],
    steps: [
      'Confirm your webhook receiver verifies the X-TicketSupport-Signature HMAC-SHA256 header against the raw unparsed request body.',
      'Check if the signing secret or Bearer API token was recently rotated in Admin > Operational Settings > Integrations and update your receiver secret.',
      'Ensure your webhook endpoint acknowledges POST deliveries with HTTP 2xx within 5 seconds before running slow downstream jobs.',
      'If your reverse proxy or WAF returns 401 before reaching your handler, allowlist the webhook signature header and verify TLS/clock skew (< 5 minutes).',
      'Replay failed webhook events from the delivery log once your receiver returns HTTP 200 OK.',
    ],
    helpfulCount: 44,
    unhelpfulCount: 1,
    deflectionCount: 36,
  },
  {
    slug: 'vpn-connection-gateway-troubleshooting',
    title: 'VPN Connection & Gateway Troubleshooting',
    department: 'TECHNICAL_SUPPORT',
    summary: 'Step-by-step resolution for VPN client timeouts, DNS routing stalls, and secure tunnel gateway connection failures.',
    tags: ['VPN', 'Network', 'DNS', 'Tunnel'],
    keywords: ['vpn', 'anyconnect', 'wireguard', 'tunnel', 'disconnect', 'gateway', 'timeout', 'network', 'dns'],
    steps: [
      'Disconnect your active VPN session and completely quit the VPN client from the system tray.',
      'Open a terminal or PowerShell as Administrator and run: "ipconfig /flushdns" (or "sudo dscacheutil -flushcache" on macOS).',
      'Toggle your Wi-Fi or Ethernet adapter off for 5 seconds and reconnect.',
      'Launch the VPN client, ensure the gateway is set to "vpn.company.internal", and authenticate with your current 2FA code.',
      'If error 412 or handshake failure persists, reboot your laptop to release locked TAP/TUN adapter drivers.',
    ],
    helpfulCount: 42,
    unhelpfulCount: 2,
    deflectionCount: 38,
  },
  {
    slug: 'sso-2fa-reset-authentication-guide',
    title: 'SSO & Two-Factor Authentication (2FA) Reset Guide',
    department: 'TECHNICAL_SUPPORT',
    summary: 'Self-service procedure to clear corrupted identity sessions or register a replacement 2FA authenticator device.',
    tags: ['SSO', '2FA', 'MFA', 'Security'],
    keywords: ['sso', '2fa', 'mfa', 'login', 'authenticator', 'otp', 'lockout', 'password', 'token'],
    steps: [
      'Open an Incognito or Private browsing window to rule out expired cookies or corrupted local browser storage.',
      'Navigate to the corporate Identity Management portal: https://auth.company.internal/myaccount.',
      'On the verification prompt, click "Try another way" to authenticate via SMS backup or hardware FIDO2 key.',
      'Once signed in, access "Security Info" to register your new mobile authenticator app (Google Authenticator or Microsoft Authenticator).',
      'If your account is temporarily locked due to repeated incorrect codes, the automated security cooldown expires after 15 minutes.',
    ],
    helpfulCount: 35,
    unhelpfulCount: 1,
    deflectionCount: 29,
  },
  {
    slug: 'email-sync-outlook-client-connection-errors',
    title: 'Email Sync & Outlook Client Connection Errors',
    department: 'TECHNICAL_SUPPORT',
    summary: 'Fix Exchange connection drops, "Working Offline" status, and stale mail folder synchronization in Outlook and Webmail.',
    tags: ['Outlook', 'Email', 'Exchange', 'Sync'],
    keywords: ['email', 'outlook', 'exchange', 'mail', 'sync', 'offline', 'disconnected', 'inbox', 'smtp'],
    steps: [
      'Check the Outlook status bar at the bottom right. If it says "Disconnected" or "Working Offline", click the "Send / Receive" ribbon and toggle "Work Offline" off.',
      'Click "Update Folder" under the Send / Receive tab to force an immediate IMAP/Exchange synchronization.',
      'If prompted with a persistent password dialog, open Windows Credential Manager and remove entries under "MicrosoftOffice16_Data".',
      'Restart Outlook in Safe Mode by running "outlook.exe /safe" to verify whether a third-party add-in is causing mailbox stalls.',
    ],
    helpfulCount: 28,
    unhelpfulCount: 3,
    deflectionCount: 22,
  },
  {
    slug: 'docker-desktop-memory-allocation-wsl-troubleshooting',
    title: 'Docker Desktop Memory & WSL2 Engine Troubleshooting',
    department: 'TECHNICAL_SUPPORT',
    summary: 'Resolve Docker engine daemon crashes, out-of-memory container terminations, and WSL2 integration hang-ups.',
    tags: ['Docker', 'DevOps', 'WSL2', 'Containers'],
    keywords: ['docker', 'container', 'wsl', 'wsl2', 'memory', 'oom', 'build', 'daemon', 'crash'],
    steps: [
      'Open Docker Desktop Settings > Resources > Advanced and ensure at least 4 GB RAM and 2 virtual CPUs are allocated.',
      'In PowerShell, run "wsl --status" to verify WSL2 kernel version is up to date and default distribution is running.',
      'Reclaim orphaned container layers and dangling volumes by running: "docker system prune -af --volumes".',
      'Create or update "C:\\Users\\<user>\\.wslconfig" with "[wsl2] memory=8GB" to cap background Windows host RAM consumption.',
      'Restart the Docker Desktop service from the taskbar tray icon.',
    ],
    helpfulCount: 31,
    unhelpfulCount: 0,
    deflectionCount: 26,
  },
  {
    slug: 'external-monitor-and-usb-c-docking-station-setup',
    title: 'External Monitor & USB-C Docking Station Setup',
    department: 'TECHNICAL_SUPPORT',
    summary: 'Fix dual display detection issues, flickering monitors, and USB-C peripheral dropouts on corporate laptops.',
    tags: ['Hardware', 'Monitors', 'Display', 'Docking'],
    keywords: ['monitor', 'display', 'dock', 'usb-c', 'hdmi', 'flicker', 'dual screen', 'resolution'],
    steps: [
      'Unplug the USB-C dock connector from your laptop, wait 5 seconds, and firmly reseat it in a Thunderbolt-enabled port.',
      'Press Windows + P and verify your projection setting is configured to "Extend" rather than "PC screen only".',
      'Power cycle the docking station by disconnecting its AC power brick for 15 seconds.',
      'Navigate to Windows Settings > System > Display > Advanced Display and confirm refresh rate matches monitor native spec (60Hz or 120Hz).',
    ],
    helpfulCount: 19,
    unhelpfulCount: 1,
    deflectionCount: 15,
  },
  {
    slug: 'invoice-and-billing-receipt-retrieval-guide',
    title: 'Invoice & Billing Receipt Retrieval Guide',
    department: 'GENERAL',
    summary: 'Instant self-service retrieval for past monthly SaaS subscription invoices, tax receipts, and payment method updates.',
    tags: ['Billing', 'Invoice', 'Finance', 'Receipt'],
    keywords: ['invoice', 'billing', 'receipt', 'charge', 'payment', 'tax', 'vat', 'statement', 'accounting'],
    steps: [
      'Sign in to the Customer Billing Portal at https://billing.company.internal.',
      'Select "Invoices & Receipts" from the main navigation menu.',
      'Locate the billing cycle by date and click "Download PDF" for an itemized, VAT-compliant tax receipt.',
      'To update the billing email address for automated delivery, open "Billing Contacts" and enter your AP finance alias.',
    ],
    helpfulCount: 48,
    unhelpfulCount: 2,
    deflectionCount: 31,
  },
  {
    slug: 'software-license-and-saas-tool-provisioning',
    title: 'Software License & SaaS Tool Provisioning',
    department: 'GENERAL',
    summary: 'Guidelines, pre-approved software catalogs, and turnaround times for Slack, GitHub, Figma, and IDE licenses.',
    tags: ['Software', 'License', 'Figma', 'GitHub', 'SaaS'],
    keywords: ['license', 'software', 'saas', 'figma', 'github', 'slack', 'jetbrains', 'provision', 'access'],
    steps: [
      'Check the Enterprise App Catalog on the company intranet for automatic pre-approved developer and design tools.',
      'Standard tier requests (GitHub Copilot, Slack Pro, Figma Editor) are auto-provisioned within 2 business hours of manager approval.',
      'For specialized or paid tools not listed in the catalog, obtain cost center approval from your budget holder before submitting an IT ticket.',
    ],
    helpfulCount: 39,
    unhelpfulCount: 1,
    deflectionCount: 27,
  },
  {
    slug: 'account-role-permissions-and-access-escalation',
    title: 'Account Role Permissions & Access Escalation',
    department: 'GENERAL',
    summary: 'How to request temporary elevated privileges, database staging access, or IT Admin console delegation.',
    tags: ['Permissions', 'Access', 'Security', 'Roles'],
    keywords: ['permission', 'access', 'role', '403', 'forbidden', 'unauthorized', 'escalate', 'admin', 'privilege'],
    steps: [
      'Verify that your account has completed the annual Security & Data Privacy compliance module.',
      'Identify the exact system resource required (e.g., Staging DB Read-Only, AWS Developer Role, or Admin Helpdesk Operator).',
      'Submit a formal access request with business justification and include your manager as an approval CC.',
      'Temporary elevated permissions are granted via Just-In-Time (JIT) access tokens valid for 8 hours.',
    ],
    helpfulCount: 27,
    unhelpfulCount: 2,
    deflectionCount: 20,
  },
  {
    slug: 'office-guest-wifi-pass-and-network-policy',
    title: 'Office Guest Wi-Fi Pass & Network Policy',
    department: 'GENERAL',
    summary: 'Quick guide for setting up secure Wi-Fi access codes for visiting clients, external partners, and vendors.',
    tags: ['Wi-Fi', 'Guest', 'Visitor', 'Facilities'],
    keywords: ['wifi', 'guest', 'network', 'visitor', 'passcode', 'internet', 'wireless', 'office'],
    steps: [
      'Instruct visitors to connect their device to the "Company-Guest" wireless network (SSID).',
      'The browser will open a captive portal automatically. Enter your sponsor employee email address or scan the lobby QR code.',
      'Guest passes remain valid for 24 hours. For multi-day workshops, reception can issue multi-day conference vouchers.',
    ],
    helpfulCount: 24,
    unhelpfulCount: 0,
    deflectionCount: 18,
  },
  {
    slug: 'it-hardware-refresh-and-equipment-return-policy',
    title: 'IT Hardware Refresh & Equipment Return Policy',
    department: 'GENERAL',
    summary: 'Standard 3-year laptop refresh schedule, broken equipment replacement, and prepaid return shipping procedures.',
    tags: ['Hardware', 'Refresh', 'Laptop', 'Equipment'],
    keywords: ['laptop', 'refresh', 'hardware', 'return', 'equipment', 'asset', 'upgrade', 'replacement'],
    steps: [
      'Company laptops become eligible for standard lifecycle refresh after 36 months of active service.',
      'Upon receiving your replacement device, transfer all local data to corporate cloud storage (OneDrive / Google Workspace).',
      'Pack your decommissioned hardware into the prepaid return kit provided and drop it off at any authorized courier depot within 14 days.',
    ],
    helpfulCount: 33,
    unhelpfulCount: 1,
    deflectionCount: 24,
  },
];

export const SHOWCASE_CANNED_RESPONSES = [
  {
    category: 'Identity & Access',
    label: 'SSO / 2FA Recovery Steps',
    content:
      'Hello {{customer_name}},\n\nWe have verified your identity for ticket {{ticket_id}}. Please sign out of all active sessions, open a Private window, and re-enroll your replacement authenticator via https://auth.company.internal/myaccount using your single-use bypass code.\n\nBest regards,\n{{agent_name}}',
  },
  {
    category: 'Billing & Accounting',
    label: 'Billing Duplicate Charge Refund',
    content:
      'Hello {{customer_name}},\n\nWe confirmed the duplicate authorization on invoice reference for "{{ticket_title}}" ({{ticket_id}}). A full refund has been initiated and will appear on your statement within 3–5 business days, and an updated VAT receipt is now available in your portal.\n\nBest regards,\n{{agent_name}}',
  },
  {
    category: 'Information Request',
    label: 'Requesting HAR & Console Logs',
    content:
      'Hello {{customer_name}},\n\nTo investigate "{{ticket_title}}" ({{ticket_id}}), could you please attach a redacted browser HAR capture (DevTools > Network > Export HAR) and screenshot of any HTTP 401/500 responses?\n\nThank you,\n{{agent_name}}',
  },
  {
    category: 'API & Integrations',
    label: 'Webhook 401 Signature Verification',
    content:
      'Hello {{customer_name}},\n\nFor webhook signature verification failures on ticket {{ticket_id}}, please confirm your endpoint reads the raw unparsed request body before computing the HMAC-SHA256 digest and allows a ±300s timestamp tolerance window.\n\nBest regards,\n{{agent_name}}',
  },
  {
    category: 'Resolution',
    label: 'Issue Resolved & CSAT Follow-up',
    content:
      'Hello {{customer_name}},\n\nThe fix for "{{ticket_title}}" ({{ticket_id}}) has been deployed and verified. Please let us know if everything works smoothly on your end—and we would appreciate a quick 1-click rating in the Customer Portal!\n\nBest regards,\n{{agent_name}}',
  },
];

function resolveLocalAccounts() {
  const candidatePaths = [
    path.resolve(process.cwd(), 'seed.local.json'),
    path.resolve(process.cwd(), 'apps/api/seed.local.json'),
    path.resolve(__dirname, '../seed.local.json'),
    path.resolve(__dirname, '../../../seed.local.json'),
  ];

  for (const p of candidatePaths) {
    if (existsSync(p)) {
      try {
        const parsed = JSON.parse(readFileSync(p, 'utf-8'));
        if (Array.isArray(parsed) && parsed.length > 0) {
          console.log(`Loaded local seed credentials from: ${p}`);
          return parsed;
        }
      } catch {
        // Ignore invalid JSON candidate
      }
    }
  }

  const isPlaceholder = (val) =>
    !val || val.includes('your_') || val.endsWith('@example.com');

  const envAccounts = [];
  if (
    !isPlaceholder(process.env.SEED_ADMIN_EMAIL) &&
    !isPlaceholder(process.env.SEED_ADMIN_PASSWORD)
  ) {
    envAccounts.push({
      email: process.env.SEED_ADMIN_EMAIL.toLowerCase().trim(),
      fullName: process.env.SEED_ADMIN_NAME || 'Alex Rivera (Operations Lead)',
      password: process.env.SEED_ADMIN_PASSWORD,
      role: 'ADMIN',
    });
  }
  if (
    !isPlaceholder(process.env.SEED_AGENT_EMAIL) &&
    !isPlaceholder(process.env.SEED_AGENT_PASSWORD)
  ) {
    envAccounts.push({
      email: process.env.SEED_AGENT_EMAIL.toLowerCase().trim(),
      fullName: process.env.SEED_AGENT_NAME || 'Sam Chen (Senior Support Engineer)',
      password: process.env.SEED_AGENT_PASSWORD,
      role: 'AGENT',
    });
  }
  if (
    !isPlaceholder(process.env.SEED_CUSTOMER_EMAIL) &&
    !isPlaceholder(process.env.SEED_CUSTOMER_PASSWORD)
  ) {
    envAccounts.push({
      email: process.env.SEED_CUSTOMER_EMAIL.toLowerCase().trim(),
      fullName: process.env.SEED_CUSTOMER_NAME || 'Jane Doe',
      password: process.env.SEED_CUSTOMER_PASSWORD,
      role: 'CUSTOMER',
    });
  }

  if (envAccounts.length > 0) {
    console.log('Loaded seed credentials from .env');
  }
  return envAccounts;
}

async function seedUsers(localAccounts) {
  const localByEmail = new Map(
    localAccounts.map((acc) => [String(acc.email).toLowerCase().trim(), acc]),
  );

  const usersByEmail = new Map();

  // Upsert all 7 canonical showcase personas (preserving local seed password if supplied)
  for (const persona of SHOWCASE_PERSONAS) {
    const email = persona.email.toLowerCase().trim();
    const override = localByEmail.get(email);
    const existing = await prisma.user.findUnique({ where: { email } });
    let user;
    if (existing) {
      const passwordHash = override?.password
        ? await bcrypt.hash(override.password, 10)
        : undefined;
      user = await prisma.user.update({
        where: { email },
        data: {
          fullName: override?.fullName || persona.fullName,
          role: override?.role || persona.role,
          department: persona.department,
          specialties: persona.specialties,
          emailVerified: true,
          emailVerifiedAt: existing.emailVerifiedAt || new Date(),
          isDemo: true,
          ...(passwordHash ? { passwordHash } : {}),
        },
      });
    } else {
      const plainPassword =
        override?.password || crypto.randomBytes(24).toString('hex');
      const passwordHash = await bcrypt.hash(plainPassword, 10);
      user = await prisma.user.create({
        data: {
          email,
          fullName: override?.fullName || persona.fullName,
          role: override?.role || persona.role,
          department: persona.department,
          specialties: persona.specialties,
          passwordHash,
          emailVerified: true,
          emailVerifiedAt: new Date(),
          isDemo: true,
        },
      });
    }
    usersByEmail.set(email, user);
    console.log(`✓ Persona [${user.role} | ${user.department}]: ${user.email}`);
  }

  // Upsert any custom local account not in SHOWCASE_PERSONAS
  for (const acc of localAccounts) {
    const email = String(acc.email).toLowerCase().trim();
    if (usersByEmail.has(email)) continue;

    const passwordHash = await bcrypt.hash(acc.password, 10);
    const specialties =
      acc.role === 'AGENT'
        ? ['NETWORK', 'IDENTITY', 'SOFTWARE']
        : acc.role === 'ADMIN'
          ? ['NETWORK', 'IDENTITY', 'BILLING', 'HARDWARE', 'SOFTWARE']
          : [];
    const department = acc.role === 'CUSTOMER' ? 'GENERAL' : 'TECHNICAL_SUPPORT';

    const user = await prisma.user.upsert({
      where: { email },
      update: {
        fullName: acc.fullName,
        role: acc.role,
        department,
        specialties,
        passwordHash,
        emailVerified: true,
        emailVerifiedAt: new Date(),
        isDemo: true,
      },
      create: {
        email,
        fullName: acc.fullName,
        role: acc.role,
        department,
        specialties,
        passwordHash,
        emailVerified: true,
        emailVerifiedAt: new Date(),
        isDemo: true,
      },
    });
    usersByEmail.set(email, user);
    console.log(`✓ Local Account [${user.role}]: ${user.email}`);
  }

  return usersByEmail;
}

async function main() {
  console.log('--- TicketSupport Showcase Database Seed ---');
  const now = Date.now();
  const minMs = 60_000;
  const hrMs = 3_600_000;
  const dayMs = 86_400_000;
  const at = (offsetMs) => new Date(now + offsetMs);
  const resetVisitors = process.argv.includes('--reset-visitors');

  const localAccounts = resolveLocalAccounts();
  const usersByEmail = await seedUsers(localAccounts);

  if (resetVisitors) {
    await prisma.stagedRegistration.deleteMany({});
    await prisma.invite.deleteMany({});
    await prisma.user.deleteMany({
      where: {
        email: { notIn: Array.from(usersByEmail.keys()) },
      },
    });
    await prisma.systemSettings.upsert({
      where: { id: 'singleton' },
      update: {
        maxActiveTicketsPerAgent: 5,
        maxActiveTicketsPerCustomer: 5,
        autoAssignEnabled: true,
        offHoursSlaDeferralEnabled: true,
        autoEscalateOnBreachEnabled: true,
        discordRedactPii: false,
        emailTemplates: Prisma.JsonNull,
      },
      create: {
        id: 'singleton',
        maxActiveTicketsPerAgent: 5,
        maxActiveTicketsPerCustomer: 5,
        autoAssignEnabled: true,
        offHoursSlaDeferralEnabled: true,
        autoEscalateOnBreachEnabled: true,
        discordRedactPii: false,
      },
    });
    console.log('✓ Visitor Reset: Cleared non-canonical users, invites & staged registrations');
  }

  const adminUser =
    usersByEmail.get('admin@ticketsupport.local') ||
    Array.from(usersByEmail.values()).find((u) => u.role === 'ADMIN');
  const samUser =
    usersByEmail.get('agent@ticketsupport.local') ||
    Array.from(usersByEmail.values()).find((u) => u.role === 'AGENT');
  const marcoUser = usersByEmail.get('marco@ticketsupport.local') || samUser;
  const elenaUser = usersByEmail.get('elena@ticketsupport.local') || samUser;
  const priyaUser = usersByEmail.get('priya@ticketsupport.local') || samUser;
  const janeUser =
    usersByEmail.get('customer@ticketsupport.local') ||
    Array.from(usersByEmail.values()).find((u) => u.role === 'CUSTOMER');
  const davidUser = usersByEmail.get('david@ticketsupport.local') || janeUser;

  const demoUserIds = Array.from(usersByEmail.values()).map((u) => u.id);

  // 2. Seed Philippines Business Calendar
  if (resetVisitors) {
    await prisma.slaPolicy.deleteMany({});
    await prisma.businessCalendar.deleteMany({
      where: { name: 'Philippines Standard' },
    });
  }
  let phCalendar = await prisma.businessCalendar.findFirst({
    where: { name: 'Philippines Standard' },
  });

  if (!phCalendar) {
    phCalendar = await prisma.businessCalendar.create({
      data: {
        name: 'Philippines Standard',
        timezone: 'Asia/Manila',
        isDefault: true,
        workingWindows: {
          create: [1, 2, 3, 4, 5].flatMap((weekday) => [
            { weekday, startMinute: 480, endMinute: 720 },
            { weekday, startMinute: 780, endMinute: 1020 },
          ]),
        },
        holidays: {
          create: OFFICIAL_2026_PH_HOLIDAYS.map((h) => ({
            date: h.date,
            name: h.name,
          })),
        },
      },
    });
    console.log('✓ Business Calendar: Philippines Standard (with 2026 holidays)');
  } else {
    console.log('✓ Business Calendar: Philippines Standard already exists');
  }

  // 3. Seed Default SLA Policies
  if (resetVisitors) {
    await prisma.slaPolicy.deleteMany({});
  }
  const existingPoliciesCount = await prisma.slaPolicy.count();
  if (existingPoliciesCount === 0) {
    await prisma.slaPolicy.createMany({
      data: [
        {
          name: 'Urgent Priority (24/7)',
          priority: 'URGENT',
          department: null,
          firstResponseMinutes: 30,
          resolutionMinutes: 240,
          warnAtPercent: 75,
          is24x7: true,
          enabled: true,
          calendarId: null,
        },
        {
          name: 'High Priority (Business Hours)',
          priority: 'HIGH',
          department: null,
          firstResponseMinutes: 120,
          resolutionMinutes: 480,
          warnAtPercent: 75,
          is24x7: false,
          enabled: true,
          calendarId: phCalendar.id,
        },
        {
          name: 'Medium Priority (Business Hours)',
          priority: 'MEDIUM',
          department: null,
          firstResponseMinutes: 480,
          resolutionMinutes: 1440,
          warnAtPercent: 75,
          is24x7: false,
          enabled: true,
          calendarId: phCalendar.id,
        },
        {
          name: 'Low Priority (Business Hours)',
          priority: 'LOW',
          department: null,
          firstResponseMinutes: 1440,
          resolutionMinutes: 4320,
          warnAtPercent: 75,
          is24x7: false,
          enabled: true,
          calendarId: phCalendar.id,
        },
      ],
    });
    console.log('✓ SLA Policies: URGENT (24/7), HIGH, MEDIUM, LOW seeded');
  } else {
    console.log('✓ SLA Policies: already configured');
  }

  // 4. Upsert 10 Knowledge Base Articles with real deflection metrics
  if (resetVisitors) {
    const canonicalSlugs = KNOWLEDGE_ARTICLES_SEED.map((a) => a.slug);
    await Promise.all([
      prisma.articleFeedback.deleteMany({}),
      prisma.articleDeflection.deleteMany({}),
    ]);
    await prisma.knowledgeArticle.deleteMany({
      where: { slug: { notIn: canonicalSlugs } },
    });
  }
  await Promise.all(
    KNOWLEDGE_ARTICLES_SEED.map((article, i) =>
      prisma.knowledgeArticle.upsert({
        where: { slug: article.slug },
        update: {
          title: article.title,
          department: article.department,
          summary: article.summary,
          body: article.summary,
          steps: article.steps,
          tags: article.tags,
          keywords: article.keywords,
          status: 'PUBLISHED',
          publishedById: adminUser.id,
          publishedAt: at(-(10 - i) * dayMs),
          helpfulCount: article.helpfulCount,
          unhelpfulCount: article.unhelpfulCount,
          deflectionCount: article.deflectionCount,
        },
        create: {
          slug: article.slug,
          title: article.title,
          department: article.department,
          summary: article.summary,
          body: article.summary,
          steps: article.steps,
          tags: article.tags,
          keywords: article.keywords,
          status: 'PUBLISHED',
          authorId: adminUser.id,
          publishedById: adminUser.id,
          publishedAt: at(-(10 - i) * dayMs),
          helpfulCount: article.helpfulCount,
          unhelpfulCount: article.unhelpfulCount,
          deflectionCount: article.deflectionCount,
        },
      }),
    ),
  );
  console.log(`✓ Knowledge Base: ${KNOWLEDGE_ARTICLES_SEED.length} published articles upserted`);

  // 5. Clean & re-seed 5 Showcase Canned Responses (system templates)
  await prisma.cannedResponse.deleteMany(
    resetVisitors ? {} : { where: { createdById: null } },
  );
  await prisma.cannedResponse.createMany({
    data: SHOWCASE_CANNED_RESPONSES.map((macro) => ({
      category: macro.category,
      label: macro.label,
      content: macro.content,
      createdById: null,
    })),
  });
  console.log(`✓ Canned Responses: ${SHOWCASE_CANNED_RESPONSES.length} showcase macros seeded`);

  // 6. Clean previous showcase tickets/logs/notifications/banners for idempotency
  if (resetVisitors) {
    await prisma.emailDeliveryLog.deleteMany({});
    await prisma.notification.deleteMany({});
    await prisma.ticket.deleteMany({});
    await prisma.incidentBanner.deleteMany({});
  } else {
    await prisma.emailDeliveryLog.deleteMany({
      where: {
        OR: [
          { jobId: { startsWith: 'demo-' } },
          { ticket: { creatorId: { in: demoUserIds } } },
        ],
      },
    });
    await prisma.notification.deleteMany({
      where: { userId: { in: demoUserIds } },
    });
    await prisma.ticket.deleteMany({
      where: { creatorId: { in: demoUserIds } },
    });
    await prisma.incidentBanner.deleteMany({
      where: { createdById: { in: demoUserIds } },
    });
  }

  // 7. Seed 15 Time-Relative Tickets across all SLA & status states
  const ticketDefinitions = [
    // 2 SLA Breached
    {
      key: 'breached-sso',
      data: {
        title: 'Production SSO SAML Assertion Failing (HTTP 401) for EU Workspace',
        description:
          'Users authenticating via Okta SAML in eu-west receive HTTP 401 InvalidSignature on /auth/sso/callback after certificate rollover.',
        status: 'OPEN',
        priority: 'URGENT',
        department: 'TECHNICAL_SUPPORT',
        creatorId: davidUser.id,
        assigneeId: samUser.id,
        createdAt: at(-5 * hrMs),
        updatedAt: at(-30 * minMs),
        firstResponseDueAt: at(-4.5 * hrMs),
        resolutionDueAt: at(-2.5 * hrMs),
        firstResponseBreachedAt: at(-4.4 * hrMs),
        resolutionBreachedAt: at(-2.4 * hrMs),
        autoEscalated: true,
        escalationReason: 'Auto-escalated after breaching Urgent 24/7 SLA deadline',
      },
      comments: [
        {
          authorId: samUser.id,
          isInternal: true,
          content: 'Internal Triage: Checking IdP public X.509 fingerprint mismatch on Okta app metadata.',
          createdAt: at(-90 * minMs),
        },
      ],
    },
    {
      key: 'breached-vpn',
      data: {
        title: 'VPN Gateway Disconnects Every 10 Minutes on macOS Sequoia',
        description:
          'WireGuard tunnel drops packets every 10 minutes after upgrading to macOS 15.1. Tried flushing DNS cache from KB article.',
        status: 'IN_PROGRESS',
        priority: 'HIGH',
        department: 'TECHNICAL_SUPPORT',
        creatorId: janeUser.id,
        assigneeId: marcoUser.id,
        createdAt: at(-12 * hrMs),
        updatedAt: at(-45 * minMs),
        firstResponseDueAt: at(-10 * hrMs),
        firstRespondedAt: at(-11 * hrMs),
        resolutionDueAt: at(-2 * hrMs),
        resolutionBreachedAt: at(-1.9 * hrMs),
        autoEscalated: true,
        escalationReason: 'SLA resolution window exceeded during peak infrastructure load',
      },
      comments: [
        {
          authorId: marcoUser.id,
          isInternal: false,
          content: 'Hi Jane, we reproduced the keepalive MTU drop and are testing a gateway config patch now.',
          createdAt: at(-11 * hrMs),
        },
        {
          authorId: marcoUser.id,
          isInternal: true,
          content: 'Internal Note: Verified MTU=1380 resolves tunnel stalls; rolling out to VPN edge nodes.',
          createdAt: at(-45 * minMs),
        },
      ],
    },
    // 2 SLA Warning (due within 25-40 mins)
    {
      key: 'warning-webhook',
      data: {
        title: 'Webhook HMAC SHA-256 Signature Verification Timeout on Payment Events',
        description:
          'Outbound webhook worker retries with HTTP 408 / signature mismatch on raw JSON body parsing in Express middleware.',
        status: 'IN_PROGRESS',
        priority: 'HIGH',
        department: 'TECHNICAL_SUPPORT',
        creatorId: davidUser.id,
        assigneeId: samUser.id,
        createdAt: at(-7 * hrMs),
        updatedAt: at(-20 * minMs),
        firstResponseDueAt: at(-5 * hrMs),
        firstRespondedAt: at(-6 * hrMs),
        resolutionDueAt: at(25 * minMs),
        resolutionWarnedAt: at(-15 * minMs),
      },
      comments: [
        {
          authorId: samUser.id,
          isInternal: false,
          content: 'Hi David, can you confirm express.raw({ type: "application/json" }) mounts before global json() parser?',
          createdAt: at(-6 * hrMs),
        },
        {
          authorId: samUser.id,
          isInternal: true,
          content: 'Internal: SLA reaches warning threshold (75% elapsed); prioritizing hotfix verification.',
          createdAt: at(-15 * minMs),
        },
      ],
    },
    {
      key: 'warning-invoice',
      data: {
        title: 'Duplicate Enterprise Seat Charge on November Tax Invoice',
        description:
          'Our corporate card statement shows two identical seat renewal charges on November 1 for Invoice #INV-2026-1104.',
        status: 'IN_PROGRESS',
        priority: 'MEDIUM',
        department: 'GENERAL',
        creatorId: janeUser.id,
        assigneeId: elenaUser.id,
        createdAt: at(-23 * hrMs),
        updatedAt: at(-12 * minMs),
        firstResponseDueAt: at(-16 * hrMs),
        firstRespondedAt: at(-20 * hrMs),
        resolutionDueAt: at(38 * minMs),
        resolutionWarnedAt: at(-10 * minMs),
      },
      comments: [
        {
          authorId: elenaUser.id,
          isInternal: false,
          content: 'Hi Jane, Finance confirmed the duplicate pre-auth hold and I am finalizing the credit memo now.',
          createdAt: at(-20 * hrMs),
        },
      ],
    },
    // 2 Paused on Customer (NEEDS_INFO)
    {
      key: 'needs-info-2fa',
      data: {
        title: 'Unable to Sign In After Replacing My Mobile Phone (2FA Lockout)',
        description:
          'I got a new phone over the weekend and my old Authenticator app did not transfer over. Locked out of billing dashboard.',
        status: 'NEEDS_INFO',
        priority: 'HIGH',
        department: 'TECHNICAL_SUPPORT',
        creatorId: janeUser.id,
        assigneeId: samUser.id,
        createdAt: at(-6 * hrMs),
        updatedAt: at(-3 * hrMs),
        firstResponseDueAt: at(-4 * hrMs),
        firstRespondedAt: at(-5 * hrMs),
        resolutionDueAt: at(5 * hrMs),
        slaPausedAt: at(-3 * hrMs),
        slaPauseCount: 1,
      },
      comments: [
        {
          authorId: samUser.id,
          isInternal: false,
          content:
            '[FOLLOW-UP REQUESTED] Hi Jane — could you confirm your backup recovery email or upload a screenshot of your account recovery prompt so we can reset your 2FA token safely?',
          createdAt: at(-3 * hrMs),
        },
      ],
    },
    {
      key: 'needs-info-po',
      data: {
        title: 'Need PO Number Added to Annual Enterprise Renewal Quote',
        description:
          'Procurement needs our internal PO reference stamped onto the annual PDF quote before releasing wire transfer.',
        status: 'NEEDS_INFO',
        priority: 'MEDIUM',
        department: 'GENERAL',
        creatorId: davidUser.id,
        assigneeId: elenaUser.id,
        createdAt: at(-10 * hrMs),
        updatedAt: at(-4 * hrMs),
        firstResponseDueAt: at(-2 * hrMs),
        firstRespondedAt: at(-8 * hrMs),
        resolutionDueAt: at(18 * hrMs),
        slaPausedAt: at(-4 * hrMs),
        slaPauseCount: 1,
      },
      comments: [
        {
          authorId: elenaUser.id,
          isInternal: false,
          content:
            '[FOLLOW-UP REQUESTED] Hi David — please share your approved Purchase Order number and legal billing entity address so we can regenerate the quote.',
          createdAt: at(-4 * hrMs),
        },
      ],
    },
    // 2 Unassigned Queue Tickets
    {
      key: 'unassigned-docker',
      data: {
        title: 'Docker WSL2 Container OOM Crash During Prisma Schema Build',
        description:
          'Container exits with code 137 when running TypeScript + Prisma build inside local Docker Desktop on Windows 11.',
        status: 'OPEN',
        priority: 'HIGH',
        department: 'TECHNICAL_SUPPORT',
        creatorId: davidUser.id,
        assigneeId: null,
        createdAt: at(-18 * minMs),
        updatedAt: at(-18 * minMs),
        firstResponseDueAt: at(102 * minMs),
        resolutionDueAt: at(462 * minMs),
      },
      comments: [],
    },
    {
      key: 'unassigned-wifi',
      data: {
        title: 'Requesting Guest Wi-Fi Voucher Pass for Visiting Auditor on Thursday',
        description:
          'We have two external compliance auditors visiting Manila HQ from 9 AM to 5 PM and need temporary Company-Guest passcodes.',
        status: 'OPEN',
        priority: 'LOW',
        department: 'GENERAL',
        creatorId: janeUser.id,
        assigneeId: null,
        createdAt: at(-22 * minMs),
        updatedAt: at(-22 * minMs),
        firstResponseDueAt: at(1400 * minMs),
        resolutionDueAt: at(4200 * minMs),
      },
      comments: [],
    },
    // 1 Recently RESOLVED awaiting CSAT for Jane Doe
    {
      key: 'resolved-awaiting-csat',
      data: {
        title: 'Download VAT-Compliant PDF Receipts for Q3 Team Subscriptions',
        description:
          'Our finance team needs downloadable PDF receipts with our updated VAT registration ID for Q3 expense filing.',
        status: 'RESOLVED',
        priority: 'MEDIUM',
        department: 'GENERAL',
        creatorId: janeUser.id,
        assigneeId: elenaUser.id,
        resolvedById: elenaUser.id,
        createdAt: at(-5 * hrMs),
        updatedAt: at(-40 * minMs),
        firstResponseDueAt: at(3 * hrMs),
        firstRespondedAt: at(-4.5 * hrMs),
        resolutionDueAt: at(19 * hrMs),
        resolvedAt: at(-40 * minMs),
        csatRating: null,
        csatRatedAt: null,
      },
      comments: [
        {
          authorId: elenaUser.id,
          isInternal: false,
          content:
            'Hi Jane, I updated your Billing Portal VAT tax ID and unlocked direct Q3 PDF downloads. Let us know how we did by rating this resolution below!',
          createdAt: at(-40 * minMs),
        },
      ],
    },
    // 6 Historical CLOSED tickets with multi-dimensional CSAT metrics for Analytics
    {
      key: 'hist-1',
      data: {
        title: 'Provision GitHub Copilot & Figma Editor Seats for Design Onboarding',
        description: 'Requesting standard SaaS license provisioning for 3 new product hires.',
        status: 'CLOSED',
        priority: 'LOW',
        department: 'GENERAL',
        creatorId: janeUser.id,
        assigneeId: elenaUser.id,
        resolvedById: elenaUser.id,
        createdAt: at(-6 * dayMs),
        updatedAt: at(-5.5 * dayMs),
        firstResponseDueAt: at(-5 * dayMs),
        firstRespondedAt: at(-5.9 * dayMs),
        resolutionDueAt: at(-3 * dayMs),
        resolvedAt: at(-5.6 * dayMs),
        csatRating: 5,
        csatResponseRating: 5,
        csatCommunicationRating: 5,
        csatResolutionRating: 5,
        csatComment: 'Super fast turnaround before Monday onboarding!',
        csatRatedAt: at(-5.5 * dayMs),
      },
      comments: [
        {
          authorId: elenaUser.id,
          isInternal: false,
          content:
            'Assigned GitHub Copilot Business and Figma Organization seats for all 3 new design hires and emailed setup links.',
          createdAt: at(-5.6 * dayMs),
        },
      ],
    },
    {
      key: 'hist-2',
      data: {
        title: 'Rotate MinIO S3 Vault Encryption Keys & Verify Object Checksums',
        description: 'Scheduled audit request to verify AES-256-GCM encrypted attachment vault health.',
        status: 'CLOSED',
        priority: 'HIGH',
        department: 'TECHNICAL_SUPPORT',
        creatorId: davidUser.id,
        assigneeId: priyaUser.id,
        resolvedById: priyaUser.id,
        createdAt: at(-5 * dayMs),
        updatedAt: at(-4.4 * dayMs),
        firstResponseDueAt: at(-4.8 * dayMs),
        firstRespondedAt: at(-4.9 * dayMs),
        resolutionDueAt: at(-4.5 * dayMs),
        resolvedAt: at(-4.6 * dayMs),
        csatRating: 5,
        csatResponseRating: 5,
        csatCommunicationRating: 5,
        csatResolutionRating: 5,
        csatComment: 'Zero downtime during key verification, detailed audit trail.',
        csatRatedAt: at(-4.4 * dayMs),
      },
      comments: [
        {
          authorId: priyaUser.id,
          isInternal: false,
          content:
            'Completed vault key rotation and SHA-256 object checksum verification across all active buckets with zero failed integrity checks.',
          createdAt: at(-4.6 * dayMs),
        },
      ],
    },
    {
      key: 'hist-3',
      data: {
        title: 'Fix Dual Monitor Flicker on Dell Thunderbolt USB-C Dock',
        description: 'External 4K display blanks out intermittently whenever CPU load spikes.',
        status: 'CLOSED',
        priority: 'MEDIUM',
        department: 'TECHNICAL_SUPPORT',
        creatorId: janeUser.id,
        assigneeId: priyaUser.id,
        resolvedById: priyaUser.id,
        createdAt: at(-4 * dayMs),
        updatedAt: at(-3.5 * dayMs),
        firstResponseDueAt: at(-3.5 * dayMs),
        firstRespondedAt: at(-3.9 * dayMs),
        resolutionDueAt: at(-3 * dayMs),
        resolvedAt: at(-3.6 * dayMs),
        csatRating: 4,
        csatResponseRating: 5,
        csatCommunicationRating: 4,
        csatResolutionRating: 4,
        csatComment: 'Display firmware update step fixed the 60Hz handshake cleanly.',
        csatRatedAt: at(-3.5 * dayMs),
      },
      comments: [
        {
          authorId: priyaUser.id,
          isInternal: false,
          content:
            'Applied the WD22TB4 Thunderbolt dock firmware patch and verified dual 4K@60Hz link stability under sustained CPU load.',
          createdAt: at(-3.6 * dayMs),
        },
      ],
    },
    {
      key: 'hist-4',
      data: {
        title: 'Investigate Redis Rate-Limiter Burst Threshold on Auth Endpoints',
        description: 'CI integration test suite hit 429 Too Many Requests when running parallel login specs.',
        status: 'CLOSED',
        priority: 'HIGH',
        department: 'TECHNICAL_SUPPORT',
        creatorId: davidUser.id,
        assigneeId: samUser.id,
        resolvedById: samUser.id,
        createdAt: at(-3 * dayMs),
        updatedAt: at(-2.6 * dayMs),
        firstResponseDueAt: at(-2.8 * dayMs),
        firstRespondedAt: at(-2.95 * dayMs),
        resolutionDueAt: at(-2.5 * dayMs),
        resolvedAt: at(-2.7 * dayMs),
        csatRating: 5,
        csatResponseRating: 5,
        csatCommunicationRating: 5,
        csatResolutionRating: 5,
        csatComment: 'Clear explanation of THROTTLE_AUTH_LOGIN_LIMIT isolation!',
        csatRatedAt: at(-2.6 * dayMs),
      },
      comments: [
        {
          authorId: samUser.id,
          isInternal: false,
          content:
            'Isolated CI test workers onto dedicated Redis rate-limit keys and documented THROTTLE_AUTH_LOGIN_LIMIT burst settings for parallel suites.',
          createdAt: at(-2.7 * dayMs),
        },
      ],
    },
    {
      key: 'hist-5',
      data: {
        title: 'Outlook Shared Mailbox Permissions Not Updating for Support Alias',
        description: 'Added support-apac alias in Admin Center but Outlook still says Disconnected.',
        status: 'CLOSED',
        priority: 'MEDIUM',
        department: 'GENERAL',
        creatorId: janeUser.id,
        assigneeId: marcoUser.id,
        resolvedById: marcoUser.id,
        createdAt: at(-2 * dayMs),
        updatedAt: at(-1.6 * dayMs),
        firstResponseDueAt: at(-1.5 * dayMs),
        firstRespondedAt: at(-1.9 * dayMs),
        resolutionDueAt: at(-1 * dayMs),
        resolvedAt: at(-1.7 * dayMs),
        csatRating: 5,
        csatResponseRating: 4,
        csatCommunicationRating: 5,
        csatResolutionRating: 5,
        csatComment: 'Helpful walkthrough even without IT jargon.',
        csatRatedAt: at(-1.6 * dayMs),
      },
      comments: [
        {
          authorId: marcoUser.id,
          isInternal: false,
          content:
            'Refreshed Exchange AutoMapping permissions for support-apac and confirmed live Outlook desktop folder sync.',
          createdAt: at(-1.7 * dayMs),
        },
      ],
    },
    {
      key: 'hist-6',
      data: {
        title: 'PostgreSQL Connection Pool Saturation Alert on Staging Read Replica',
        description: 'Prisma client pool timed out under load test; tuned pgbouncer transaction limit.',
        status: 'CLOSED',
        priority: 'URGENT',
        department: 'TECHNICAL_SUPPORT',
        creatorId: davidUser.id,
        assigneeId: marcoUser.id,
        resolvedById: marcoUser.id,
        createdAt: at(-1.5 * dayMs),
        updatedAt: at(-1.1 * dayMs),
        firstResponseDueAt: at(-1.45 * dayMs),
        firstRespondedAt: at(-1.48 * dayMs),
        resolutionDueAt: at(-1.2 * dayMs),
        resolvedAt: at(-1.3 * dayMs),
        csatRating: 4,
        csatResponseRating: 5,
        csatCommunicationRating: 4,
        csatResolutionRating: 4,
        csatComment: 'Quick incident mitigation and follow-up telemetry.',
        csatRatedAt: at(-1.1 * dayMs),
      },
      comments: [
        {
          authorId: marcoUser.id,
          isInternal: false,
          content:
            'Increased pgbouncer pool_size for the staging read replica and verified zero connection queue timeouts across 10k concurrent queries.',
          createdAt: at(-1.3 * dayMs),
        },
      ],
    },
  ];

  const createdTickets = new Map();
  const seededTickets = await Promise.all(
    ticketDefinitions.map(async (def) => {
      const ticket = await prisma.ticket.create({
        data: {
          ...def.data,
          ...(def.comments.length > 0 ? { comments: { create: def.comments } } : {}),
        },
      });
      return [def.key, ticket];
    }),
  );
  for (const [key, ticket] of seededTickets) {
    createdTickets.set(key, ticket);
  }
  console.log(`✓ Tickets & Comments: ${createdTickets.size} showcase tickets seeded`);

  // 8. Seed 1 Active Incident Banner
  await prisma.incidentBanner.create({
    data: {
      title: 'Elevated latency on EU-West Webhook Delivery Cluster',
      message:
        'Engineers are mitigating retry queues; Customer Portal and API core remain operational.',
      severity: 'WARNING',
      isActive: true,
      affectedServices: ['Webhooks', 'EU-West Edge'],
      createdById: adminUser.id,
    },
  });
  console.log('✓ Incident Banner: 1 active showcase banner created');

  // 9. Seed 8 Email Delivery Logs (SENT, SUPPRESSED, RETRYING, FAILED)
  const ssoTicket = createdTickets.get('breached-sso');
  const webhookTicket = createdTickets.get('warning-webhook');
  const twoFaTicket = createdTickets.get('needs-info-2fa');
  const resolvedTicket = createdTickets.get('resolved-awaiting-csat');
  const hist6Ticket = createdTickets.get('hist-6');

  const emailLogEntries = [
    {
      jobId: 'demo-mail-1',
      userId: janeUser.id,
      ticketId: twoFaTicket.id,
      recipientEmail: janeUser.email,
      templateKey: 'TICKET_FOLLOW_UP_REQUESTED',
      subject: '[Action Required] Additional info requested on your 2FA Lockout ticket',
      text: 'Support requested confirmation of your backup recovery email.',
      status: 'SENT',
      isRetryable: false,
      transport: 'console-fallback',
      messageId: '<demo-1@ticketsupport.local>',
      attemptsMade: 1,
      maxAttempts: 5,
      sentAt: at(-3 * hrMs),
      createdAt: at(-3 * hrMs),
    },
    {
      jobId: 'demo-mail-2',
      userId: janeUser.id,
      ticketId: resolvedTicket.id,
      recipientEmail: janeUser.email,
      templateKey: 'TICKET_STATUS_CHANGED',
      subject: '[Resolved] Download VAT-Compliant PDF Receipts for Q3 Team Subscriptions',
      text: 'Your billing ticket has been marked Resolved.',
      status: 'SENT',
      isRetryable: false,
      transport: 'console-fallback',
      messageId: '<demo-2@ticketsupport.local>',
      attemptsMade: 1,
      maxAttempts: 5,
      sentAt: at(-40 * minMs),
      createdAt: at(-40 * minMs),
    },
    {
      jobId: 'demo-mail-3',
      userId: samUser.id,
      ticketId: ssoTicket.id,
      recipientEmail: samUser.email,
      templateKey: 'SLA_BREACHED',
      subject: '[SLA BREACH] Production SSO SAML Assertion Failing (HTTP 401)',
      text: 'Urgent 24/7 SLA deadline has been breached and auto-escalated.',
      status: 'SENT',
      isRetryable: false,
      transport: 'console-fallback',
      messageId: '<demo-3@ticketsupport.local>',
      attemptsMade: 1,
      maxAttempts: 5,
      sentAt: at(-2.4 * hrMs),
      createdAt: at(-2.4 * hrMs),
    },
    {
      jobId: 'demo-mail-4',
      userId: samUser.id,
      ticketId: webhookTicket.id,
      recipientEmail: samUser.email,
      templateKey: 'SLA_WARNING',
      subject: '[SLA WARNING] Webhook HMAC SHA-256 Signature Timeout reaching 75% deadline',
      text: '25 minutes remain until resolution target.',
      status: 'SENT',
      isRetryable: false,
      transport: 'console-fallback',
      messageId: '<demo-4@ticketsupport.local>',
      attemptsMade: 1,
      maxAttempts: 5,
      sentAt: at(-15 * minMs),
      createdAt: at(-15 * minMs),
    },
    {
      jobId: 'demo-mail-5',
      userId: null,
      ticketId: ssoTicket.id,
      recipientEmail: 'bounced.client@invalid-corp.test',
      templateKey: 'TICKET_CREATED',
      subject: 'Ticket Confirmation: Production SSO SAML Assertion Failing',
      text: 'Suppression check triggered before network send.',
      status: 'SUPPRESSED',
      isRetryable: false,
      transport: 'suppression-guard',
      attemptsMade: 1,
      maxAttempts: 5,
      lastError: 'SMTP 550 5.1.1 Permanent hard bounce suppression active',
      createdAt: at(-5 * hrMs),
    },
    {
      jobId: 'demo-mail-6',
      userId: null,
      ticketId: webhookTicket.id,
      recipientEmail: 'unsubscribed-ops@partner.example',
      templateKey: 'TICKET_NOTE_POSTED',
      subject: 'Status update on Webhook HMAC Timeout',
      text: 'Recipient opted out of automated ticket digests.',
      status: 'SUPPRESSED',
      isRetryable: false,
      transport: 'suppression-guard',
      attemptsMade: 1,
      maxAttempts: 5,
      lastError: 'Suppressed due to recipient unsubscribe preference',
      createdAt: at(-95 * minMs),
    },
    {
      jobId: 'demo-mail-7',
      userId: davidUser.id,
      ticketId: webhookTicket.id,
      recipientEmail: davidUser.email,
      templateKey: 'TICKET_STATUS_CHANGED',
      subject: 'Engineer Update: Webhook Signature Investigation',
      text: 'Transient relay deferral queued with BullMQ exponential backoff.',
      status: 'RETRYING',
      isRetryable: true,
      transport: 'smtp',
      attemptsMade: 2,
      maxAttempts: 5,
      lastError: 'SMTP 451 4.3.0 Temporary local relay backpressure',
      nextRetryAt: at(10 * minMs),
      createdAt: at(-12 * minMs),
    },
    {
      jobId: 'demo-mail-8',
      userId: marcoUser.id,
      ticketId: createdTickets.get('breached-vpn').id,
      recipientEmail: marcoUser.email,
      templateKey: 'TICKET_ASSIGNED',
      subject: 'Escalated Assignment: VPN Gateway Disconnects on macOS',
      text: 'Outbound relay handshake timed out; available for Admin replay.',
      status: 'FAILED',
      isRetryable: true,
      transport: 'smtp',
      attemptsMade: 5,
      maxAttempts: 5,
      lastError: 'ETIMEDOUT: Upstream SMTP gateway timed out after 8000ms',
      createdAt: at(-50 * minMs),
    },
  ];
  await prisma.emailDeliveryLog.createMany({ data: emailLogEntries });
  console.log(`✓ Email Delivery Logs: ${emailLogEntries.length} entries across all statuses`);

  // 10. Seed Unread Notifications for Jane, Sam, Alex
  await prisma.notification.createMany({
    data: [
      {
        userId: janeUser.id,
        ticketId: twoFaTicket.id,
        type: 'TICKET_FOLLOW_UP_REQUESTED',
        title: 'Action Required: Info Requested for "Unable to Sign In (2FA Lockout)"',
        message: 'Sam Chen requested your backup recovery email to issue a 2FA bypass token.',
        read: false,
        createdAt: at(-3 * hrMs),
      },
      {
        userId: janeUser.id,
        ticketId: resolvedTicket.id,
        type: 'TICKET_STATUS_CHANGED',
        title: 'Ticket Resolved — Rate Your Experience',
        message: 'Elena Rostova resolved "Download VAT-Compliant PDF Receipts for Q3". Share a quick rating!',
        read: false,
        createdAt: at(-40 * minMs),
      },
      {
        userId: samUser.id,
        ticketId: ssoTicket.id,
        type: 'SLA_BREACHED',
        title: 'SLA Breached: Production SSO SAML Assertion Failing',
        message: 'Urgent 24/7 ticket breached resolution SLA (-2.4h) and was auto-escalated.',
        read: false,
        createdAt: at(-2.4 * hrMs),
      },
      {
        userId: samUser.id,
        ticketId: webhookTicket.id,
        type: 'SLA_WARNING',
        title: 'SLA Warning: Webhook HMAC Timeout (25m left)',
        message: 'Ticket reached 75% of SLA resolution window.',
        read: false,
        createdAt: at(-15 * minMs),
      },
      {
        userId: adminUser.id,
        ticketId: ssoTicket.id,
        type: 'SLA_BREACHED',
        title: 'Escalation Alert: 2 Active SLA Breaches Detected',
        message: 'Production SSO SAML (401) and VPN Gateway tickets require immediate oversight.',
        read: false,
        createdAt: at(-45 * minMs),
      },
    ],
  });
  console.log('✓ Notifications: Unread showcase alerts seeded');

  // 11. Seed 10 Audit Log entries (or reset to clean baseline when --reset-visitors is passed)
  const logsToInsert = [
    {
      actorId: adminUser.id,
      actorEmail: adminUser.email,
      actorRole: 'ADMIN',
      action: 'SYSTEM_SETTINGS_UPDATED',
      entityType: 'SETTINGS',
      entityId: 'singleton',
      summary: 'Configured Philippines Standard SLA working hours and 2026 holiday calendar',
      changes: { offHoursSlaDeferralEnabled: { from: false, to: true } },
      createdAt: at(-6 * dayMs),
    },
    {
      actorId: adminUser.id,
      actorEmail: adminUser.email,
      actorRole: 'ADMIN',
      action: 'KB_ARTICLE_PUBLISHED',
      entityType: 'KNOWLEDGE_ARTICLE',
      entityId: 'sso-2fa-reset-authentication-guide',
      summary: 'Published self-service SSO & 2FA Recovery Guide',
      createdAt: at(-5 * dayMs),
    },
    {
      actorId: priyaUser.id,
      actorEmail: priyaUser.email,
      actorRole: 'AGENT',
      action: 'SECURITY_VAULT_VERIFIED',
      entityType: 'STORAGE',
      entityId: 'ticketsupport-attachments',
      summary: 'Completed AES-256-GCM encrypted attachment vault checksum audit',
      createdAt: at(-4.4 * dayMs),
    },
    {
      actorId: davidUser.id,
      actorEmail: davidUser.email,
      actorRole: 'CUSTOMER',
      action: 'TICKET_CREATED',
      entityType: 'TICKET',
      entityId: ssoTicket.id,
      summary: `Created URGENT ticket: ${ssoTicket.title}`,
      createdAt: at(-5 * hrMs),
    },
    {
      actorId: samUser.id,
      actorEmail: samUser.email,
      actorRole: 'AGENT',
      action: 'TICKET_ASSIGNED',
      entityType: 'TICKET',
      entityId: ssoTicket.id,
      summary: `Auto-assigned to ${samUser.fullName} (IDENTITY specialty match)`,
      createdAt: at(-4.9 * hrMs),
    },
    {
      actorId: adminUser.id,
      actorEmail: adminUser.email,
      actorRole: 'ADMIN',
      action: 'SLA_AUTO_ESCALATED',
      entityType: 'TICKET',
      entityId: ssoTicket.id,
      summary: 'Auto-escalated ticket after breaching 24/7 URGENT SLA deadline',
      createdAt: at(-2.4 * hrMs),
    },
    {
      actorId: samUser.id,
      actorEmail: samUser.email,
      actorRole: 'AGENT',
      action: 'TICKET_STATUS_UPDATED',
      entityType: 'TICKET',
      entityId: twoFaTicket.id,
      summary: 'Paused SLA clock and transitioned status to NEEDS_INFO (follow-up requested)',
      createdAt: at(-3 * hrMs),
    },
    {
      actorId: elenaUser.id,
      actorEmail: elenaUser.email,
      actorRole: 'AGENT',
      action: 'TICKET_RESOLVED',
      entityType: 'TICKET',
      entityId: resolvedTicket.id,
      summary: 'Marked billing VAT receipt ticket RESOLVED and dispatched CSAT invitation',
      createdAt: at(-40 * minMs),
    },
    ...(hist6Ticket
      ? [
          {
            actorId: davidUser.id,
            actorEmail: davidUser.email,
            actorRole: 'CUSTOMER',
            action: 'CSAT_SUBMITTED',
            entityType: 'Ticket',
            entityId: hist6Ticket.id,
            summary: `Customer submitted 4/5 CSAT feedback on "${hist6Ticket.title}"`,
            changes: {
              csatRating: 4,
              csatResponseRating: 5,
              csatCommunicationRating: 4,
              csatResolutionRating: 4,
            },
            createdAt: at(-1.1 * dayMs),
          },
        ]
      : []),
    {
      actorId: adminUser.id,
      actorEmail: adminUser.email,
      actorRole: 'ADMIN',
      action: 'INCIDENT_BANNER_PUBLISHED',
      entityType: 'INCIDENT_BANNER',
      entityId: 'eu-west-webhook-latency',
      summary: 'Published WARNING banner for EU-West Webhook Delivery Cluster latency',
      createdAt: at(-35 * minMs),
    },
    {
      actorId: adminUser.id,
      actorEmail: adminUser.email,
      actorRole: 'ADMIN',
      action: 'USER_DEMO_SEEDED',
      entityType: 'SYSTEM',
      entityId: 'showcase-baseline',
      summary: 'Initialized 7 showcase personas, 10 KB articles, 15 tickets & live telemetry data',
      createdAt: at(-1 * minMs),
    },
  ];

  if (resetVisitors) {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL app.audit_purge = 'on'");
      await tx.auditLog.deleteMany({});
      await tx.auditLog.createMany({ data: logsToInsert });
    });
    console.log(`✓ Audit Logs: Reset to ${logsToInsert.length} clean baseline events`);
  } else {
    const existingAuditCount = await prisma.auditLog.count({
      where: { actorEmail: { endsWith: '@ticketsupport.local' } },
    });
    if (existingAuditCount < 10) {
      await prisma.auditLog.createMany({ data: logsToInsert });
      console.log(`✓ Audit Logs: ${logsToInsert.length} immutable showcase events recorded`);
    } else {
      console.log(`✓ Audit Logs: ${existingAuditCount} entries already present (append-only preserved)`);
    }
  }

  await prisma.$disconnect();
  await pool.end();
  console.log('--- Showcase Seed Completed Successfully ---');
}

if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === __filename.toLowerCase()) {
  main().catch((err) => {
    console.error('Failed to seed database:', err);
    process.exit(1);
  });
}
