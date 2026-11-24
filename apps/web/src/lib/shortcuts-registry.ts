import type { KeyShortcutModifiers } from '@hooks/use-key-hold-rate-limit';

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
  /** True when keys must be pressed sequentially rather than simultaneously (e.g. G then S). */
  isSequence?: boolean;
  /** Locked system/navigation shortcuts cannot be remapped. */
  locked?: boolean;
  /** Whether users may assign a custom key combination. */
  remappable?: boolean;
  /** True when the default binding fires from a single unmodified character key (WCAG 2.1.4). */
  isSingleKey?: boolean;
}

export const SHORTCUTS_CATALOG: ShortcutItem[] = [
  // 1. Global Navigation & Modals (All Roles: USER, AGENT, ADMIN)
  {
    id: 'global-quick-actions',
    label: 'Quick actions',
    description: 'Search commands and open quick actions',
    keys: ['Mod', 'K'],
    category: 'Global',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['*'],
    repeatable: false,
    remappable: true,
    actionId: 'OPEN_QUICK_ACTIONS',
  },
  {
    id: 'global-settings',
    label: 'Settings',
    description: 'Press G then S to open Settings',
    keys: ['G', 'S'],
    category: 'Global',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['*'],
    repeatable: false,
    isSequence: true,
    remappable: true,
    isSingleKey: true,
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
    locked: true,
    remappable: false,
  },
  {
    id: 'global-focus-search',
    label: 'Focus search input',
    description: 'Quickly focus ticket, article, or queue search field',
    keys: ['/'],
    category: 'Global',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['*'],
    repeatable: false,
    remappable: true,
    isSingleKey: true,
    actionId: 'FOCUS_SEARCH',
  },

  // 2. Customer Portal (USER, ADMIN) - active on /portal
  {
    id: 'portal-my-tickets',
    label: 'Switch to My requests',
    description: 'Go to My requests view',
    keys: ['1'],
    category: 'Customer Portal',
    allowedRoles: ['USER', 'ADMIN'],
    activeRoutes: ['/portal'],
    repeatable: false,
    remappable: true,
    isSingleKey: true,
    actionId: 'PORTAL_TAB_TICKETS',
  },
  {
    id: 'portal-knowledge-base',
    label: 'Switch to Help guides',
    description: 'Browse self-service guides and FAQs',
    keys: ['2'],
    category: 'Customer Portal',
    allowedRoles: ['USER', 'ADMIN'],
    activeRoutes: ['/portal'],
    repeatable: false,
    remappable: true,
    isSingleKey: true,
    actionId: 'PORTAL_TAB_KB',
  },
  {
    id: 'portal-report-ticket',
    label: 'New ticket / compose',
    description: 'Open quick ticket composer drawer',
    keys: ['C'],
    category: 'Customer Portal',
    allowedRoles: ['USER', 'ADMIN'],
    activeRoutes: ['/portal'],
    repeatable: false,
    remappable: true,
    isSingleKey: true,
    actionId: 'OPEN_REPORT_TICKET',
  },

  // 3. Image Lightbox Controls (All Roles)
  {
    id: 'lightbox-scale-toggle',
    label: 'Toggle scale (100% ↔ 200%)',
    description: 'Zoom to 200% or reset to 100% (Hold Alt/Option for 400%)',
    keys: ['S'],
    category: 'Image Lightbox',
    allowedRoles: ['USER', 'AGENT', 'ADMIN'],
    activeRoutes: ['*'],
    repeatable: false,
    locked: true,
    remappable: false,
    isSingleKey: true,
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
    locked: true,
    remappable: false,
    isSingleKey: true,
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
    locked: true,
    remappable: false,
    isSingleKey: true,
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
    locked: true,
    remappable: false,
    isSingleKey: true,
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
    locked: true,
    remappable: false,
    isSingleKey: true,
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
    locked: true,
    remappable: false,
    isSingleKey: true,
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
    locked: true,
    remappable: false,
  },

  // 4. Agent Console (AGENT & ADMIN only) - active on /admin
  {
    id: 'agent-triage-prev',
    label: 'Previous ticket in list',
    description: 'Move queue focus up or open previous ticket in drawer',
    keys: ['K', '↑'],
    category: 'Agent Console',
    allowedRoles: ['AGENT', 'ADMIN'],
    activeRoutes: ['/admin'],
    repeatable: true,
    locked: true,
    remappable: false,
    isSingleKey: true,
    actionId: 'NAV_PREV_TICKET',
  },
  {
    id: 'agent-triage-next',
    label: 'Next ticket in list',
    description: 'Move queue focus down or open next ticket in drawer',
    keys: ['J', '↓'],
    category: 'Agent Console',
    allowedRoles: ['AGENT', 'ADMIN'],
    activeRoutes: ['/admin'],
    repeatable: true,
    locked: true,
    remappable: false,
    isSingleKey: true,
    actionId: 'NAV_NEXT_TICKET',
  },
  {
    id: 'agent-triage-open',
    label: 'Open focused ticket',
    description: 'Open detail drawer for the focused queue row',
    keys: ['Enter'],
    category: 'Agent Console',
    allowedRoles: ['AGENT', 'ADMIN'],
    activeRoutes: ['/admin'],
    repeatable: false,
    locked: true,
    remappable: false,
    actionId: 'QUEUE_OPEN_TICKET',
  },
  {
    id: 'agent-triage-claim',
    label: 'Claim focused ticket',
    description: 'Assign the focused unassigned ticket to yourself',
    keys: ['C'],
    category: 'Agent Console',
    allowedRoles: ['AGENT', 'ADMIN'],
    activeRoutes: ['/admin'],
    repeatable: false,
    remappable: true,
    isSingleKey: true,
    actionId: 'QUEUE_CLAIM_TICKET',
  },
  {
    id: 'agent-triage-reply',
    label: 'Reply to focused ticket',
    description: 'Open the focused ticket and focus the reply composer',
    keys: ['R'],
    category: 'Agent Console',
    allowedRoles: ['AGENT', 'ADMIN'],
    activeRoutes: ['/admin'],
    repeatable: false,
    remappable: true,
    isSingleKey: true,
    actionId: 'QUEUE_REPLY_TICKET',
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
    remappable: true,
    actionId: 'ADMIN_SECTION_DASHBOARD',
  },
  {
    id: 'agent-view-all-tickets',
    label: 'Tickets queue',
    description: 'Open unified helpdesk tickets queue',
    keys: ['Alt', '2'],
    category: 'Agent Console',
    allowedRoles: ['AGENT', 'ADMIN'],
    activeRoutes: ['/admin'],
    repeatable: false,
    remappable: true,
    actionId: 'ADMIN_SECTION_ALL_TICKETS',
  },
  {
    id: 'agent-view-assigned',
    label: 'My assigned tickets',
    description: 'Filter unified queue to tickets assigned to me',
    keys: ['Alt', '3'],
    category: 'Agent Console',
    allowedRoles: ['AGENT', 'ADMIN'],
    activeRoutes: ['/admin'],
    repeatable: false,
    remappable: true,
    actionId: 'ADMIN_SECTION_MY_TICKETS',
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
    remappable: true,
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
    remappable: true,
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
    remappable: true,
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
    remappable: true,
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
    remappable: true,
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
    remappable: true,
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
    remappable: true,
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
    remappable: true,
    actionId: 'ADMIN_SECTION_SETTINGS',
  },
];

const SHORTCUT_BY_ID = new Map<string, ShortcutItem>(
  SHORTCUTS_CATALOG.map((item) => [item.id, item]),
);

const UNSAFE_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MODIFIER_KEYS = new Set(['Mod', 'Ctrl', 'Alt', 'Shift']);
const ALLOWED_PRIMARY_TOKENS = new Set([
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''),
  ...'0123456789'.split(''),
  '/',
  '.',
  ',',
  '[',
  ']',
  '-',
  '=',
]);

/**
 * Combos that collide with essential browser/OS/AT navigation (tab close, copy/paste,
 * address bar focus, reload, quit, print, find) must never be claimed by app shortcuts.
 */
const RESERVED_BROWSER_MOD_KEYS = new Set([
  'W',
  'T',
  'N',
  'R',
  'Q',
  'C',
  'V',
  'X',
  'A',
  'Z',
  'L',
  'P',
  'F',
  'H',
]);

const NON_PRINTABLE_SAFE_KEYS = new Set(['Escape', 'Enter']);

const RESERVED_BROWSER_MOD_SHIFT_KEYS = new Set(['N', 'T', 'W', 'R', 'Q']);

export function isSingleKeyBinding(keys: readonly string[]): boolean {
  if (keys.length === 0) return false;
  if (keys.some((k) => MODIFIER_KEYS.has(k))) return false;
  return !(keys.length === 1 && NON_PRINTABLE_SAFE_KEYS.has(keys[0]));
}

export function isValidBindingKeys(keys: unknown): keys is string[] {
  if (!Array.isArray(keys) || keys.length < 1 || keys.length > 3) {
    return false;
  }

  for (const token of keys) {
    if (typeof token !== 'string' || token.length === 0 || token.length > 10) {
      return false;
    }
  }

  // Sequence binding (exactly 2 primary keys, e.g. ['G', 'S'])
  const allPrimary = keys.every((k) => ALLOWED_PRIMARY_TOKENS.has(k));
  if (allPrimary) {
    return keys.length === 1 || keys.length === 2;
  }

  // Modifier combo: 1-2 unique modifiers followed by 1 allowed primary key
  const modifiers = keys.slice(0, -1);
  const primary = keys[keys.length - 1];
  if (modifiers.length === 0 || !ALLOWED_PRIMARY_TOKENS.has(primary)) {
    return false;
  }
  const seenMods = new Set<string>();
  for (const mod of modifiers) {
    if (!MODIFIER_KEYS.has(mod) || seenMods.has(mod)) {
      return false;
    }
    seenMods.add(mod);
  }

  if (isReservedBrowserCombo(keys)) {
    return false;
  }

  return true;
}

export function isReservedBrowserCombo(keys: readonly string[]): boolean {
  if (keys.length < 2) return false;
  const modifiers = keys.slice(0, -1);
  const primary = keys[keys.length - 1];
  const hasPrimaryMod = modifiers.includes('Mod') || modifiers.includes('Ctrl');
  if (!hasPrimaryMod) return false;

  if (modifiers.length === 1) {
    return RESERVED_BROWSER_MOD_KEYS.has(primary);
  }

  if (modifiers.length === 2 && modifiers.includes('Shift')) {
    return RESERVED_BROWSER_MOD_SHIFT_KEYS.has(primary);
  }

  return false;
}

/**
 * Strips untrusted keys, prototype-pollution keys, non-remappable items, and
 * malformed key arrays before accepting persisted or imported custom bindings.
 */
export function sanitizeCustomBindings(raw: unknown): Record<string, string[]> {
  const clean: Record<string, string[]> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return clean;
  }

  for (const [id, candidate] of Object.entries(raw as Record<string, unknown>)) {
    if (UNSAFE_OBJECT_KEYS.has(id)) continue;
    const item = SHORTCUT_BY_ID.get(id);
    if (!item || item.locked || item.remappable === false) continue;
    if (!isValidBindingKeys(candidate)) continue;
    clean[id] = [...candidate];
  }

  return clean;
}

export function resolveShortcutKeys(
  shortcutId: string,
  customBindings?: Record<string, string[]>,
): string[] {
  const item = SHORTCUT_BY_ID.get(shortcutId);
  if (!item) return [];
  const custom =
    customBindings && !UNSAFE_OBJECT_KEYS.has(shortcutId)
      ? customBindings[shortcutId]
      : undefined;
  if (custom && !item.locked && isValidBindingKeys(custom)) {
    return custom;
  }
  return item.keys;
}

export function resolveShortcutIsSequence(
  shortcutId: string,
  customBindings?: Record<string, string[]>,
): boolean {
  const item = SHORTCUT_BY_ID.get(shortcutId);
  if (!item) return false;
  const resolved = resolveShortcutKeys(shortcutId, customBindings);
  if (resolved.length === 2 && resolved.every((k) => ALLOWED_PRIMARY_TOKENS.has(k))) {
    return true;
  }
  return Boolean(item.isSequence && !customBindings?.[shortcutId]);
}

function routesOverlap(a: readonly string[], b: readonly string[]): boolean {
  if (a.includes('*') || b.includes('*')) return true;
  return a.some((routeA) =>
    b.some(
      (routeB) =>
        routeA === routeB ||
        routeA.startsWith(`${routeB}/`) ||
        routeB.startsWith(`${routeA}/`),
    ),
  );
}

function normalizeBindingSignature(keys: readonly string[]): string {
  return keys.map((k) => k.toLowerCase()).join('+');
}

/**
 * Checks whether assigning `candidateKeys` to `shortcutId` collides with another
 * active shortcut in the same role and overlapping route scope.
 */
export function findShortcutConflict(
  shortcutId: string,
  candidateKeys: readonly string[],
  role: string = 'USER',
  customBindings?: Record<string, string[]>,
): ShortcutItem | null {
  const target = SHORTCUT_BY_ID.get(shortcutId);
  if (!target) return null;

  const candidateSig = normalizeBindingSignature(candidateKeys);
  const scoped = getScopedShortcuts(role);

  for (const existing of scoped) {
    if (existing.id === shortcutId) continue;
    if (!routesOverlap(target.activeRoutes, existing.activeRoutes)) continue;
    const effectiveKeys = resolveShortcutKeys(existing.id, customBindings);
    if (normalizeBindingSignature(effectiveKeys) === candidateSig) {
      return existing;
    }
  }
  return null;
}

export interface ConvertedKeyMatcher {
  key?: string | string[];
  sequence?: string[];
  modifiers?: KeyShortcutModifiers;
}

/**
 * Converts a stored shortcut binding array (e.g. ['Mod', 'K'], ['Alt', '2'], ['G', 'S'], ['/'])
 * into binding matcher props consumed by `useKeyHoldRateLimit`.
 */
export function bindingToKeyMatcher(
  keys: readonly string[],
  isSequenceHint = false,
): ConvertedKeyMatcher {
  if (keys.length === 0) return {};

  const isSeq =
    isSequenceHint ||
    (keys.length >= 2 && keys.every((k) => !MODIFIER_KEYS.has(k)));
  if (isSeq && keys.length >= 2) {
    return {
      sequence: keys.map((k) => k.toLowerCase()),
    };
  }

  const modifiers: KeyShortcutModifiers = {};
  const primaryKeys: string[] = [];

  for (const token of keys) {
    if (token === 'Mod' || token === 'Ctrl') {
      modifiers.ctrlOrMeta = true;
    } else if (token === 'Alt') {
      modifiers.alt = true;
    } else if (token === 'Shift') {
      modifiers.shift = true;
    } else {
      primaryKeys.push(token === 'Esc' ? 'Escape' : token.length === 1 ? token.toLowerCase() : token);
    }
  }

  const hasAnyModifier =
    Boolean(modifiers.ctrlOrMeta) ||
    Boolean(modifiers.alt) ||
    Boolean(modifiers.shift);

  return {
    key: primaryKeys.length === 1 ? primaryKeys[0] : primaryKeys,
    modifiers: hasAnyModifier ? modifiers : undefined,
  };
}

/**
 * Converts a live KeyboardEvent into a normalized, validated binding array
 * (`['Mod', 'K']`, `['Alt', '2']`, `['/']`), returning `null` for lone modifier
 * presses, navigation keys, or unsafe/reserved browser combos.
 */
export function keyboardEventToBindingKeys(
  e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>,
): string[] | null {
  if (
    e.key === 'Control' ||
    e.key === 'Meta' ||
    e.key === 'Alt' ||
    e.key === 'Shift' ||
    e.key === 'CapsLock' ||
    e.key === 'Tab' ||
    e.key === 'Escape'
  ) {
    return null;
  }

  let primary: string | null = null;
  if (/^Key[A-Z]$/.test(e.code)) {
    primary = e.code.slice(3);
  } else if (/^Digit[0-9]$/.test(e.code)) {
    primary = e.code.slice(5);
  } else if (e.code === 'Slash') {
    primary = '/';
  } else if (e.code === 'Period') {
    primary = '.';
  } else if (e.code === 'Comma') {
    primary = ',';
  } else if (e.code === 'BracketLeft') {
    primary = '[';
  } else if (e.code === 'BracketRight') {
    primary = ']';
  } else if (e.code === 'Minus') {
    primary = '-';
  } else if (e.code === 'Equal') {
    primary = '=';
  } else if (e.key.length === 1) {
    const upper = e.key.toUpperCase();
    if (ALLOWED_PRIMARY_TOKENS.has(upper)) {
      primary = upper;
    }
  }

  if (!primary) return null;

  const result: string[] = [];
  if (e.ctrlKey || e.metaKey) result.push('Mod');
  if (e.altKey) result.push('Alt');
  if (e.shiftKey && (result.length > 0 || ALLOWED_PRIMARY_TOKENS.has(primary))) {
    if (result.length > 0) {
      result.push('Shift');
    }
  }
  result.push(primary);

  return isValidBindingKeys(result) ? result : null;
}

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
