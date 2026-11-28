import { applyDecorators, PipeTransform } from '@nestjs/common';
import { ApiBody } from '@nestjs/swagger';
import { z, type ZodType } from 'zod';

/** Valida y transforma el cuerpo con un esquema zod de @dental/shared. */
export class ZodPipe<T extends ZodType> implements PipeTransform {
  constructor(private readonly schema: T) {}
  transform(value: unknown): z.output<T> {
    return this.schema.parse(value);
  }
}

/** Documenta el cuerpo en OpenAPI a partir del mismo esquema zod (una sola fuente de verdad). */
export const ApiZodBody = (schema: ZodType) =>
  applyDecorators(
    ApiBody({ schema: z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as object }),
  );
