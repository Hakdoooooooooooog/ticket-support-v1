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
  Command,
  ArrowRight,
} from 'lucide-react';
import { useAuthStore } from '@store/auth.store';
import { useAdminStore, AdminSection } from '@store/admin.store';
import { usePortalStore } from '@store/portal.store';
import { getScopedShortcuts, ShortcutItem } from '@lib/shortcuts-registry';
import { useKeyHoldRateLimit } from '@hooks/use-key-hold-rate-limit';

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

  const [searchQuery, setSearchQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  // Focus input when opened
  useEffect(() => {
    if (isOpen) {
      setSearchQuery('');
      setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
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
      title: string;
      subtitle: string;
      icon: any;
      category: string;
      keys?: string[];
      perform: () => void;
    }> = [];

    // Global actions
    actions.push({
      id: 'settings',
      title: 'Settings',
      subtitle: 'View your profile and keyboard shortcuts',
      icon: SlidersHorizontal,
      category: 'Global',
      keys: ['G', 'S'],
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
        title: 'Report a Ticket',
        subtitle: 'Open the floating quick report composer',
        icon: PlusCircle,
        category: 'Customer Portal',
        keys: ['C'],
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
        title: 'Knowledge Base & FAQs',
        subtitle: 'Browse self-service guides and troubleshooting articles',
        icon: BookOpen,
        category: 'Customer Portal',
        keys: ['2'],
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
        title: 'My Tickets Queue',
        subtitle: 'View and track your submitted support requests',
        icon: Inbox,
        category: 'Customer Portal',
        keys: ['1'],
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
        title: 'IT Console: Dashboard Overview',
        subtitle: 'Triage metrics, response SLAs, and urgent queue summary',
        icon: ShieldCheck,
        category: 'Agent Console',
        keys: ['Alt', '1'],
        perform: () => {
          onClose();
          setActiveSection('DASHBOARD');
          if (pathname !== '/admin') router.push('/admin');
        },
      });

      actions.push({
        id: 'admin-all-tickets',
        title: 'IT Console: Tickets Queue',
        subtitle: 'Browse unassigned, in-progress, and resolved helpdesk queue',
        icon: ShieldCheck,
        category: 'Agent Console',
        keys: ['Alt', '2'],
        perform: () => {
          onClose();
          setAssignmentFilter('ALL');
          setActiveSection('ALL_TICKETS');
          if (pathname !== '/admin') router.push('/admin');
        },
      });

      actions.push({
        id: 'admin-assigned',
        title: 'IT Console: Assigned to Me',
        subtitle: 'Filter Tickets queue to your personal triage assignment',
        icon: ShieldCheck,
        category: 'Agent Console',
        keys: ['Alt', '3'],
        perform: () => {
          onClose();
          setAssignmentFilter('MINE');
          setActiveSection('ALL_TICKETS');
          if (pathname !== '/admin') router.push('/admin');
        },
      });

      actions.push({
        id: 'admin-canned',
        title: 'IT Console: Canned Responses',
        subtitle: 'Manage macro responses and quick reply templates',
        icon: Sparkles,
        category: 'Agent Console',
        keys: ['Alt', '4'],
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
        title: 'Admin: Service Outage Banners',
        subtitle: 'Schedule and publish global system alert banners',
        icon: ShieldCheck,
        category: 'Admin Governance',
        keys: ['Alt', '7'],
        perform: () => {
          onClose();
          setActiveSection('INCIDENT_BANNERS');
          if (pathname !== '/admin') router.push('/admin');
        },
      });

      actions.push({
        id: 'admin-audit',
        title: 'Admin: Security Audit Logs',
        subtitle: 'Inspect system activity and security logs',
        icon: ShieldCheck,
        category: 'Admin Governance',
        keys: ['Alt', '9'],
        perform: () => {
          onClose();
          setActiveSection('AUDIT_LOGS');
          if (pathname !== '/admin') router.push('/admin');
        },
      });
    }

    return actions;
  }, [user?.role, pathname, onClose, router, onOpenReportTicket, setActiveSection, setAssignmentFilter, setActiveTab]);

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
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    onClose();
                  }
                }}
                placeholder="Type a command, action, or shortcut... (Esc to close)"
                className="flex-1 bg-transparent text-sm text-spruce-950 dark:text-white placeholder-spruce-400 focus:outline-hidden"
              />
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-spruce-200/80 dark:bg-spruce-800 text-spruce-700 dark:text-spruce-300 border border-spruce-300 dark:border-spruce-700">
                {user?.role || 'USER'}
              </span>
              <button
                type="button"
                onClick={onClose}
                className="p-1 rounded text-spruce-400 hover:text-spruce-600 dark:hover:text-spruce-200"
                title="Close"
              >
                <X className="size-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto [overflow-y:overlay] divide-y divide-spruce-100 dark:divide-spruce-800/60 p-3 sm:p-4 space-y-4">
              {/* Actions Section */}
              <div>
                <div className="flex items-center justify-between mb-2 px-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-spruce-400 dark:text-spruce-500">
                    Quick Actions ({filteredActions.length})
                  </span>
                  <span className="text-[11px] text-spruce-400">Press action to execute</span>
                </div>
                <div className="space-y-1">
                  {filteredActions.map((action) => {
                    const Icon = action.icon;
                    return (
                      <button
                        key={action.id}
                        type="button"
                        onClick={action.perform}
                        className="w-full flex items-center justify-between p-2 rounded-lg text-left hover:bg-spruce-100/80 dark:hover:bg-spruce-800/70 transition-colors group cursor-pointer"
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
                          {action.keys?.map((k) => (
                            <kbd
                              key={k}
                              className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white dark:bg-spruce-950 border border-spruce-200 dark:border-spruce-700 text-spruce-700 dark:text-spruce-300 shadow-2xs"
                            >
                              {k}
                            </kbd>
                          ))}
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
                    Keyboard Shortcuts
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      router.push('/settings');
                    }}
                    className="text-[11px] text-spruce-600 dark:text-spruce-400 hover:underline flex items-center gap-1"
                  >
                    <span>View all in Settings</span>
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
                        {items.map((item) => (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-2 p-2 rounded-md bg-spruce-50/70 dark:bg-spruce-950/40 border border-spruce-200/60 dark:border-spruce-800/60 text-xs"
                          >
                            <span className="text-spruce-800 dark:text-spruce-200 truncate" title={item.description}>
                              {item.label}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              {item.keys.map((k) => (
                                <kbd
                                  key={k}
                                  className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white dark:bg-spruce-900 border border-spruce-300 dark:border-spruce-700 text-spruce-800 dark:text-spruce-200"
                                >
                                  {k}
                                </kbd>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Footer Bar */}
            <div className="px-4 py-2 border-t border-spruce-200 dark:border-spruce-800 bg-spruce-50/60 dark:bg-spruce-950/60 flex items-center justify-between text-[11px] text-spruce-500">
              <span className="flex items-center gap-1.5">
                <Command className="size-3.5" />
                <span><kbd className="font-mono text-white bg-spruce-800 dark:bg-spruce-700 px-1 rounded">⌘K</kbd> / <kbd className="font-mono text-white bg-spruce-800 dark:bg-spruce-700 px-1 rounded">Ctrl+K</kbd> opens this modal anywhere</span>
              </span>
              <span><kbd className="font-mono">Esc</kbd> to close</span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
