import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';

export function isValidIanaTimezone(timeZone: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone });
    return true;
  } catch {
    return false;
  }
}

export const workingWindowSchema = z.object({
  weekday: z.number().int().min(0).max(6),
  startMinute: z.number().int().min(0).max(1439),
  endMinute: z.number().int().min(1).max(1440),
});

export const updateSlaPolicySchema = z.object({
  firstResponseMinutes: z.number().int().min(1).optional(),
  resolutionMinutes: z.number().int().min(1).optional(),
  warnAtPercent: z.number().int().min(1).max(99).optional(),
  is24x7: z.boolean().optional(),
  enabled: z.boolean().optional(),
  calendarId: z.string().nullable().optional(),
});

export class UpdateSlaPolicyDto extends createZodDto(updateSlaPolicySchema) {}

export const createBusinessCalendarSchema = z.object({
  name: z.string().min(1).max(100),
  timezone: z
    .string()
    .refine(isValidIanaTimezone, 'Must be a valid IANA timezone')
    .default('Asia/Manila'),
  isDefault: z.boolean().default(false),
  workingWindows: z.array(workingWindowSchema).default([]),
});

export class CreateBusinessCalendarDto extends createZodDto(createBusinessCalendarSchema) {}

export const updateBusinessCalendarSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  timezone: z
    .string()
    .refine(isValidIanaTimezone, 'Must be a valid IANA timezone')
    .optional(),
  isDefault: z.boolean().optional(),
  workingWindows: z.array(workingWindowSchema).optional(),
});

export class UpdateBusinessCalendarDto extends createZodDto(updateBusinessCalendarSchema) {}

export const addHolidaySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be formatted as YYYY-MM-DD'),
  name: z.string().min(1).max(100),
  isMovable: z.boolean().default(false),
});

export class AddHolidayDto extends createZodDto(addHolidaySchema) {}

export const importWorkflowPolicyItemSchema = z.object({
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']),
  department: z.enum(['TECHNICAL_SUPPORT', 'GENERAL']).nullable().optional(),
  name: z.string().trim().min(1).max(100).optional(),
  firstResponseMinutes: z.number().int().min(1),
  resolutionMinutes: z.number().int().min(1),
  warnAtPercent: z.number().int().min(1).max(99).default(75),
  is24x7: z.boolean().default(false),
  enabled: z.boolean().default(true),
});

export const importSlaWorkflowSchema = z.object({
  calendar: z
    .object({
      name: z.string().trim().min(1).max(100).optional(),
      timezone: z
        .string()
        .trim()
        .refine(isValidIanaTimezone, 'Must be a valid IANA timezone')
        .optional(),
      workingWindows: z.array(workingWindowSchema).optional(),
      holidays: z.array(addHolidaySchema).optional(),
      replaceHolidays: z.boolean().default(false),
    })
    .optional(),
  policies: z.array(importWorkflowPolicyItemSchema).optional(),
});

export class ImportSlaWorkflowDto extends createZodDto(importSlaWorkflowSchema) {}
