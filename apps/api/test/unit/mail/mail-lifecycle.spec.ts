import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NotificationsService } from '../../../src/notifications/notifications.service.js';
import { MailQueueService } from '../../../src/mail/mail-queue.service.js';
import { MailQueueProcessor } from '../../../src/mail/mail-queue.processor.js';
import { PrismaService } from '../../../src/database/prisma.service.js';
import { MailService } from '../../../src/mail/mail.service.js';
import { EmailTemplateKey } from '../../../src/mail/templates/email-template.types.js';

describe('Complete Ticket Lifecycle with SMTP Email & BullMQ Queue', () => {
  let prisma: any;
  let mailService: any;
  let queue: any;
  let mailQueueService: MailQueueService;
  let mailQueueProcessor: MailQueueProcessor;
  let notificationsService: NotificationsService;
  let db: {
    users: Map<string, any>;
    tickets: Map<string, any>;
    notifications: any[];
    deliveryLogs: Map<string, any>;
  };

  beforeEach(() => {
    // In-memory mock database store to simulate realistic DB transitions
    db = {
      users: new Map<string, any>(),
      tickets: new Map<string, any>(),
      notifications: [] as any[],
      deliveryLogs: new Map<string, any>(),
    };

    // Seed default admin and user
    db.users.set('admin-1', {
      id: 'admin-1',
      fullName: 'Chief Administrator',
      email: 'admin@company.com',
      role: 'ADMIN',
      emailNotificationsEnabled: true,
      emailNotificationPreferences: {},
    });

    db.users.set('agent-1', {
      id: 'agent-1',
      fullName: 'Support Agent Bob',
      email: 'bob.agent@company.com',
      role: 'AGENT',
      emailNotificationsEnabled: true,
      emailNotificationPreferences: {},
    });

    db.users.set('customer-1', {
      id: 'customer-1',
      fullName: 'Customer Alice',
      email: 'alice.customer@gmail.com',
      role: 'CUSTOMER',
      emailNotificationsEnabled: true,
      emailNotificationPreferences: {},
    });

    db.tickets.set('ticket-100', {
      id: 'ticket-100',
      title: 'Database connection latency spike',
      status: 'OPEN',
      priority: 'HIGH',
      department: 'DEVOPS',
      creatorId: 'customer-1',
      assigneeId: 'agent-1',
    });

    prisma = {
      user: {
        findUnique: vi.fn(async ({ where }: any) => db.users.get(where.id) || null),
        findMany: vi.fn(async ({ where }: any) => {
          return Array.from(db.users.values()).filter((u) => !where?.role || u.role === where.role);
        }),
      },
      ticket: {
        findUnique: vi.fn(async ({ where }: any) => db.tickets.get(where.id) || null),
      },
      notification: {
        create: vi.fn(async ({ data }: any) => {
          const notif = { id: `notif-${Date.now()}-${Math.random()}`, ...data, createdAt: new Date() };
          db.notifications.push(notif);
          return notif;
        }),
      },
      emailDeliveryLog: {
        create: vi.fn(async ({ data }: any) => {
          const log = { id: `log-${Date.now()}-${Math.random()}`, ...data, createdAt: new Date() };
          db.deliveryLogs.set(log.id, log);
          return log;
        }),
        update: vi.fn(async ({ where, data }: any) => {
          const log = db.deliveryLogs.get(where.id);
          if (!log) throw new Error('Log not found');
          Object.assign(log, data);
          return log;
        }),
        findUnique: vi.fn(async ({ where }: any) => db.deliveryLogs.get(where.id) || null),
        findMany: vi.fn(async ({ where }: any) => {
          return Array.from(db.deliveryLogs.values()).filter((l) => {
            if (where?.status?.in) return where.status.in.includes(l.status);
            if (where?.status) return l.status === where.status;
            return true;
          });
        }),
        count: vi.fn(async () => db.deliveryLogs.size),
      },
    };

    mailService = {
      getSmtpConfig: vi.fn().mockResolvedValue({
        smtpEnabled: true,
        emailTemplates: {},
      }),
      sendMail: vi.fn().mockResolvedValue({
        success: true,
        transport: 'smtp',
        messageId: 'smtp-lifecycle-id-999',
      }),
    };

    const queuedJobs: any[] = [];
    queue = {
      add: vi.fn(async (name: string, data: any, opts: any) => {
        const job = {
          id: `job-${queuedJobs.length + 1}`,
          name,
          data,
          opts,
          attemptsMade: 0,
        };
        queuedJobs.push(job);
        return job;
      }),
      _jobs: queuedJobs,
    };

    const realtimeService: any = { emit: vi.fn() };
    const auditService: any = { recordEntry: vi.fn().mockResolvedValue(undefined) };

    mailQueueService = new MailQueueService(
      prisma as unknown as PrismaService,
      mailService as unknown as MailService,
      queue,
      realtimeService,
      auditService,
    );

    mailQueueProcessor = new MailQueueProcessor(
      prisma as unknown as PrismaService,
      mailService as unknown as MailService,
      mailQueueService,
      realtimeService,
      auditService,
    );

    notificationsService = new NotificationsService(
      prisma as unknown as PrismaService,
      realtimeService,
      mailQueueService,
    );
  });

  it('executes end-to-end lifecycle: TICKET_CREATED -> BullMQ queue -> processor -> delivery log SENT', async () => {
    // 1. New ticket created -> notifies admins
    await notificationsService.notifyAdmins({
      ticketId: 'ticket-100',
      title: 'New Incident Reported',
      message: 'Database connection latency spike reported by customer',
    });

    // Verify outbox log was created
    expect(prisma.emailDeliveryLog.create).toHaveBeenCalled();
    const createdLog = (prisma.emailDeliveryLog.create as any).mock.results[0].value;
    const logData = await createdLog;

    expect(logData.status).toBe('QUEUED');
    expect(logData.recipientEmail).toBe('admin@company.com');
    expect(logData.templateKey).toBe('TICKET_CREATED');

    // Verify job was queued in BullMQ
    expect(queue.add).toHaveBeenCalledWith(
      'send-email',
      { logId: logData.id },
      expect.any(Object),
    );

    // 2. BullMQ Worker processes the queued job
    const queuedJob = queue._jobs[0];
    const processResult = await mailQueueProcessor.process(queuedJob);

    expect(processResult.success).toBe(true);
    expect(mailService.sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'admin@company.com',
        strictThrow: true,
      }),
    );

    // Verify final state in outbox is SENT
    const updatedLog = await prisma.emailDeliveryLog.findUnique({ where: { id: logData.id } });
    expect(updatedLog.status).toBe('SENT');
    expect(updatedLog.transport).toBe('smtp');
    expect(updatedLog.messageId).toBe('smtp-lifecycle-id-999');
  });

  it('executes full suite of lifecycle events (ASSIGNED, STATUS_CHANGED, NOTE_POSTED, CUSTOMER_AMENDED, SLA_WARNING, SLA_BREACHED)', async () => {
    const lifecycleEvents: Array<{ type: EmailTemplateKey; userId: string }> = [
      { type: 'TICKET_ASSIGNED', userId: 'agent-1' },
      { type: 'TICKET_STATUS_CHANGED', userId: 'customer-1' },
      { type: 'TICKET_NOTE_POSTED', userId: 'customer-1' },
      { type: 'TICKET_CUSTOMER_AMENDED', userId: 'agent-1' },
      { type: 'SLA_WARNING', userId: 'agent-1' },
      { type: 'SLA_BREACHED', userId: 'admin-1' },
    ];

    for (const [index, event] of lifecycleEvents.entries()) {
      await notificationsService.createNotification({
        userId: event.userId,
        ticketId: 'ticket-100',
        type: event.type as any,
        title: `Lifecycle Test: ${event.type}`,
        message: `Automated test message for event ${event.type}`,
      });

      // Verify each event creates a corresponding BullMQ job
      const currentJob = queue._jobs[index];
      expect(currentJob).toBeDefined();

      // Process with worker host
      await mailQueueProcessor.process(currentJob);

      const log = await prisma.emailDeliveryLog.findUnique({ where: { id: currentJob.data.logId } });
      expect(log.status).toBe('SENT');
      expect(log.templateKey).toBe(event.type);
    }

    expect(queue._jobs).toHaveLength(6);
    expect(mailService.sendMail).toHaveBeenCalledTimes(6);
  });

  it('respects user event-level opt-out preferences and suppresses email queueing', async () => {
    // Customer opts out of TICKET_NOTE_POSTED notifications
    db.users.set('customer-1', {
      ...db.users.get('customer-1'),
      emailNotificationsEnabled: true,
      emailNotificationPreferences: {
        TICKET_NOTE_POSTED: false, // Opted out of notes
      },
    });

    const notif = await notificationsService.createNotification({
      userId: 'customer-1',
      ticketId: 'ticket-100',
      type: 'TICKET_NOTE_POSTED',
      title: 'Support reply added',
      message: 'Here is the diagnosis',
    });

    // In-app notification was stored
    expect(notif).toBeDefined();
    // But email was NOT enqueued to BullMQ or Outbox
    expect(queue.add).not.toHaveBeenCalled();
    expect(prisma.emailDeliveryLog.create).not.toHaveBeenCalled();
  });

  it('respects master switch and suppresses all emails when emailNotificationsEnabled is false', async () => {
    // User disables all email notifications
    db.users.set('customer-1', {
      ...db.users.get('customer-1'),
      emailNotificationsEnabled: false, // Master switch OFF
      emailNotificationPreferences: {},
    });

    await notificationsService.createNotification({
      userId: 'customer-1',
      ticketId: 'ticket-100',
      type: 'TICKET_STATUS_CHANGED',
      title: 'Ticket resolved',
      message: 'Your ticket has been marked resolved',
    });

    expect(queue.add).not.toHaveBeenCalled();
    expect(prisma.emailDeliveryLog.create).not.toHaveBeenCalled();
  });

  it('handles simulated delivery failure and verifies manual retry flow', async () => {
    // 1. Initial attempt fails due to temporary network failure
    mailService.sendMail.mockRejectedValueOnce(new Error('ETIMEDOUT connection refused'));

    const log = await mailQueueService.enqueueEmail({
      recipientEmail: 'agent@company.com',
      templateKey: 'TICKET_ASSIGNED',
      ticketId: 'ticket-100',
      variables: { ticketTitle: 'Network incident' },
    });

    expect(log).toBeDefined();
    const queuedJob = queue._jobs[0];

    // Worker processes and encounters soft bounce
    await expect(mailQueueProcessor.process(queuedJob)).rejects.toThrow('ETIMEDOUT');

    // Simulate maximum attempts reached or user trigger
    await prisma.emailDeliveryLog.update({
      where: { id: log!.id },
      data: { status: 'FAILED', isRetryable: true, lastError: 'Timeout error' },
    });

    // 2. Admin triggers manual single retry
    mailService.sendMail.mockResolvedValueOnce({
      success: true,
      transport: 'smtp',
      messageId: 'smtp-retry-success-123',
    });

    const retriedLog = await mailQueueService.retrySingleDelivery(log!.id);
    expect(retriedLog.status).toBe('QUEUED');
    expect(retriedLog.attemptsMade).toBe(0);

    // Worker processes the retried job
    const retryJob = queue._jobs[queue._jobs.length - 1];
    await mailQueueProcessor.process(retryJob);

    const finalLog = await prisma.emailDeliveryLog.findUnique({ where: { id: log!.id } });
    expect(finalLog.status).toBe('SENT');
    expect(finalLog.messageId).toBe('smtp-retry-success-123');
  });
});
