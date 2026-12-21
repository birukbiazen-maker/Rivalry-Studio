import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { ZodError } from 'zod';
import { Prisma } from '../generated/prisma/client';
import { AppError } from './errors';
import { logger } from './logger';
import { reportError } from './observability';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();
    const body = toBody(exception);
    if (body.statusCode >= 500) {
      logger.error({ err: exception, path: req.url, method: req.method }, 'unhandled error');
      reportError(exception, { path: req.url });
    }
    if (body.code === 'rate_limited' && typeof (body.details as { retryAfterSec?: number })?.retryAfterSec === 'number') {
      res.setHeader('Retry-After', String((body.details as { retryAfterSec: number }).retryAfterSec));
    }
    if (!res.headersSent) res.status(body.statusCode).json(body);
  }
}

export function toBody(exception: unknown): { statusCode: number; code: string; message: string; details?: unknown } {
  if (exception instanceof AppError) {
    return { statusCode: exception.status, code: exception.code, message: exception.message, details: exception.details };
  }
  if (exception instanceof ZodError) {
    return {
      statusCode: 400,
      code: 'validation_failed',
      message: exception.issues[0]?.message ?? 'Some fields need attention.',
      details: exception.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    };
  }
  if (exception instanceof Prisma.PrismaClientKnownRequestError) {
    if (exception.code === 'P2002') return { statusCode: 409, code: 'already_exists', message: 'That already exists.' };
    if (exception.code === 'P2025') return { statusCode: 404, code: 'not_found', message: 'That could not be found.' };
  }
  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const r = exception.getResponse();
    const message = typeof r === 'string' ? r : ((r as { message?: string | string[] }).message ?? exception.message);
    return { statusCode: status, code: status === 404 ? 'not_found' : 'http_error', message: Array.isArray(message) ? message.join(', ') : message };
  }
  return { statusCode: 500, code: 'internal_error', message: 'Something went wrong on our side. Please try again in a moment.' };
}
