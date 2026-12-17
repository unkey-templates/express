import { sql } from 'drizzle-orm';
import { Router } from 'express';

import { db } from '../db/client.js';
import { logger } from '../logger.js';
import { ProblemError, requestIdOf, sendProblem } from '../http/errors.js';
import { apiInfoSchema, healthSchema } from '../http/schemas.js';
import { getOpenApiDocument } from '../openapi/document.js';
import { jsonResponse, problemResponse, registry } from '../openapi/registry.js';
import { loadConfig } from '../config.js';
import { version } from '../version.js';

export const metaRouter = Router({ caseSensitive: true });

registry.registerPath({
  method: 'get',
  path: '/',
  tags: ['Meta'],
  summary: 'API info',
  responses: {
    200: jsonResponse('Service name and links to docs, the OpenAPI document, and the health check.', apiInfoSchema),
  },
});

registry.registerPath({
  method: 'get',
  path: '/healthz',
  tags: ['Meta'],
  summary: 'Health check',
  description: 'Returns 200 when the process can run a query against Postgres.',
  responses: {
    200: jsonResponse('Postgres is reachable.', healthSchema),
    503: problemResponse('Postgres is not reachable.'),
  },
});

metaRouter.get('/', (_req, res) => {
  const config = loadConfig();
  res.json({
    name: 'Projects & Tasks API',
    version,
    docs: '/docs',
    openapi: '/openapi.json',
    health: '/healthz',
    region: config.UNKEY_REGION,
    deploymentId: config.UNKEY_DEPLOYMENT_ID ?? null,
  });
});

metaRouter.get('/healthz', async (req, res) => {
  try {
    await db.execute(sql`select 1`);
    res.json({ status: 'ok', database: 'up' });
  } catch (error) {
    logger.error({ err: error, requestId: requestIdOf(req) }, 'database health check failed');
    sendProblem(res, new ProblemError(503, 'Database connectivity check failed').toBody(req.originalUrl, requestIdOf(req)));
  }
});

metaRouter.get('/openapi.json', (_req, res) => {
  res.json(getOpenApiDocument());
});
