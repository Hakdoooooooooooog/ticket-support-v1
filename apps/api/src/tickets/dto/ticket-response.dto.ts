import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { dateToIsoString } from '../../common/schemas/common.schema.js';
import { ticketPriorityEnum, departmentEnum } from './create-ticket.dto.js';
import { ticketStatusEnum } from './update-ticket.dto.js';

export const userSummarySchema = z.object({
  id: z.string().default('unknown-user'),
  email: z.string().default(''),
  fullName: z.string().default('Anonymous User'),
  role: z.enum(['ADMIN', 'AGENT', 'CUSTOMER']).default('CUSTOMER'),
  specialties: z.array(z.string()).default([]),
});

export const commentResponseSchema = z.object({
  id: z.string().default(''),
  content: z.string().default(''),
  isInternal: z.boolean().default(false),
  createdAt: dateToIsoString.default(() => new Date().toISOString()),
  author: userSummarySchema.nullable().default(null),
  hasAttachment: z.boolean().default(false),
  attachmentName: z.string().nullable().optional().default(null),
  attachmentMimeType: z.string().nullable().optional().default(null),
  attachmentOriginalSize: z.number().nullable().optional().default(null),
  attachmentStorageKey: z.string().nullable().optional().default(null),
  attachmentStorageType: z.string().nullable().optional().default(null),
});

export const ticketResponseSchema = z.object({
  id: z.string().default(''),
  title: z.string().default('Untitled Ticket'),
  description: z.string().default('No description provided'),
  status: ticketStatusEnum.default('OPEN'),
  priority: ticketPriorityEnum.default('MEDIUM'),
  department: departmentEnum.default('TECHNICAL_SUPPORT'),
  createdAt: dateToIsoString.default(() => new Date().toISOString()),
  updatedAt: dateToIsoString.default(() => new Date().toISOString()),
  creatorId: z.string().optional().default(''),
  creator: userSummarySchema.nullable().default(null),
  assigneeId: z.string().nullable().optional().default(null),
  assignee: userSummarySchema.nullable().default(null),
  hasAttachment: z.boolean().default(false),
  attachmentName: z.string().nullable().optional().default(null),
  attachmentMimeType: z.string().nullable().optional().default(null),
  attachmentOriginalSize: z.number().nullable().optional().default(null),
  attachmentStorageKey: z.string().nullable().optional().default(null),
  attachmentStorageType: z.string().nullable().optional().default(null),
  autoEscalated: z.boolean().default(false),
  escalationReason: z.string().nullable().optional().default(null),
  escalationOverriddenAt: dateToIsoString.nullable().optional().default(null),
  escalationOverriddenById: z.string().nullable().optional().default(null),
  escalationOverrideReason: z.string().nullable().optional().default(null),
  resolvedById: z.string().nullable().optional().default(null),
  comments: z.array(commentResponseSchema).default([]),
  tags: z.array(z.any()).default([]),
  csatRating: z.number().int().min(1).max(5).nullable().optional().default(null),
  csatResponseRating: z.number().int().min(1).max(5).nullable().optional().default(null),
  csatCommunicationRating: z.number().int().min(1).max(5).nullable().optional().default(null),
  csatResolutionRating: z.number().int().min(1).max(5).nullable().optional().default(null),
  csatComment: z.string().nullable().optional().default(null),
  csatRatedAt: dateToIsoString.nullable().optional().default(null),
  firstResponseDueAt: dateToIsoString.nullable().optional().default(null),
  resolutionDueAt: dateToIsoString.nullable().optional().default(null),
  firstRespondedAt: dateToIsoString.nullable().optional().default(null),
  resolvedAt: dateToIsoString.nullable().optional().default(null),
  slaPausedAt: dateToIsoString.nullable().optional().default(null),
  slaPauseCount: z.number().int().nonnegative().default(0),
  slaPausedTotalMinutes: z.number().int().nonnegative().default(0),
  reopenCount: z.number().int().nonnegative().default(0),
  lastReopenedAt: dateToIsoString.nullable().optional().default(null),
  firstResponseWarnedAt: dateToIsoString.nullable().optional().default(null),
  resolutionWarnedAt: dateToIsoString.nullable().optional().default(null),
  firstResponseBreachedAt: dateToIsoString.nullable().optional().default(null),
  resolutionBreachedAt: dateToIsoString.nullable().optional().default(null),
});

export class TicketResponseDto extends createZodDto(ticketResponseSchema) {}
export type TicketResponse = z.infer<typeof ticketResponseSchema>;

export const ticketSummaryCountsSchema = z.object({
  total: z.number().int().nonnegative().default(0),
  open: z.number().int().nonnegative().default(0),
  inProgress: z.number().int().nonnegative().default(0),
  needsInfo: z.number().int().nonnegative().default(0),
  resolved: z.number().int().nonnegative().default(0),
  closed: z.number().int().nonnegative().default(0),
  active: z.number().int().nonnegative().default(0),
  actionNeeded: z.number().int().nonnegative().default(0),
  resolvedAndClosed: z.number().int().nonnegative().default(0),
});

export const paginatedTicketsResponseSchema = z.object({
  items: z.array(ticketResponseSchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  totalPages: z.number().int().positive(),
  hasMore: z.boolean(),
  summary: ticketSummaryCountsSchema,
});

export class PaginatedTicketsResponseDto extends createZodDto(
  paginatedTicketsResponseSchema,
) {}
export type TicketSummaryCounts = z.infer<typeof ticketSummaryCountsSchema>;

export const ticketEmailDeliveryLogItemSchema = z.object({
  id: z.string(),
  ticketId: z.string().nullable().default(null),
  userId: z.string().nullable().default(null),
  recipientEmail: z.string(),
  templateKey: z.string(),
  subject: z.string(),
  status: z.enum([
    'PENDING',
    'QUEUED',
    'PROCESSING',
    'RETRYING',
    'SENT',
    'FAILED',
    'SUPPRESSED',
  ]),
  attempts: z.number().int().nonnegative().default(0),
  attemptsMade: z.number().int().nonnegative().default(0),
  maxAttempts: z.number().int().positive().default(5),
  isRetryable: z.boolean().default(true),
  lastError: z.string().nullable().default(null),
  transport: z.string().nullable().optional().default(null),
  messageId: z.string().nullable().optional().default(null),
  nextRetryAt: dateToIsoString.nullable().default(null),
  sentAt: dateToIsoString.nullable().default(null),
  createdAt: dateToIsoString,
});

export class TicketEmailDeliveryLogItemDto extends createZodDto(
  ticketEmailDeliveryLogItemSchema,
) {}
