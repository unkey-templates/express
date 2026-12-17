import { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';

import { problemSchema } from '../http/schemas.js';
import type { z } from '../openapi/zod.js';

export const registry = new OpenAPIRegistry();

registry.registerComponent('securitySchemes', 'bearerAuth', {
  type: 'http',
  scheme: 'bearer',
  bearerFormat: 'API key',
  description:
    'Unkey API key. Callers send Authorization: Bearer and the key. The Unkey gateway verifies it and forwards X-Unkey-Principal.',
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
