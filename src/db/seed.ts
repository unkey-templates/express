import { inArray } from 'drizzle-orm';

import { sampleData } from '../demo/sample-data.js';
import { closeDb, db } from './client.js';
import { comments, labels, projects, taskLabels, tasks } from './schema.js';

export async function seed(): Promise<void> {
  await db.insert(projects).values(sampleData.projects).onConflictDoNothing();
  await db.insert(labels).values(sampleData.labels).onConflictDoNothing();
  await db
    .insert(tasks)
    .values(sampleData.tasks.map(({ labelIds: _labelIds, ...row }) => row))
    .onConflictDoNothing();

  // Label names are unique, so a sample label is skipped when the database already has
  // one with its name. Only attach the sample labels that exist.
  const stored = await db
    .select({ id: labels.id })
    .from(labels)
    .where(inArray(labels.id, sampleData.labels.map((row) => row.id)));
  const storedIds = new Set(stored.map((row) => row.id));
  const links = sampleData.tasks.flatMap((task) =>
    task.labelIds.filter((labelId) => storedIds.has(labelId)).map((labelId) => ({ taskId: task.id, labelId })),
  );
  if (links.length > 0) await db.insert(taskLabels).values(links).onConflictDoNothing();

  await db.insert(comments).values(sampleData.comments).onConflictDoNothing();
}

const entry = process.argv[1] ?? '';
if (entry.endsWith('seed.ts') || entry.endsWith('seed.js')) {
  seed()
    .then(async () => {
      console.log('Seed complete.');
      await closeDb();
    })
    .catch(async (error: unknown) => {
      console.error(error);
      await closeDb().catch(() => undefined);
      process.exit(1);
    });
}
