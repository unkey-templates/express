import type { NextFunction, Request, Response } from 'express';

import { logger } from '../logger.js';

export type FieldError = {
  path: string;
  message: string;
};

export type ProblemBody = {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
  requestId: string;
  errors: FieldError[];
};

const TITLES: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  413: 'Payload Too Large',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Entity',
  500: 'Internal Server Error',
  503: 'Service Unavailable',
};

const SLUGS: Record<number, string> = {
  400: 'bad-request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not-found',
  409: 'conflict',
  413: 'payload-too-large',
  415: 'unsupported-media-type',
  422: 'unprocessable-entity',
  500: 'internal-server-error',
  503: 'service-unavailable',
};

export class ProblemError extends Error {
  readonly status: number;
  readonly detail: string;
  readonly errors: FieldError[];
  readonly title: string;
  readonly type: string;

  constructor(status: number, detail: string, errors: FieldError[] = []) {
    super(detail);
    this.name = 'ProblemError';
    this.status = status;
    this.detail = detail;
    this.errors = errors;
    this.title = TITLES[status] ?? 'Error';
    this.type = `https://unkey.com/problems/${SLUGS[status] ?? 'error'}`;
  }

  toBody(instance: string, requestId: string): ProblemBody {
    return {
      type: this.type,
      title: this.title,
      status: this.status,
      detail: this.detail,
      instance,
      requestId,
      errors: this.errors,
    };
  }
}

export function badRequest(detail: string, errors: FieldError[] = []): ProblemError {
  return new ProblemError(400, detail, errors);
}

export function unauthorized(detail = 'Invalid API key'): ProblemError {
  return new ProblemError(401, detail);
}

export function forbidden(detail: string): ProblemError {
  return new ProblemError(403, detail);
}

export function notFound(detail: string): ProblemError {
  return new ProblemError(404, detail);
}

export function conflict(detail: string): ProblemError {
  return new ProblemError(409, detail);
}

export function unprocessable(detail: string, errors: FieldError[] = []): ProblemError {
  return new ProblemError(422, detail, errors);
}

export function unsupportedMediaType(detail: string): ProblemError {
  return new ProblemError(415, detail);
}

export function serverError(detail = 'An unexpected error occurred'): ProblemError {
  return new ProblemError(500, detail);
}

export function requestIdOf(req: Request): string {
  const id = req.id;
  if (typeof id === 'string' && id.length > 0) return id;
  if (typeof id === 'number') return String(id);
  const header = req.headers['x-request-id'];
  if (typeof header === 'string' && header.length > 0) return header;
  return 'unknown';
}

export function sendProblem(res: Response, problem: ProblemBody): void {
  if (problem.status === 401) {
    res.setHeader('WWW-Authenticate', 'Bearer');
  }
  res.status(problem.status);
  res.setHeader('Content-Type', 'application/problem+json');
  res.json(problem);
}

export function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  if ('code' in error && (error as { code?: unknown }).code === '23505') return true;
  if ('cause' in error) return isUniqueViolation((error as { cause?: unknown }).cause);
  return false;
}

function isJsonParseError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { type?: unknown; status?: unknown; statusCode?: unknown };
  return candidate.type === 'entity.parse.failed' || (candidate.status === 400 && error instanceof SyntaxError);
}

function isPayloadTooLarge(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { type?: unknown; status?: unknown };
  return candidate.type === 'entity.too.large' || candidate.status === 413;
}

export function errorHandler(error: unknown, req: Request, res: Response, next: NextFunction): void {
  const requestId = requestIdOf(req);
  const instance = req.originalUrl;

  // The response is already on the wire, so a problem body cannot be written.
  // Hand back to Express, which closes the connection.
  if (res.headersSent) {
    logger.error({ err: error, requestId }, 'error after response started');
    next(error);
    return;
  }

  if (error instanceof ProblemError) {
    sendProblem(res, error.toBody(instance, requestId));
    return;
  }

  if (isPayloadTooLarge(error)) {
    sendProblem(res, new ProblemError(413, 'Request body is too large').toBody(instance, requestId));
    return;
  }

  if (isJsonParseError(error)) {
    sendProblem(res, badRequest('Malformed JSON body').toBody(instance, requestId));
    return;
  }

  logger.error({ err: error, requestId }, 'unhandled error');
  sendProblem(res, serverError().toBody(instance, requestId));
}
