import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { dateToIsoString } from '../../common/schemas/common.schema.js';

export const notificationTypeEnum = z.enum([
  'TICKET_CREATED',
  'TICKET_FOLLOW_UP_REQUESTED',
  'TICKET_CUSTOMER_AMENDED',
  'TICKET_NOTE_POSTED',
  'TICKET_ASSIGNED',
  'TICKET_STATUS_CHANGED',
  'SLA_WARNING',
  'SLA_BREACHED',
]);

export const notificationResponseSchema = z.object({
  id: z.string().default(''),
  userId: z.string().default(''),
  ticketId: z.string().default(''),
  type: notificationTypeEnum.default('TICKET_STATUS_CHANGED'),
  title: z.string().default('Notification'),
  message: z.string().default(''),
  read: z.boolean().default(false),
  readAt: dateToIsoString.nullable().optional().default(null),
  createdAt: dateToIsoString.default(() => new Date().toISOString()),
});

export const notificationListResponseSchema = z.object({
  notifications: z.array(notificationResponseSchema).default([]),
  unreadCount: z.number().int().min(0).default(0),
});

export const notificationPaginatedResponseSchema = z.object({
  items: z.array(notificationResponseSchema).default([]),
  total: z.number().int().min(0).default(0),
  page: z.number().int().min(1).default(1),
  limit: z.number().int().min(1).default(5),
  totalPages: z.number().int().min(1).default(1),
  hasMore: z.boolean().default(false),
  unreadCount: z.number().int().min(0).default(0),
  totalCount: z.number().int().min(0).default(0),
});

export class NotificationResponseDto extends createZodDto(notificationResponseSchema) {}
export class NotificationListResponseDto extends createZodDto(notificationListResponseSchema) {}
export class NotificationPaginatedResponseDto extends createZodDto(notificationPaginatedResponseSchema) {}
