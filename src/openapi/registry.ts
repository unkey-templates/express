import { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';

import { problemSchema } from '../http/schemas.js';
import type { z } from '../openapi/zod.js';

export const registry = new OpenAPIRegistry();

registry.registerComponent('securitySchemes', 'bearerAuth', {
  type: 'http',
  scheme: 'bearer',
  bearerFormat: 'API key',
  description:
    'API key in the Authorization header as a bearer token. Keys are stored as SHA-256 hashes and looked up by prefix.',
});

export const bearerSecurity = [{ bearerAuth: [] }];

export function problemResponse(description: string) {
  return {
    description,
    content: {
      'application/problem+json': {
        schema: problemSchema,
      },
    },
  } as const;
}

export function jsonResponse(description: string, schema: z.ZodType) {
  return {
    description,
    content: {
      'application/json': { schema },
    },
  };
}
