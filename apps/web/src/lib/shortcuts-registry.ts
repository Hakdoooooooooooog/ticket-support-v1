export type UserRoleScope = 'USER' | 'AGENT' | 'ADMIN';

export type ShortcutCategory =
  | 'Global'
  | 'Customer Portal'
  | 'Image Lightbox'
  | 'Agent Console'
  | 'Admin Governance';

export interface ShortcutItem {
  id: string;
  label: string;
  description: string;
  keys: string[];
  category: ShortcutCategory;
  allowedRoles: UserRoleScope[];
  activeRoutes: string[]; // e.g. ['*'], ['/portal'], ['/admin']
  repeatable: boolean;
  holdModifier?: string;
  actionId?: string;
}

export const SHORTCUTS_CATALOG: ShortcutItem[] = [
  // 1. Global Navigation & Modals (All Roles: USER, AGENT, ADMIN)
  {
    id: 'global-quick-actions',
    label: 'Quick actions & command palette',
    description: 'Open the quick actions command bar and shortcut helper cheat-sheet',
    keys: ['Ctrl', 'K'],
    category: 'Global',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['*'],
    repeatable: false,
    actionId: 'OPEN_QUICK_ACTIONS',
  },
  {
    id: 'global-shortcuts-help',
    label: 'Show keyboard shortcuts',
    description: 'Open shortcut helper modal from anywhere',
    keys: ['?'],
    category: 'Global',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['*'],
    repeatable: false,
    actionId: 'OPEN_QUICK_ACTIONS',
  },
  {
    id: 'global-settings',
    label: 'Open Settings & Preferences',
    description: 'Navigate to user profile, account details, and control customization',
    keys: ['G', 'S'],
    category: 'Global',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['*'],
    repeatable: false,
    actionId: 'NAV_SETTINGS',
  },
  {
    id: 'global-close-modal',
    label: 'Close active dialog or drawer',
    description: 'Dismiss top-level modal, drawer, or image preview',
    keys: ['Esc'],
    category: 'Global',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['*'],
    repeatable: false,
  },

  // 2. Customer Portal (USER, AGENT, ADMIN) - active on /portal
  {
    id: 'portal-my-tickets',
    label: 'Switch to My Tickets',
    description: 'Select the tickets list view in the customer portal',
    keys: ['1'],
    category: 'Customer Portal',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['/portal'],
    repeatable: false,
    actionId: 'PORTAL_TAB_TICKETS',
  },
  {
    id: 'portal-knowledge-base',
    label: 'Switch to Knowledge Base',
    description: 'Browse helpful self-service articles and FAQs',
    keys: ['2'],
    category: 'Customer Portal',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['/portal'],
    repeatable: false,
    actionId: 'PORTAL_TAB_KB',
  },
  {
    id: 'portal-report-ticket',
    label: 'Report a ticket / compose',
    description: 'Open the floating quick report drawer',
    keys: ['C'],
    category: 'Customer Portal',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['/portal'],
    repeatable: false,
    actionId: 'OPEN_REPORT_TICKET',
  },
  {
    id: 'portal-focus-search',
    label: 'Focus search input',
    description: 'Quickly search tickets or knowledge base articles',
    keys: ['/'],
    category: 'Customer Portal',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['/portal'],
    repeatable: false,
    actionId: 'FOCUS_SEARCH',
  },

  // 3. Image Lightbox Controls (All Roles)
  {
    id: 'lightbox-scale-toggle',
    label: 'Toggle scale (100% ↔ 200%)',
    description: 'Snap view between original fit and zoomed magnification (Hold Alt to snap straight to max 400%)',
    keys: ['S'],
    category: 'Image Lightbox',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['*'],
    repeatable: false,
  },
  {
    id: 'lightbox-zoom-in',
    label: 'Zoom in (+)',
    description: 'Continuous zoom in while held (Hold Shift for fine 10% step; Hold Alt to invert to zoom out)',
    keys: ['+'],
    category: 'Image Lightbox',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['*'],
    repeatable: true,
  },
  {
    id: 'lightbox-zoom-out',
    label: 'Zoom out (-)',
    description: 'Continuous zoom out while held (Hold Shift for fine 10% step)',
    keys: ['-'],
    category: 'Image Lightbox',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['*'],
    repeatable: true,
  },
  {
    id: 'lightbox-rotate-cw',
    label: 'Rotate 90° clockwise',
    description: 'Turn image 90° right (Hold Shift to reverse left)',
    keys: ['T'],
    category: 'Image Lightbox',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['*'],
    repeatable: false,
  },
  {
    id: 'lightbox-rotate-ccw',
    label: 'Rotate 90° counter-clockwise',
    description: 'Turn image 90° left',
    keys: ['['],
    category: 'Image Lightbox',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['*'],
    repeatable: false,
  },
  {
    id: 'lightbox-reset',
    label: 'Reset zoom, rotation & pan',
    description: 'Return viewport immediately to center (100% scale, 0° rotation)',
    keys: ['0', 'R'],
    category: 'Image Lightbox',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['*'],
    repeatable: false,
  },
  {
    id: 'lightbox-pan',
    label: 'Pan canvas (Arrows / Drag)',
    description: 'Continuous panning when zoomed (Hold Shift for turbo 120px speed; Hold Space to drag canvas anywhere)',
    keys: ['Arrows'],
    category: 'Image Lightbox',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['*'],
    repeatable: true,
    holdModifier: 'Space',
  },

  // 4. Agent Console (AGENT & ADMIN only) - active on /admin
  {
    id: 'agent-triage-prev',
    label: 'Previous ticket in list',
    description: 'Navigate up to previous ticket while in detail drawer (Throttled repeat while held)',
    keys: ['K', '↑'],
    category: 'Agent Console',
    allowedRoles: ['AGENT', 'ADMIN'],
    activeRoutes: ['/admin'],
    repeatable: true,
    actionId: 'NAV_PREV_TICKET',
  },
  {
    id: 'agent-triage-next',
    label: 'Next ticket in list',
    description: 'Navigate down to next ticket while in detail drawer (Throttled repeat while held)',
    keys: ['J', '↓'],
    category: 'Agent Console',
    allowedRoles: ['AGENT', 'ADMIN'],
    activeRoutes: ['/admin'],
    repeatable: true,
    actionId: 'NAV_NEXT_TICKET',
  },
  {
    id: 'agent-view-dashboard',
    label: 'Dashboard overview',
    description: 'Jump to IT console triage overview',
    keys: ['Alt', '1'],
    category: 'Agent Console',
    allowedRoles: ['AGENT', 'ADMIN'],
    activeRoutes: ['/admin'],
    repeatable: false,
    actionId: 'ADMIN_SECTION_DASHBOARD',
  },
  {
    id: 'agent-view-all-tickets',
    label: 'All tickets view',
    description: 'View full helpdesk queue',
    keys: ['Alt', '2'],
    category: 'Agent Console',
    allowedRoles: ['AGENT', 'ADMIN'],
    activeRoutes: ['/admin'],
    repeatable: false,
    actionId: 'ADMIN_SECTION_ALL_TICKETS',
  },
  {
    id: 'agent-view-assigned',
    label: 'My assigned tickets',
    description: 'Filter queue to tickets assigned to me',
    keys: ['Alt', '3'],
    category: 'Agent Console',
    allowedRoles: ['AGENT', 'ADMIN'],
    activeRoutes: ['/admin'],
    repeatable: false,
    actionId: 'ADMIN_SECTION_ASSIGNED_TICKETS',
  },
  {
    id: 'agent-view-canned',
    label: 'Canned response templates',
    description: 'Browse response macros and templates',
    keys: ['Alt', '4'],
    category: 'Agent Console',
    allowedRoles: ['AGENT', 'ADMIN'],
    activeRoutes: ['/admin'],
    repeatable: false,
    actionId: 'ADMIN_SECTION_CANNED_RESPONSES',
  },
  {
    id: 'agent-view-kb',
    label: 'Knowledge base management',
    description: 'Manage articles and self-service guides',
    keys: ['Alt', '5'],
    category: 'Agent Console',
    allowedRoles: ['AGENT', 'ADMIN'],
    activeRoutes: ['/admin'],
    repeatable: false,
    actionId: 'ADMIN_SECTION_KNOWLEDGE_BASE',
  },
  {
    id: 'agent-view-reports',
    label: 'Reports & CSAT export',
    description: 'View SLA performance metrics and export CSV',
    keys: ['Alt', '6'],
    category: 'Agent Console',
    allowedRoles: ['AGENT', 'ADMIN'],
    activeRoutes: ['/admin'],
    repeatable: false,
    actionId: 'ADMIN_SECTION_REPORTS',
  },

  // 5. Admin Governance (ADMIN only) - active on /admin
  {
    id: 'admin-outage-banners',
    label: 'Outage & Incident banners',
    description: 'Publish and schedule service outage alert banners',
    keys: ['Alt', '7'],
    category: 'Admin Governance',
    allowedRoles: ['ADMIN'],
    activeRoutes: ['/admin'],
    repeatable: false,
    actionId: 'ADMIN_SECTION_INCIDENT_BANNERS',
  },
  {
    id: 'admin-team-management',
    label: 'Team & Invites',
    description: 'Manage agent invites and permissions',
    keys: ['Alt', '8'],
    category: 'Admin Governance',
    allowedRoles: ['ADMIN'],
    activeRoutes: ['/admin'],
    repeatable: false,
    actionId: 'ADMIN_SECTION_TEAM_MANAGEMENT',
  },
  {
    id: 'admin-audit-logs',
    label: 'Security & Audit logs',
    description: 'Inspect compliance audit trail records',
    keys: ['Alt', '9'],
    category: 'Admin Governance',
    allowedRoles: ['ADMIN'],
    activeRoutes: ['/admin'],
    repeatable: false,
    actionId: 'ADMIN_SECTION_AUDIT_LOGS',
  },
  {
    id: 'admin-sla-policies',
    label: 'SLA & Business calendars',
    description: 'Configure resolution targets and operating hours',
    keys: ['Alt', '0'],
    category: 'Admin Governance',
    allowedRoles: ['ADMIN'],
    activeRoutes: ['/admin'],
    repeatable: false,
    actionId: 'ADMIN_SECTION_SLA_POLICIES',
  },
  {
    id: 'admin-system-settings',
    label: 'System & Security settings',
    description: 'Configure encryption, retention, and maintenance modes',
    keys: ['Alt', 'S'],
    category: 'Admin Governance',
    allowedRoles: ['ADMIN'],
    activeRoutes: ['/admin'],
    repeatable: false,
    actionId: 'ADMIN_SECTION_SETTINGS',
  },
];

export interface ScopedShortcutResult extends ShortcutItem {
  isActiveOnCurrentRoute: boolean;
}

/**
 * Filter shortcut catalog strictly by the user's role scope (USER, AGENT, ADMIN).
 * Optionally tags items with isActiveOnCurrentRoute if currentPathname is provided.
 */
export function getScopedShortcuts(
  role: string = 'USER',
  currentPathname?: string,
): ScopedShortcutResult[] {
  const normalizedRole: UserRoleScope =
    role === 'ADMIN' ? 'ADMIN' : role === 'AGENT' ? 'AGENT' : 'USER';

  return SHORTCUTS_CATALOG.filter((item) => {
    return item.allowedRoles.includes(normalizedRole);
  }).map((item) => {
    let isActive = true;
    if (currentPathname && item.activeRoutes) {
      isActive = item.activeRoutes.some((route) => {
        if (route === '*') return true;
        return currentPathname === route || currentPathname.startsWith(`${route}/`);
      });
    }
    return {
      ...item,
      isActiveOnCurrentRoute: isActive,
    };
  });
}
