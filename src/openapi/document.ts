import { OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import type { OpenAPIObject } from 'openapi3-ts/oas31';

import { version } from '../version.js';
import { registry } from './registry.js';

import '../routes/meta.js';
import '../routes/keys.js';
import '../routes/projects.js';
import '../routes/tasks.js';
import '../routes/comments.js';
import '../routes/labels.js';

let cached: OpenAPIObject | undefined;

export function getOpenApiDocument(): OpenAPIObject {
  if (cached) return cached;

  const generator = new OpenApiGeneratorV31(registry.definitions);
  cached = generator.generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'Projects & Tasks API',
      version,
      description:
        'REST API for projects, tasks, labels, and comments. Authenticate with a bearer API key in the Authorization header. Interactive docs are at /docs.',
    },
    servers: [{ url: '/', description: 'Current host' }],
    tags: [
      { name: 'Meta', description: 'Service info and health' },
      { name: 'Auth', description: 'API keys' },
      { name: 'Projects', description: 'Project records' },
      { name: 'Tasks', description: 'Work tracked under a project' },
      { name: 'Comments', description: 'Discussion on a task' },
      { name: 'Labels', description: 'Tags applied to tasks' },
    ],
  });

  return cached;
}
