import { Injectable, Logger, Optional, Inject, forwardRef } from '@nestjs/common';
import { Subject, Observable, merge, interval } from 'rxjs';
import { filter, map } from 'rxjs/operators';
import { RealtimeGateway } from './realtime.gateway.js';

export type RealtimeEventType =
  | 'TICKET_CREATED'
  | 'TICKET_UPDATED'
  | 'TICKET_DELETED'
  | 'COMMENT_ADDED'
  | 'CSAT_SUBMITTED'
  | 'NOTIFICATION'
  | 'EMAIL_DELIVERY_UPDATED'
  | 'INCIDENT_BANNER_CHANGED'
  | 'HEARTBEAT';

export interface RealtimeEnvelope {
  type: RealtimeEventType;
  payload: any;
  recipientUserIds?: string[];
  recipientRoles?: Array<'ADMIN' | 'AGENT' | 'CUSTOMER'>;
  timestamp: string;
}

export interface StreamUserContext {
  id: string;
  role: 'ADMIN' | 'AGENT' | 'CUSTOMER';
  email?: string;
  fullName?: string;
}

@Injectable()
export class RealtimeService {
  private readonly logger = new Logger(RealtimeService.name);
  private readonly eventBus$ = new Subject<RealtimeEnvelope>();

  constructor(
    @Optional()
    @Inject(forwardRef(() => RealtimeGateway))
    private readonly realtimeGateway?: RealtimeGateway,
  ) {}

  /**
   * Broadcast a domain event across active WebSocket client rooms.
   */
  emit(event: Omit<RealtimeEnvelope, 'timestamp'>): void {
    const envelope: RealtimeEnvelope = {
      ...event,
      timestamp: new Date().toISOString(),
    };

    this.eventBus$.next(envelope);

    if (this.realtimeGateway) {
      try {
        this.realtimeGateway.broadcastDomainEvent(envelope);
      } catch (err) {
        this.logger.error(`Failed to broadcast event via WebSocket gateway: ${err}`);
      }
    }
  }

  async isUserViewingTicket(userId: string, ticketId: string): Promise<boolean> {
    if (!userId || !ticketId || !this.realtimeGateway) {
      return false;
    }
    try {
      return this.realtimeGateway.isUserViewingTicket(userId, ticketId);
    } catch {
      return false;
    }
  }

  async isUserOnline(userId: string): Promise<boolean> {
    if (!userId || !this.realtimeGateway) {
      return false;
    }
    try {
      return await this.realtimeGateway.isUserOnline(userId);
    } catch {
      return false;
    }
  }

  /**
   * Generates a filtered MessageEvent stream (retained for backward test compatibility).
   */
  getUserStream(user: StreamUserContext): Observable<any> {
    const userEvents$ = this.eventBus$.pipe(
      filter((envelope) => this.shouldDeliverToUser(envelope, user)),
      map((envelope) => ({
        data: JSON.stringify(envelope),
      })),
    );

    const heartbeat$ = interval(25000).pipe(
      map(() => ({
        data: JSON.stringify({
          type: 'HEARTBEAT',
          timestamp: new Date().toISOString(),
        }),
      })),
    );

    return merge(userEvents$, heartbeat$);
  }

  /**
   * Enforces role and recipient constraints to ensure zero cross-customer data leakage.
   */
  private shouldDeliverToUser(
    envelope: RealtimeEnvelope,
    user: StreamUserContext,
  ): boolean {
    const hasUserFilter = Boolean(
      envelope.recipientUserIds && envelope.recipientUserIds.length > 0,
    );
    const hasRoleFilter = Boolean(
      envelope.recipientRoles && envelope.recipientRoles.length > 0,
    );

    if (hasUserFilter || hasRoleFilter) {
      const matchUser =
        hasUserFilter && envelope.recipientUserIds!.includes(user.id);
      const matchRole =
        hasRoleFilter && envelope.recipientRoles!.includes(user.role);
      return Boolean(matchUser || matchRole);
    }

    return false;
  }
}
