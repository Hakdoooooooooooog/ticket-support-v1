import { io, Socket } from 'socket.io-client';
import { API_BASE_URL } from './constants';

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
  const origin = API_BASE_URL.replace(/\/api$/, '').replace(/\/$/, '');

  socket = io(`${origin}/realtime`, {
    auth: { token },
    query: { token },
    transports: ['websocket', 'polling'],
    withCredentials: true,
    autoConnect: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
  });

  return socket;
}

export function disconnectRealtimeSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
    currentToken = null;
  }
}
