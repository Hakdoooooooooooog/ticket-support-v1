import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { dateToIsoString } from '../../common/schemas/common.schema.js';

export const userResponseSchema = z.object({
  id: z.string().default(''),
  email: z.string().default(''),
  fullName: z.string().default('User'),
  role: z.enum(['ADMIN', 'AGENT', 'CUSTOMER']).default('CUSTOMER'),
  emailVerified: z.boolean().default(true),
  pendingEmail: z.string().nullable().optional().default(null),
  isDemo: z.boolean().optional().default(false),
  createdAt: dateToIsoString.default(() => new Date().toISOString()),
});

export const authResponseSchema = z.object({
  accessToken: z.string().default(''),
  user: userResponseSchema,
  message: z.string().optional().default('Success'),
  refreshToken: z.string().optional(),
  requiresVerification: z.boolean().optional().default(false),
  retryAfterSeconds: z.number().int().optional(),
});

export class UserResponseDto extends createZodDto(userResponseSchema) {}
export class AuthResponseDto extends createZodDto(authResponseSchema) {}

export const userDataExportResponseSchema = z.object({
  exportedAt: z.string(),
  user: z.object({
    id: z.string(),
    email: z.string(),
    fullName: z.string(),
    role: z.enum(['ADMIN', 'AGENT', 'CUSTOMER']),
    department: z.string().nullable(),
    emailVerified: z.boolean(),
    emailVerifiedAt: z.string().nullable(),
    emailNotificationsEnabled: z.boolean(),
    emailNotificationPreferences: z.unknown().nullable(),
    isDemo: z.boolean(),
    createdAt: z.string(),
    updatedAt: z.string(),
  }),
  tickets: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      description: z.string(),
      status: z.string(),
      priority: z.string(),
      department: z.string(),
      csatRating: z.number().nullable(),
      csatComment: z.string().nullable(),
      csatRatedAt: z.string().nullable(),
      createdAt: z.string(),
      updatedAt: z.string(),
      comments: z.array(
        z.object({
          id: z.string(),
          content: z.string(),
          isInternal: z.boolean(),
          createdAt: z.string(),
        }),
      ),
    }),
  ),
  comments: z.array(
    z.object({
      id: z.string(),
      ticketId: z.string(),
      content: z.string(),
      isInternal: z.boolean(),
      createdAt: z.string(),
    }),
  ),
  notifications: z.array(
    z.object({
      id: z.string(),
      ticketId: z.string(),
      type: z.string(),
      title: z.string(),
      message: z.string(),
      read: z.boolean(),
      createdAt: z.string(),
    }),
  ),
  articleFeedback: z.array(
    z.object({
      articleId: z.string(),
      helpful: z.boolean(),
      createdAt: z.string(),
    }),
  ),
});

export class UserDataExportResponseDto extends createZodDto(
  userDataExportResponseSchema,
) {}
