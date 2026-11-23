import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { WORKFLOW_MIN_LENGTHS } from '../../constants/tickets.constants.js';

const starSchema = z
  .number()
  .int()
  .min(1, 'Rating must be at least 1 star')
  .max(5, 'Rating cannot exceed 5 stars');

export const createCsatSchema = z
  .object({
    rating: starSchema,
    responseRating: starSchema.optional(),
    communicationRating: starSchema.optional(),
    resolutionRating: starSchema.optional(),
    comment: z
      .string()
      .trim()
      .max(400, 'Feedback comment cannot exceed 400 characters')
      .nullable()
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.rating <= 2) {
      const cleanComment = (data.comment || '').trim();
      if (cleanComment.length < WORKFLOW_MIN_LENGTHS.LOW_CSAT_COMMENT) {
        ctx.addIssue({
          code: 'custom',
          path: ['comment'],
          message: `Please share at least ${WORKFLOW_MIN_LENGTHS.LOW_CSAT_COMMENT} characters explaining what could be improved for ratings of 1 or 2 stars.`,
        });
      }
    }
  });

export class CreateCsatDto extends createZodDto(createCsatSchema) {}
