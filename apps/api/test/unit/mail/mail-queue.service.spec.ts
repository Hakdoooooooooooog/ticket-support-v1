import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { MailQueueService } from '../../../src/mail/mail-queue.service.js';
import { PrismaService } from '../../../src/database/prisma.service.js';
import { MailService } from '../../../src/mail/mail.service.js';

describe('MailQueueService (BullMQ Outbox, Error Classification & Retry)', () => {
  let service: MailQueueService;
  let mockPrisma: any;
  let mockMailService: any;
  let mockQueue: any;
  let mockRealtimeService: any;
  let mockAuditService: any;

  beforeEach(() => {
    mockPrisma = {
      emailDeliveryLog: {
        create: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
        findUnique: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn(),
        deleteMany: vi.fn(),
      },
      ticket: {
        findUnique: vi.fn().mockResolvedValue(null),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };

    mockMailService = {
      getSmtpConfig: vi.fn().mockResolvedValue({
        smtpEnabled: true,
        emailTemplates: {},
      }),
      sendMail: vi.fn().mockResolvedValue({
        success: true,
        transport: 'smtp',
        messageId: 'msg-001',
      }),
    };

    mockQueue = {
      add: vi.fn().mockResolvedValue({ id: 'bullmq-job-1' }),
    };

    mockRealtimeService = {
      emit: vi.fn(),
      isUserOnline: vi.fn().mockResolvedValue(false),
      isUserViewingTicket: vi.fn().mockResolvedValue(false),
    };

    mockAuditService = {
      recordEntry: vi.fn().mockResolvedValue(undefined),
    };

    service = new MailQueueService(
      mockPrisma as unknown as PrismaService,
      mockMailService as unknown as MailService,
      mockQueue,
      mockRealtimeService,
      mockAuditService,
    );
  });

  describe('classifyEmailError', () => {
    it('classifies hard bounces and permanent recipient errors as non-retryable', () => {
      expect(service.classifyEmailError({ responseCode: 550, message: 'Mailbox not found' })).toEqual({
        isRetryable: false,
        reason: 'Mailbox not found',
      });

      expect(service.classifyEmailError(new Error('Recipient address rejected: user not found'))).toEqual({
        isRetryable: false,
        reason: 'Recipient address rejected: user not found',
      });

      expect(service.classifyEmailError(new Error('Configured SMTP host is blocked in production to protect internal network'))).toEqual({
        isRetryable: false,
        reason: 'Configured SMTP host is blocked in production to protect internal network',
      });
    });

    it('classifies temporary errors and timeouts as retryable', () => {
      expect(service.classifyEmailError(new Error('Connection timed out after 5000ms'))).toEqual({
        isRetryable: true,
        reason: 'Connection timed out after 5000ms',
      });

      expect(service.classifyEmailError({ code: 'ECONNRESET', message: 'socket hang up' })).toEqual({
        isRetryable: true,
        reason: 'socket hang up',
      });

      expect(service.classifyEmailError({ responseCode: 452, message: '452 4.2.2 Mailbox full' })).toEqual({
        isRetryable: true,
        reason: '452 4.2.2 Mailbox full',
      });
    });
  });

  describe('enqueueEmail', () => {
    it('creates an outbox record with QUEUED status and adds job to BullMQ queue', async () => {
      const mockCreatedLog = {
        id: 'log-123',
        recipientEmail: 'agent@company.com',
        templateKey: 'TICKET_CREATED',
        subject: '[#TICK-10] New Support Incident',
        status: 'QUEUED',
        isRetryable: true,
        attemptsMade: 0,
        maxAttempts: 5,
        ticketId: 'tick-10',
      };

      mockPrisma.emailDeliveryLog.create.mockResolvedValue(mockCreatedLog);
      mockPrisma.emailDeliveryLog.update.mockResolvedValue({
        ...mockCreatedLog,
        jobId: 'bullmq-job-1',
      });

      const result = await service.enqueueEmail({
        recipientEmail: 'agent@company.com',
        templateKey: 'TICKET_CREATED',
        ticketId: 'tick-10',
        variables: {
          ticketId: 'TICK-10',
          ticketTitle: 'New Support Incident',
          recipientName: 'Agent Cooper',
        },
      });

      expect(result).toBeDefined();
      expect(result?.id).toBe('log-123');
      expect(mockPrisma.emailDeliveryLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            recipientEmail: 'agent@company.com',
            templateKey: 'TICKET_CREATED',
            status: 'QUEUED',
          }),
        }),
      );

      expect(mockQueue.add).toHaveBeenCalledWith(
        'send-email',
        { logId: 'log-123' },
        expect.objectContaining({
          attempts: 5,
          backoff: { type: 'exponential', delay: 3000 },
        }),
      );

      expect(mockPrisma.emailDeliveryLog.update).toHaveBeenCalledWith({
        where: { id: 'log-123' },
        data: { jobId: 'bullmq-job-1' },
      });

      expect(mockRealtimeService.emit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'EMAIL_DELIVERY_UPDATED',
          payload: expect.objectContaining({
            status: 'QUEUED',
            recipientEmail: 'agent@company.com',
          }),
        }),
      );
    });

    it('falls back to direct dispatch if BullMQ is offline or throws', async () => {
      mockQueue.add.mockRejectedValue(new Error('Redis connection lost'));
      const mockCreatedLog = {
        id: 'log-direct-1',
        recipientEmail: 'customer@company.com',
        templateKey: 'TICKET_STATUS_CHANGED',
        subject: 'Status changed',
        status: 'QUEUED',
        isRetryable: true,
        ticketId: 'tick-20',
      };
      mockPrisma.emailDeliveryLog.create.mockResolvedValue(mockCreatedLog);
      mockPrisma.emailDeliveryLog.findUnique.mockResolvedValue(mockCreatedLog);
      mockPrisma.emailDeliveryLog.update.mockResolvedValue({
        ...mockCreatedLog,
        status: 'SENT',
      });

      const result = await service.enqueueEmail({
        recipientEmail: 'customer@company.com',
        templateKey: 'TICKET_STATUS_CHANGED',
        variables: { ticketTitle: 'Hardware issue' },
      });

      expect(result).toBeDefined();
      expect(mockMailService.sendMail).toHaveBeenCalled();
    });

    it('debounces ticket status/assignment updates with BullMQ deduplication and suppresses prior QUEUED logs', async () => {
      const mockCreatedLog = {
        id: 'log-new',
        recipientEmail: 'customer@company.com',
        templateKey: 'TICKET_STATUS_CHANGED',
        subject: 'Status changed',
        status: 'QUEUED',
        isRetryable: true,
        ticketId: 'tick-debounce-1',
      };
      mockPrisma.emailDeliveryLog.create.mockResolvedValue(mockCreatedLog);
      mockPrisma.emailDeliveryLog.findMany
        .mockResolvedValueOnce([
          { variables: { messageSnippet: 'First reply' } },
          { variables: { messageSnippet: 'Second reply' } },
        ])
        .mockResolvedValueOnce([{ id: 'log-old' }]);
      mockPrisma.emailDeliveryLog.updateMany.mockResolvedValueOnce({ count: 1 });
      mockPrisma.emailDeliveryLog.update.mockResolvedValue({
        ...mockCreatedLog,
        jobId: 'bullmq-job-1',
      });

      await service.enqueueEmail({
        recipientEmail: 'customer@company.com',
        templateKey: 'TICKET_NOTE_POSTED',
        ticketId: 'tick-debounce-1',
        notificationId: 'notif-coalesced-1',
        variables: {
          ticketId: '7V55OZ',
          ticketTitle: 'VPN issue',
          actorName: 'Alex Rivera',
          messageSnippet: 'Latest reply',
        },
      });

      expect(mockPrisma.emailDeliveryLog.updateMany).toHaveBeenCalledWith({
        where: { notificationId: 'notif-coalesced-1' },
        data: { notificationId: null },
      });

      expect(mockPrisma.emailDeliveryLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            subject: '[7V55OZ] 3 New Replies: VPN issue',
            variables: expect.objectContaining({
              bundledCount: 3,
              bundledSnippets: ['First reply', 'Second reply', 'Latest reply'],
              rawSnippet: 'Latest reply',
            }),
          }),
        }),
      );

      expect(mockPrisma.emailDeliveryLog.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['log-old'] } },
        data: {
          status: 'SUPPRESSED',
          jobId: null,
          notificationId: null,
          lastError: 'Superseded by newer update',
        },
      });

      expect(mockRealtimeService.emit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'EMAIL_DELIVERY_UPDATED',
          payload: expect.objectContaining({
            logId: 'log-old',
            status: 'SUPPRESSED',
            error: 'Superseded by newer update',
          }),
        }),
      );

      expect(mockQueue.add).toHaveBeenCalledWith(
        'send-email',
        { logId: 'log-new' },
        expect.objectContaining({
          delay: 45000,
          deduplication: {
            id: 'ticket-email:tick-debounce-1:customer@company.com:TICKET_NOTE_POSTED',
            ttl: 45000,
            extend: true,
            replace: true,
          },
        }),
      );
    });

    it('caps bundledSnippets at 5 and tracks bundledOmittedCount for large bursts', async () => {
      const mockCreatedLog = {
        id: 'log-burst-7',
        recipientEmail: 'customer@company.com',
        templateKey: 'TICKET_NOTE_POSTED',
        subject: '[7V55OZ] 7 New Replies: VPN issue',
        status: 'QUEUED',
        isRetryable: true,
        ticketId: 'tick-burst',
      };
      mockPrisma.emailDeliveryLog.findMany
        .mockResolvedValueOnce([
          { variables: { rawSnippet: 'Msg 1' } },
          { variables: { rawSnippet: 'Msg 2' } },
          { variables: { rawSnippet: 'Msg 3' } },
          { variables: { rawSnippet: 'Msg 4' } },
          { variables: { rawSnippet: 'Msg 5' } },
          { variables: { rawSnippet: 'Msg 6' } },
        ])
        .mockResolvedValueOnce([]);
      mockPrisma.emailDeliveryLog.create.mockResolvedValue(mockCreatedLog);
      mockPrisma.emailDeliveryLog.update.mockResolvedValue(mockCreatedLog);

      await service.enqueueEmail({
        recipientEmail: 'customer@company.com',
        templateKey: 'TICKET_NOTE_POSTED',
        ticketId: 'tick-burst',
        notificationId: 'notif-burst',
        variables: {
          ticketId: '7V55OZ',
          ticketTitle: 'VPN issue',
          actorName: 'Alex Rivera',
          messageSnippet: 'Msg 7',
        },
      });

      expect(mockPrisma.emailDeliveryLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            variables: expect.objectContaining({
              bundledCount: 7,
              bundledOmittedCount: 2,
              bundledSnippets: ['Msg 3', 'Msg 4', 'Msg 5', 'Msg 6', 'Msg 7'],
            }),
          }),
        }),
      );
    });
  });

  describe('listDeliveryLogs', () => {
    it('returns filtered logs, pagination, and KPI delivery stats with attempts mapped', async () => {
      const mockLogs = [
        { id: 'log-1', status: 'SENT', recipientEmail: 'alice@company.com', attemptsMade: 1 },
        { id: 'log-2', status: 'FAILED', recipientEmail: 'bob@company.com', attemptsMade: 5 },
      ];

      mockPrisma.emailDeliveryLog.findMany.mockResolvedValue(mockLogs);
      mockPrisma.emailDeliveryLog.count
        .mockResolvedValueOnce(2) // total filtered
        .mockResolvedValueOnce(10) // sent
        .mockResolvedValueOnce(2) // retrying
        .mockResolvedValueOnce(1) // failed retryable
        .mockResolvedValueOnce(1) // failed permanent
        .mockResolvedValueOnce(4); // suppressed

      const result = await service.listDeliveryLogs({ status: 'ALL', limit: 20, offset: 0 });

      expect(result.items).toHaveLength(2);
      expect((result.items[0] as any).attempts).toBe(1);
      expect((result.items[1] as any).attempts).toBe(5);
      expect(result.total).toBe(2);
      expect(result.summary).toEqual({
        sentCount: 10,
        retryingCount: 2,
        failedRetryableCount: 1,
        failedPermanentCount: 1,
        totalFailedCount: 2,
        suppressedCount: 4,
      });
    });

    it('maps attempts field on getTicketDeliveryLogs', async () => {
      const mockLogs = [
        { id: 'log-t1', ticketId: 'tick-1', status: 'SENT', attemptsMade: 2 },
      ];
      mockPrisma.emailDeliveryLog.findMany.mockResolvedValue(mockLogs);

      const logs = await service.getTicketDeliveryLogs('tick-1');
      expect(logs).toHaveLength(1);
      expect((logs[0] as any).attempts).toBe(2);
    });
  });

  describe('retrySingleDelivery & replayFailedDeliveries', () => {
    it('throws NotFoundException when retrying a non-existent log', async () => {
      mockPrisma.emailDeliveryLog.findUnique.mockResolvedValue(null);

      await expect(service.retrySingleDelivery('non-existent')).rejects.toThrow(NotFoundException);
    });

    it('resets a delivery log and re-enqueues it to BullMQ', async () => {
      const mockLog = {
        id: 'log-retry-1',
        status: 'FAILED',
        isRetryable: true,
        recipientEmail: 'valid@example.com',
        attemptsMade: 5,
      };
      mockPrisma.emailDeliveryLog.findUnique.mockResolvedValue(mockLog);
      mockPrisma.emailDeliveryLog.update.mockResolvedValue({
        ...mockLog,
        status: 'QUEUED',
        attemptsMade: 0,
      });

      const result = await service.retrySingleDelivery('log-retry-1');

      expect(result.status).toBe('QUEUED');
      expect(result.attemptsMade).toBe(0);
      expect(mockQueue.add).toHaveBeenCalledWith(
        'send-email',
        { logId: 'log-retry-1' },
        expect.any(Object),
      );
    });

    it('replays all failed retryable emails via replayFailedDeliveries', async () => {
      mockPrisma.emailDeliveryLog.findMany.mockResolvedValue([
        { id: 'f-1', status: 'FAILED', isRetryable: true },
        { id: 'f-2', status: 'FAILED', isRetryable: true },
      ]);
      mockPrisma.emailDeliveryLog.update.mockResolvedValue({ status: 'QUEUED' });

      const result = await service.replayFailedDeliveries('MANUAL_TEST');

      expect(result.count).toBe(2);
      expect(mockQueue.add).toHaveBeenCalledTimes(2);
    });
  });

  describe('pruneOldDeliveryLogs', () => {
    it('deletes delivered/suppressed logs older than 7d and failed logs older than 30d', async () => {
      mockPrisma.emailDeliveryLog.deleteMany
        .mockResolvedValueOnce({ count: 12 })
        .mockResolvedValueOnce({ count: 3 });

      await service.pruneOldDeliveryLogs();

      expect(mockPrisma.emailDeliveryLog.deleteMany).toHaveBeenCalledTimes(2);
    });
  });

  describe('shouldSuppressForOnlineUser & direct fallback online suppression', () => {
    it('returns true for debounced ticket update templates when recipient is viewing that ticket', async () => {
      mockRealtimeService.isUserViewingTicket.mockResolvedValue(true);

      await expect(service.shouldSuppressForOnlineUser('user-1', 'TICKET_NOTE_POSTED', 'ticket-1')).resolves.toBe(true);
      await expect(service.shouldSuppressForOnlineUser('user-1', 'TICKET_STATUS_CHANGED', 'ticket-1')).resolves.toBe(true);
      await expect(service.shouldSuppressForOnlineUser('user-1', 'TICKET_ASSIGNED', 'ticket-1')).resolves.toBe(true);
      await expect(service.shouldSuppressForOnlineUser('user-1', 'TICKET_FOLLOW_UP_REQUESTED', 'ticket-1')).resolves.toBe(true);
      await expect(service.shouldSuppressForOnlineUser('user-1', 'TICKET_CUSTOMER_AMENDED', 'ticket-1')).resolves.toBe(true);
    });

    it('returns false for non-debounced templates even when recipient is viewing the ticket', async () => {
      mockRealtimeService.isUserViewingTicket.mockResolvedValue(true);

      await expect(service.shouldSuppressForOnlineUser('user-1', 'VERIFICATION_CODE', 'ticket-1')).resolves.toBe(false);
      await expect(service.shouldSuppressForOnlineUser('user-1', 'SLA_BREACHED', 'ticket-1')).resolves.toBe(false);
      await expect(service.shouldSuppressForOnlineUser('user-1', 'TICKET_CREATED', 'ticket-1')).resolves.toBe(false);
      expect(mockRealtimeService.isUserViewingTicket).not.toHaveBeenCalled();
    });

    it('returns false when userId or ticketId is missing or user is not viewing the ticket', async () => {
      mockRealtimeService.isUserOnline.mockResolvedValue(true);
      mockRealtimeService.isUserViewingTicket.mockResolvedValue(false);

      await expect(service.shouldSuppressForOnlineUser(null, 'TICKET_NOTE_POSTED', 'ticket-1')).resolves.toBe(false);
      await expect(service.shouldSuppressForOnlineUser('user-1', 'TICKET_NOTE_POSTED', null)).resolves.toBe(false);
      await expect(service.shouldSuppressForOnlineUser('user-1', 'TICKET_NOTE_POSTED', 'ticket-1')).resolves.toBe(false);
    });

    it('suppresses direct fallback delivery when user is actively viewing the ticket', async () => {
      const directService = new MailQueueService(
        mockPrisma as unknown as PrismaService,
        mockMailService as unknown as MailService,
        undefined,
        mockRealtimeService,
        mockAuditService,
      );

      mockRealtimeService.isUserViewingTicket.mockResolvedValue(true);
      mockPrisma.emailDeliveryLog.findUnique.mockResolvedValue({
        id: 'log-direct-1',
        userId: 'user-online-1',
        ticketId: 'ticket-1',
        templateKey: 'TICKET_STATUS_CHANGED',
        recipientEmail: 'agent@example.com',
        subject: 'Status updated',
        text: 'Status changed',
        html: '<p>Status changed</p>',
      });

      await (directService as any).processDirectly('log-direct-1');

      expect(mockMailService.sendMail).not.toHaveBeenCalled();
      expect(mockPrisma.emailDeliveryLog.update).toHaveBeenCalledWith({
        where: { id: 'log-direct-1' },
        data: {
          status: 'SUPPRESSED',
          lastError: 'Recipient active online',
          jobId: null,
          nextRetryAt: null,
        },
      });
      expect(mockRealtimeService.emit).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'EMAIL_DELIVERY_UPDATED',
          recipientRoles: expect.arrayContaining(['ADMIN']),
          payload: expect.objectContaining({
            logId: 'log-direct-1',
            status: 'SUPPRESSED',
            error: 'Recipient active online',
          }),
        }),
      );
    });
  });
});
