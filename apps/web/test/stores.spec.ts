import { describe, it, expect, beforeEach, beforeAll, vi } from 'vitest';
import { useTicketsStore } from '../src/store/tickets.store';
import { useAdminStore } from '../src/store/admin.store';
import { useAuthStore } from '../src/store/auth.store';
import { useToastStore, toast } from '../src/store/toast.store';
import * as helpers from '../src/lib/helpers';
import * as socketModule from '../src/lib/socket';
import type { Ticket } from '../src/components/ticket-list';

// Provide a mock sessionStorage & localStorage for zustand persist middleware in Node environment
const mockSessionStorage: Record<string, string> = {};
const mockLocalStorage: Record<string, string> = {};

beforeAll(() => {
  const createMockStorage = (store: Record<string, string>) => ({
    getItem: (key: string) => store[key] || null,
    setItem: (key: string, val: string) => {
      store[key] = val;
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      Object.keys(store).forEach((k) => delete store[k]);
    },
    key: (i: number) => Object.keys(store)[i] || null,
    length: Object.keys(store).length,
  });

  globalThis.sessionStorage = createMockStorage(mockSessionStorage);
  globalThis.localStorage = createMockStorage(mockLocalStorage);
  (globalThis as any).window = globalThis;
});

describe('Web State Management Stores (Zustand)', () => {
  beforeEach(() => {
    useTicketsStore.getState().clearTickets();
  });

  describe('TicketsStore', () => {
    const mockTicket: Ticket = {
      id: 'ticket-1',
      title: 'Email client not syncing',
      description: 'Outlook cannot reach exchange server',
      status: 'OPEN',
      priority: 'MEDIUM',
      createdAt: '2026-10-27T10:00:00Z',
      updatedAt: '2026-10-27T10:00:00Z',
      creatorId: 'user-1',
    };

    it('sets tickets and maintains loaded state', () => {
      const store = useTicketsStore.getState();
      expect(store.hasLoadedTickets).toBe(false);

      store.setTickets([mockTicket]);
      const updated = useTicketsStore.getState();
      expect(updated.hasLoadedTickets).toBe(true);
      expect(updated.tickets).toHaveLength(1);
      expect(updated.tickets[0].id).toBe('ticket-1');

      // Verify tickets array with customer PII is omitted from sessionStorage
      const storedTicketsRaw = mockSessionStorage['ts_tickets'];
      if (storedTicketsRaw) {
        expect(storedTicketsRaw).not.toContain(mockTicket.description);
        expect(storedTicketsRaw).not.toContain('"tickets"');
      }
    });

    it('toggles expansion state for individual tickets', () => {
      const store = useTicketsStore.getState();
      expect(store.expandedTicketIds['ticket-1']).toBeUndefined();

      store.toggleTicketExpanded('ticket-1');
      expect(useTicketsStore.getState().expandedTicketIds['ticket-1']).toBe(true);

      store.toggleTicketExpanded('ticket-1');
      expect(useTicketsStore.getState().expandedTicketIds['ticket-1']).toBe(false);
    });

    it('toggles bulk expansion for all tickets', () => {
      const store = useTicketsStore.getState();
      const mockTicketsList: Ticket[] = [
        mockTicket,
        {
          id: 'ticket-2',
          title: 'VPN fail',
          description: 'desc',
          status: 'OPEN',
          priority: 'HIGH',
          createdAt: '2026-10-27T10:00:00Z',
          updatedAt: '2026-10-27T10:00:00Z',
        },
      ];

      store.setAllTicketsExpanded(mockTicketsList, true);
      const state = useTicketsStore.getState();
      expect(state.expandedTicketIds['ticket-1']).toBe(true);
      expect(state.expandedTicketIds['ticket-2']).toBe(true);

      store.setAllTicketsExpanded(mockTicketsList, false);
      const collapsed = useTicketsStore.getState();
      expect(collapsed.expandedTicketIds['ticket-1']).toBeUndefined();
    });

    it('optimistically upserts new tickets and updates existing records', () => {
      const store = useTicketsStore.getState();
      store.setTickets([mockTicket]);

      // Update existing ticket
      const modified: Ticket = { ...mockTicket, status: 'IN_PROGRESS' };
      store.upsertTicket(modified);
      expect(useTicketsStore.getState().tickets[0].status).toBe('IN_PROGRESS');

      // Insert brand new ticket
      const newTicket: Ticket = {
        id: 'ticket-2',
        title: 'Network down',
        description: 'No wifi',
        status: 'OPEN',
        priority: 'URGENT',
        createdAt: '2026-10-27T11:00:00Z',
        updatedAt: '2026-10-27T11:00:00Z',
      };
      store.upsertTicket(newTicket);
      expect(useTicketsStore.getState().tickets).toHaveLength(2);
      expect(useTicketsStore.getState().tickets[0].id).toBe('ticket-2'); // newly inserted at top

      // Safely ignores invalid/undefined tickets
      store.upsertTicket(undefined as unknown as Ticket);
      store.upsertTicket({} as unknown as Ticket);
      expect(useTicketsStore.getState().tickets).toHaveLength(2);
    });

    it('optimistically removes tickets by ID', () => {
      const store = useTicketsStore.getState();
      store.setTickets([mockTicket]);
      expect(useTicketsStore.getState().tickets).toHaveLength(1);

      store.removeTicket('ticket-1');
      expect(useTicketsStore.getState().tickets).toHaveLength(0);
    });

    it('toggles attachment visibility state', () => {
      const store = useTicketsStore.getState();
      expect(store.hiddenAttachmentKeys['ticket-1-root']).toBeUndefined();

      store.toggleAttachmentVisibility('ticket-1-root');
      expect(useTicketsStore.getState().hiddenAttachmentKeys['ticket-1-root']).toBe(true);

      store.toggleAttachmentVisibility('ticket-1-root');
      expect(useTicketsStore.getState().hiddenAttachmentKeys['ticket-1-root']).toBe(false);
    });

    it('safely handles ensureTicketAttachmentsLoaded with missing or undefined ticket', async () => {
      const store = useTicketsStore.getState();
      await expect(store.ensureTicketAttachmentsLoaded(undefined as unknown as Ticket)).resolves.toBeUndefined();
      await expect(store.ensureTicketAttachmentsLoaded({} as unknown as Ticket)).resolves.toBeUndefined();
    });

    it('toggles comment history expansion state', () => {
      const store = useTicketsStore.getState();
      expect(store.expandedCommentHistories['ticket-1']).toBeUndefined();

      store.toggleCommentHistory('ticket-1');
      expect(useTicketsStore.getState().expandedCommentHistories['ticket-1']).toBe(true);

      store.toggleCommentHistory('ticket-1');
      expect(useTicketsStore.getState().expandedCommentHistories['ticket-1']).toBe(false);
    });

    it('highlights and expands a targeted ticket from notifications', () => {
      const store = useTicketsStore.getState();
      expect(store.highlightedTicketId).toBeNull();
      expect(store.expandedTicketIds['ticket-target']).toBeUndefined();

      store.highlightTicket('ticket-target');
      const state = useTicketsStore.getState();
      expect(state.highlightedTicketId).toBe('ticket-target');
      expect(state.expandedTicketIds['ticket-target']).toBe(true);

      store.setHighlightedTicketId(null);
      expect(useTicketsStore.getState().highlightedTicketId).toBeNull();
    });

    it('completely resets all expansion, comment history, and cache via resetTicketsStore', () => {
      const store = useTicketsStore.getState();
      store.setTickets([mockTicket]);
      store.toggleTicketExpanded('ticket-1');
      store.toggleCommentHistory('ticket-1');
      store.markTicketViewed('ticket-1');
      store.setHighlightedTicketId('ticket-1');

      expect(useTicketsStore.getState().expandedTicketIds['ticket-1']).toBe(true);
      expect(useTicketsStore.getState().expandedCommentHistories['ticket-1']).toBe(true);

      store.resetTicketsStore();

      const resetState = useTicketsStore.getState();
      expect(resetState.tickets).toHaveLength(0);
      expect(resetState.hasLoadedTickets).toBe(false);
      expect(resetState.expandedTicketIds).toEqual({});
      expect(resetState.expandedCommentHistories).toEqual({});
      expect(resetState.viewedTicketIds).toEqual({});
      expect(resetState.highlightedTicketId).toBeNull();
    });

    it('manages viewed and unviewed ticket state for color variant highlighting', () => {
      const store = useTicketsStore.getState();
      expect(store.viewedTicketIds['ticket-new']).toBeUndefined();

      // Expanding ticket marks it viewed automatically
      store.toggleTicketExpanded('ticket-new');
      expect(useTicketsStore.getState().viewedTicketIds['ticket-new']).toBe(true);

      // Manual toggle to unviewed
      store.markTicketUnviewed('ticket-new');
      expect(useTicketsStore.getState().viewedTicketIds['ticket-new']).toBeUndefined();

      // Explicit mark as viewed
      store.markTicketViewed('ticket-new');
      expect(useTicketsStore.getState().viewedTicketIds['ticket-new']).toBe(true);

      // Bulk marking
      store.markAllTicketsViewed([
        mockTicket,
        {
          id: 'ticket-bulk-2',
          title: 'Bulk 2',
          description: 'desc',
          status: 'OPEN',
          priority: 'LOW',
          createdAt: '2026-10-27T10:00:00Z',
          updatedAt: '2026-10-27T10:00:00Z',
        },
      ]);
      const bulkState = useTicketsStore.getState();
      expect(bulkState.viewedTicketIds['ticket-1']).toBe(true);
      expect(bulkState.viewedTicketIds['ticket-bulk-2']).toBe(true);
    });
  });

  describe('AdminStore', () => {
    it('sets agents and keeps staff PII strictly in-memory without persisting to sessionStorage', () => {
      const store = useAdminStore.getState();
      store.setAgents([
        {
          id: 'agent-1',
          email: 'sam@ticketsupport.local',
          fullName: 'Sam Chen (Support Engineer)',
          role: 'AGENT',
        },
      ]);
      expect(useAdminStore.getState().agents).toHaveLength(1);

      const storedAdminRaw = mockSessionStorage['ts_admin'];
      if (storedAdminRaw) {
        expect(storedAdminRaw).not.toContain('sam@ticketsupport.local');
        expect(storedAdminRaw).not.toContain('Sam Chen');
        expect(storedAdminRaw).not.toContain('"agents"');
      }
    });

    it('updates active section navigation', () => {
      const store = useAdminStore.getState();
      store.setActiveSection('ALL_TICKETS');
      expect(useAdminStore.getState().activeSection).toBe('ALL_TICKETS');

      store.setActiveSection('TEAM_MANAGEMENT');
      expect(useAdminStore.getState().activeSection).toBe('TEAM_MANAGEMENT');
    });

    it('updates queue filtering criteria', () => {
      const store = useAdminStore.getState();
      store.setStatusFilter('OPEN');
      store.setPriorityFilter('URGENT');
      store.setSearchQuery('wifi');

      const state = useAdminStore.getState();
      expect(state.statusFilter).toBe('OPEN');
      expect(state.priorityFilter).toBe('URGENT');
      expect(state.searchQuery).toBe('wifi');
    });

    it('manages follow-up composer state and prompts', () => {
      const store = useAdminStore.getState();
      store.openFollowUpComposer('ticket-101');

      let state = useAdminStore.getState();
      expect(state.followUpTicketId).toBe('ticket-101');
      expect(state.followUpPrompt).toBe('');

      store.setFollowUpPrompt('Please provide error code');
      expect(useAdminStore.getState().followUpPrompt).toBe('Please provide error code');

      store.closeFollowUpComposer();
      state = useAdminStore.getState();
      expect(state.followUpTicketId).toBeNull();
      expect(state.followUpPrompt).toBe('');
    });

    it('stores per-ticket comment drafts', () => {
      const store = useAdminStore.getState();
      store.setCommentDraft('ticket-1', 'Initial draft for ticket 1');
      expect(useAdminStore.getState().commentDrafts['ticket-1']).toBe('Initial draft for ticket 1');
    });

    it('resets admin store completely via resetAdminStore', () => {
      const store = useAdminStore.getState();
      store.setCommentDraft('ticket-1', 'Draft');
      store.setStatusFilter('RESOLVED');
      store.setSearchQuery('crash');
      store.openFollowUpComposer('ticket-1');

      store.resetAdminStore();

      const state = useAdminStore.getState();
      expect(state.commentDrafts).toEqual({});
      expect(state.statusFilter).toBe('ALL');
      expect(state.searchQuery).toBe('');
      expect(state.followUpTicketId).toBeNull();
    });
  });

  describe('AuthStore', () => {
    beforeEach(async () => {
      const spy = vi
        .spyOn(helpers, 'logoutPassportSession')
        .mockResolvedValue(undefined);
      try {
        await useAuthStore.getState().clearSession();
      } finally {
        spy.mockRestore();
      }
    });

    it('sets session and retains accessToken strictly in-memory without sessionStorage persistence', () => {
      const store = useAuthStore.getState();
      const mockSession = {
        accessToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.dummy_token_value',
        user: {
          id: 'admin-1',
          email: 'admin@ticketsupport.local',
          fullName: 'Alex Rivera (IT Admin)',
          role: 'ADMIN' as const,
        },
      };

      store.setSession(mockSession);

      const activeState = useAuthStore.getState();
      expect(activeState.accessToken).toBe(mockSession.accessToken);
      expect(activeState.user?.email).toBe('admin@ticketsupport.local');
      expect(activeState.isSessionVerified).toBe(true);

      // Verify that zustand persist partialize NEVER wrote accessToken or PII to sessionStorage
      const persistedRaw = mockSessionStorage['ts_auth'];
      if (persistedRaw) {
        expect(persistedRaw).not.toContain('"accessToken"');
        expect(persistedRaw).not.toContain(mockSession.accessToken);
        expect(persistedRaw).not.toContain(mockSession.user.email);
        expect(persistedRaw).not.toContain(mockSession.user.fullName);
        const parsed = JSON.parse(persistedRaw);
        expect(parsed.state.accessToken).toBeUndefined();
        expect(parsed.state.user.email).toBeUndefined();
        expect(parsed.state.user.fullName).toBeUndefined();
        expect(parsed.state.user.id).toBe('admin-1');
        expect(parsed.state.user.role).toBe('ADMIN');
      }
    });

    it('clears session and scrubs stored credentials', async () => {
      const logoutSpy = vi
        .spyOn(helpers, 'logoutPassportSession')
        .mockResolvedValue(undefined);
      const disconnectSpy = vi
        .spyOn(socketModule, 'disconnectRealtimeSocket')
        .mockImplementation(() => {});

      try {
        const store = useAuthStore.getState();
        store.setSession({
          accessToken: 'temp-token',
          user: {
            id: 'user-1',
            email: 'agent@test.local',
            fullName: 'Agent Smith',
            role: 'AGENT' as const,
          },
        });

        await store.clearSession();

        const cleared = useAuthStore.getState();
        expect(cleared.user).toBeNull();
        expect(cleared.accessToken).toBeNull();
        expect(cleared.isSessionVerified).toBe(false);
        expect(cleared.isSigningOut).toBe(false);
        expect(disconnectSpy).toHaveBeenCalledTimes(1);
        expect(logoutSpy).toHaveBeenCalledTimes(1);
      } finally {
        logoutSpy.mockRestore();
        disconnectSpy.mockRestore();
      }
    });

    it('blocks concurrent ensureSessionVerified refresh attempts while logout is in flight', async () => {
      let resolveLogout!: () => void;
      const logoutDeferred = new Promise<void>((resolve) => {
        resolveLogout = resolve;
      });

      const logoutSpy = vi
        .spyOn(helpers, 'logoutPassportSession')
        .mockImplementation(() => logoutDeferred);
      const refreshSpy = vi
        .spyOn(helpers, 'refreshPassportSession')
        .mockResolvedValue({
          accessToken: 'resurrected-token',
          user: {
            id: 'admin-1',
            email: 'admin@test.local',
            fullName: 'Admin User',
            role: 'ADMIN',
          },
        });
      const disconnectSpy = vi
        .spyOn(socketModule, 'disconnectRealtimeSocket')
        .mockImplementation(() => {});

      try {
        const store = useAuthStore.getState();
        store.setSession({
          accessToken: 'active-token',
          user: {
            id: 'admin-1',
            email: 'admin@test.local',
            fullName: 'Admin User',
            role: 'ADMIN' as const,
          },
        });

        // Trigger logout without immediately resolving backend request
        const clearPromise = store.clearSession();
        const secondClearPromise = store.clearSession();

        expect(useAuthStore.getState().isSigningOut).toBe(true);
        expect(useAuthStore.getState().user).toBeNull();

        // Simulate React session guard firing during sign-out
        const verifyPromise = store.ensureSessionVerified();
        expect(refreshSpy).not.toHaveBeenCalled();

        resolveLogout();
        await Promise.all([clearPromise, secondClearPromise]);

        const verifiedUser = await verifyPromise;
        expect(verifiedUser).toBeNull();
        expect(refreshSpy).not.toHaveBeenCalled();
        expect(logoutSpy).toHaveBeenCalledTimes(1);
        expect(useAuthStore.getState().user).toBeNull();
        expect(useAuthStore.getState().isSigningOut).toBe(false);
        expect(useAuthStore.getState().hasSignedOut).toBe(true);
      } finally {
        logoutSpy.mockRestore();
        refreshSpy.mockRestore();
        disconnectSpy.mockRestore();
      }
    });

    it('skips redundant post-logout ensureSessionVerified refresh until a new session is established', async () => {
      const logoutSpy = vi
        .spyOn(helpers, 'logoutPassportSession')
        .mockResolvedValue(undefined);
      const refreshSpy = vi
        .spyOn(helpers, 'refreshPassportSession')
        .mockResolvedValue(null);
      const disconnectSpy = vi
        .spyOn(socketModule, 'disconnectRealtimeSocket')
        .mockImplementation(() => {});

      try {
        const store = useAuthStore.getState();
        store.setSession({
          accessToken: 'active-token',
          user: {
            id: 'admin-1',
            email: 'admin@test.local',
            fullName: 'Admin User',
            role: 'ADMIN' as const,
          },
        });
        expect(useAuthStore.getState().hasSignedOut).toBe(false);

        await store.clearSession();
        expect(useAuthStore.getState().hasSignedOut).toBe(true);

        const postLogoutResult = await useAuthStore
          .getState()
          .ensureSessionVerified();
        expect(postLogoutResult).toBeNull();
        expect(refreshSpy).not.toHaveBeenCalled();

        // Logging back in clears hasSignedOut
        useAuthStore.getState().setSession({
          accessToken: 'new-token',
          user: {
            id: 'admin-1',
            email: 'admin@test.local',
            fullName: 'Admin User',
            role: 'ADMIN' as const,
          },
        });
        expect(useAuthStore.getState().hasSignedOut).toBe(false);
      } finally {
        logoutSpy.mockRestore();
        refreshSpy.mockRestore();
        disconnectSpy.mockRestore();
      }
    });
  });

  describe('ToastStore', () => {
    beforeEach(() => {
      useToastStore.getState().clearAll();
    });

    it('adds toasts with appropriate variants, durations, and caps visible stack at 3', () => {
      toast.success('Ticket submitted successfully');
      toast.error('Network failure');
      toast.warning('Approaching SLA warning');

      let toasts = useToastStore.getState().toasts;
      expect(toasts).toHaveLength(3);
      expect(toasts[0].type).toBe('success');
      expect(toasts[0].message).toBe('Ticket submitted successfully');
      expect(toasts[1].type).toBe('error');
      expect(toasts[1].duration).toBe(6000);
      expect(toasts[2].type).toBe('warning');

      toast.info('Session auto-extended');

      toasts = useToastStore.getState().toasts;
      expect(toasts).toHaveLength(3);
      expect(toasts.map((t) => t.type)).toEqual(['error', 'warning', 'info']);
    });

    it('deduplicates identical toasts dispatched within the deduplication window', () => {
      const id1 = toast.error('Invalid OTP verification code');
      const id2 = toast.error('Invalid OTP verification code');

      expect(id1).toBeTruthy();
      expect(id2).toBe(''); // Rejected by deduplication
      expect(useToastStore.getState().toasts).toHaveLength(1);
    });

    it('dismisses individual toast by ID and clears all', () => {
      const id1 = toast.success('Action 1');
      const id2 = toast.info('Action 2');

      expect(useToastStore.getState().toasts).toHaveLength(2);

      toast.dismiss(id1);
      expect(useToastStore.getState().toasts).toHaveLength(1);
      expect(useToastStore.getState().toasts[0].id).toBe(id2);

      toast.clearAll();
      expect(useToastStore.getState().toasts).toHaveLength(0);
    });
  });
});
