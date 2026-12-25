import { randomUUID } from 'node:crypto';

import { Scalar } from '@scalar/express-api-reference';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';

import { requirePrincipal } from './auth/middleware.js';
import { loadConfig } from './config.js';
import {
  errorHandler,
  notFound,
  requestIdOf,
  sendProblem,
  unsupportedMediaType,
} from './http/errors.js';
import { logger } from './logger.js';
import { demoRouter } from './routes/demo.js';
import { labelsRouter } from './routes/labels.js';
import { metaRouter, publicDir } from './routes/meta.js';
import { projectsRouter } from './routes/projects.js';
import { tasksRouter } from './routes/tasks.js';

const REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;
const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);

/**
 * `express.json` ignores a body whose media type is not JSON, which turns a wrong
 * `Content-Type` into a confusing "field is required" 422. Answer 415 instead, so the
 * caller is told the real problem.
 */
function requireJsonBody(req: Request, _res: Response, next: NextFunction): void {
  if (!BODY_METHODS.has(req.method)) {
    next();
    return;
  }
  const hasBody = req.headers['transfer-encoding'] !== undefined || Number(req.headers['content-length'] ?? 0) > 0;
  if (hasBody && !req.is('application/json')) {
    next(
      unsupportedMediaType(
        `Content-Type must be application/json, received ${req.headers['content-type'] ?? 'none'}`,
      ),
    );
    return;
  }
  next();
}

export function createApp() {
  const config = loadConfig();
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  // The Unkey gateway matches its Key Auth policy on the literal prefix `/v1/`.
  // Express routes case-insensitively by default, so without this `/V1/projects`
  // would reach a protected handler on a path the gateway's policy never matched.
  app.set('case sensitive routing', true);

  app.use(
    pinoHttp({
      logger,
      genReqId(req, res) {
        const header = req.headers['x-request-id'];
        const incoming = Array.isArray(header) ? header[0] : header;
        const id = incoming && REQUEST_ID.test(incoming) ? incoming : randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      customLogLevel(_req, res, error) {
        if (error || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
      autoLogging: {
        ignore: (req) => req.url?.split('?')[0] === '/healthz',
      },
      customAttributeKeys: { reqId: 'requestId' },
    }),
  );

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          ...helmet.contentSecurityPolicy.getDefaultDirectives(),
          'script-src': ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net'],
          'style-src': ["'self'", "'unsafe-inline'", 'https://cdn.jsdelivr.net'],
          'img-src': ["'self'", 'data:', 'https:'],
          'font-src': ["'self'", 'data:', 'https://cdn.jsdelivr.net'],
          'connect-src': ["'self'", 'https://cdn.jsdelivr.net'],
          'worker-src': ["'self'", 'blob:'],
          // Safari applies this to http://127.0.0.1, which breaks the page in local development.
          'upgrade-insecure-requests': null,
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );

  const origin =
    config.CORS_ORIGIN === '*'
      ? '*'
      : config.CORS_ORIGIN.split(',')
          .map((value) => value.trim())
          .filter((value) => value.length > 0);

  app.use(
    cors({
      origin,
      exposedHeaders: ['X-Request-Id'],
    }),
  );

  app.use(requireJsonBody);
  app.use(express.json({ limit: '100kb' }));
  app.use(metaRouter);
  app.use('/assets', express.static(publicDir, { index: false }));
  app.use('/demo', demoRouter);
  app.use(
    '/docs',
    Scalar({
      pageTitle: 'Projects & Tasks API',
      url: '/openapi.json',
      theme: 'kepler',
    }),
  );

  const v1 = express.Router({ caseSensitive: true });
  // Per-caller data behind an API key. Express adds an ETag but no freshness
  // directive, which lets a shared cache serve one caller's page to the next.
  v1.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  v1.use(requirePrincipal);
  v1.use('/projects', projectsRouter);
  v1.use('/tasks', tasksRouter);
  v1.use('/labels', labelsRouter);
  app.use('/v1', v1);

  app.use((req, res) => {
    sendProblem(res, notFound(`No route for ${req.method} ${req.path}`).toBody(req.originalUrl, requestIdOf(req)));
  });
  app.use(errorHandler);

  return app;
}
