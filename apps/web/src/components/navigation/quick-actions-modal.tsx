'use client';

import { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useRouter, usePathname } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import { useMounted } from '@hooks/use-mounted';
import {
  Search,
  X,
  SlidersHorizontal,
  PlusCircle,
  BookOpen,
  Inbox,
  ShieldCheck,
  Bell,
  Sparkles,
  ArrowRight,
} from 'lucide-react';
import { useAuthStore } from '@store/auth.store';
import { useAdminStore } from '@store/admin.store';
import { usePortalStore } from '@store/portal.store';
import { useShortcutsStore } from '@store/shortcuts.store';
import {
  getScopedShortcuts,
  resolveShortcutIsSequence,
  resolveShortcutKeys,
  ShortcutItem,
} from '@lib/shortcuts-registry';
import { useKeyHoldRateLimit } from '@hooks/use-key-hold-rate-limit';
import { IconButton } from '@ui/icon-button';
import { ShortcutKeys } from '@ui/shortcut-keys';

export interface QuickActionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenReportTicket?: () => void;
}

export function QuickActionsModal({
  isOpen,
  onClose,
  onOpenReportTicket,
}: QuickActionsModalProps) {
  const router = useRouter();
  const pathname = usePathname();
  const isMounted = useMounted();
  const { user } = useAuthStore();
  const { setActiveSection, setAssignmentFilter } = useAdminStore();
  const { setActiveTab } = usePortalStore();
  const customBindings = useShortcutsStore((s) => s.customBindings);
  const disableSingleKeyShortcuts = useShortcutsStore((s) => s.disableSingleKeyShortcuts);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const quickActionsKeys = resolveShortcutKeys('global-quick-actions', customBindings);
  const quickActionsIsSeq = resolveShortcutIsSequence('global-quick-actions', customBindings);

  // Capture caller focus on open and restore it cleanly on close
  useEffect(() => {
    if (isOpen) {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
      setSearchQuery('');
      setSelectedIndex(0);
      const timer = setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
      return () => clearTimeout(timer);
    } else if (previousFocusRef.current) {
      previousFocusRef.current.focus();
      previousFocusRef.current = null;
    }
  }, [isOpen]);

  // Hook for Escape dismissal with modal priority
  useKeyHoldRateLimit({
    enabled: isOpen,
    priority: 'modal',
    allowInInputs: true,
    shortcuts: [
      {
        key: 'Escape',
        repeatable: false,
        allowInInputs: true,
        handler: () => onClose(),
      },
    ],
  });

  // Role-scoped shortcuts catalog
  const scopedShortcuts = useMemo(() => {
    return getScopedShortcuts(user?.role || 'USER', pathname);
  }, [user?.role, pathname]);

  // Quick Action items filtered by role
  const quickActions = useMemo(() => {
    const role = user?.role || 'USER';
    const actions: Array<{
      id: string;
      shortcutId?: string;
      title: string;
      subtitle: string;
      icon: any;
      category: string;
      keys?: string[];
      isSequence?: boolean;
      perform: () => void;
    }> = [];

    // Global actions
    actions.push({
      id: 'settings',
      shortcutId: 'global-settings',
      title: 'Settings',
      subtitle: 'View your profile and keyboard shortcuts',
      icon: SlidersHorizontal,
      category: 'Global',
      keys: resolveShortcutKeys('global-settings', customBindings),
      isSequence: resolveShortcutIsSequence('global-settings', customBindings),
      perform: () => {
        onClose();
        router.push('/settings');
      },
    });

    actions.push({
      id: 'notifications',
      title: 'Notifications Center',
      subtitle: 'View ticket updates, audit activity, and mentions',
      icon: Bell,
      category: 'Global',
      perform: () => {
        onClose();
        router.push('/notifications');
      },
    });

    // Customer Portal actions (hidden from Agents — Admins and Customers only)
    if (role !== 'AGENT') {
      actions.push({
        id: 'report-ticket',
        shortcutId: 'portal-report-ticket',
        title: 'New ticket',
        subtitle: 'Open quick ticket composer drawer',
        icon: PlusCircle,
        category: 'Customer Portal',
        keys: resolveShortcutKeys('portal-report-ticket', customBindings),
        isSequence: resolveShortcutIsSequence('portal-report-ticket', customBindings),
        perform: () => {
          onClose();
          if (pathname !== '/portal') {
            router.push('/portal');
          }
          onOpenReportTicket?.();
        },
      });

      actions.push({
        id: 'portal-kb',
        shortcutId: 'portal-knowledge-base',
        title: 'Help guides',
        subtitle: 'Browse self-service guides and FAQs',
        icon: BookOpen,
        category: 'Customer Portal',
        keys: resolveShortcutKeys('portal-knowledge-base', customBindings),
        isSequence: resolveShortcutIsSequence('portal-knowledge-base', customBindings),
        perform: () => {
          onClose();
          setActiveTab('knowledge-base');
          if (pathname !== '/portal') {
            router.push('/portal');
          }
        },
      });

      actions.push({
        id: 'portal-tickets',
        shortcutId: 'portal-my-tickets',
        title: 'My requests',
        subtitle: 'View and track your submitted support requests',
        icon: Inbox,
        category: 'Customer Portal',
        keys: resolveShortcutKeys('portal-my-tickets', customBindings),
        isSequence: resolveShortcutIsSequence('portal-my-tickets', customBindings),
        perform: () => {
          onClose();
          setActiveTab('tickets');
          if (pathname !== '/portal') {
            router.push('/portal');
          }
        },
      });
    }

    // Agent & Admin Console actions
    if (role === 'AGENT' || role === 'ADMIN') {
      actions.push({
        id: 'admin-dashboard',
        shortcutId: 'agent-view-dashboard',
        title: 'IT Console: Dashboard Overview',
        subtitle: 'Triage metrics, response SLAs, and urgent queue summary',
        icon: ShieldCheck,
        category: 'Agent Console',
        keys: resolveShortcutKeys('agent-view-dashboard', customBindings),
        isSequence: resolveShortcutIsSequence('agent-view-dashboard', customBindings),
        perform: () => {
          onClose();
          setActiveSection('DASHBOARD');
          if (pathname !== '/admin') router.push('/admin');
        },
      });

      actions.push({
        id: 'admin-all-tickets',
        shortcutId: 'agent-view-all-tickets',
        title: 'IT Console: Tickets Queue',
        subtitle: 'Browse unassigned, in-progress, and resolved helpdesk queue',
        icon: ShieldCheck,
        category: 'Agent Console',
        keys: resolveShortcutKeys('agent-view-all-tickets', customBindings),
        isSequence: resolveShortcutIsSequence('agent-view-all-tickets', customBindings),
        perform: () => {
          onClose();
          setAssignmentFilter('ALL');
          setActiveSection('ALL_TICKETS');
          if (pathname !== '/admin') router.push('/admin');
        },
      });

      actions.push({
        id: 'admin-assigned',
        shortcutId: 'agent-view-assigned',
        title: 'IT Console: Assigned to Me',
        subtitle: 'Filter Tickets queue to your personal triage assignment',
        icon: ShieldCheck,
        category: 'Agent Console',
        keys: resolveShortcutKeys('agent-view-assigned', customBindings),
        isSequence: resolveShortcutIsSequence('agent-view-assigned', customBindings),
        perform: () => {
          onClose();
          setAssignmentFilter('MINE');
          setActiveSection('ALL_TICKETS');
          if (pathname !== '/admin') router.push('/admin');
        },
      });

      actions.push({
        id: 'admin-canned',
        shortcutId: 'agent-view-canned',
        title: 'IT Console: Canned Responses',
        subtitle: 'Manage macro responses and quick reply templates',
        icon: Sparkles,
        category: 'Agent Console',
        keys: resolveShortcutKeys('agent-view-canned', customBindings),
        isSequence: resolveShortcutIsSequence('agent-view-canned', customBindings),
        perform: () => {
          onClose();
          setActiveSection('CANNED_RESPONSES');
          if (pathname !== '/admin') router.push('/admin');
        },
      });
    }

    // Admin Governance only
    if (role === 'ADMIN') {
      actions.push({
        id: 'admin-banners',
        shortcutId: 'admin-outage-banners',
        title: 'Admin: Service Outage Banners',
        subtitle: 'Schedule and publish global system alert banners',
        icon: ShieldCheck,
        category: 'Admin Governance',
        keys: resolveShortcutKeys('admin-outage-banners', customBindings),
        isSequence: resolveShortcutIsSequence('admin-outage-banners', customBindings),
        perform: () => {
          onClose();
          setActiveSection('INCIDENT_BANNERS');
          if (pathname !== '/admin') router.push('/admin');
        },
      });

      actions.push({
        id: 'admin-audit',
        shortcutId: 'admin-audit-logs',
        title: 'Admin: Security Audit Logs',
        subtitle: 'Inspect system activity and security logs',
        icon: ShieldCheck,
        category: 'Admin Governance',
        keys: resolveShortcutKeys('admin-audit-logs', customBindings),
        isSequence: resolveShortcutIsSequence('admin-audit-logs', customBindings),
        perform: () => {
          onClose();
          setActiveSection('AUDIT_LOGS');
          if (pathname !== '/admin') router.push('/admin');
        },
      });
    }

    return actions;
  }, [user?.role, customBindings, pathname, onClose, router, onOpenReportTicket, setActiveSection, setAssignmentFilter, setActiveTab]);

  // Filter actions based on search
  const filteredActions = useMemo(() => {
    if (!searchQuery.trim()) return quickActions;
    const q = searchQuery.toLowerCase();
    return quickActions.filter((a) => {
      return (
        a.title.toLowerCase().includes(q) ||
        a.subtitle.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
      );
    });
  }, [quickActions, searchQuery]);

  // Group shortcuts by category for reference view
  const categorizedShortcuts = useMemo(() => {
    const groups: Record<string, ShortcutItem[]> = {};
    for (const item of scopedShortcuts) {
      if (!groups[item.category]) groups[item.category] = [];
      groups[item.category].push(item);
    }
    return groups;
  }, [scopedShortcuts]);

  if (!isMounted) return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Quick actions and keyboard shortcuts"
          className="fixed inset-0 z-50 flex items-start justify-center pt-14 sm:pt-20 px-3 sm:px-6 select-none"
        >
          {/* Backdrop Scrim */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={onClose}
            className="fixed inset-0 bg-spruce-950/75 backdrop-blur-md cursor-pointer z-0"
          />

          {/* Palette Container */}
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -8 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 max-w-2xl w-full max-h-[82vh] flex flex-col bg-white dark:bg-spruce-900 border border-spruce-200 dark:border-spruce-800 rounded-xl shadow-2xl overflow-hidden"
          >
            {/* Search Header */}
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-spruce-200 dark:border-spruce-800 bg-spruce-50/60 dark:bg-spruce-950/40">
              <Search className="size-4.5 text-spruce-400 shrink-0" />
              <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-expanded="true"
                aria-controls="quick-actions-listbox"
                aria-activedescendant={
                  filteredActions[selectedIndex]
                    ? `quick-action-${filteredActions[selectedIndex].id}`
                    : undefined
                }
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSelectedIndex(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    onClose();
                    return;
                  }
                  if (filteredActions.length === 0) return;
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setSelectedIndex((prev) => (prev + 1) % filteredActions.length);
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setSelectedIndex(
                      (prev) => (prev - 1 + filteredActions.length) % filteredActions.length,
                    );
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    const chosen = filteredActions[selectedIndex] || filteredActions[0];
                    chosen?.perform();
                  }
                }}
                placeholder="Type a command, action, or shortcut... (Esc to close)"
                className="flex-1 bg-transparent text-sm text-spruce-950 dark:text-white placeholder-spruce-400 focus:outline-hidden"
              />
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-spruce-200/80 dark:bg-spruce-800 text-spruce-700 dark:text-spruce-300 border border-spruce-300 dark:border-spruce-700">
                {user?.role || 'USER'}
              </span>
              <IconButton
                label="Close quick actions"
                size="sm"
                onClick={onClose}
              >
                <X className="size-4" />
              </IconButton>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto [overflow-y:overlay] divide-y divide-spruce-100 dark:divide-spruce-800/60 p-3 sm:p-4 space-y-4">
              {/* Actions Section */}
              <div>
                <div className="flex items-center justify-between mb-2 px-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-spruce-400 dark:text-spruce-500">
                    Quick Actions ({filteredActions.length})
                  </span>
                  <span className="text-[11px] text-spruce-400">↑/↓ select • Enter to run</span>
                </div>
                <div
                  id="quick-actions-listbox"
                  role="listbox"
                  aria-label="Quick actions"
                  className="space-y-1"
                >
                  {filteredActions.map((action, idx) => {
                    const Icon = action.icon;
                    const isSelected = idx === selectedIndex;
                    return (
                      <button
                        key={action.id}
                        id={`quick-action-${action.id}`}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onMouseEnter={() => setSelectedIndex(idx)}
                        onClick={action.perform}
                        className={`w-full flex items-center justify-between p-2 rounded-lg text-left transition-colors group cursor-pointer ${
                          isSelected
                            ? 'bg-spruce-100 dark:bg-spruce-800/90 ring-1 ring-spruce-300 dark:ring-spruce-600'
                            : 'hover:bg-spruce-100/80 dark:hover:bg-spruce-800/70'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="p-1.5 rounded-md bg-spruce-100 text-spruce-700 dark:bg-spruce-800 dark:text-spruce-300 group-hover:bg-spruce-700 group-hover:text-white transition-colors shrink-0">
                            <Icon className="size-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-spruce-900 dark:text-white truncate">
                              {action.title}
                            </p>
                            <p className="text-[11px] text-spruce-500 dark:text-spruce-400 truncate">
                              {action.subtitle}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 pl-2">
                          {action.keys && action.keys.length > 0 && (
                            <ShortcutKeys
                              keys={action.keys}
                              isSequence={action.isSequence}
                              compact
                            />
                          )}
                          <ArrowRight className="size-3.5 text-spruce-400 group-hover:translate-x-0.5 transition-transform" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Categorized Shortcuts Reference */}
              <div className="pt-3">
                <div className="flex items-center justify-between mb-2.5 px-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-spruce-400 dark:text-spruce-500">
                    Keyboard Shortcuts{disableSingleKeyShortcuts ? ' (single-key paused)' : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      router.push('/settings');
                    }}
                    className="text-[11px] text-spruce-600 dark:text-spruce-400 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <span>Customize in Settings</span>
                    <ArrowRight className="size-3" />
                  </button>
                </div>

                <div className="space-y-4">
                  {Object.entries(categorizedShortcuts).map(([category, items]) => (
                    <div key={category} className="space-y-1.5">
                      <p className="text-[11px] font-semibold text-spruce-600 dark:text-spruce-400 px-1">
                        {category}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {items.map((item) => {
                          const effectiveKeys = resolveShortcutKeys(item.id, customBindings);
                          const effectiveIsSeq = resolveShortcutIsSequence(item.id, customBindings);
                          return (
                            <div
                              key={item.id}
                              className="flex items-center justify-between gap-2 p-2 rounded-md bg-spruce-50/70 dark:bg-spruce-950/40 border border-spruce-200/60 dark:border-spruce-800/60 text-xs"
                            >
                              <span className="text-spruce-800 dark:text-spruce-200 truncate" title={item.description}>
                                {item.label}
                              </span>
                              <ShortcutKeys
                                keys={effectiveKeys}
                                isSequence={effectiveIsSeq}
                                kbdClassName="bg-white dark:bg-spruce-900 text-[10px]"
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Footer Bar */}
            <div className="px-4 py-2 border-t border-spruce-200 dark:border-spruce-800 bg-spruce-50/60 dark:bg-spruce-950/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-spruce-500">
              <span className="flex items-center gap-1.5">
                <ShortcutKeys
                  keys={quickActionsKeys}
                  isSequence={quickActionsIsSeq}
                  compact
                />
                <span>opens quick actions anywhere</span>
              </span>
              <span className="flex items-center gap-1">
                <ShortcutKeys keys={['Esc']} compact />
                <span>to close</span>
              </span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
