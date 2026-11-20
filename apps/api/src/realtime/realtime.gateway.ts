import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  MessageBody,
  ConnectedSocket,
} from '@nestjs/websockets';
import { Logger, Optional } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import type { AuthService } from '../auth/auth.service.js';
import { verifyJwtToken } from '../auth/strategies/jwt.strategy.js';
import { PrismaService } from '../database/prisma.service.js';
import { RealtimeEnvelope } from './realtime.service.js';
import { maskEmail } from '../common/interceptors/pii-logging.interceptor.js';
import { formatNetworkError } from '../common/utils/error.util.js';
import {
  REALTIME_NAMESPACE,
  REALTIME_ROOMS,
  SIMULATED_COLLISION_TTL_SECONDS,
  SOCKET_EVENTS,
} from '../constants/realtime.constants.js';
import { SIMULATED_COLLISION_PEERS } from '../constants/sandbox.constants.js';

export interface TicketViewer {
  userId: string;
  email: string;
  fullName: string;
  role: 'ADMIN' | 'AGENT' | 'CUSTOMER';
  joinedAt: string;
}

import { resolveCorsOrigins } from '../common/utils/env.util.js';

@WebSocketGateway({
  namespace: REALTIME_NAMESPACE,
  // Polling-first handshake succeeds behind HTTP-only edge proxies, then upgrades to WebSocket
  transports: ['polling', 'websocket'],
  cors: {
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (!origin) return callback(null, true);
      const configuredCors = resolveCorsOrigins();
      if (configuredCors.includes(origin) || configuredCors.includes('*')) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
  },
})
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  server!: Server;

  // Map of ticketId -> Map<socketId, TicketViewer>
  private readonly ticketViewers = new Map<string, Map<string, TicketViewer>>();
  // Map of userId -> Set<socketId> for fast local presence fallback
  private readonly onlineUsers = new Map<string, Set<string>>();
  // Map of ticketId -> active synthetic collision timer
  private readonly collisionTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    @Optional() private readonly authService?: AuthService,
    @Optional() private readonly prisma?: PrismaService,
  ) {}

  async handleConnection(client: Socket) {
    try {
      const rawToken =
        (client.handshake.auth?.token as string | undefined) ||
        (client.handshake.headers?.authorization?.replace(/^Bearer\s+/i, '') as
          | string
          | undefined);

      if (!rawToken) {
        this.logger.warn(`WS connection rejected: Missing authorization token (${client.id})`);
        this.rejectUnauthorized(client);
        return;
      }

      const decoded = this.authService
        ? this.authService.verifyJwtToken(rawToken)
        : verifyJwtToken(rawToken);
      if (!decoded) {
        this.logger.warn(`WS connection rejected: Invalid or expired token (${client.id})`);
        this.rejectUnauthorized(client);
        return;
      }

      const user = this.prisma
        ? await this.prisma.user.findUnique({
            where: { id: decoded.sub },
            select: { id: true, email: true, fullName: true, role: true },
          })
        : { id: decoded.sub, email: decoded.email, fullName: decoded.email, role: decoded.role };

      if (!user) {
        this.logger.warn(`WS connection rejected: User not found in DB (${client.id})`);
        this.rejectUnauthorized(client);
        return;
      }

      client.data.user = user;

      // Join user-specific and role-specific rooms
      await client.join(`user:${user.id}`);
      await client.join(`role:${user.role}`);
      await client.join('authenticated');

      if (!this.onlineUsers.has(user.id)) {
        this.onlineUsers.set(user.id, new Set());
      }
      this.onlineUsers.get(user.id)!.add(client.id);

      this.logger.log(`WS client connected: ${maskEmail(user.email)} [${user.role}] (${client.id})`);
    } catch (err) {
      this.logger.error(`Error during WS handshake authentication: ${err}`);
      client.disconnect(true);
    }
  }

  /**
   * Signals the client to refresh its access token before reconnecting, then closes the socket.
   * Server-initiated disconnects disable Socket.IO auto-reconnect, so the client relies on this hint.
   */
  private rejectUnauthorized(client: Socket): void {
    if (typeof client.emit === 'function') {
      client.emit(SOCKET_EVENTS.AUTH_ERROR, { message: 'Unauthorized' });
    }
    client.disconnect(true);
  }

  handleDisconnect(client: Socket) {
    const user = client.data?.user;
    if (user) {
      const sockets = this.onlineUsers.get(user.id);
      if (sockets) {
        sockets.delete(client.id);
        if (sockets.size === 0) {
          this.onlineUsers.delete(user.id);
        }
      }
      this.logger.log(`WS client disconnected: ${maskEmail(user.email)} (${client.id})`);
    }

    // Clean up any ticket presence tracked for this socket
    for (const [ticketId, viewersMap] of this.ticketViewers.entries()) {
      if (viewersMap.has(client.id)) {
        viewersMap.delete(client.id);
        if (viewersMap.size === 0) {
          this.ticketViewers.delete(ticketId);
        }
        this.safeBroadcastPresence(ticketId);
      }
    }
  }

  private safeBroadcastPresence(ticketId: string): void {
    void this.broadcastPresence(ticketId).catch((err) => {
      this.logger.warn(
        `Failed to broadcast presence for ticket ${ticketId}: ${formatNetworkError(err)}`,
      );
    });
  }

  @SubscribeMessage(SOCKET_EVENTS.TICKET_VIEW)
  async handleTicketView(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { ticketId: string },
  ) {
    try {
      const user = client.data?.user;
      if (!user || !data?.ticketId) return;
      if (user.role !== 'ADMIN' && user.role !== 'AGENT') return;

      const ticketId = data.ticketId;
      if (typeof this.prisma?.ticket?.findUnique === 'function') {
        const exists = await this.prisma.ticket.findUnique({
          where: { id: ticketId },
          select: { id: true },
        });
        if (!exists) return;
      }

      await client.join(`${REALTIME_ROOMS.TICKET_PREFIX}${ticketId}`);

      if (!this.ticketViewers.has(ticketId)) {
        this.ticketViewers.set(ticketId, new Map());
      }

      const viewersMap = this.ticketViewers.get(ticketId)!;
      viewersMap.set(client.id, {
        userId: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        joinedAt: new Date().toISOString(),
      });

      await this.broadcastPresence(ticketId);
    } catch (err) {
      this.logger.warn(`handleTicketView failed: ${formatNetworkError(err)}`);
    }
  }

  @SubscribeMessage(SOCKET_EVENTS.TICKET_LEAVE)
  async handleTicketLeave(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { ticketId: string },
  ) {
    try {
      const ticketId = data?.ticketId;
      if (!ticketId) return;

      await client.leave(`${REALTIME_ROOMS.TICKET_PREFIX}${ticketId}`);

      const viewersMap = this.ticketViewers.get(ticketId);
      if (viewersMap && viewersMap.has(client.id)) {
        viewersMap.delete(client.id);
        if (viewersMap.size === 0) {
          this.ticketViewers.delete(ticketId);
        }
        await this.broadcastPresence(ticketId);
      }
    } catch (err) {
      this.logger.warn(`handleTicketLeave failed: ${formatNetworkError(err)}`);
    }
  }

  @SubscribeMessage('ticket:typing')
  handleTicketTyping(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { ticketId: string; isTyping: boolean },
  ) {
    const user = client.data?.user;
    if (!user || !data?.ticketId) return;
    if (user.role !== 'ADMIN' && user.role !== 'AGENT') return;

    client.to(`ticket:${data.ticketId}`).emit('ticket:typing', {
      ticketId: data.ticketId,
      userId: user.id,
      email: user.email,
      fullName: user.fullName,
      isTyping: Boolean(data.isTyping),
    });
  }

  isUserViewingTicket(userId: string, ticketId: string): boolean {
    if (!userId || !ticketId) return false;
    const viewersMap = this.ticketViewers.get(ticketId);
    if (!viewersMap) return false;
    for (const viewer of viewersMap.values()) {
      if (viewer.userId === userId) {
        return true;
      }
    }
    return false;
  }

  async isUserOnline(userId: string): Promise<boolean> {
    if (!userId) return false;
    const room = `user:${userId}`;

    try {
      if (typeof (this.server as any)?.in === 'function') {
        const roomOperator = (this.server as any).in(room);
        if (typeof roomOperator?.fetchSockets === 'function') {
          const sockets = await roomOperator.fetchSockets();
          return Array.isArray(sockets) && sockets.length > 0;
        }
      }

      const adapterRoom = (this.server as any)?.sockets?.adapter?.rooms?.get?.(room);
      if (adapterRoom && typeof adapterRoom.size === 'number') {
        return adapterRoom.size > 0;
      }
    } catch {
      // Fall back to local socket tracking
    }

    return (this.onlineUsers.get(userId)?.size ?? 0) > 0;
  }

  private async broadcastPresence(ticketId: string) {
    const viewersMap = this.ticketViewers.get(ticketId);
    const localViewers = viewersMap ? Array.from(viewersMap.values()) : [];

    // Also inspect cluster-wide room sockets when RedisIoAdapter is active
    const clusterViewers: TicketViewer[] = [];
    if (typeof (this.server as any)?.in === 'function') {
      try {
        const roomOp = (this.server as any).in(`ticket:${ticketId}`);
        if (typeof roomOp?.fetchSockets === 'function') {
          const remoteSockets = await roomOp.fetchSockets();
          for (const rs of remoteSockets || []) {
            const u = rs?.data?.user;
            if (u && (u.role === 'ADMIN' || u.role === 'AGENT')) {
              clusterViewers.push({
                userId: u.id,
                email: u.email,
                fullName: u.fullName,
                role: u.role,
                joinedAt: new Date().toISOString(),
              });
            }
          }
        }
      } catch {
        // Fall back to local presence map
      }
    }

    const merged = [...clusterViewers, ...localViewers];

    // Deduplicate by userId so multiple tabs/replicas from the same agent don't duplicate names
    const uniqueViewers = Array.from(
      new Map(merged.map((v) => [v.userId, v])).values(),
    );

    if (this.server) {
      this.server.to(`ticket:${ticketId}`).emit('ticket:presence', {
        ticketId,
        viewers: uniqueViewers,
      });
    }
  }

  /**
   * Returns live Socket.IO presence and room telemetry metrics for operational inspection.
   */
  getRealtimeMetrics() {
    let totalSocketConnections = 0;
    for (const sockets of this.onlineUsers.values()) {
      totalSocketConnections += sockets.size;
    }

    const activeRooms = Array.from(this.ticketViewers.entries()).map(
      ([ticketId, viewersMap]) => ({
        ticketId,
        viewerCount: new Set(Array.from(viewersMap.values()).map((v) => v.userId)).size,
      }),
    );

    return {
      connectedUsersCount: this.onlineUsers.size,
      activeTicketRoomsCount: this.ticketViewers.size,
      totalSocketConnections,
      activeRooms,
    };
  }

  /**
   * Injects a temporary synthetic peer viewer into a ticket room for live collision showcase,
   * broadcasting presence immediately and cleaning up automatically after 20 seconds.
   */
  simulateAgentCollision(
    ticketId: string,
    simulatedViewer?: Partial<TicketViewer>,
  ): { ticketId: string; viewerName: string; ttlSeconds: number } {
    const existingTimer = this.collisionTimers.get(ticketId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.collisionTimers.delete(ticketId);
    }

    const defaultPeer = SIMULATED_COLLISION_PEERS[0];
    const viewerName = simulatedViewer?.fullName || `${defaultPeer.name} (Infra Specialist)`;
    const syntheticSocketId = `sim-collision-${ticketId}`;
    const viewersMap = this.ticketViewers.get(ticketId) || new Map<string, TicketViewer>();

    viewersMap.set(syntheticSocketId, {
      userId: simulatedViewer?.userId || defaultPeer.id,
      email: simulatedViewer?.email || defaultPeer.email,
      fullName: viewerName,
      role: simulatedViewer?.role || defaultPeer.role,
      joinedAt: new Date().toISOString(),
    });
    this.ticketViewers.set(ticketId, viewersMap);
    this.safeBroadcastPresence(ticketId);

    const ttlSeconds = SIMULATED_COLLISION_TTL_SECONDS;
    const timer = setTimeout(() => {
      this.collisionTimers.delete(ticketId);
      const currentMap = this.ticketViewers.get(ticketId);
      if (currentMap && currentMap.delete(syntheticSocketId)) {
        if (currentMap.size === 0) {
          this.ticketViewers.delete(ticketId);
        }
        this.safeBroadcastPresence(ticketId);
      }
    }, ttlSeconds * 1000);

    if (typeof timer.unref === 'function') {
      timer.unref();
    }
    this.collisionTimers.set(ticketId, timer);

    return { ticketId, viewerName, ttlSeconds };
  }

  /**
   * Clears all synthetic collision viewers injected by live demo simulations
   * and broadcasts updated presence to affected ticket rooms.
   */
  clearSimulatedCollisions(): void {
    for (const timer of this.collisionTimers.values()) {
      clearTimeout(timer);
    }
    this.collisionTimers.clear();

    const affectedTickets: string[] = [];

    for (const [ticketId, viewersMap] of this.ticketViewers.entries()) {
      let removed = false;
      for (const socketId of Array.from(viewersMap.keys())) {
        if (socketId.startsWith('sim-collision-')) {
          viewersMap.delete(socketId);
          removed = true;
        }
      }

      if (removed) {
        if (viewersMap.size === 0) {
          this.ticketViewers.delete(ticketId);
        }
        affectedTickets.push(ticketId);
      }
    }

    for (const ticketId of affectedTickets) {
      this.safeBroadcastPresence(ticketId);
    }
  }

  broadcastDomainEvent(envelope: RealtimeEnvelope) {
    if (!this.server) return;

    const hasUserFilter = Boolean(
      envelope.recipientUserIds && envelope.recipientUserIds.length > 0,
    );
    const hasRoleFilter = Boolean(
      envelope.recipientRoles && envelope.recipientRoles.length > 0,
    );

    if (!hasUserFilter && !hasRoleFilter) {
      this.server.to('authenticated').emit('event', envelope);
      return;
    }

    // Collect all target rooms into a deduplicated set and dispatch once
    // so Socket.IO deduplicates recipient sockets across rooms automatically
    const targetRooms = new Set<string>();

    if (hasUserFilter) {
      for (const userId of envelope.recipientUserIds!) {
        targetRooms.add(`user:${userId}`);
      }
    }

    if (hasRoleFilter) {
      for (const role of envelope.recipientRoles!) {
        targetRooms.add(`role:${role}`);
      }
    }

    if (targetRooms.size > 0) {
      this.server.to(Array.from(targetRooms)).emit('event', envelope);
    }
  }
}
