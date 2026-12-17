import { randomUUID } from 'node:crypto';

import { Scalar } from '@scalar/express-api-reference';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';

import { requireAuth } from './auth/middleware.js';
import { loadConfig } from './config.js';
import { errorHandler, notFound, requestIdOf, sendProblem } from './http/errors.js';
import { logger } from './logger.js';
import { keysRouter } from './routes/keys.js';
import { labelsRouter } from './routes/labels.js';
import { metaRouter } from './routes/meta.js';
import { projectsRouter } from './routes/projects.js';
import { tasksRouter } from './routes/tasks.js';

const REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;

export function createApp() {
  const config = loadConfig();
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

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

  app.use(express.json({ limit: '100kb' }));
  app.use(metaRouter);
  app.use(
    '/docs',
    Scalar({
      pageTitle: 'Projects & Tasks API',
      url: '/openapi.json',
      theme: 'kepler',
    }),
  );

  const v1 = express.Router();
  v1.use(requireAuth);
  v1.use('/auth/keys', keysRouter);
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
