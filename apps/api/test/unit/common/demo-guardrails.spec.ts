import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  isDemoModeEnabled,
  isDemoSandboxEnforced,
  getDemoMaxTotalTickets,
  enforceDemoTicketFifoCap,
} from '../../../src/common/utils/demo.util.js';

describe('Demo Mode Guardrails Utility', () => {
  const originalDemoMode = process.env.DEMO_MODE;
  const originalMaxCustom = process.env.DEMO_MAX_CUSTOM_TICKETS;

  afterEach(() => {
    if (originalDemoMode === undefined) delete process.env.DEMO_MODE;
    else process.env.DEMO_MODE = originalDemoMode;

    if (originalMaxCustom === undefined) delete process.env.DEMO_MAX_CUSTOM_TICKETS;
    else process.env.DEMO_MAX_CUSTOM_TICKETS = originalMaxCustom;
  });

  it('enforces sandbox guardrails only when DEMO_MODE=true in test environment', () => {
    delete process.env.DEMO_MODE;
    expect(isDemoSandboxEnforced()).toBe(false);

    process.env.DEMO_MODE = 'true';
    expect(isDemoModeEnabled()).toBe(true);
    expect(isDemoSandboxEnforced()).toBe(true);

    process.env.DEMO_MODE = 'false';
    expect(isDemoModeEnabled()).toBe(false);
    expect(isDemoSandboxEnforced()).toBe(false);
  });

  it('calculates rolling ticket cap from baseline 15 plus DEMO_MAX_CUSTOM_TICKETS', () => {
    delete process.env.DEMO_MAX_CUSTOM_TICKETS;
    expect(getDemoMaxTotalTickets()).toBe(40);

    process.env.DEMO_MAX_CUSTOM_TICKETS = '10';
    expect(getDemoMaxTotalTickets()).toBe(25);
  });

  it('trims oldest non-protected tickets when exceeding FIFO cap in Demo Mode', async () => {
    process.env.DEMO_MODE = 'true';
    process.env.DEMO_MAX_CUSTOM_TICKETS = '5'; // max = 20

    const mockPrisma = {
      ticket: {
        count: vi.fn().mockResolvedValue(22),
        findMany: vi
          .fn()
          .mockResolvedValue([{ id: 'old-1' }, { id: 'old-2' }]),
        deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
      },
    };

    await enforceDemoTicketFifoCap(mockPrisma, 'newest-ticket');

    expect(mockPrisma.ticket.findMany).toHaveBeenCalledWith({
      where: { id: { not: 'newest-ticket' } },
      orderBy: { createdAt: 'asc' },
      take: 2,
      select: { id: true },
    });
    expect(mockPrisma.ticket.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['old-1', 'old-2'] } },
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
