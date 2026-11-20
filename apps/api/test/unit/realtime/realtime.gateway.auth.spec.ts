import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RealtimeGateway } from '../../../src/realtime/realtime.gateway.js';
import { AuthService } from '../../../src/auth/auth.service.js';
import { PrismaService } from '../../../src/database/prisma.service.js';
import { SOCKET_EVENTS } from '../../../src/constants/realtime.constants.js';

describe('RealtimeGateway handshake rejection', () => {
  let gateway: RealtimeGateway;
  let authService: AuthService;
  let prisma: PrismaService;

  beforeEach(() => {
    authService = { verifyJwtToken: vi.fn() } as unknown as AuthService;
    prisma = { user: { findUnique: vi.fn() } } as unknown as PrismaService;
    gateway = new RealtimeGateway(authService, prisma);
    vi.spyOn((gateway as any).logger, 'warn').mockImplementation(() => {});
  });

  function makeSocket(auth: Record<string, unknown>) {
    const calls: string[] = [];
    return {
      calls,
      socket: {
        id: 'socket-x',
        handshake: { auth, headers: {} },
        emit: vi.fn((event: string) => calls.push(`emit:${event}`)),
        disconnect: vi.fn(() => calls.push('disconnect')),
        join: vi.fn(),
        data: {} as any,
      },
    };
  }

  it('emits auth_error before disconnecting when the token is missing', async () => {
    const { socket, calls } = makeSocket({});
    await gateway.handleConnection(socket as any);

    expect(socket.emit).toHaveBeenCalledWith(SOCKET_EVENTS.AUTH_ERROR, { message: 'Unauthorized' });
    expect(calls).toEqual([`emit:${SOCKET_EVENTS.AUTH_ERROR}`, 'disconnect']);
  });

  it('emits auth_error for expired/invalid tokens', async () => {
    vi.mocked(authService.verifyJwtToken).mockReturnValue(null as any);
    const { socket } = makeSocket({ token: 'expired' });
    await gateway.handleConnection(socket as any);

    expect(socket.emit).toHaveBeenCalledWith(SOCKET_EVENTS.AUTH_ERROR, { message: 'Unauthorized' });
    expect(socket.disconnect).toHaveBeenCalledWith(true);
  });

  it('emits auth_error when the token subject no longer exists', async () => {
    vi.mocked(authService.verifyJwtToken).mockReturnValue({
      sub: 'gone',
      email: 'gone@example.com',
      role: 'CUSTOMER',
    });
    vi.mocked(prisma.user.findUnique).mockResolvedValue(null);
    const { socket } = makeSocket({ token: 'valid' });
    await gateway.handleConnection(socket as any);

    expect(socket.emit).toHaveBeenCalledWith(SOCKET_EVENTS.AUTH_ERROR, { message: 'Unauthorized' });
    expect(socket.disconnect).toHaveBeenCalledWith(true);
  });
});
