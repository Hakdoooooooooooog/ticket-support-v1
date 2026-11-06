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
    label: 'Quick actions',
    description: 'Search commands and open quick actions',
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
    description: 'Open shortcuts cheat sheet',
    keys: ['?'],
    category: 'Global',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['*'],
    repeatable: false,
    actionId: 'OPEN_QUICK_ACTIONS',
  },
  {
    id: 'global-settings',
    label: 'Settings',
    description: 'View profile and keyboard shortcuts',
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
    description: 'Close the current modal, drawer, or image viewer',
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
    description: 'Go to My Tickets view',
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
    description: 'Open quick report ticket drawer',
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
    description: 'Zoom to 200% or reset to 100% (Hold Alt for 400%)',
    keys: ['S'],
    category: 'Image Lightbox',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['*'],
    repeatable: false,
  },
  {
    id: 'lightbox-zoom-in',
    label: 'Zoom in (+)',
    description: 'Zoom in (Hold Shift for smaller steps)',
    keys: ['+'],
    category: 'Image Lightbox',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['*'],
    repeatable: true,
  },
  {
    id: 'lightbox-zoom-out',
    label: 'Zoom out (-)',
    description: 'Zoom out (Hold Shift for smaller steps)',
    keys: ['-'],
    category: 'Image Lightbox',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['*'],
    repeatable: true,
  },
  {
    id: 'lightbox-rotate-cw',
    label: 'Rotate clockwise',
    description: 'Turn image 90° right (Hold Shift to turn left)',
    keys: ['T'],
    category: 'Image Lightbox',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['*'],
    repeatable: false,
  },
  {
    id: 'lightbox-rotate-ccw',
    label: 'Rotate counter-clockwise',
    description: 'Turn image 90° left',
    keys: ['['],
    category: 'Image Lightbox',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['*'],
    repeatable: false,
  },
  {
    id: 'lightbox-reset',
    label: 'Reset view',
    description: 'Reset zoom, rotation, and pan to default',
    keys: ['0', 'R'],
    category: 'Image Lightbox',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['*'],
    repeatable: false,
  },
  {
    id: 'lightbox-pan',
    label: 'Pan image',
    description: 'Pan image when zoomed (or hold Space to drag)',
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
    description: 'Go to previous ticket in list',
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
    description: 'Go to next ticket in list',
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
    description: 'Jump to dashboard overview',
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
    description: 'View activity and security audit logs',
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
    description: 'Configure security, retention, and maintenance',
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
