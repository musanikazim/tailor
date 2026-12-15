import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Prisma } from '@tailor/database';
import { AppError, type ErrorCode, type FieldError, titleFor } from './errors.js';

interface ProblemBody {
  type: string;
  title: string;
  status: number;
  code: ErrorCode;
  detail?: string;
  requestId: string;
  errors?: FieldError[];
}

/**
 * Turns any error into an RFC 9457 problem answer with a stable code and the
 * request ID. Used by Nest for controller errors and by main.ts as the last
 * Express error handler, so contract validation errors get the same shape.
 */
@Catch()
export class ProblemFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  catch(error: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    sendProblem(error, http.getRequest<Request>(), http.getResponse<Response>(), this.logger);
  }
}

export function sendProblem(error: unknown, req: Request, res: Response, logger: Logger): void {
  const problem = toProblem(error, String(req.requestId ?? ''));
  if (problem.status >= 500) {
    // Log the cause, never the request body: it may hold passwords.
    logger.error(
      `${req.method} ${req.path} failed [${problem.requestId}]`,
      (error as Error)?.stack,
    );
  }
  if (res.headersSent) return;
  res.status(problem.status).type('application/problem+json').json(problem);
}

function toProblem(error: unknown, requestId: string): ProblemBody {
  const make = (code: ErrorCode, status: number, detail?: string, errors?: FieldError[]) => ({
    type: `urn:tailor:error:${code.toLowerCase().replaceAll('_', '-')}`,
    title: titleFor(code),
    status,
    code,
    ...(detail ? { detail } : {}),
    requestId,
    ...(errors?.length ? { errors } : {}),
  });

  if (error instanceof AppError) {
    return { ...make(error.code, error.status, error.detail, error.errors), ...error.extra };
  }

  if (error instanceof ThrottlerException) {
    return make('RATE_LIMITED', 429);
  }

  // Errors raised by express-openapi-validator while checking the contract.
  if (isContractError(error)) {
    if (error.status === 413) return make('FILE_TOO_LARGE', 413);
    if (error.status === 404) return make('NOT_FOUND', 404);
    if (error.status === 401) return make('SIGN_IN_REQUIRED', 401);
    if (error.status >= 500) return make('INTERNAL_ERROR', 500);
    const errors = (error.errors ?? []).map((e) => ({
      field: (e.path ?? '').replace(/^\/(body|query|params|headers)\//, '').replaceAll('/', '.'),
      message: e.message ?? 'is not valid',
    }));
    // A wrong method on a known path or an unsupported media type is still a client error.
    return make('VALIDATION_FAILED', 400, undefined, errors);
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') return make('ALREADY_EXISTS', 409);
    if (error.code === 'P2025') return make('NOT_FOUND', 404);
  }

  if (error instanceof HttpException) {
    const status = error.getStatus();
    if (status === 404) return make('NOT_FOUND', 404);
    if (status === 401) return make('SIGN_IN_REQUIRED', 401);
    if (status === 403) return make('PERMISSION_DENIED', 403);
    if (status === 429) return make('RATE_LIMITED', 429);
    if (status < 500) return make('VALIDATION_FAILED', 400, error.message);
  }

  return make('INTERNAL_ERROR', 500);
}

interface ContractError {
  status: number;
  errors?: { path?: string; message?: string }[];
}

function isContractError(error: unknown): error is ContractError {
  return (
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    typeof (error as ContractError).status === 'number' &&
    'errors' in error
  );
}
