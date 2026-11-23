import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import {
  NotFoundException,
  ConflictException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { TicketsService } from '../../../src/tickets/tickets.service.js';
import { PrismaService } from '../../../src/database/prisma.service.js';

describe('TicketsService', () => {
  let service: TicketsService;
  let prisma: {
    ticket: {
      findMany: ReturnType<typeof vi.fn>;
      findUnique: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
      update: ReturnType<typeof vi.fn>;
      delete: ReturnType<typeof vi.fn>;
    };
    user: {
      findUnique: ReturnType<typeof vi.fn>;
      upsert: ReturnType<typeof vi.fn>;
    };
    comment: {
      findFirst: ReturnType<typeof vi.fn>;
      create: ReturnType<typeof vi.fn>;
    };
  };

  const mockDate = new Date('2026-10-27T10:00:00.000Z');

  const mockDbTicket = {
    id: 'ticket-1',
    title: 'VPN Connection Failure',
    description: 'Unable to connect to internal corporate network',
    status: 'OPEN',
    priority: 'HIGH',
    createdAt: mockDate,
    updatedAt: mockDate,
    creatorId: 'user-1',
    creator: {
      id: 'user-1',
      email: 'creator@example.com',
      fullName: 'Alice Walker',
      role: 'CUSTOMER',
    },
    assigneeId: null,
    assignee: null,
    comments: [],
    tags: [],
  };

  beforeEach(async () => {
    prisma = {
      ticket: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
      },
      user: {
        findUnique: vi.fn(),
        upsert: vi.fn(),
      },
      comment: {
        findFirst: vi.fn(),
        create: vi.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TicketsService,
        {
          provide: PrismaService,
          useValue: prisma,
        },
      ],
    }).compile();

    service = module.get<TicketsService>(TicketsService);
  });

  describe('findAll', () => {
    it('should return a list of mapped ticket DTOs', async () => {
      prisma.ticket.findMany.mockResolvedValue([mockDbTicket]);

      const result = await service.findAll();

      expect(prisma.ticket.findMany).toHaveBeenCalledWith({
        where: undefined,
        include: expect.any(Object),
        orderBy: { createdAt: 'desc' },
      });
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('ticket-1');
      expect(result[0].createdAt).toBe(mockDate.toISOString());
    });

    it('should apply status filter when provided', async () => {
      prisma.ticket.findMany.mockResolvedValue([mockDbTicket]);

      await service.findAll('OPEN');

      expect(prisma.ticket.findMany).toHaveBeenCalledWith({
        where: { status: 'OPEN' },
        include: expect.any(Object),
        orderBy: { createdAt: 'desc' },
      });
    });

    it('supports database-level pagination via findPaginated and caps limit at 100', async () => {
      (prisma.ticket as any).count = vi.fn().mockResolvedValue(120);
      prisma.ticket.findMany.mockResolvedValue([mockDbTicket]);

      const pageResult = await service.findPaginated('OPEN', {
        page: 2,
        limit: 500,
      });

      expect(prisma.ticket.findMany).toHaveBeenCalledWith({
        where: { status: 'OPEN' },
        include: expect.any(Object),
        orderBy: { createdAt: 'desc' },
        skip: 100,
        take: 100,
      });
      expect(pageResult.items).toHaveLength(1);
      expect(pageResult.total).toBe(120);
      expect(pageResult.page).toBe(2);
      expect(pageResult.limit).toBe(100);
      expect(pageResult.totalPages).toBe(2);
      expect(pageResult.hasMore).toBe(false);
      expect(pageResult.summary).toBeDefined();
    });

    it('computes role-scoped summary counts in findPaginated for CUSTOMER, AGENT, and ADMIN', async () => {
      (prisma.ticket as any).count = vi
        .fn()
        .mockResolvedValueOnce(8) // filtered total
        .mockResolvedValueOnce(1); // unrated RESOLVED count
      (prisma.ticket as any).groupBy = vi.fn().mockResolvedValue([
        { status: 'OPEN', _count: { _all: 1 } },
        { status: 'IN_PROGRESS', _count: { _all: 2 } },
        { status: 'NEEDS_INFO', _count: { _all: 1 } },
        { status: 'RESOLVED', _count: { _all: 3 } },
        { status: 'CLOSED', _count: { _all: 1 } },
      ]);
      prisma.ticket.findMany.mockResolvedValue([mockDbTicket]);

      const customerPage = await service.findPaginated('ALL', {
        search: 'wifi',
        actor: { id: 'cust-1', role: 'CUSTOMER' },
      });

      expect((prisma.ticket as any).groupBy).toHaveBeenCalledWith({
        by: ['status'],
        where: { creatorId: 'cust-1' },
        _count: { _all: true },
      });
      expect(customerPage.summary).toEqual({
        total: 8,
        open: 1,
        inProgress: 2,
        needsInfo: 1,
        resolved: 3,
        closed: 1,
        active: 3,
        actionNeeded: 2,
        resolvedAndClosed: 3,
      });

      await service.findPaginated('ALL', {
        actor: { id: 'agent-1', role: 'AGENT' },
      });
      expect((prisma.ticket as any).groupBy).toHaveBeenLastCalledWith({
        by: ['status'],
        where: { OR: [{ assigneeId: 'agent-1' }, { assigneeId: null }] },
        _count: { _all: true },
      });

      await service.findPaginated('ALL', {
        actor: { id: 'admin-1', role: 'ADMIN' },
      });
      expect((prisma.ticket as any).groupBy).toHaveBeenLastCalledWith({
        by: ['status'],
        where: undefined,
        _count: { _all: true },
      });
    });

    it('scopes listTicketEmailLogs to ticketId, enforces AGENT scope, and blocks CUSTOMER role', async () => {
      await expect(
        service.listTicketEmailLogs('ticket-1', { id: 'cust-1', role: 'CUSTOMER' }),
      ).rejects.toThrow(ForbiddenException);

      prisma.ticket.findUnique.mockResolvedValue({
        id: 'ticket-1',
        assigneeId: 'agent-2',
      });
      await expect(
        service.listTicketEmailLogs('ticket-1', { id: 'agent-1', role: 'AGENT' }),
      ).rejects.toThrow(ForbiddenException);

      prisma.ticket.findUnique.mockResolvedValue({
        id: 'ticket-1',
        assigneeId: 'agent-1',
      });
      const logs = await service.listTicketEmailLogs('ticket-1', {
        id: 'agent-1',
        role: 'AGENT',
      });
      expect(logs).toEqual([]);
    });
  });

  describe('findOne', () => {
    it('should return the mapped ticket DTO when found', async () => {
      prisma.ticket.findUnique.mockResolvedValue(mockDbTicket);

      const result = await service.findOne('ticket-1');

      expect(prisma.ticket.findUnique).toHaveBeenCalledWith({
        where: { id: 'ticket-1' },
        include: expect.any(Object),
      });
      expect(result.title).toBe('VPN Connection Failure');
      expect(result.priority).toBe('HIGH');
    });

    it('should throw NotFoundException when ticket does not exist', async () => {
      prisma.ticket.findUnique.mockResolvedValue(null);

      await expect(service.findOne('non-existent')).rejects.toThrow(NotFoundException);
    });
  });

  describe('create', () => {
    it('should create a ticket with creator user resolution and default priority', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'creator@example.com',
        fullName: 'Alice Walker',
        role: 'CUSTOMER',
      });
      prisma.ticket.create.mockResolvedValue(mockDbTicket);

      const dto = {
        title: 'New Support Incident',
        description: 'Detailed description of the issue encountered',
        priority: 'HIGH' as const,
      };

      const result = await service.create(dto as any, 'user-1');

      expect(prisma.ticket.create).toHaveBeenCalledWith({
        data: {
          title: 'New Support Incident',
          description: 'Detailed description of the issue encountered',
          priority: 'HIGH',
          department: 'TECHNICAL_SUPPORT',
          creatorId: 'user-1',
        },
        include: expect.any(Object),
      });
      expect(result.id).toBe('ticket-1');
    });

    it('should reject ticket creation with BadRequestException if creatorId is not provided or user not found', async () => {
      const dto = {
        title: 'Anonymous Ticket Creation',
        description: 'Detailed description of an anonymous ticket',
      };

      await expect(service.create(dto as any)).rejects.toThrow(BadRequestException);
    });

    it('should automatically assign incoming ticket via round-robin to eligible department agent', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'creator@example.com',
        fullName: 'Alice Walker',
        role: 'CUSTOMER',
      });
      const mockAgent = {
        id: 'agent-101',
        fullName: 'Support Specialist One',
        email: 'specialist1@example.com',
      };
      (prisma.user as any).findFirst = vi.fn().mockResolvedValue(mockAgent);
      (prisma.user as any).update = vi.fn().mockResolvedValue({ id: 'agent-101' });

      prisma.ticket.create.mockResolvedValue({
        ...mockDbTicket,
        assigneeId: 'agent-101',
        assignee: { ...mockAgent, role: 'AGENT' },
        department: 'TECHNICAL_SUPPORT',
      });

      const dto = {
        title: 'General query ticket',
        description: 'Customer inquiry regarding general service questions',
        priority: 'HIGH' as const,
        department: 'TECHNICAL_SUPPORT' as const,
      };

      const result = await service.create(dto as any, 'user-1');

      expect((prisma.user as any).findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            role: 'AGENT',
            department: 'TECHNICAL_SUPPORT',
            id: { not: 'user-1' },
          },
          orderBy: [{ lastAssignedAt: 'asc' }, { createdAt: 'asc' }],
        }),
      );
      expect((prisma.user as any).update).toHaveBeenCalledWith({
        where: { id: 'agent-101' },
        data: expect.objectContaining({ lastAssignedAt: expect.any(Date) }),
      });
      expect(result.assigneeId).toBe('agent-101');
    });

    it('should auto-escalate ticket to URGENT when title or description contains high-severity keywords', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'creator@example.com',
        fullName: 'Alice Walker',
        role: 'CUSTOMER',
      });
      const mockAgent = {
        id: 'agent-101',
        fullName: 'Support Specialist One',
        email: 'specialist1@example.com',
      };
      (prisma.user as any).findFirst = vi.fn().mockResolvedValue(mockAgent);
      (prisma.user as any).update = vi.fn().mockResolvedValue({ id: 'agent-101' });

      prisma.ticket.create.mockImplementation(async ({ data }: any) => ({
        ...mockDbTicket,
        ...data,
        assignee: { ...mockAgent, role: 'AGENT' },
      }));

      const dto = {
        title: 'Emergency: Major production down event',
        description: 'Our primary customer database is throwing connection timeouts',
        priority: 'LOW' as const,
        department: 'TECHNICAL_SUPPORT' as const,
      };

      const result = await service.create(dto as any, 'user-1');

      expect(result.priority).toBe('URGENT');
      expect(result.autoEscalated).toBe(true);
      expect(result.escalationReason).toContain('production down');
    });

    it('should route ticket to specialist when domain keywords match', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'creator@example.com',
        fullName: 'Alice Walker',
        role: 'CUSTOMER',
      });
      const mockSpecialist = {
        id: 'network-agent-1',
        fullName: 'Network Guru',
        email: 'network@example.com',
      };
      (prisma.user as any).findFirst = vi.fn().mockResolvedValue(mockSpecialist);
      (prisma.user as any).update = vi.fn().mockResolvedValue({ id: 'network-agent-1' });

      prisma.ticket.create.mockImplementation(async ({ data }: any) => ({
        ...mockDbTicket,
        ...data,
        assignee: { ...mockSpecialist, role: 'AGENT' },
      }));

      const dto = {
        title: 'VPN and DNS gateway connection failures',
        description: 'All remote employees cannot reach internal subnet via IPsec VPN',
        priority: 'HIGH' as const,
        department: 'TECHNICAL_SUPPORT' as const,
      };

      const result = await service.create(dto as any, 'user-1');

      expect((prisma.user as any).findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            role: 'AGENT',
            specialties: { has: 'NETWORK' },
            id: { not: 'user-1' },
          },
        }),
      );
      expect(result.assigneeId).toBe('network-agent-1');
    });

    it('should allow staff to auto-assign unassigned ticket via autoAssignTicket', async () => {
      const mockAgent = {
        id: 'agent-202',
        fullName: 'Support Specialist Two',
        email: 'specialist2@example.com',
      };
      (prisma.user as any).findFirst = vi.fn().mockResolvedValue(mockAgent);
      (prisma.user as any).update = vi.fn().mockResolvedValue({ id: 'agent-202' });
      prisma.ticket.findUnique.mockResolvedValue({
        ...mockDbTicket,
        assigneeId: null,
        department: 'GENERAL',
      });
      prisma.ticket.update.mockResolvedValue({
        ...mockDbTicket,
        assigneeId: 'agent-202',
        assignee: { ...mockAgent, role: 'AGENT' },
        department: 'GENERAL',
      });

      const result = await service.autoAssignTicket('ticket-1', {
        id: 'admin-1',
        role: 'ADMIN',
      });

      expect(result.assigneeId).toBe('agent-202');
      expect((prisma.user as any).update).toHaveBeenCalledWith({
        where: { id: 'agent-202' },
        data: expect.objectContaining({ lastAssignedAt: expect.any(Date) }),
      });
    });
  });

  describe('update', () => {
    it('should update ticket and return mapped response when assigned', async () => {
      prisma.ticket.findUnique.mockResolvedValue({
        ...mockDbTicket,
        assigneeId: 'agent-1',
      });
      prisma.user.findUnique.mockResolvedValue({
        id: 'agent-1',
        role: 'AGENT',
        fullName: 'Agent One',
        email: 'agent@local',
      } as any);
      prisma.ticket.update.mockResolvedValue({
        ...mockDbTicket,
        assigneeId: 'agent-1',
        status: 'RESOLVED',
      });

      const result = await service.update(
        'ticket-1',
        {
          status: 'RESOLVED',
          resolutionNote: 'Root cause isolated and permanently resolved.',
        } as any,
        { id: 'agent-1', role: 'AGENT' },
      );

      expect(prisma.ticket.update).toHaveBeenCalledWith({
        where: { id: 'ticket-1' },
        data: expect.objectContaining({
          status: 'RESOLVED',
          resolvedById: 'agent-1',
        }),
        include: expect.any(Object),
      });
      expect(result.status).toBe('RESOLVED');
    });

    it('should throw BadRequestException if updating status on an unassigned ticket', async () => {
      prisma.ticket.findUnique.mockResolvedValue(mockDbTicket);

      await expect(
        service.update('ticket-1', { status: 'IN_PROGRESS' } as any),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.ticket.update).not.toHaveBeenCalled();
    });

    it('should throw BadRequestException if posting a resolution note on an unassigned ticket', async () => {
      prisma.ticket.findUnique.mockResolvedValue(mockDbTicket);

      await expect(
        service.addComment('ticket-1', 'Attempting note without assignment'),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw NotFoundException if updating non-existent ticket', async () => {
      prisma.ticket.findUnique.mockResolvedValue(null);

      await expect(
        service.update('missing', { title: 'Updated Title' } as any),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw BadRequestException inside transaction if assigneeId does not exist', async () => {
      prisma.ticket.findUnique.mockResolvedValue(mockDbTicket);
      prisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.update('ticket-1', { assigneeId: 'unknown-agent' } as any),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.ticket.update).not.toHaveBeenCalled();
    });

    it('should throw ForbiddenException inside transaction if assigneeId belongs to a CUSTOMER', async () => {
      prisma.ticket.findUnique.mockResolvedValue(mockDbTicket);
      prisma.user.findUnique.mockResolvedValue({
        id: 'customer-1',
        role: 'CUSTOMER',
      });

      await expect(
        service.update('ticket-1', { assigneeId: 'customer-1' } as any),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.ticket.update).not.toHaveBeenCalled();
    });

    it('should throw BadRequestException if staff attempts to modify a CLOSED ticket', async () => {
      prisma.ticket.findUnique.mockResolvedValue({
        ...mockDbTicket,
        status: 'CLOSED',
        assigneeId: 'agent-1',
      });

      await expect(
        service.update(
          'ticket-1',
          { priority: 'LOW' } as any,
          { id: 'admin-1', role: 'ADMIN' },
        ),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.ticket.update).not.toHaveBeenCalled();
    });

    it('should allow customer amendment to reopen a CLOSED ticket', async () => {
      prisma.ticket.findUnique.mockResolvedValue({
        ...mockDbTicket,
        status: 'CLOSED',
        assigneeId: 'agent-1',
      });
      (prisma as any).comment = { create: vi.fn().mockResolvedValue({}) };
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'creator@example.com',
        fullName: 'Alice Walker',
        role: 'CUSTOMER',
      });
      prisma.ticket.update.mockResolvedValue({
        ...mockDbTicket,
        status: 'IN_PROGRESS',
        assigneeId: 'agent-1',
      });

      const result = await service.update(
        'ticket-1',
        {
          amendmentNote: '[CUSTOMER AMENDMENT] Please look into this again',
        } as any,
        { id: 'user-1', role: 'CUSTOMER' },
      );

      expect(prisma.ticket.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: 'IN_PROGRESS' }),
        }),
      );
      expect(result.status).toBe('IN_PROGRESS');
    });

    it('should throw ForbiddenException if an AGENT attempts to assign a ticket to another agent', async () => {
      prisma.ticket.findUnique.mockResolvedValue({
        ...mockDbTicket,
        status: 'OPEN',
      });
      prisma.user.findUnique.mockResolvedValue({
        id: 'other-agent',
        role: 'AGENT',
      });

      await expect(
        service.update(
          'ticket-1',
          { assigneeId: 'other-agent' } as any,
          { id: 'agent-1', role: 'AGENT' },
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.ticket.update).not.toHaveBeenCalled();
    });

    it('should throw ForbiddenException if an AGENT attempts to modify another agent ticket without claiming', async () => {
      prisma.ticket.findUnique.mockResolvedValue({
        ...mockDbTicket,
        status: 'IN_PROGRESS',
        assigneeId: 'other-agent',
      });

      await expect(
        service.update(
          'ticket-1',
          { priority: 'URGENT' } as any,
          { id: 'agent-1', role: 'AGENT' },
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.ticket.update).not.toHaveBeenCalled();
    });

    it('should reject duplicate active ticket creation via ConflictException', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        email: 'creator@example.com',
        fullName: 'Alice Walker',
        role: 'CUSTOMER',
      });
      (prisma.ticket as any).findFirst = vi.fn().mockResolvedValue({ id: 'existing-ticket' });

      await expect(
        service.create(
          {
            title: 'VPN Connection Failure',
            description: 'Duplicate active ticket submission',
          } as any,
          'user-1',
        ),
      ).rejects.toThrow(ConflictException);
      expect(prisma.ticket.create).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('should delete ticket when found', async () => {
      prisma.ticket.findUnique.mockResolvedValue(mockDbTicket);
      prisma.ticket.delete.mockResolvedValue(mockDbTicket);

      await service.remove('ticket-1');

      expect(prisma.ticket.delete).toHaveBeenCalledWith({
        where: { id: 'ticket-1' },
      });
    });

    it('should throw NotFoundException if deleting non-existent ticket', async () => {
      prisma.ticket.findUnique.mockResolvedValue(null);

      await expect(service.remove('missing')).rejects.toThrow(NotFoundException);
    });

    it('should throw ForbiddenException if a CUSTOMER attempts to delete a ticket', async () => {
      await expect(
        service.remove('ticket-1', { id: 'user-1', role: 'CUSTOMER' }),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.ticket.delete).not.toHaveBeenCalled();
    });

    it('should throw ForbiddenException if an AGENT attempts to delete a ticket', async () => {
      await expect(
        service.remove('ticket-1', { id: 'agent-1', role: 'AGENT' }),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.ticket.delete).not.toHaveBeenCalled();
    });
  });

  describe('addComment', () => {
    it('should throw BadRequestException if adding a comment to a CLOSED ticket', async () => {
      prisma.ticket.findUnique.mockResolvedValue({
        ...mockDbTicket,
        status: 'CLOSED',
        assigneeId: 'agent-1',
      });

      await expect(
        service.addComment(
          'ticket-1',
          'Resolution note on closed ticket',
          undefined,
          undefined,
          { id: 'agent-1', role: 'AGENT' },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw ForbiddenException if an AGENT attempts to comment on a ticket assigned to someone else', async () => {
      prisma.ticket.findUnique.mockResolvedValue({
        ...mockDbTicket,
        status: 'IN_PROGRESS',
        assigneeId: 'other-agent',
      });

      await expect(
        service.addComment(
          'ticket-1',
          'Attempting note on colleague ticket',
          undefined,
          undefined,
          { id: 'agent-1', role: 'AGENT' },
        ),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('role-scoped visibility & ownership guards', () => {
    it('should scope findAll to creatorId when actor is a CUSTOMER', async () => {
      prisma.ticket.findMany.mockResolvedValue([mockDbTicket]);

      await service.findAll('ALL', {
        priority: 'HIGH',
        search: '#ticket-1',
        actor: { id: 'user-1', role: 'CUSTOMER' },
      });

      expect(prisma.ticket.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          priority: 'HIGH',
          creatorId: 'user-1',
          OR: expect.any(Array),
        }),
        include: expect.any(Object),
        orderBy: { createdAt: 'desc' },
      });
    });

    it('should throw ForbiddenException when a CUSTOMER accesses another customer ticket', async () => {
      prisma.ticket.findUnique.mockResolvedValue(mockDbTicket);

      await expect(
        service.findOne('ticket-1', { id: 'other-customer', role: 'CUSTOMER' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should scope findAll to assigned and unassigned tickets when actor is an AGENT', async () => {
      prisma.ticket.findMany.mockResolvedValue([mockDbTicket]);

      await service.findAll('ALL', {
        actor: { id: 'agent-1', role: 'AGENT' },
      });

      expect(prisma.ticket.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          OR: [{ assigneeId: 'agent-1' }, { assigneeId: null }],
        }),
        include: expect.any(Object),
        orderBy: { createdAt: 'desc' },
      });
    });

    it('should prevent an AGENT from viewing another agent ticket', async () => {
      prisma.ticket.findUnique.mockResolvedValue({
        ...mockDbTicket,
        assigneeId: 'agent-2',
      });

      await expect(
        service.findOne('ticket-1', { id: 'agent-1', role: 'AGENT' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw ConflictException (409) when an AGENT tries to claim an already claimed ticket', async () => {
      prisma.ticket.findUnique.mockResolvedValue({
        ...mockDbTicket,
        assigneeId: 'agent-2',
      });
      prisma.user.findUnique.mockResolvedValue({ id: 'agent-1', role: 'AGENT' } as any);

      await expect(
        service.update(
          'ticket-1',
          { assigneeId: 'agent-1' },
          { id: 'agent-1', email: 'agent1@example.com', role: 'AGENT' },
        ),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('CSAT Anti-Tampering & Status Rules', () => {
    it('should throw ForbiddenException if an AGENT or ADMIN attempts to submit CSAT', async () => {
      prisma.ticket.findUnique.mockResolvedValue({
        ...mockDbTicket,
        status: 'RESOLVED',
        creatorId: 'user-1',
      });

      await expect(
        service.submitCsat(
          'ticket-1',
          { rating: 5, comment: 'Staff self-rating' },
          { id: 'agent-1', role: 'AGENT' },
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw ForbiddenException if a non-creator customer attempts to rate a ticket', async () => {
      prisma.ticket.findUnique.mockResolvedValue({
        ...mockDbTicket,
        status: 'RESOLVED',
        creatorId: 'user-1',
      });

      await expect(
        service.submitCsat(
          'ticket-1',
          { rating: 5 },
          { id: 'other-user', role: 'CUSTOMER' },
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw BadRequestException if submitting CSAT on an OPEN ticket', async () => {
      prisma.ticket.findUnique.mockResolvedValue({
        ...mockDbTicket,
        status: 'OPEN',
        creatorId: 'user-1',
      });

      await expect(
        service.submitCsat(
          'ticket-1',
          { rating: 5 },
          { id: 'user-1', role: 'CUSTOMER' },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should auto-close ticket to CLOSED when customer submits CSAT on a RESOLVED ticket', async () => {
      prisma.ticket.findUnique.mockResolvedValue({
        ...mockDbTicket,
        status: 'RESOLVED',
        creatorId: 'user-1',
        assigneeId: 'agent-1',
        comments: [],
      });

      prisma.ticket.update.mockResolvedValue({
        ...mockDbTicket,
        status: 'CLOSED',
        csatRating: 5,
        csatComment: 'Excellent job',
      });

      const result = await service.submitCsat(
        'ticket-1',
        { rating: 5, comment: 'Excellent job' },
        { id: 'user-1', role: 'CUSTOMER' },
      );

      expect(prisma.ticket.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'ticket-1' },
          data: expect.objectContaining({
            csatRating: 5,
            status: 'CLOSED',
          }),
        }),
      );
      expect(result.status).toBe('CLOSED');
      expect(result.csatRating).toBe(5);
    });

    it('should throw BadRequestException if submitting CSAT on a customer-cancelled ticket', async () => {
      prisma.ticket.findUnique.mockResolvedValue({
        ...mockDbTicket,
        status: 'CLOSED',
        creatorId: 'user-1',
        comments: [
          {
            id: 'c-cancel',
            content: '[CUSTOMER CANCELLED] No longer needed',
          },
        ],
      });

      await expect(
        service.submitCsat(
          'ticket-1',
          { rating: 4 },
          { id: 'user-1', role: 'CUSTOMER' },
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('Closed Ticket Lifecycle & Reopening', () => {
    it('should reject status changes on a CLOSED ticket unless explicitly reopening to OPEN', async () => {
      prisma.ticket.findUnique.mockResolvedValue({
        ...mockDbTicket,
        status: 'CLOSED',
        assigneeId: 'agent-1',
      });

      await expect(
        service.update(
          'ticket-1',
          { status: 'RESOLVED' as any },
          { id: 'agent-1', role: 'AGENT' },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should allow customer or staff to reopen a CLOSED ticket back to OPEN', async () => {
      prisma.ticket.findUnique.mockResolvedValue({
        ...mockDbTicket,
        status: 'CLOSED',
        creatorId: 'user-1',
      });
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        role: 'CUSTOMER',
        fullName: 'Alice Walker',
        email: 'creator@example.com',
      } as any);

      prisma.ticket.update.mockResolvedValue({
        ...mockDbTicket,
        status: 'OPEN',
      });

      const result = await service.update(
        'ticket-1',
        {
          status: 'OPEN' as any,
          amendmentNote:
            '[CUSTOMER RE-OPEN] Issue still persists after service restart.',
        },
        { id: 'user-1', role: 'CUSTOMER' },
      );

      expect(result.status).toBe('OPEN');
    });

    it('should throw BadRequestException when attempting to reopen a ticket with an existing CSAT rating', async () => {
      prisma.ticket.findUnique.mockResolvedValue({
        ...mockDbTicket,
        status: 'CLOSED',
        creatorId: 'user-1',
        csatRating: 5,
      });

      await expect(
        service.update(
          'ticket-1',
          { status: 'OPEN' as any },
          { id: 'user-1', role: 'CUSTOMER' },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('should allow customer to cancel an OPEN ticket by setting status to CLOSED', async () => {
      prisma.ticket.findUnique.mockResolvedValue({
        ...mockDbTicket,
        status: 'OPEN',
        creatorId: 'user-1',
      });

      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        role: 'CUSTOMER',
        fullName: 'Alice Walker',
        email: 'creator@example.com',
      } as any);

      prisma.comment.create.mockResolvedValue({
        id: 'c-cancel',
        ticketId: 'ticket-1',
        content: '[CUSTOMER CANCELLED] No longer need help',
        authorId: 'user-1',
      } as any);

      prisma.ticket.update.mockResolvedValue({
        ...mockDbTicket,
        status: 'CLOSED',
      });

      const result = await service.update(
        'ticket-1',
        { status: 'CLOSED' as any, amendmentNote: '[CUSTOMER CANCELLED] No longer need help' },
        { id: 'user-1', role: 'CUSTOMER' },
      );

      expect(prisma.ticket.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'ticket-1' },
          data: expect.objectContaining({ status: 'CLOSED' }),
        }),
      );
      expect(result.status).toBe('CLOSED');
    });

    it('should allow a customer to comment on an unassigned ticket', async () => {
      prisma.ticket.findUnique.mockResolvedValue({
        ...mockDbTicket,
        status: 'OPEN',
        creatorId: 'user-1',
        assigneeId: null,
      });

      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        role: 'CUSTOMER',
        fullName: 'Jane Customer',
        email: 'customer@example.com',
      } as any);

      prisma.comment.findFirst.mockResolvedValue(null);
      prisma.comment.create.mockResolvedValue({
        id: 'c-1',
        ticketId: 'ticket-1',
        content: 'Customer update on unassigned ticket',
        authorId: 'user-1',
        isInternal: false,
      } as any);

      prisma.ticket.findUnique.mockResolvedValueOnce({
        ...mockDbTicket,
        status: 'OPEN',
        creatorId: 'user-1',
        assigneeId: null,
      }).mockResolvedValueOnce({
        ...mockDbTicket,
        status: 'OPEN',
        creatorId: 'user-1',
        assigneeId: null,
        comments: [
          {
            id: 'c-1',
            content: 'Customer update on unassigned ticket',
            isInternal: false,
            createdAt: new Date(),
            author: { id: 'user-1', fullName: 'Jane Customer', email: 'customer@example.com', role: 'CUSTOMER' },
          },
        ],
      });

      const result = await service.addComment(
        'ticket-1',
        'Customer update on unassigned ticket',
        undefined,
        undefined,
        { id: 'user-1', role: 'CUSTOMER' },
      );

      expect(result.id).toBe('ticket-1');
      expect(prisma.comment.create).toHaveBeenCalled();
    });
  });

  describe('Workflow Hardening & Safeguards', () => {
    it('blocks AGENT role from creating tickets on behalf of customers', async () => {
      await expect(
        service.create(
          {
            title: 'Agent self-created ticket',
            description: 'Should be rejected for non-customer staff',
            priority: 'MEDIUM',
            department: 'TECHNICAL_SUPPORT',
          } as any,
          'agent-1',
          { id: 'agent-1', role: 'AGENT' },
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('ignores negated urgency phrases during auto-escalation detection', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        role: 'CUSTOMER',
        fullName: 'Alice Walker',
        email: 'alice@example.com',
      });
      (prisma.user as any).findFirst = vi.fn().mockResolvedValue(null);
      prisma.ticket.create.mockImplementation(async ({ data }: any) => ({
        ...mockDbTicket,
        ...data,
      }));

      const result = await service.create(
        {
          title: 'Calendar formatting glitch',
          description: 'System is not down and it is not critical, just a typo.',
          priority: 'LOW',
          department: 'GENERAL',
        } as any,
        'user-1',
        { id: 'user-1', role: 'CUSTOMER' },
      );

      expect(result.priority).toBe('LOW');
      expect(result.autoEscalated).toBe(false);
    });

    it('rejects customer ticket creation when active unresolved ticket cap is reached', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'user-1',
        role: 'CUSTOMER',
        fullName: 'Alice Walker',
        email: 'alice@example.com',
      });
      (prisma.ticket as any).count = vi.fn().mockResolvedValue(5);

      await expect(
        service.create(
          {
            title: 'Another laptop monitor request',
            description: 'Exceeds active ticket threshold for this requester.',
            priority: 'LOW',
            department: 'GENERAL',
          } as any,
          'user-1',
          { id: 'user-1', role: 'CUSTOMER' },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('forbids self-assignment when assigneeId equals creatorId', async () => {
      prisma.ticket.findUnique.mockResolvedValue({
        ...mockDbTicket,
        creatorId: 'agent-1',
        assigneeId: null,
        status: 'OPEN',
      });

      await expect(
        service.update(
          'ticket-1',
          { assigneeId: 'agent-1' } as any,
          { id: 'agent-1', role: 'AGENT' },
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('forbids AGENT from downgrading priority and requires override confirmation for ADMIN', async () => {
      prisma.ticket.findUnique.mockResolvedValue({
        ...mockDbTicket,
        priority: 'URGENT',
        autoEscalated: true,
        assigneeId: 'agent-1',
      });

      await expect(
        service.update(
          'ticket-1',
          { priority: 'MEDIUM' } as any,
          { id: 'agent-1', role: 'AGENT' },
        ),
      ).rejects.toThrow(ForbiddenException);

      await expect(
        service.update(
          'ticket-1',
          { priority: 'MEDIUM' } as any,
          { id: 'admin-1', role: 'ADMIN' },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('blocks CSAT submission when a resolved ticket has zero staff assistance', async () => {
      prisma.ticket.findUnique.mockResolvedValue({
        ...mockDbTicket,
        status: 'RESOLVED',
        creatorId: 'user-1',
        assigneeId: null,
        resolvedById: null,
        csatRating: null,
        comments: [],
      });

      await expect(
        service.submitCsat(
          'ticket-1',
          { rating: 5 },
          { id: 'user-1', role: 'CUSTOMER' },
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
