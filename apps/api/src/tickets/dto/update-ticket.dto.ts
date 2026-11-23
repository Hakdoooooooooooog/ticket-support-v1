import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { ticketPriorityEnum, departmentEnum, encryptedAttachmentSchema } from './create-ticket.dto.js';

export const ticketStatusEnum = z.enum([
  'OPEN',
  'IN_PROGRESS',
  'NEEDS_INFO',
  'RESOLVED',
  'CLOSED',
]);
export type TicketStatusType = z.infer<typeof ticketStatusEnum>;

export enum TicketStatus {
  OPEN = 'OPEN',
  IN_PROGRESS = 'IN_PROGRESS',
  NEEDS_INFO = 'NEEDS_INFO',
  RESOLVED = 'RESOLVED',
  CLOSED = 'CLOSED',
}

// 1. Single source of truth for validation, type inference, and OpenAPI documentation
export const updateTicketSchema = z.object({
  title: z
    .string()
    .trim()
    .min(5)
    .max(100)
    .optional()
    .describe('Updated title of the ticket (5-100 characters)'),
  description: z
    .string()
    .trim()
    .min(10)
    .max(1500)
    .optional()
    .describe('Updated detailed description of the issue (10-1500 characters)'),
  priority: ticketPriorityEnum
    .optional()
    .describe('Updated priority level: LOW, MEDIUM, HIGH, URGENT'),
  status: ticketStatusEnum
    .optional()
    .describe('Updated ticket status: OPEN, IN_PROGRESS, NEEDS_INFO, RESOLVED, CLOSED'),
  department: departmentEnum
    .optional()
    .describe('Updated ticket department: TECHNICAL_SUPPORT, GENERAL'),
  assigneeId: z
    .string()
    .nullable()
    .optional()
    .describe('Assigned IT agent User ID (or null to unassign)'),
  encryptedAttachment: encryptedAttachmentSchema
    .nullable()
    .optional()
    .describe('Optional image attachment to add/replace (or null to remove)'),
  amendmentNote: z
    .string()
    .trim()
    .min(2)
    .max(400)
    .optional()
    .describe('Optional customer amendment summary or admin follow-up request note (max 400 characters)'),
  resolutionNote: z
    .string()
    .trim()
    .min(15, { message: 'Resolution note must be at least 15 characters long' })
    .max(800, { message: 'Resolution note cannot exceed 800 characters' })
    .optional()
    .describe('Public resolution note recorded when resolving a ticket (15-800 characters)'),
  confirmEscalationOverride: z
    .boolean()
    .optional()
    .describe('Explicit Admin confirmation required when downgrading an auto-escalated or urgent ticket'),
  overrideReason: z
    .string()
    .trim()
    .min(15, { message: 'Escalation override reason must be at least 15 characters long' })
    .max(400)
    .optional()
    .describe('Mandatory Admin justification when overriding escalation priority (15-400 characters)'),
  handoffReason: z
    .string()
    .trim()
    .min(10, { message: 'Handoff reason must be at least 10 characters long' })
    .max(400)
    .optional()
    .describe('Mandatory reason when unassigning or reassigning an active ticket (10-400 characters)'),
  actorId: z
    .string()
    .optional()
    .describe('Optional User ID performing the amendment or follow-up request'),
});

export type UpdateTicketInput = z.infer<typeof updateTicketSchema>;

// 2. Turns into a DTO usable in NestJS Controllers and visible in Swagger
export class UpdateTicketDto extends createZodDto(updateTicketSchema) {}

export const createCommentSchema = z.object({
  content: z
    .string()
    .trim()
    .min(2, { message: 'Comment must be at least 2 characters' })
    .max(800, { message: 'Comment cannot exceed 800 characters' })
    .describe('Comment or resolution note content (max 800 characters)'),
  authorId: z
    .string()
    .optional()
    .describe('Optional author User ID'),
  isInternal: z
    .boolean()
    .optional()
    .describe('When true, the note is only visible to staff (ADMIN/AGENT)'),
  encryptedAttachment: encryptedAttachmentSchema
    .optional()
    .describe('Optional image attachment for this comment'),
});

export class CreateCommentDto extends createZodDto(createCommentSchema) {}
