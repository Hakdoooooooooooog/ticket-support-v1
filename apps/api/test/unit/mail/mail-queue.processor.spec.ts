import { describe, it, expect, vi, beforeEach } from 'vitest';
import { UnrecoverableError } from 'bullmq';
import { MailQueueProcessor } from '../../../src/mail/mail-queue.processor.js';
import { PrismaService } from '../../../src/database/prisma.service.js';
import { MailService } from '../../../src/mail/mail.service.js';
import { MailQueueService } from '../../../src/mail/mail-queue.service.js';

describe('MailQueueProcessor (BullMQ Worker Host & Error Classification)', () => {
  let processor: MailQueueProcessor;
  let mockPrisma: any;
  let mockMailService: any;
  let mockMailQueueService: any;
  let mockRealtimeService: any;
  let mockAuditService: any;

  beforeEach(() => {
    mockPrisma = {
      emailDeliveryLog: {
        findUnique: vi.fn(),
        update: vi.fn(),
      },
    };

    mockMailService = {
      sendMail: vi.fn(),
    };

    mockMailQueueService = {
      classifyEmailError: vi.fn(),
      shouldSuppressForOnlineUser: vi.fn().mockResolvedValue(false),
    };

    mockRealtimeService = {
      emit: vi.fn(),
    };

    mockAuditService = {
      recordEntry: vi.fn().mockResolvedValue(undefined),
    };

    processor = new MailQueueProcessor(
      mockPrisma as unknown as PrismaService,
      mockMailService as unknown as MailService,
      mockMailQueueService as unknown as MailQueueService,
      mockRealtimeService,
      mockAuditService,
    );
  });

  it('successfully processes a job, sends email, and marks status as SENT', async () => {
    const mockLog = {
      id: 'log-1',
      recipientEmail: 'agent@support.com',
      subject: 'Ticket Assigned',
      text: 'You have been assigned to #1234',
      html: '<p>You have been assigned to #1234</p>',
      ticketId: 'tick-1234',
    };

    mockPrisma.emailDeliveryLog.findUnique.mockResolvedValue(mockLog);
    mockMailService.sendMail.mockResolvedValue({
      success: true,
      transport: 'smtp',
      messageId: 'smtp-out-999',
    });

    const mockJob: any = {
      id: 'job-1',
      data: { logId: 'log-1' },
      attemptsMade: 0,
      opts: { attempts: 5 },
    };

    const result = await processor.process(mockJob);

    expect(result.success).toBe(true);
    expect(mockPrisma.emailDeliveryLog.update).toHaveBeenNthCalledWith(1, {
      where: { id: 'log-1' },
      data: {
        status: 'PROCESSING',
        attemptsMade: 1,
      },
    });

    expect(mockMailService.sendMail).toHaveBeenCalledWith({
      to: 'agent@support.com',
      subject: 'Ticket Assigned',
      text: 'You have been assigned to #1234',
      html: '<p>You have been assigned to #1234</p>',
      strictThrow: true,
    });

    expect(mockPrisma.emailDeliveryLog.update).toHaveBeenNthCalledWith(2, {
      where: { id: 'log-1' },
      data: expect.objectContaining({
        status: 'SENT',
        transport: 'smtp',
        messageId: 'smtp-out-999',
      }),
    });

    expect(mockRealtimeService.emit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'EMAIL_DELIVERY_UPDATED',
        recipientRoles: ['ADMIN', 'AGENT'],
        payload: expect.objectContaining({
          status: 'SENT',
          recipientEmail: 'agent@support.com',
        }),
      }),
    );
  });

  it('scopes realtime update strictly to ADMIN when ticketId is absent or null', async () => {
    const mockLog = {
      id: 'log-no-ticket',
      recipientEmail: 'admin@support.com',
      subject: 'System Outage Notice',
      text: 'Global notification',
      html: '<p>Global notification</p>',
      ticketId: null,
    };

    mockPrisma.emailDeliveryLog.findUnique.mockResolvedValue(mockLog);
    mockMailService.sendMail.mockResolvedValue({
      success: true,
      transport: 'smtp',
      messageId: 'smtp-out-global',
    });

    const mockJob: any = {
      id: 'job-no-ticket',
      data: { logId: 'log-no-ticket' },
      attemptsMade: 0,
      opts: { attempts: 5 },
    };

    await processor.process(mockJob);

    expect(mockRealtimeService.emit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'EMAIL_DELIVERY_UPDATED',
        recipientRoles: ['ADMIN'],
        payload: expect.objectContaining({
          recipientEmail: 'admin@support.com',
        }),
      }),
    );
  });

  it('gracefully exits without sending mail when log row was cascade-deleted before PROCESSING update', async () => {
    const mockLog = {
      id: 'log-deleted',
      recipientEmail: 'test@support.com',
      ticketId: 't-deleted',
    };

    mockPrisma.emailDeliveryLog.findUnique.mockResolvedValue(mockLog);
    // Simulate Prisma throwing P2025 record not found on update
    const p2025Error = new Error('Record to update not found.');
    (p2025Error as any).code = 'P2025';
    mockPrisma.emailDeliveryLog.update.mockRejectedValueOnce(p2025Error);

    const mockJob: any = {
      id: 'job-deleted',
      data: { logId: 'log-deleted' },
      attemptsMade: 0,
      opts: { attempts: 5 },
    };

    const res = await processor.process(mockJob);
    expect(res).toBeUndefined();
    expect(mockMailService.sendMail).not.toHaveBeenCalled();
  });

  it('gracefully completes without throwing when log row was cascade-deleted mid-flight after sendMail', async () => {
    const mockLog = {
      id: 'log-mid-deleted',
      recipientEmail: 'test@support.com',
      ticketId: 't-mid-deleted',
    };

    mockPrisma.emailDeliveryLog.findUnique.mockResolvedValue(mockLog);
    mockMailService.sendMail.mockResolvedValue({
      success: true,
      transport: 'smtp',
      messageId: 'mid-flight-sent',
    });

    // 1st update (PROCESSING) succeeds
    mockPrisma.emailDeliveryLog.update.mockResolvedValueOnce({
      ...mockLog,
      status: 'PROCESSING',
    });
    // 2nd update (SENT) throws P2025 because ticket was deleted during sendMail
    const p2025Error = new Error('Record to update not found.');
    (p2025Error as any).code = 'P2025';
    mockPrisma.emailDeliveryLog.update.mockRejectedValueOnce(p2025Error);

    const mockJob: any = {
      id: 'job-mid-deleted',
      data: { logId: 'log-mid-deleted' },
      attemptsMade: 0,
      opts: { attempts: 5 },
    };

    const result = await processor.process(mockJob);
    expect(result).toEqual(expect.objectContaining({ success: true, messageId: 'mid-flight-sent' }));
  });

  it('throws UnrecoverableError and marks FAILED when a non-retryable hard bounce occurs', async () => {
    const mockLog = {
      id: 'log-hard-bounce',
      recipientEmail: 'invalid-user@invalid-domain.xyz',
      subject: 'Welcome',
      text: 'Welcome',
      ticketId: null,
    };

    mockPrisma.emailDeliveryLog.findUnique.mockResolvedValue(mockLog);
    mockMailService.sendMail.mockRejectedValue(new Error('550 5.1.1 User unknown'));
    mockMailQueueService.classifyEmailError.mockReturnValue({
      isRetryable: false,
      reason: '550 5.1.1 User unknown',
    });

    const mockJob: any = {
      id: 'job-bounce',
      data: { logId: 'log-hard-bounce' },
      attemptsMade: 0,
      opts: { attempts: 5 },
    };

    await expect(processor.process(mockJob)).rejects.toThrow(UnrecoverableError);

    expect(mockPrisma.emailDeliveryLog.update).toHaveBeenLastCalledWith({
      where: { id: 'log-hard-bounce' },
      data: {
        status: 'FAILED',
        isRetryable: false,
        lastError: '550 5.1.1 User unknown',
        nextRetryAt: null,
      },
    });

    expect(mockAuditService.recordEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'EMAIL_HARD_BOUNCE',
        entityId: 'log-hard-bounce',
      }),
    );

    await expect(Promise.resolve()).resolves.toBeUndefined();
  });

  it('passes In-Reply-To/References threading headers and persists initialEmailMessageId', async () => {
    const mockLog = {
      id: 'log-thread-1',
      recipientEmail: 'customer@support.com',
      subject: 'Update',
      text: 'Status updated',
      ticketId: 'tick-thread-1',
    };

    mockPrisma.emailDeliveryLog.findUnique.mockResolvedValue(mockLog);
    mockMailQueueService.getTicketThreadingContext = vi
      .fn()
      .mockResolvedValueOnce({
        hasInitialMessageId: false,
        headers: undefined,
      })
      .mockResolvedValueOnce({
        hasInitialMessageId: true,
        headers: {
          'In-Reply-To': '<first-msg@ticketsupport>',
          References: '<first-msg@ticketsupport>',
        },
      });
    mockMailQueueService.persistInitialEmailMessageId = vi.fn().mockResolvedValue(undefined);
    mockMailService.sendMail.mockResolvedValue({
      delivered: true,
      transport: 'smtp',
      messageId: '<first-msg@ticketsupport>',
    });

    await processor.process({
      id: 'job-thread-1',
      data: { logId: 'log-thread-1' },
      attemptsMade: 0,
      opts: { attempts: 5 },
    } as any);

    expect(mockMailQueueService.persistInitialEmailMessageId).toHaveBeenCalledWith(
      'tick-thread-1',
      '<first-msg@ticketsupport>',
      false,
    );

    await processor.process({
      id: 'job-thread-2',
      data: { logId: 'log-thread-1' },
      attemptsMade: 0,
      opts: { attempts: 5 },
    } as any);

    expect(mockMailService.sendMail).toHaveBeenLastCalledWith(
      expect.objectContaining({
        headers: {
          'In-Reply-To': '<first-msg@ticketsupport>',
          References: '<first-msg@ticketsupport>',
        },
      }),
    );
  });

  it('marks status as RETRYING and schedules nextRetryAt when error is transient and attempts remain', async () => {
    const mockLog = {
      id: 'log-transient',
      recipientEmail: 'busy@example.com',
      subject: 'SLA Breached',
      text: 'Breach notice',
      ticketId: 't-1',
    };

    mockPrisma.emailDeliveryLog.findUnique.mockResolvedValue(mockLog);
    const transientErr = new Error('ETIMEDOUT connection to smtp server timed out');
    mockMailService.sendMail.mockRejectedValue(transientErr);
    mockMailQueueService.classifyEmailError.mockReturnValue({
      isRetryable: true,
      reason: 'ETIMEDOUT connection to smtp server timed out',
    });

    const mockJob: any = {
      id: 'job-transient',
      data: { logId: 'log-transient' },
      attemptsMade: 1, // Second attempt (attempt 2 < max 5)
      opts: { attempts: 5 },
    };

    await expect(processor.process(mockJob)).rejects.toThrow(transientErr);

    expect(mockPrisma.emailDeliveryLog.update).toHaveBeenLastCalledWith({
      where: { id: 'log-transient' },
      data: {
        status: 'RETRYING',
        isRetryable: true,
        lastError: 'ETIMEDOUT connection to smtp server timed out',
        nextRetryAt: expect.any(Date),
      },
    });
  });

  it('marks status as FAILED when retryable error exhausts all allowed attempts', async () => {
    const mockLog = {
      id: 'log-exhausted',
      recipientEmail: 'agent@example.com',
      subject: 'Critical Alert',
      text: 'Server down',
      ticketId: 't-2',
    };

    mockPrisma.emailDeliveryLog.findUnique.mockResolvedValue(mockLog);
    const failErr = new Error('503 Service Unavailable');
    mockMailService.sendMail.mockRejectedValue(failErr);
    mockMailQueueService.classifyEmailError.mockReturnValue({
      isRetryable: true,
      reason: '503 Service Unavailable',
    });

    const mockJob: any = {
      id: 'job-exhausted',
      data: { logId: 'log-exhausted' },
      attemptsMade: 4, // 5th attempt (currentAttempt = 5, maxAttempts = 5)
      opts: { attempts: 5 },
    };

    await expect(processor.process(mockJob)).rejects.toThrow(failErr);

    expect(mockPrisma.emailDeliveryLog.update).toHaveBeenLastCalledWith({
      where: { id: 'log-exhausted' },
      data: {
        status: 'FAILED',
        isRetryable: true,
        lastError: 'Exhausted 5 retry attempts: 503 Service Unavailable',
        nextRetryAt: null,
      },
    });

    expect(mockAuditService.recordEntry).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'EMAIL_DELIVERY_EXHAUSTED',
        entityId: 'log-exhausted',
      }),
    );
  });

  it('marks debounced ticket update emails as SUPPRESSED when recipient is active online', async () => {
    const mockLog = {
      id: 'log-online-suppressed',
      userId: 'user-online-1',
      templateKey: 'TICKET_NOTE_POSTED',
      recipientEmail: 'agent@support.com',
      subject: 'New Message on #1234',
      text: 'Hello',
      ticketId: 'tick-1234',
    };

    mockPrisma.emailDeliveryLog.findUnique.mockResolvedValue(mockLog);
    mockMailQueueService.shouldSuppressForOnlineUser.mockResolvedValue(true);

    const mockJob: any = {
      id: 'job-suppressed',
      data: { logId: 'log-online-suppressed' },
      attemptsMade: 0,
      opts: { attempts: 5 },
    };

    const result = await processor.process(mockJob);

    expect(result).toEqual({ suppressed: true, reason: 'Recipient active online' });
    expect(mockMailQueueService.shouldSuppressForOnlineUser).toHaveBeenCalledWith(
      'user-online-1',
      'TICKET_NOTE_POSTED',
      'tick-1234',
    );
    expect(mockMailService.sendMail).not.toHaveBeenCalled();
    expect(mockPrisma.emailDeliveryLog.update).toHaveBeenCalledWith({
      where: { id: 'log-online-suppressed' },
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
        recipientRoles: ['ADMIN', 'AGENT'],
        payload: expect.objectContaining({
          logId: 'log-online-suppressed',
          status: 'SUPPRESSED',
          error: 'Recipient active online',
        }),
      }),
    );
  });

  it('sends non-suppressed templates even when recipient is online', async () => {
    const mockLog = {
      id: 'log-critical',
      userId: 'user-online-1',
      templateKey: 'VERIFICATION_CODE',
      recipientEmail: 'agent@support.com',
      subject: 'Your verification code',
      text: 'Code: 123456',
      ticketId: null,
    };

    mockPrisma.emailDeliveryLog.findUnique.mockResolvedValue(mockLog);
    mockMailQueueService.shouldSuppressForOnlineUser.mockResolvedValue(false);
    mockMailService.sendMail.mockResolvedValue({
      success: true,
      transport: 'smtp',
      messageId: 'smtp-critical-1',
    });

    const mockJob: any = {
      id: 'job-critical',
      data: { logId: 'log-critical' },
      attemptsMade: 0,
      opts: { attempts: 5 },
    };

    const result = await processor.process(mockJob);

    expect(result.success).toBe(true);
    expect(mockMailQueueService.shouldSuppressForOnlineUser).toHaveBeenCalledWith(
      'user-online-1',
      'VERIFICATION_CODE',
      null,
    );
    expect(mockMailService.sendMail).toHaveBeenCalledTimes(1);
  });
});
