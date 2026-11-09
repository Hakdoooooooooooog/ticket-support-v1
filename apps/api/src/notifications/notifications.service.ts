import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../database/prisma.service.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import { MailQueueService } from '../mail/mail-queue.service.js';
import { EmailTemplateKey } from '../mail/templates/email-template.types.js';
import {
  NotificationResponseDto,
  NotificationListResponseDto,
  notificationResponseSchema,
  notificationListResponseSchema,
} from './dto/notification-response.dto.js';

export interface CreateNotificationParams {
  userId: string;
  ticketId: string;
  type:
    | 'TICKET_CREATED'
    | 'TICKET_FOLLOW_UP_REQUESTED'
    | 'TICKET_CUSTOMER_AMENDED'
    | 'TICKET_NOTE_POSTED'
    | 'TICKET_ASSIGNED'
    | 'TICKET_STATUS_CHANGED'
    | 'SLA_WARNING'
    | 'SLA_BREACHED';
  title: string;
  message: string;
}

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly realtimeService?: RealtimeService,
    @Optional() private readonly mailQueueService?: MailQueueService,
    @Optional() private readonly configService?: ConfigService,
  ) {}

  async getForUser(userId: string, limit = 50): Promise<NotificationListResponseDto> {
    const whereClause: any = { userId };

    const [notifications, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        take: limit,
      }),
      this.prisma.notification.count({
        where: { ...whereClause, read: false },
      }),
    ]);

    const mapped = notifications.map((n) =>
      notificationResponseSchema.parse({
        ...n,
        readAt: n.readAt ? n.readAt.toISOString() : null,
        createdAt: n.createdAt.toISOString(),
      }),
    );

    return notificationListResponseSchema.parse({
      notifications: mapped,
      unreadCount,
    });
  }

  async markAsRead(id: string, userId: string): Promise<NotificationResponseDto> {
    const existing = await this.prisma.notification.findFirst({
      where: { id, userId },
    });

    if (!existing) {
      throw new NotFoundException(`Notification not found`);
    }

    const updated = await this.prisma.notification.update({
      where: { id },
      data: {
        read: true,
        readAt: new Date(),
      },
    });

    return notificationResponseSchema.parse({
      ...updated,
      readAt: updated.readAt ? updated.readAt.toISOString() : null,
      createdAt: updated.createdAt.toISOString(),
    });
  }

  async markAllAsRead(userId: string): Promise<{ success: boolean; count: number }> {
    const res = await this.prisma.notification.updateMany({
      where: { userId, read: false },
      data: {
        read: true,
        readAt: new Date(),
      },
    });

    return { success: true, count: res.count };
  }

  async getUserPreferences(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        emailNotificationsEnabled: true,
        emailNotificationPreferences: true,
      },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const defaultPrefs: Record<string, boolean> = {
      TICKET_CREATED: true,
      TICKET_ASSIGNED: true,
      TICKET_STATUS_CHANGED: true,
      TICKET_NOTE_POSTED: true,
      TICKET_FOLLOW_UP_REQUESTED: true,
      TICKET_CUSTOMER_AMENDED: true,
      SLA_WARNING: true,
      SLA_BREACHED: true,
    };

    const userPrefs = (user.emailNotificationPreferences as Record<string, boolean>) || {};

    return {
      emailNotificationsEnabled: user.emailNotificationsEnabled,
      preferences: { ...defaultPrefs, ...userPrefs },
    };
  }

  async updateUserPreferences(
    userId: string,
    dto: { emailNotificationsEnabled?: boolean; preferences?: Record<string, boolean> },
  ) {
    const current = await this.getUserPreferences(userId);
    const mergedPreferences = dto.preferences
      ? { ...current.preferences, ...dto.preferences }
      : current.preferences;

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        ...(dto.emailNotificationsEnabled !== undefined && {
          emailNotificationsEnabled: dto.emailNotificationsEnabled,
        }),
        emailNotificationPreferences: mergedPreferences,
      },
      select: {
        emailNotificationsEnabled: true,
        emailNotificationPreferences: true,
      },
    });

    return {
      emailNotificationsEnabled: updated.emailNotificationsEnabled,
      preferences: (updated.emailNotificationPreferences as Record<string, boolean>) || mergedPreferences,
    };
  }

  async notifyAdmins(params: {
    ticketId: string;
    title: string;
    message: string;
  }): Promise<void> {
    try {
      const admins = await this.prisma.user.findMany({
        where: { role: 'ADMIN' },
        select: {
          id: true,
          email: true,
          fullName: true,
          emailNotificationsEnabled: true,
          emailNotificationPreferences: true,
        },
      });

      const ticket = await this.prisma.ticket.findUnique({
        where: { id: params.ticketId },
        select: {
          id: true,
          title: true,
          status: true,
          priority: true,
          department: true,
        },
      });

      const frontendUrl =
        this.configService?.get<string>('FRONTEND_URL') ||
        process.env.FRONTEND_URL ||
        'http://localhost:3000';

      for (const admin of admins) {
        const created = await this.prisma.notification.create({
          data: {
            userId: admin.id,
            ticketId: params.ticketId,
            type: 'TICKET_CREATED',
            title: params.title,
            message: params.message,
          },
        });

        // Enqueue email if admin has email notifications enabled
        if (
          admin.emailNotificationsEnabled &&
          this.mailQueueService &&
          ticket
        ) {
          const prefs = (admin.emailNotificationPreferences as Record<string, boolean>) || {};
          if (prefs.TICKET_CREATED !== false) {
            await this.mailQueueService.enqueueEmail({
              userId: admin.id,
              ticketId: params.ticketId,
              notificationId: created.id,
              recipientEmail: admin.email,
              templateKey: 'TICKET_CREATED',
              variables: {
                appName: 'TicketSupport',
                recipientName: admin.fullName || admin.email,
                ticketId: ticket.id.slice(-6).toUpperCase(),
                ticketTitle: ticket.title,
                ticketStatus: ticket.status,
                ticketPriority: ticket.priority,
                ticketDepartment: ticket.department,
                actorName: params.title,
                messageSnippet: params.message,
                ticketUrl: `${frontendUrl}/admin`,
                slaDeadline: 'Within target parameters',
              },
            });
          }
        }
      }

      if (this.realtimeService) {
        this.realtimeService.emit({
          type: 'NOTIFICATION',
          recipientRoles: ['ADMIN'],
          payload: {
            ticketId: params.ticketId,
            type: 'TICKET_CREATED',
            title: params.title,
            message: params.message,
          },
        });
      }
    } catch (err) {
      console.error('Failed to notify administrators of new ticket:', err);
    }
  }

  async createNotification(params: CreateNotificationParams): Promise<NotificationResponseDto | null> {
    try {
      // If notification is agent-level operational noise, only allow for ADMIN if they are the assignee or creator
      if (params.type !== 'TICKET_CREATED' && params.type !== 'SLA_WARNING' && params.type !== 'SLA_BREACHED') {
        const [recipient, ticket] = await Promise.all([
          this.prisma.user.findUnique({
            where: { id: params.userId },
            select: { role: true },
          }),
          this.prisma.ticket.findUnique({
            where: { id: params.ticketId },
            select: { creatorId: true, assigneeId: true },
          }),
        ]);

        if (
          recipient?.role === 'ADMIN' &&
          ticket?.assigneeId !== params.userId &&
          ticket?.creatorId !== params.userId
        ) {
          return null; // Suppress unrelated agent-level notifications for IT Administrators
        }
      }

      const created = await this.prisma.notification.create({
        data: {
          userId: params.userId,
          ticketId: params.ticketId,
          type: params.type,
          title: params.title,
          message: params.message,
        },
      });

      const result = notificationResponseSchema.parse({
        ...created,
        readAt: created.readAt ? created.readAt.toISOString() : null,
        createdAt: created.createdAt.toISOString(),
      });

      if (this.realtimeService) {
        this.realtimeService.emit({
          type: 'NOTIFICATION',
          recipientUserIds: [params.userId],
          payload: result,
        });
      }

      // Check recipient email notification preferences and enqueue email delivery
      const recipientUser = await this.prisma.user.findUnique({
        where: { id: params.userId },
        select: {
          email: true,
          fullName: true,
          emailNotificationsEnabled: true,
          emailNotificationPreferences: true,
        },
      });

      if (recipientUser && recipientUser.emailNotificationsEnabled && this.mailQueueService) {
        const prefs = (recipientUser.emailNotificationPreferences as Record<string, boolean>) || {};
        const isOptedIn = prefs[params.type] !== false;

        if (isOptedIn) {
          const ticket = await this.prisma.ticket.findUnique({
            where: { id: params.ticketId },
            select: {
              id: true,
              title: true,
              status: true,
              priority: true,
              department: true,
            },
          });

          if (ticket) {
            const frontendUrl =
              this.configService?.get<string>('FRONTEND_URL') ||
              process.env.FRONTEND_URL ||
              'http://localhost:3000';

            await this.mailQueueService.enqueueEmail({
              userId: params.userId,
              ticketId: params.ticketId,
              notificationId: created.id,
              recipientEmail: recipientUser.email,
              templateKey: params.type as EmailTemplateKey,
              variables: {
                appName: 'TicketSupport',
                recipientName: recipientUser.fullName || recipientUser.email,
                ticketId: ticket.id.slice(-6).toUpperCase(),
                ticketTitle: ticket.title,
                ticketStatus: ticket.status,
                ticketPriority: ticket.priority,
                ticketDepartment: ticket.department,
                actorName: params.title,
                messageSnippet: params.message,
                ticketUrl: `${frontendUrl}/portal?ticket=${ticket.id}`,
                slaDeadline: 'Within target parameters',
              },
            });
          }
        }
      }

      return result;
    } catch (err) {
      console.error('Failed to create notification:', err);
      return null;
    }
  }
}
