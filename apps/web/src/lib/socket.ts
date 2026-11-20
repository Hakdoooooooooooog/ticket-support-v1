import { io, Socket } from 'socket.io-client';
import { getWsBaseUrl } from '@constants/env.constants';
import { REALTIME_NAMESPACE, SOCKET_RECONNECT_CONFIG } from '@constants/network.constants';

let socket: Socket | null = null;
let currentToken: string | null = null;

export function getRealtimeSocket(token: string): Socket {
  if (socket && currentToken === token) {
    if (!socket.connected) {
      socket.connect();
    }
    return socket;
  }

  if (socket && currentToken !== token) {
    socket.disconnect();
    socket = null;
  }

  currentToken = token;
  const origin = getWsBaseUrl();

  socket = io(`${origin}${REALTIME_NAMESPACE}`, {
    auth: { token },
    // Polling-first: the HTTP handshake succeeds behind edge proxies, then upgrades to WebSocket
    transports: ['polling', 'websocket'],
    upgrade: true,
    rememberUpgrade: true,
    withCredentials: true,
    autoConnect: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: SOCKET_RECONNECT_CONFIG.DELAY_MS,
    reconnectionDelayMax: SOCKET_RECONNECT_CONFIG.DELAY_MAX_MS,
  });

  return socket;
}

export function updateRealtimeSocketToken(nextToken: string): void {
  if (!socket || !nextToken) return;
  currentToken = nextToken;
  socket.auth = { token: nextToken };
}

export function disconnectRealtimeSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
    currentToken = null;
  }
}
