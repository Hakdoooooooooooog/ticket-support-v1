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
        payload: expect.objectContaining({
          status: 'SENT',
          recipientEmail: 'agent@support.com',
        }),
      }),
    );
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
});
