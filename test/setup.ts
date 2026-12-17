import { sql } from 'drizzle-orm';
import { beforeEach } from 'vitest';

import { db } from '../src/db/client.js';
import { seedDemoKey } from '../src/db/seed.js';

beforeEach(async () => {
  await db.execute(
    sql`truncate table comments, task_labels, tasks, labels, projects, api_keys restart identity cascade`,
  );
  await seedDemoKey();
});
