import {
  PipeTransform,
  Injectable,
  ArgumentMetadata,
  BadRequestException,
} from '@nestjs/common';
import type { ZodType } from 'zod';
import { ZodError } from 'zod';
import { sanitizeDeep } from '../utils/sanitize.util.js';

export function isZodDto(metatype: unknown): metatype is { isZodDto: true; schema: ZodType } {
  return Boolean(
    metatype &&
      (typeof metatype === 'object' || typeof metatype === 'function') &&
      'isZodDto' in metatype &&
      (metatype as { isZodDto?: boolean }).isZodDto === true &&
      'schema' in metatype,
  );
}

@Injectable()
export class ZodValidationPipe implements PipeTransform {
  constructor(private readonly schema?: ZodType) {}

  transform(value: unknown, metadata?: ArgumentMetadata) {
    // Skip custom parameters (e.g. WebSocket @ConnectedSocket() client: Socket)
    if (metadata?.type === 'custom') {
      return value;
    }

    // Do not attempt to sanitize complex class instances (Socket, EventEmitter, Streams)
    if (
      value &&
      typeof value === 'object' &&
      !(value instanceof Date) &&
      !Array.isArray(value) &&
      Object.getPrototypeOf(value) !== null &&
      Object.getPrototypeOf(value) !== Object.prototype
    ) {
      return value;
    }

    const sanitizedValue = sanitizeDeep(value);

    if (this.schema && metadata?.type && metadata.type !== 'body') {
      return sanitizedValue;
    }

    const targetSchema: ZodType | undefined =
      this.schema ??
      (metadata?.metatype && isZodDto(metadata.metatype)
        ? metadata.metatype.schema
        : undefined);

    if (!targetSchema) {
      return sanitizedValue;
    }

    const result = targetSchema.safeParse(sanitizedValue);

    if (!result.success) {
      const formattedErrors = (result.error as ZodError).issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
        code: issue.code,
      }));

      throw new BadRequestException({
        statusCode: 400,
        message: 'Validation failed',
        errors: formattedErrors,
      });
    }

    return sanitizeDeep(result.data);
  }
}


