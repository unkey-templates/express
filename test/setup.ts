import { sql } from 'drizzle-orm';
import { beforeEach } from 'vitest';

import { db } from '../src/db/client.js';

beforeEach(async () => {
  await db.execute(sql`truncate table comments, task_labels, tasks, labels, projects restart identity cascade`);
});
