import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { ZodValidationPipe } from '../../../src/common/pipes/zod-validation.pipe.js';

const testSchema = z.object({
  username: z.string().min(3),
  age: z.number().min(18),
});

class SampleZodDto extends createZodDto(testSchema) {}

describe('ZodValidationPipe', () => {
  describe('with explicit schema passed to constructor', () => {
    const pipe = new ZodValidationPipe(testSchema);

    it('should parse and return valid payload', () => {
      const input = { username: 'alex', age: 25 };
      const result = pipe.transform(input, {} as any);
      expect(result).toEqual(input);
    });

    it('should throw BadRequestException on invalid input with structured field errors', () => {
      const invalidInput = { username: 'al', age: 15 };

      try {
        pipe.transform(invalidInput, {} as any);
        expect.fail('Should have thrown BadRequestException');
      } catch (err) {
        expect(err).toBeInstanceOf(BadRequestException);
        const response = (err as BadRequestException).getResponse() as any;
        expect(response.statusCode).toBe(400);
        expect(response.errors).toHaveLength(2);
        expect(response.errors[0].field).toBe('username');
        expect(response.errors[1].field).toBe('age');
      }
    });
  });

  describe('with automatic createZodDto metatype resolution', () => {
    const pipe = new ZodValidationPipe();

    it('should resolve and validate against DTO schema from argument metadata', () => {
      const validPayload = { username: 'darenz', age: 22 };
      const result = pipe.transform(validPayload, {
        type: 'body',
        metatype: SampleZodDto,
      });

      expect(result).toEqual(validPayload);
    });

    it('should throw BadRequestException when payload fails DTO validation', () => {
      const invalidPayload = { username: 'd', age: 12 };

      expect(() =>
        pipe.transform(invalidPayload, {
          type: 'body',
          metatype: SampleZodDto,
        }),
      ).toThrow(BadRequestException);
    });

    it('should pass value through untouched when metadata is not a ZodDto', () => {
      const value = 'raw-string';
      const result = pipe.transform(value, {
        type: 'param',
        metatype: String,
      });

      expect(result).toBe('raw-string');
    });

    it('should sanitize XSS script blocks, HTML tags, and inline event handlers from inputs', () => {
      const xssPayload = {
        username: '  <script>alert("xss")</script><b>darenz</b>  ',
        age: 24,
      };
      const result = pipe.transform(xssPayload, {
        type: 'body',
        metatype: SampleZodDto,
      }) as { username: string; age: number };

      expect(result.username).toBe('darenz');
      expect(result.age).toBe(24);
    });

    it('should bypass custom parameters like WebSocket @ConnectedSocket() client', () => {
      class MockSocket {
        id = 'socket-abc';
        server: any;
        constructor() {
          this.server = { socket: this }; // circular reference
        }
      }

      const socketInstance = new MockSocket();
      const result = pipe.transform(socketInstance, {
        type: 'custom',
        data: 'client',
      });

      expect(result).toBe(socketInstance);
    });

    it('should handle circular references in plain objects without throwing Maximum call stack size exceeded', () => {
      const circularObj: any = { username: 'darenz', age: 30 };
      circularObj.self = circularObj;

      expect(() => {
        const result = pipe.transform(circularObj, {
          type: 'body',
          metatype: SampleZodDto,
        }) as Record<string, unknown>;
        expect(result).toBeDefined();
        expect(result.username).toBe('darenz');
      }).not.toThrow();
    });

    it('should prevent prototype pollution properties (__proto__, constructor, prototype)', () => {
      const maliciousPayload = JSON.parse(
        '{"username": "darenz", "age": 30, "__proto__": {"polluted": true}}',
      );
      const result = pipe.transform(maliciousPayload, {
        type: 'body',
        metatype: SampleZodDto,
      }) as Record<string, unknown>;

      expect(result.username).toBe('darenz');
      expect(({} as any).polluted).toBeUndefined();
      expect(Object.prototype.hasOwnProperty.call(result, '__proto__')).toBe(false);
    });
  });
});
