import { PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

/** Validates and transforms a request part with a shared Zod schema. */
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}
  transform(value: unknown): T {
    return this.schema.parse(value);
  }
}

export const zod = <T>(schema: ZodType<T>) => new ZodPipe<T>(schema);
