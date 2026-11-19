import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../database/prisma.service.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import { MailQueueService } from '../mail/mail-queue.service.js';
import { EmailTemplateKey } from '../mail/templates/email-template.types.js';
import { decryptSettingSecret } from '../settings/settings-crypto.util.js';
import { isDemoSandboxEnforced } from '../common/utils/demo.util.js';
import {
  COALESCIBLE_NOTIFICATION_TYPES,
  NOTIFICATION_COALESCE_WINDOW_MS,
} from '../constants/tickets.constants.js';
import { SINGLETON_RECORD_ID } from '../constants/system.constants.js';
import {
  NotificationResponseDto,
  NotificationListResponseDto,
  NotificationPaginatedResponseDto,
  notificationResponseSchema,
  notificationListResponseSchema,
  notificationPaginatedResponseSchema,
} from './dto/notification-response.dto.js';
import {
  buildPaginatedResult,
  normalizePaginationParams,
} from '../common/pagination/pagination.util.js';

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
  actorName?: string;
  slaDeadline?: string | Date | null;
  suppressEmail?: boolean;
}

function formatCoalescedNotificationTitle(
  type: CreateNotificationParams['type'],
  ticketId: string,
  baseTitle: string,
  count: number,
): string {
  const shortId = ticketId.slice(-6).toUpperCase();
  const prefix = `[#${shortId}]`;
  if (count <= 1) {
    return baseTitle.startsWith(prefix) ? baseTitle : `${prefix} ${baseTitle}`;
  }
  switch (type) {
    case 'TICKET_NOTE_POSTED':
      return baseTitle.toLowerCase().includes('internal')
        ? `${prefix} ${count} Internal Notes`
        : `${prefix} ${count} New Replies`;
    case 'TICKET_STATUS_CHANGED':
      return `${prefix} ${count} Status Updates`;
    case 'TICKET_ASSIGNED':
      return `${prefix} ${count} Assignment Updates`;
    case 'TICKET_FOLLOW_UP_REQUESTED':
      return `${prefix} ${count} Follow-Up Requests`;
    case 'TICKET_CUSTOMER_AMENDED':
      return `${prefix} ${count} Customer Updates`;
    default:
      return `${prefix} ${baseTitle} (${count})`;
  }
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

  async getPaginatedForUser(
    userId: string,
    params: {
      page?: unknown;
      limit?: unknown;
      filter?: string;
      search?: string;
    },
  ): Promise<NotificationPaginatedResponseDto> {
    const { page, limit, skip } = normalizePaginationParams(
      params.page,
      params.limit,
    );

    const baseWhere: any = { userId };
    const filteredWhere: any = { userId };

    if (params.filter === 'UNREAD') {
      filteredWhere.read = false;
    }

    const trimmedSearch = params.search?.trim();
    if (trimmedSearch) {
      filteredWhere.OR = [
        { title: { contains: trimmedSearch, mode: 'insensitive' } },
        { message: { contains: trimmedSearch, mode: 'insensitive' } },
        { ticketId: { contains: trimmedSearch, mode: 'insensitive' } },
      ];
    }

    const [notifications, total, unreadCount, totalCount] = await Promise.all([
      this.prisma.notification.findMany({
        where: filteredWhere,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.notification.count({ where: filteredWhere }),
      this.prisma.notification.count({ where: { ...baseWhere, read: false } }),
      this.prisma.notification.count({ where: baseWhere }),
    ]);

    const mapped = notifications.map((n) =>
      notificationResponseSchema.parse({
        ...n,
        readAt: n.readAt ? n.readAt.toISOString() : null,
        createdAt: n.createdAt.toISOString(),
      }),
    );

    return notificationPaginatedResponseSchema.parse({
      ...buildPaginatedResult(mapped, total, page, limit),
      unreadCount,
      totalCount,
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

    const parsed = notificationResponseSchema.parse({
      ...updated,
      readAt: updated.readAt ? updated.readAt.toISOString() : null,
      createdAt: updated.createdAt.toISOString(),
    });

    if (this.realtimeService) {
      const unreadCount = await this.prisma.notification.count({
        where: { userId, read: false },
      });
      this.realtimeService.emit({
        type: 'NOTIFICATION',
        recipientUserIds: [userId],
        payload: {
          action: 'READ',
          notification: parsed,
          unreadCount,
        },
      });
    }

    return parsed;
  }

  async markAllAsRead(userId: string): Promise<{ success: boolean; count: number }> {
    const res = await this.prisma.notification.updateMany({
      where: { userId, read: false },
      data: {
        read: true,
        readAt: new Date(),
      },
    });

    if (this.realtimeService) {
      this.realtimeService.emit({
        type: 'NOTIFICATION',
        recipientUserIds: [userId],
        payload: {
          action: 'MARK_ALL_READ',
          unreadCount: 0,
        },
      });
    }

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
    type?: CreateNotificationParams['type'];
    effectiveType?: CreateNotificationParams['type'];
    title: string;
    message: string;
    actorName?: string;
    excludeUserIds?: string[];
  }): Promise<void> {
    try {
      const effectiveType = params.effectiveType || params.type || 'TICKET_CREATED';
      const excludeIds = params.excludeUserIds || [];

      const [admins, ticket, settings] = await Promise.all([
        this.prisma.user.findMany({
          where: {
            role: 'ADMIN',
            ...(excludeIds.length > 0 ? { id: { notIn: excludeIds } } : {}),
          },
          select: {
            id: true,
            email: true,
            fullName: true,
            emailNotificationsEnabled: true,
            emailNotificationPreferences: true,
          },
        }),
        this.prisma.ticket.findUnique({
          where: { id: params.ticketId },
          select: {
            id: true,
            title: true,
            status: true,
            priority: true,
            department: true,
            firstResponseDueAt: true,
            resolutionDueAt: true,
          },
        }),
        this.prisma.systemSettings?.findUnique({
          where: { id: SINGLETON_RECORD_ID },
          select: { discordEnabled: true, discordWebhookUrl: true },
        }) ?? Promise.resolve(null),
      ]);

      const discordActive =
        !isDemoSandboxEnforced() &&
        Boolean(
          settings?.discordEnabled &&
            (decryptSettingSecret(settings.discordWebhookUrl) || process.env.DISCORD_WEBHOOK_URL),
        );

      const frontendUrl =
        this.configService?.get<string>('FRONTEND_URL') ||
        process.env.FRONTEND_URL ||
        'http://localhost:3000';

      const adminTasks = admins.map(async (admin) => {
        const prefs = (admin.emailNotificationPreferences as Record<string, boolean>) || {};
        if (prefs[effectiveType] === false) {
          return; // Suppressed by admin's per-event notification toggle
        }

        const created = await this.prisma.notification.create({
          data: {
            userId: admin.id,
            ticketId: params.ticketId,
            type: effectiveType,
            title: params.title,
            message: params.message,
          },
        });

        // Enqueue email if admin has email notifications enabled and Discord is not offloading admin emails
        if (
          !discordActive &&
          admin.emailNotificationsEnabled &&
          this.mailQueueService &&
          ticket
        ) {
          let slaDeadline = 'Within target parameters';
          if (ticket.resolutionDueAt) {
            slaDeadline = ticket.resolutionDueAt.toISOString();
          } else if (ticket.firstResponseDueAt) {
            slaDeadline = ticket.firstResponseDueAt.toISOString();
          }

          await this.mailQueueService.enqueueEmail({
            userId: admin.id,
            ticketId: params.ticketId,
            notificationId: created.id,
            recipientEmail: admin.email,
            templateKey: effectiveType as EmailTemplateKey,
            variables: {
              appName: 'TicketSupport',
              recipientName: admin.fullName || admin.email,
              ticketId: ticket.id.slice(-6).toUpperCase(),
              ticketTitle: ticket.title,
              ticketStatus: ticket.status,
              ticketPriority: ticket.priority,
              ticketDepartment: ticket.department,
              actorName: params.actorName || 'IT Support Desk',
              messageSnippet: params.message,
              ticketUrl: `${frontendUrl}/admin?ticketId=${ticket.id}`,
              slaDeadline,
            },
          });
        }

        if (this.realtimeService) {
          this.realtimeService.emit({
            type: 'NOTIFICATION',
            recipientUserIds: [admin.id],
            payload: {
              ticketId: params.ticketId,
              type: effectiveType,
              title: params.title,
              message: params.message,
            },
          });
        }
      });

      await Promise.all(adminTasks);
    } catch (err) {
      console.error('Failed to notify administrators of ticket event:', err);
    }
  }

  async createNotification(params: CreateNotificationParams): Promise<NotificationResponseDto | null> {
    try {
      // 1. Fetch recipient user and ticket concurrently
      const [recipientUser, ticket] = await Promise.all([
        this.prisma.user.findUnique({
          where: { id: params.userId },
          select: {
            id: true,
            role: true,
            email: true,
            fullName: true,
            emailNotificationsEnabled: true,
            emailNotificationPreferences: true,
          },
        }),
        params.ticketId
          ? this.prisma.ticket.findUnique({
              where: { id: params.ticketId },
              select: {
                id: true,
                title: true,
                status: true,
                priority: true,
                department: true,
                firstResponseDueAt: true,
                resolutionDueAt: true,
                creatorId: true,
                assigneeId: true,
              },
            })
          : Promise.resolve(null),
      ]);

      if (!recipientUser) {
        return null;
      }

      // 2. Check per-event toggle (governs BOTH in-app bell & outbound email)
      const prefs = (recipientUser.emailNotificationPreferences as Record<string, boolean>) || {};
      if (prefs[params.type] === false) {
        return null; // Suppressed by user preference
      }

      // 3. Suppress unrelated agent-level operational noise for IT Administrators
      if (params.type !== 'TICKET_CREATED' && params.type !== 'SLA_WARNING' && params.type !== 'SLA_BREACHED') {
        if (recipientUser.role === 'ADMIN') {
          if (
            ticket?.assigneeId !== params.userId &&
            ticket?.creatorId !== params.userId
          ) {
            return null; // Suppress unrelated agent-level notifications for IT Administrators
          }
        }
      }

      // 4. Coalesce rapid-fire unread notifications for the same (userId, ticketId, type)
      let created: any = null;
      if (
        params.ticketId &&
        COALESCIBLE_NOTIFICATION_TYPES.has(params.type) &&
        typeof this.prisma?.notification?.findFirst === 'function' &&
        typeof this.prisma?.notification?.update === 'function'
      ) {
        const recentUnread = await this.prisma.notification.findFirst({
          where: {
            userId: params.userId,
            ticketId: params.ticketId,
            type: params.type,
            readAt: null,
            createdAt: { gte: new Date(Date.now() - NOTIFICATION_COALESCE_WINDOW_MS) },
          },
          orderBy: { createdAt: 'desc' },
        });

        if (recentUnread) {
          const countMatch = recentUnread.title.match(
            /\b(\d+)\s+(?:New Replies|Internal Notes|Status Updates|Assignment Updates|Follow-Up Requests|Customer Updates)\b|\((\d+)\)$/,
          );
          const prevCount = countMatch
            ? Number(countMatch[1] || countMatch[2])
            : 1;
          const nextCount = prevCount + 1;
          const baseTitle = params.title.replace(/\s*\(\d+\)$/, '').trim();
          const coalescedTitle = formatCoalescedNotificationTitle(
            params.type,
            params.ticketId,
            baseTitle,
            nextCount,
          );
          const coalescedMessage =
            recentUnread.message === params.message
              ? params.message
              : `${params.message} (+${nextCount - 1} earlier)`;

          created = await this.prisma.notification.update({
            where: { id: recentUnread.id },
            data: {
              title: coalescedTitle,
              message: coalescedMessage,
              createdAt: new Date(),
            },
          });
        }
      }

      if (!created) {
        const singleTitle =
          params.ticketId && COALESCIBLE_NOTIFICATION_TYPES.has(params.type)
            ? formatCoalescedNotificationTitle(
                params.type,
                params.ticketId,
                params.title,
                1,
              )
            : params.title;
        created = await this.prisma.notification.create({
          data: {
            userId: params.userId,
            ticketId: params.ticketId,
            type: params.type,
            title: singleTitle,
            message: params.message,
          },
        });
      }

      const result = notificationResponseSchema.parse({
        ...created,
        readAt: created.readAt ? created.readAt.toISOString() : null,
        createdAt: created.createdAt.toISOString(),
      });

      // 5. Emit real-time WebSocket notification event to recipient
      if (this.realtimeService) {
        this.realtimeService.emit({
          type: 'NOTIFICATION',
          recipientUserIds: [params.userId],
          payload: result,
        });
      }

      // 6. Check master outbound email setting and enqueue email delivery
      if (
        !params.suppressEmail &&
        recipientUser.emailNotificationsEnabled &&
        this.mailQueueService &&
        ticket
      ) {
        const frontendUrl =
          this.configService?.get<string>('FRONTEND_URL') ||
          process.env.FRONTEND_URL ||
          'http://localhost:3000';

        const isStaff = recipientUser.role === 'ADMIN' || recipientUser.role === 'AGENT';
        const ticketUrl = isStaff
          ? `${frontendUrl}/admin?ticketId=${ticket.id}`
          : `${frontendUrl}/portal?ticketId=${ticket.id}`;

        let slaDeadline = 'Within target parameters';
        if (params.slaDeadline) {
          slaDeadline =
            typeof params.slaDeadline === 'string'
              ? params.slaDeadline
              : params.slaDeadline.toISOString();
        } else if (ticket.resolutionDueAt) {
          slaDeadline = ticket.resolutionDueAt.toISOString();
        } else if (ticket.firstResponseDueAt) {
          slaDeadline = ticket.firstResponseDueAt.toISOString();
        }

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
            actorName: params.actorName || 'IT Support Desk',
            messageSnippet: params.message,
            ticketUrl,
            slaDeadline,
          },
        });
      }

      return result;
    } catch (err) {
      console.error('Failed to create notification:', err);
      return null;
    }
  }
}
