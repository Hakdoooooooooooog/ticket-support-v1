export const REALTIME_NAMESPACE = '/realtime';

export const SOCKET_EVENTS = {
  TICKET_VIEW: 'ticket:view',
  TICKET_LEAVE: 'ticket:leave',
  TICKET_TYPING: 'ticket:typing',
  TICKET_PRESENCE: 'ticket:presence',
  DOMAIN_EVENT: 'event',
  AUTH_ERROR: 'auth_error',
} as const;

export const REALTIME_ROOMS = {
  AUTHENTICATED: 'authenticated',
  USER_PREFIX: 'user:',
  ROLE_PREFIX: 'role:',
  TICKET_PREFIX: 'ticket:',
} as const;

export const REALTIME_HEARTBEAT_INTERVAL_MS = 25_000;
export const SIMULATED_COLLISION_TTL_SECONDS = 20;
