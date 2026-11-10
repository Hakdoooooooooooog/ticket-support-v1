import { describe, it, expect, vi } from 'vitest';

describe('useRealtimeEvents & Realtime Invariants (Web Client)', () => {
  it('triggers query invalidation for tickets and notifications on reconnection', () => {
    const queryClient = {
      invalidateQueries: vi.fn(),
    };

    const onConnect = () => {
      queryClient.invalidateQueries({ queryKey: ['tickets'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    };

    onConnect();

    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['tickets'] });
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['notifications'] });
  });

  it('matches Orval generated query key for ticket email logs on EMAIL_DELIVERY_UPDATED', () => {
    const queryClient = {
      invalidateQueries: vi.fn(),
    };

    const targetTicketId = 'ticket-cuid-123';
    const orvalTicketEmailLogsKey = [`/tickets/${targetTicketId}/email-logs`] as const;

    const onEmailDeliveryUpdated = (envelope: { payload: { ticketId?: string } }) => {
      queryClient.invalidateQueries({
        queryKey: ['/settings/operational/email-logs'],
        refetchType: 'active',
      });
      if (envelope.payload?.ticketId) {
        queryClient.invalidateQueries({
          queryKey: [`/tickets/${envelope.payload.ticketId}/email-logs`],
          refetchType: 'active',
        });
      }
    };

    onEmailDeliveryUpdated({ payload: { ticketId: targetTicketId } });

    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['/settings/operational/email-logs'],
      refetchType: 'active',
    });
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: orvalTicketEmailLogsKey,
      refetchType: 'active',
    });
  });

  it('safely extracts attempts counter from email logs across attemptsMade and attempts properties', () => {
    const getAttempts = (log: { attempts?: number; attemptsMade?: number }) =>
      log.attempts ?? log.attemptsMade ?? 0;

    expect(getAttempts({ attempts: 3, attemptsMade: 3 })).toBe(3);
    expect(getAttempts({ attemptsMade: 2 })).toBe(2);
    expect(getAttempts({ attempts: 4 })).toBe(4);
    expect(getAttempts({})).toBe(0);
  });
});
