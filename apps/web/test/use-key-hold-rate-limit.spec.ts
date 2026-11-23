import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getScopedShortcuts } from '../src/lib/shortcuts-registry';
import { useShortcutsStore, DEFAULT_SHORTCUTS_SETTINGS } from '../src/store/shortcuts.store';

describe('Global Keyboard Rate-Limiting, Shortcuts Registry & Settings Store', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useShortcutsStore.getState().resetToDefaults();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('Shortcuts Registry & Role Scoping (RBAC)', () => {
    it('strictly isolates USER scope from AGENT and ADMIN privileged actions', () => {
      const userShortcuts = getScopedShortcuts('USER');
      const categories = new Set(userShortcuts.map((s) => s.category));

      expect(categories.has('Global')).toBe(true);
      expect(categories.has('Customer Portal')).toBe(true);
      expect(categories.has('Image Lightbox')).toBe(true);
      expect(categories.has('Agent Console')).toBe(false);
      expect(categories.has('Admin Governance')).toBe(false);

      // Verify USER cannot access triage or admin outage banners
      expect(userShortcuts.some((s) => s.id === 'agent-triage-prev')).toBe(false);
      expect(userShortcuts.some((s) => s.id === 'admin-outage-banners')).toBe(false);
    });

    it('allows AGENT scope to access IT Console triage actions but hides Admin Governance', () => {
      const agentShortcuts = getScopedShortcuts('AGENT');
      const categories = new Set(agentShortcuts.map((s) => s.category));

      expect(categories.has('Global')).toBe(true);
      expect(categories.has('Customer Portal')).toBe(false);
      expect(categories.has('Image Lightbox')).toBe(true);
      expect(categories.has('Agent Console')).toBe(true);
      expect(categories.has('Admin Governance')).toBe(false);

      // Verify AGENT has J/K navigation and Dashboard overview
      expect(agentShortcuts.some((s) => s.id === 'agent-triage-prev')).toBe(true);
      expect(agentShortcuts.some((s) => s.id === 'agent-view-dashboard')).toBe(true);
      // Verify AGENT does not have audit logs or outage banners
      expect(agentShortcuts.some((s) => s.id === 'admin-audit-logs')).toBe(false);
      expect(agentShortcuts.some((s) => s.id === 'admin-outage-banners')).toBe(false);
    });

    it('grants ADMIN scope access to all categories including Admin Governance', () => {
      const adminShortcuts = getScopedShortcuts('ADMIN');
      const categories = new Set(adminShortcuts.map((s) => s.category));

      expect(categories.has('Global')).toBe(true);
      expect(categories.has('Customer Portal')).toBe(true);
      expect(categories.has('Image Lightbox')).toBe(true);
      expect(categories.has('Agent Console')).toBe(true);
      expect(categories.has('Admin Governance')).toBe(true);

      expect(adminShortcuts.some((s) => s.id === 'admin-audit-logs')).toBe(true);
      expect(adminShortcuts.some((s) => s.id === 'admin-team-management')).toBe(true);
    });

    it('correctly flags isActiveOnCurrentRoute based on URL pathname', () => {
      const portalShortcuts = getScopedShortcuts('USER', '/portal');
      const portalTabItem = portalShortcuts.find((s) => s.id === 'portal-my-tickets');
      expect(portalTabItem?.isActiveOnCurrentRoute).toBe(true);

      const settingsShortcuts = getScopedShortcuts('USER', '/settings');
      const portalTabInSettings = settingsShortcuts.find((s) => s.id === 'portal-my-tickets');
      expect(portalTabInSettings?.isActiveOnCurrentRoute).toBe(false);

      // Global items are active everywhere
      const globalItem = settingsShortcuts.find((s) => s.id === 'global-quick-actions');
      expect(globalItem?.isActiveOnCurrentRoute).toBe(true);
    });

    it('contains G S sequence for Settings and / for search focus without redundant ?', () => {
      const allShortcuts = getScopedShortcuts('ADMIN');

      // G S for Settings
      const settingsShortcut = allShortcuts.find((s) => s.id === 'global-settings');
      expect(settingsShortcut).toBeDefined();
      expect(settingsShortcut?.keys).toEqual(['G', 'S']);
      expect(settingsShortcut?.actionId).toBe('NAV_SETTINGS');

      // / for search focus
      const searchShortcut = allShortcuts.find((s) => s.id === 'global-focus-search');
      expect(searchShortcut).toBeDefined();
      expect(searchShortcut?.keys).toEqual(['/']);
      expect(searchShortcut?.actionId).toBe('FOCUS_SEARCH');

      // Redundant ? shortcut is removed
      const questionShortcut = allShortcuts.find((s) => s.keys.includes('?'));
      expect(questionShortcut).toBeUndefined();
    });
  });

  describe('Shortcuts Settings Zustand Store', () => {
    it('initializes with battle-tested default rate limits and control steps', () => {
      const state = useShortcutsStore.getState();
      expect(state.shortcutsEnabled).toBe(true);
      expect(state.keyRepeatThrottleMs).toBe(70);
      expect(state.ticketNavThrottleMs).toBe(160);
      expect(state.holdInitialDelayMs).toBe(300);
      expect(state.holdIntervalMs).toBe(75);
      expect(state.lightboxConfig.normalZoomStep).toBe(0.25);
      expect(state.lightboxConfig.fineZoomStep).toBe(0.1);
      expect(state.lightboxConfig.rotationStep).toBe(90);
    });

    it('updates control parameters and resets back to defaults cleanly', () => {
      const store = useShortcutsStore.getState();

      store.updateSettings({
        keyRepeatThrottleMs: 120,
        ticketNavThrottleMs: 250,
      });

      store.updateLightboxConfig({
        normalZoomStep: 0.5,
        rotationStep: 45,
      });

      const updated = useShortcutsStore.getState();
      expect(updated.keyRepeatThrottleMs).toBe(120);
      expect(updated.ticketNavThrottleMs).toBe(250);
      expect(updated.lightboxConfig.normalZoomStep).toBe(0.5);
      expect(updated.lightboxConfig.rotationStep).toBe(45);

      // Reset
      store.resetToDefaults();
      const resetState = useShortcutsStore.getState();
      expect(resetState.keyRepeatThrottleMs).toBe(DEFAULT_SHORTCUTS_SETTINGS.keyRepeatThrottleMs);
      expect(resetState.ticketNavThrottleMs).toBe(DEFAULT_SHORTCUTS_SETTINGS.ticketNavThrottleMs);
      expect(resetState.lightboxConfig.normalZoomStep).toBe(DEFAULT_SHORTCUTS_SETTINGS.lightboxConfig.normalZoomStep);
      expect(resetState.lightboxConfig.rotationStep).toBe(DEFAULT_SHORTCUTS_SETTINGS.lightboxConfig.rotationStep);
    });
  });
});
