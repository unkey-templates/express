import type { NextFunction, Request, RequestHandler, Response } from 'express';

import { unprocessable, type FieldError } from './errors.js';
import type { z } from '../openapi/zod.js';

type Parsed<P, Q, B> = {
  params: P;
  query: Q;
  body: B;
};

function fieldErrors(error: z.ZodError, location: string): FieldError[] {
  return error.issues.map((issue) => ({
    path: [location, ...issue.path.map(String)].join('.'),
    message: issue.message,
  }));
}

export function withValidation<P, Q, B>(
  schemas: {
    params?: z.ZodType<P>;
    query?: z.ZodType<Q>;
    body?: z.ZodType<B>;
  },
  handler: (req: Request, res: Response, parsed: Parsed<P, Q, B>) => Promise<void> | void,
): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const errors: FieldError[] = [];

    const params = schemas.params
      ? schemas.params.safeParse(req.params)
      : { success: true as const, data: {} as P };
    if (!params.success) errors.push(...fieldErrors(params.error, 'params'));

    const query = schemas.query
      ? schemas.query.safeParse(req.query)
      : { success: true as const, data: {} as Q };
    if (!query.success) errors.push(...fieldErrors(query.error, 'query'));

    const body = schemas.body
      ? schemas.body.safeParse(req.body ?? {})
      : { success: true as const, data: {} as B };
    if (!body.success) errors.push(...fieldErrors(body.error, 'body'));

    if (errors.length > 0 || !params.success || !query.success || !body.success) {
      next(unprocessable('Request validation failed', errors));
      return;
    }

    Promise.resolve(
      handler(req, res, {
        params: params.data,
        query: query.data,
        body: body.data,
      }),
    ).catch(next);
  };
}
