import { pino, type Logger } from 'pino';

import { loadConfig } from './config.js';

const config = loadConfig();

export const logger: Logger = pino({
  level: config.LOG_LEVEL,
  redact: {
    paths: ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-unkey-principal"]'],
    remove: true,
  },
  ...(config.NODE_ENV === 'development'
    ? {
        transport: {
          target: 'pino-pretty',
          options: { colorize: true, translateTime: 'SYS:standard' },
        },
      }
    : {}),
});
