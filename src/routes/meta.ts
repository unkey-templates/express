import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { sql } from 'drizzle-orm';
import { Router } from 'express';

import { db } from '../db/client.js';
import { logger } from '../logger.js';
import { requestIdOf } from '../http/errors.js';
import { apiInfoSchema, healthSchema } from '../http/schemas.js';
import { getOpenApiDocument } from '../openapi/document.js';
import { jsonResponse, registry } from '../openapi/registry.js';
import { version } from '../version.js';

export const metaRouter = Router({ caseSensitive: true });

/** Resolves to `public/` from both `src/routes` and `dist/routes`. */
export const publicDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../public');

registry.registerPath({
  method: 'get',
  path: '/',
  tags: ['Meta'],
  summary: 'Demo page or API info',
  description: 'Serves the interactive demo as HTML. Send Accept: application/json for the service name and links.',
  responses: {
    200: {
      description: 'The demo page, or the service name and links to docs, the OpenAPI document, and the health check.',
      content: {
        'text/html': { schema: { type: 'string' } },
        'application/json': { schema: apiInfoSchema },
      },
    },
  },
});

registry.registerPath({
  method: 'get',
  path: '/healthz',
  tags: ['Meta'],
  summary: 'Health check',
  description:
    'Returns 200 while the process can serve and reports whether Postgres answers. It stays 200 when Postgres is down, because a failing check makes Unkey restart the instance, and a restart does not fix the database.',
  responses: {
    200: jsonResponse('The process is up. `database` is `up` or `down`.', healthSchema),
  },
});

metaRouter.get('/', (_req, res, next) => {
  const sendPage = () => {
    res.sendFile('index.html', { root: publicDir }, (error) => {
      if (error) next(error);
    });
  };
  res.format({
    html: sendPage,
    json: () => {
      res.json({
        name: 'Projects & Tasks API',
        version,
        docs: '/docs',
        openapi: '/openapi.json',
        health: '/healthz',
      });
    },
    default: sendPage,
  });
});

metaRouter.get('/healthz', async (req, res) => {
  try {
    await db.execute(sql`select 1`);
    res.json({ status: 'ok', database: 'up' });
  } catch (error) {
    logger.warn({ err: error, requestId: requestIdOf(req) }, 'database health check failed');
    res.json({ status: 'ok', database: 'down' });
  }
});

metaRouter.get('/openapi.json', (_req, res) => {
  res.json(getOpenApiDocument());
});
