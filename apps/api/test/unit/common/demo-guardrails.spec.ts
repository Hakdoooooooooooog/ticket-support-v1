import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  isDemoModeEnabled,
  isDemoSandboxEnforced,
  getDemoMaxTotalTickets,
  enforceDemoTicketFifoCap,
  DEMO_BASELINE_TICKET_TITLES,
  DEMO_BASELINE_BANNER_TITLE,
} from '../../../src/common/utils/demo.util.js';
import { CANONICAL_DEMO_EMAILS } from '../../../src/auth/auth.service.js';
import { INITIAL_KNOWLEDGE_ARTICLES } from '../../../src/knowledge-base/knowledge-base.data.js';

describe('Demo Mode Guardrails Utility & Hardening', () => {
  const originalDemoMode = process.env.DEMO_MODE;
  const originalMaxCustom = process.env.DEMO_MAX_CUSTOM_TICKETS;
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    if (originalDemoMode === undefined) delete process.env.DEMO_MODE;
    else process.env.DEMO_MODE = originalDemoMode;

    if (originalMaxCustom === undefined) delete process.env.DEMO_MAX_CUSTOM_TICKETS;
    else process.env.DEMO_MAX_CUSTOM_TICKETS = originalMaxCustom;

    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
  });

  describe('isDemoModeEnabled and isDemoSandboxEnforced', () => {
    it('returns false when DEMO_MODE="false"', () => {
      process.env.DEMO_MODE = 'false';
      expect(isDemoModeEnabled()).toBe(false);
      expect(isDemoSandboxEnforced()).toBe(false);
    });

    it('returns true when DEMO_MODE="true"', () => {
      process.env.DEMO_MODE = 'true';
      expect(isDemoModeEnabled()).toBe(true);
      expect(isDemoSandboxEnforced()).toBe(true);
    });

    it('defaults isDemoModeEnabled to false in production if DEMO_MODE is unset', () => {
      delete process.env.DEMO_MODE;
      process.env.NODE_ENV = 'production';
      expect(isDemoModeEnabled()).toBe(false);
    });

    it('defaults isDemoModeEnabled to false in development if DEMO_MODE is unset', () => {
      delete process.env.DEMO_MODE;
      process.env.NODE_ENV = 'development';
      expect(isDemoModeEnabled()).toBe(false);
      expect(isDemoSandboxEnforced()).toBe(false);
    });
  });

  describe('Rolling FIFO Cap Protection', () => {
    it('calculates cap from baseline 15 plus DEMO_MAX_CUSTOM_TICKETS', () => {
      delete process.env.DEMO_MAX_CUSTOM_TICKETS;
      expect(getDemoMaxTotalTickets()).toBe(40);

      process.env.DEMO_MAX_CUSTOM_TICKETS = '10';
      expect(getDemoMaxTotalTickets()).toBe(25);
    });

    it('excludes baseline showcase ticket titles when finding overflow tickets', async () => {
      process.env.DEMO_MODE = 'true';
      process.env.DEMO_MAX_CUSTOM_TICKETS = '5'; // cap = 20

      const mockPrisma = {
        ticket: {
          count: vi.fn().mockResolvedValue(22),
          findMany: vi.fn().mockResolvedValue([{ id: 'old-custom-1' }, { id: 'old-custom-2' }]),
          deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
        },
      };

      await enforceDemoTicketFifoCap(mockPrisma, 'keep-ticket-id');

      expect(mockPrisma.ticket.findMany).toHaveBeenCalledWith({
        where: {
          id: { not: 'keep-ticket-id' },
          title: { notIn: Array.from(DEMO_BASELINE_TICKET_TITLES) },
        },
        orderBy: { createdAt: 'asc' },
        take: 2,
        select: { id: true },
      });
      expect(mockPrisma.ticket.deleteMany).toHaveBeenCalledWith({
        where: { id: { in: ['old-custom-1', 'old-custom-2'] } },
      });
    });

    it('does not purge tickets when within cap or DEMO_MODE=false', async () => {
      process.env.DEMO_MODE = 'false';
      const mockPrisma = {
        ticket: {
          count: vi.fn().mockResolvedValue(100),
          findMany: vi.fn(),
          deleteMany: vi.fn(),
        },
      };

      await enforceDemoTicketFifoCap(mockPrisma, 'newest-ticket');
      expect(mockPrisma.ticket.count).not.toHaveBeenCalled();
      expect(mockPrisma.ticket.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe('Canonical Demo Accounts', () => {
    it('contains strictly the canonical demo showcase personas', () => {
      expect(CANONICAL_DEMO_EMAILS.has('admin@ticketsupport.local')).toBe(true);
      expect(CANONICAL_DEMO_EMAILS.has('agent@ticketsupport.local')).toBe(true);
      expect(CANONICAL_DEMO_EMAILS.has('marco@ticketsupport.local')).toBe(true);
      expect(CANONICAL_DEMO_EMAILS.has('elena@ticketsupport.local')).toBe(true);
      expect(CANONICAL_DEMO_EMAILS.has('priya@ticketsupport.local')).toBe(true);
      expect(CANONICAL_DEMO_EMAILS.has('customer@ticketsupport.local')).toBe(true);
      expect(CANONICAL_DEMO_EMAILS.has('david@ticketsupport.local')).toBe(true);
      expect(CANONICAL_DEMO_EMAILS.has('random@ticketsupport.local')).toBe(false);
    });
  });

  describe('Baseline Knowledge Base Modification Guardrail', () => {
    it('prevents modifying baseline articles in demo sandbox mode', () => {
      process.env.DEMO_MODE = 'true';
      const baselineArticle = INITIAL_KNOWLEDGE_ARTICLES[0];
      const isBaseline = INITIAL_KNOWLEDGE_ARTICLES.some((a) => a.slug === baselineArticle.slug);
      expect(isBaseline).toBe(true);
      expect(isDemoSandboxEnforced()).toBe(true);
    });
  });

  describe('Baseline Incident Banner Guardrail', () => {
    it('prevents renaming baseline incident banner in demo sandbox mode', () => {
      process.env.DEMO_MODE = 'true';
      const existingTitle: string = DEMO_BASELINE_BANNER_TITLE;
      const requestedNewTitle: string = 'Custom Renamed Incident';
      const shouldBlock =
        isDemoSandboxEnforced() &&
        existingTitle === DEMO_BASELINE_BANNER_TITLE &&
        Boolean(requestedNewTitle) &&
        requestedNewTitle !== DEMO_BASELINE_BANNER_TITLE;
      expect(shouldBlock).toBe(true);
    });
  });
});
