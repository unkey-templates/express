import { db, closeDb } from './client.js';
import { DEMO_API_KEY, DEMO_API_KEY_ID, DEMO_API_KEY_PREFIX, hashApiKey } from '../auth/keys.js';
import { apiKeys, comments, labels, projects, taskLabels, tasks } from './schema.js';

const PROJECT_ID = '00000000-0000-4000-8000-000000000010';
const LABEL_BACKEND_ID = '00000000-0000-4000-8000-000000000020';
const LABEL_DOCS_ID = '00000000-0000-4000-8000-000000000021';
const TASK_SPEC_ID = '00000000-0000-4000-8000-000000000030';
const TASK_SHIP_ID = '00000000-0000-4000-8000-000000000031';
const COMMENT_ID = '00000000-0000-4000-8000-000000000040';

export async function seedDemoKey(): Promise<void> {
  await db
    .insert(apiKeys)
    .values({
      id: DEMO_API_KEY_ID,
      name: 'Local demo key',
      prefix: DEMO_API_KEY_PREFIX,
      keyHash: hashApiKey(DEMO_API_KEY),
      role: 'admin',
      revokedAt: null,
    })
    .onConflictDoUpdate({
      target: apiKeys.id,
      set: {
        name: 'Local demo key',
        prefix: DEMO_API_KEY_PREFIX,
        keyHash: hashApiKey(DEMO_API_KEY),
        role: 'admin',
        revokedAt: null,
      },
    });
}

export async function seed(): Promise<void> {
  await seedDemoKey();

  await db
    .insert(projects)
    .values({
      id: PROJECT_ID,
      name: 'Launch checklist',
      description: 'Sample project created by npm run db:seed.',
      status: 'active',
    })
    .onConflictDoNothing();

  await db
    .insert(labels)
    .values([
      { id: LABEL_BACKEND_ID, name: 'backend', color: '#2563eb' },
      { id: LABEL_DOCS_ID, name: 'docs', color: '#16a34a' },
    ])
    .onConflictDoNothing();

  await db
    .insert(tasks)
    .values([
      {
        id: TASK_SPEC_ID,
        projectId: PROJECT_ID,
        title: 'Write the OpenAPI spec',
        description: 'Generated from the Zod schemas.',
        status: 'in_progress',
        priority: 'high',
      },
      {
        id: TASK_SHIP_ID,
        projectId: PROJECT_ID,
        title: 'Ship the API',
        description: 'Listen on PORT and check /healthz.',
        status: 'todo',
        priority: 'medium',
      },
    ])
    .onConflictDoNothing();

  await db
    .insert(taskLabels)
    .values([
      { taskId: TASK_SPEC_ID, labelId: LABEL_DOCS_ID },
      { taskId: TASK_SHIP_ID, labelId: LABEL_BACKEND_ID },
    ])
    .onConflictDoNothing();

  await db
    .insert(comments)
    .values({
      id: COMMENT_ID,
      taskId: TASK_SPEC_ID,
      body: 'The spec is served at /openapi.json and rendered at /docs.',
      authorName: 'seed',
    })
    .onConflictDoNothing();
}

const entry = process.argv[1] ?? '';
if (entry.endsWith('seed.ts') || entry.endsWith('seed.js')) {
  seed()
    .then(async () => {
      console.log('Seed complete. Demo key prefix:', DEMO_API_KEY_PREFIX);
      await closeDb();
    })
    .catch(async (error: unknown) => {
      console.error(error);
      await closeDb().catch(() => undefined);
      process.exit(1);
    });
}
