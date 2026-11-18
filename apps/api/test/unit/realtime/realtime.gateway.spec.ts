import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RealtimeGateway } from '../../../src/realtime/realtime.gateway.js';
import { AuthService } from '../../../src/auth/auth.service.js';
import { PrismaService } from '../../../src/database/prisma.service.js';

describe('RealtimeGateway', () => {
  let gateway: RealtimeGateway;
  let authService: AuthService;
  let prisma: PrismaService;
  let mockServer: any;

  beforeEach(() => {
    authService = {
      verifyJwtToken: vi.fn(),
    } as unknown as AuthService;

    prisma = {
      user: {
        findUnique: vi.fn(),
      },
    } as unknown as PrismaService;

    gateway = new RealtimeGateway(authService, prisma);

    mockServer = {
      to: vi.fn().mockReturnThis(),
      emit: vi.fn(),
    };
    gateway.server = mockServer;
  });

  it('authenticates valid token during connection and joins role & user rooms', async () => {
    const mockSocket = {
      id: 'socket-123',
      handshake: {
        auth: { token: 'valid-jwt-token' },
      },
      join: vi.fn(),
      disconnect: vi.fn(),
      data: {} as any,
    };

    vi.mocked(authService.verifyJwtToken).mockReturnValue({
      sub: 'user-1',
      email: 'agent@example.com',
      role: 'AGENT',
    });

    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: 'user-1',
      email: 'agent@example.com',
      fullName: 'Agent Smith',
      role: 'AGENT',
    } as any);

    await gateway.handleConnection(mockSocket as any);

    expect(mockSocket.disconnect).not.toHaveBeenCalled();
    expect(mockSocket.data.user).toEqual({
      id: 'user-1',
      email: 'agent@example.com',
      fullName: 'Agent Smith',
      role: 'AGENT',
    });
    expect(mockSocket.join).toHaveBeenCalledWith('user:user-1');
    expect(mockSocket.join).toHaveBeenCalledWith('role:AGENT');
    expect(mockSocket.join).toHaveBeenCalledWith('authenticated');
  });

  it('disconnects unauthenticated connections', async () => {
    const mockSocket = {
      id: 'socket-bad',
      handshake: { auth: {} },
      disconnect: vi.fn(),
    };

    await gateway.handleConnection(mockSocket as any);
    expect(mockSocket.disconnect).toHaveBeenCalledWith(true);
  });

  it('tracks viewers and broadcasts presence on ticket:view and ticket:leave', async () => {
    const mockSocket = {
      id: 'socket-1',
      data: {
        user: {
          id: 'user-1',
          email: 'agent@example.com',
          fullName: 'Agent Smith',
          role: 'AGENT',
        },
      },
      join: vi.fn(),
      leave: vi.fn(),
    };

    await gateway.handleTicketView(mockSocket as any, { ticketId: 'ticket-999' });

    expect(mockSocket.join).toHaveBeenCalledWith('ticket:ticket-999');
    expect(mockServer.to).toHaveBeenCalledWith('ticket:ticket-999');
    expect(mockServer.emit).toHaveBeenCalledWith(
      'ticket:presence',
      expect.objectContaining({
        ticketId: 'ticket-999',
        viewers: expect.arrayContaining([
          expect.objectContaining({ userId: 'user-1', fullName: 'Agent Smith' }),
        ]),
      }),
    );

    // Leave ticket
    await gateway.handleTicketLeave(mockSocket as any, { ticketId: 'ticket-999' });
    expect(mockSocket.leave).toHaveBeenCalledWith('ticket:ticket-999');
    expect(mockServer.emit).toHaveBeenLastCalledWith(
      'ticket:presence',
      expect.objectContaining({
        ticketId: 'ticket-999',
        viewers: [],
      }),
    );
  });

  it('ignores ticket:view and does not join ticket room when user is CUSTOMER', async () => {
    const mockSocket = {
      id: 'socket-cust',
      data: {
        user: {
          id: 'cust-1',
          email: 'customer@example.com',
          fullName: 'Customer Doe',
          role: 'CUSTOMER',
        },
      },
      join: vi.fn(),
    };

    await gateway.handleTicketView(mockSocket as any, { ticketId: 'ticket-999' });

    expect(mockSocket.join).not.toHaveBeenCalled();
    expect(mockServer.emit).not.toHaveBeenCalled();
  });

  it('ignores ticket:typing when user is CUSTOMER', () => {
    const mockTo = vi.fn().mockReturnValue({ emit: vi.fn() });
    const mockSocket = {
      id: 'socket-cust',
      data: {
        user: {
          id: 'cust-1',
          email: 'customer@example.com',
          fullName: 'Customer Doe',
          role: 'CUSTOMER',
        },
      },
      to: mockTo,
    };

    gateway.handleTicketTyping(mockSocket as any, {
      ticketId: 'ticket-999',
      isTyping: true,
    });

    expect(mockTo).not.toHaveBeenCalled();
  });

  it('relays typing indicator to other viewers in the ticket room', () => {
    const mockTo = vi.fn().mockReturnValue({ emit: vi.fn() });
    const mockSocket = {
      id: 'socket-1',
      data: {
        user: {
          id: 'user-1',
          email: 'agent@example.com',
          fullName: 'Agent Smith',
          role: 'AGENT',
        },
      },
      to: mockTo,
    };

    gateway.handleTicketTyping(mockSocket as any, {
      ticketId: 'ticket-999',
      isTyping: true,
    });

    expect(mockTo).toHaveBeenCalledWith('ticket:ticket-999');
  });

  it('broadcasts domain events to target rooms', () => {
    gateway.broadcastDomainEvent({
      type: 'TICKET_UPDATED',
      payload: { id: 'ticket-1', status: 'IN_PROGRESS' },
      recipientRoles: ['AGENT', 'ADMIN'],
      timestamp: new Date().toISOString(),
    });

    expect(mockServer.to).toHaveBeenCalledWith(['role:AGENT', 'role:ADMIN']);
  });

  it('detects online user via fetchSockets()', async () => {
    mockServer.in = vi.fn().mockReturnValue({
      fetchSockets: vi.fn().mockResolvedValue([{ id: 'socket-1' }]),
    });

    await expect(gateway.isUserOnline('user-1')).resolves.toBe(true);
    expect(mockServer.in).toHaveBeenCalledWith('user:user-1');
  });

  it('detects online user via adapter rooms fallback', async () => {
    mockServer.sockets = {
      adapter: {
        rooms: new Map([['user:user-2', new Set(['socket-2'])]]),
      },
    };

    await expect(gateway.isUserOnline('user-2')).resolves.toBe(true);
    await expect(gateway.isUserOnline('user-missing')).resolves.toBe(false);
  });

  it('tracks onlineUsers across handleConnection and handleDisconnect', async () => {
    const mockSocket = {
      id: 'socket-123',
      handshake: {
        auth: { token: 'valid-jwt-token' },
      },
      join: vi.fn(),
      disconnect: vi.fn(),
      data: {} as any,
    };

    vi.mocked(authService.verifyJwtToken).mockReturnValue({
      sub: 'user-1',
      email: 'agent@example.com',
      role: 'AGENT',
    });

    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      id: 'user-1',
      email: 'agent@example.com',
      fullName: 'Agent Smith',
      role: 'AGENT',
    } as any);

    await gateway.handleConnection(mockSocket as any);
    await expect(gateway.isUserOnline('user-1')).resolves.toBe(true);

    gateway.handleDisconnect(mockSocket as any);
    await expect(gateway.isUserOnline('user-1')).resolves.toBe(false);
  });

  it('merges cluster-wide ticket viewers from fetchSockets() across Redis adapter replicas', async () => {
    mockServer.in = vi.fn().mockReturnValue({
      fetchSockets: vi.fn().mockResolvedValue([
        {
          id: 'remote-socket-99',
          data: {
            user: {
              id: 'agent-remote',
              email: 'remote@example.com',
              fullName: 'Remote Agent',
              role: 'AGENT',
            },
          },
        },
      ]),
    });

    const localSocket = {
      id: 'local-socket-1',
      data: {
        user: {
          id: 'agent-local',
          email: 'local@example.com',
          fullName: 'Local Agent',
          role: 'ADMIN',
        },
      },
      join: vi.fn(),
    };

    await gateway.handleTicketView(localSocket as any, { ticketId: 'ticket-cluster-1' });

    expect(mockServer.in).toHaveBeenCalledWith('ticket:ticket-cluster-1');
    expect(mockServer.emit).toHaveBeenCalledWith(
      'ticket:presence',
      expect.objectContaining({
        ticketId: 'ticket-cluster-1',
        viewers: expect.arrayContaining([
          expect.objectContaining({ userId: 'agent-remote', fullName: 'Remote Agent' }),
          expect.objectContaining({ userId: 'agent-local', fullName: 'Local Agent' }),
        ]),
      }),
    );
  });
});
