'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@store/auth.store';
import { getRealtimeSocket, updateRealtimeSocketToken } from '@lib/socket';
import { refreshSessionSingleFlight } from '@lib/api-client';
import { useConnectivityStore } from '@lib/http-transport';
import { SOCKET_AUTH_RECOVERY_COOLDOWN_MS, SOCKET_EVENTS } from '@constants/network.constants';
import { useState, useRef, useEffect } from 'react';
import type { Socket } from 'socket.io-client';

export type RealtimeStatus = 'connected' | 'connecting' | 'disconnected';

export interface RealtimeMessage {
  type:
    | 'TICKET_CREATED'
    | 'TICKET_UPDATED'
    | 'TICKET_DELETED'
    | 'COMMENT_ADDED'
    | 'CSAT_SUBMITTED'
    | 'NOTIFICATION'
    | 'EMAIL_DELIVERY_UPDATED'
    | 'INCIDENT_BANNER_CHANGED'
    | 'DISCORD_SANDBOX_UPDATED'
    | 'HEARTBEAT';
  payload: any;
  timestamp: string;
}

export interface UseRealtimeEventsOptions {
  onTicketCreated?: (payload: any) => void;
  onTicketUpdated?: (payload: any) => void;
  onTicketDeleted?: (payload: any) => void;
  onCommentAdded?: (payload: any) => void;
  onCsatSubmitted?: (payload: any) => void;
  onNotification?: (payload: any) => void;
  onEmailDeliveryUpdated?: (payload: any) => void;
  onIncidentBannerChanged?: (payload: any) => void;
  onDiscordSandboxUpdated?: (payload: any) => void;
}

let activeConsumers = 0;
let lastConnectInvalidationAt = 0;
let refreshingSocketToken = false;
let lastAuthRecoveryAt = 0;

/**
 * Hook for consuming the WebSocket live event stream.
 * Ref-counts active consumers so unmounting one listener never flips connectivity
 * status while other workspace components remain subscribed.
 */
export function useRealtimeEvents(options: UseRealtimeEventsOptions = {}) {
  const queryClient = useQueryClient();
  const accessToken = useAuthStore((s) => s.accessToken);
  // Start in 'connecting' when a session exists so badges never flash "Offline" before the handshake
  const [status, setStatus] = useState<RealtimeStatus>(() =>
    accessToken ? 'connecting' : 'disconnected',
  );
  const [lastEvent, setLastEvent] = useState<RealtimeMessage | null>(null);

  const optionsRef = useRef(options);
  useEffect(() => {
    optionsRef.current = options;
  });

  useEffect(() => {
    if (!accessToken || typeof window === 'undefined') {
      setStatus('disconnected');
      if (activeConsumers === 0) {
        useConnectivityStore.getState().setRealtimeActive(false);
      }
      return;
    }

    activeConsumers += 1;
    setStatus('connecting');
    const socket: Socket = getRealtimeSocket(accessToken);

    const onConnect = () => {
      setStatus('connected');
      useConnectivityStore.getState().setRealtimeActive(true);
      const now = Date.now();
      if (now - lastConnectInvalidationAt > 3_000) {
        lastConnectInvalidationAt = now;
        queryClient.invalidateQueries({ queryKey: ['tickets'] });
        queryClient.invalidateQueries({ queryKey: ['notifications'] });
      }
    };

    const recoverSocketSession = () => {
      const now = Date.now();
      if (
        refreshingSocketToken ||
        now - lastAuthRecoveryAt < SOCKET_AUTH_RECOVERY_COOLDOWN_MS
      ) {
        return;
      }
      refreshingSocketToken = true;
      lastAuthRecoveryAt = now;
      setStatus('connecting');
      void refreshSessionSingleFlight()
        .then((res) => {
          if (res?.accessToken) {
            updateRealtimeSocketToken(res.accessToken);
            socket.connect();
          } else {
            setStatus('disconnected');
          }
        })
        .catch(() => setStatus('disconnected'))
        .finally(() => {
          refreshingSocketToken = false;
        });
    };

    const onDisconnect = (reason?: string) => {
      useConnectivityStore.getState().setRealtimeActive(false);
      // Server-initiated disconnects (handshake auth rejection, token expiry) disable
      // Socket.IO auto-reconnect, so refresh the session and reconnect explicitly.
      if (reason === 'io server disconnect') {
        recoverSocketSession();
      }
      setStatus(refreshingSocketToken ? 'connecting' : 'disconnected');
    };

    const onConnectError = (err: Error) => {
      setStatus('disconnected');
      useConnectivityStore.getState().setRealtimeActive(false);

      const isAuthFailure = /jwt|token|auth|unauthorized|expired/i.test(err?.message || '');
      if (isAuthFailure) {
        recoverSocketSession();
      }
    };

    const onAuthError = () => {
      recoverSocketSession();
    };

    const onEvent = (envelope: RealtimeMessage) => {
      setLastEvent(envelope);

      if (envelope.type === 'HEARTBEAT') {
        return;
      }

      switch (envelope.type) {
        case 'TICKET_CREATED': {
          queryClient.invalidateQueries({ queryKey: ['tickets'] });
          optionsRef.current.onTicketCreated?.(envelope.payload);
          break;
        }

        case 'TICKET_UPDATED': {
          queryClient.invalidateQueries({ queryKey: ['tickets'] });
          const targetTicketId =
            envelope.payload?.ticketId || envelope.payload?.id;
          if (targetTicketId) {
            queryClient.invalidateQueries({
              queryKey: ['ticket', targetTicketId],
            });
          }
          optionsRef.current.onTicketUpdated?.(envelope.payload);
          break;
        }

        case 'COMMENT_ADDED': {
          queryClient.invalidateQueries({ queryKey: ['tickets'] });
          const targetTicketId =
            envelope.payload?.ticketId || envelope.payload?.id;
          if (targetTicketId) {
            queryClient.invalidateQueries({
              queryKey: ['ticket', targetTicketId],
            });
          }
          optionsRef.current.onCommentAdded?.(envelope.payload);
          break;
        }

        case 'CSAT_SUBMITTED': {
          queryClient.invalidateQueries({ queryKey: ['tickets'] });
          optionsRef.current.onCsatSubmitted?.(envelope.payload);
          break;
        }

        case 'TICKET_DELETED': {
          queryClient.invalidateQueries({ queryKey: ['tickets'] });
          const targetTicketId =
            envelope.payload?.ticketId || envelope.payload?.id;
          if (targetTicketId) {
            queryClient.invalidateQueries({
              queryKey: ['ticket', targetTicketId],
            });
          }
          optionsRef.current.onTicketDeleted?.(envelope.payload);
          break;
        }

        case 'NOTIFICATION': {
          queryClient.invalidateQueries({ queryKey: ['notifications'] });
          optionsRef.current.onNotification?.(envelope.payload);
          break;
        }

        case 'EMAIL_DELIVERY_UPDATED': {
          queryClient.invalidateQueries({
            queryKey: ['/settings/operational/email-logs'],
            refetchType: 'active',
          });
          const targetTicketId = envelope.payload?.ticketId;
          if (targetTicketId) {
            queryClient.invalidateQueries({
              queryKey: [`/tickets/${targetTicketId}/email-logs`],
              refetchType: 'active',
            });
          }
          optionsRef.current.onEmailDeliveryUpdated?.(envelope.payload);
          break;
        }

        case 'INCIDENT_BANNER_CHANGED': {
          queryClient.invalidateQueries({ queryKey: ['incident-banners'] });
          queryClient.invalidateQueries({ queryKey: ['/incident-banners/active'] });
          optionsRef.current.onIncidentBannerChanged?.(envelope.payload);
          break;
        }

        case 'DISCORD_SANDBOX_UPDATED': {
          queryClient.invalidateQueries({
            queryKey: ['/settings/operational/discord-sandbox'],
            refetchType: 'active',
          });
          optionsRef.current.onDiscordSandboxUpdated?.(envelope.payload);
          break;
        }
      }
    };

    if (socket.connected) {
      setStatus('connected');
      useConnectivityStore.getState().setRealtimeActive(true);
    }

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onConnectError);
    socket.on(SOCKET_EVENTS.AUTH_ERROR, onAuthError);
    socket.on(SOCKET_EVENTS.DOMAIN_EVENT, onEvent);

    return () => {
      activeConsumers = Math.max(0, activeConsumers - 1);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onConnectError);
      socket.off(SOCKET_EVENTS.AUTH_ERROR, onAuthError);
      socket.off(SOCKET_EVENTS.DOMAIN_EVENT, onEvent);
      if (activeConsumers === 0) {
        useConnectivityStore.getState().setRealtimeActive(false);
      }
    };
  }, [accessToken, queryClient]);

  return {
    status,
    isConnected: status === 'connected',
    isConnecting: status === 'connecting',
    isDisconnected: status === 'disconnected',
    lastEvent,
  };
}
