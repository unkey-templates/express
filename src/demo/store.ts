import { inArray } from 'drizzle-orm';

import { db } from '../db/client.js';
import { comments, labels, projects, taskLabels, tasks } from '../db/schema.js';
import { logger } from '../logger.js';
import { sampleData, type SampleData } from './sample-data.js';

/** Where the rows came from: every row from Postgres, none of them, or some of them. */
export type DemoSource = 'postgres' | 'sample' | 'mixed';

const QUERY_TIMEOUT_MS = 1_500;

const ids = {
  projects: sampleData.projects.map((row) => row.id),
  labels: sampleData.labels.map((row) => row.id),
  tasks: sampleData.tasks.map((row) => row.id),
  comments: sampleData.comments.map((row) => row.id),
};

function queryStoredRows() {
  return Promise.all([
    db.select().from(projects).where(inArray(projects.id, ids.projects)),
    db.select().from(labels).where(inArray(labels.id, ids.labels)),
    db.select().from(tasks).where(inArray(tasks.id, ids.tasks)),
    db.select().from(comments).where(inArray(comments.id, ids.comments)),
    db.select().from(taskLabels).where(inArray(taskLabels.taskId, ids.tasks)),
  ]);
}

async function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('demo query timed out')), QUERY_TIMEOUT_MS);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function overlay<T extends { id: string }>(sample: T[], stored: T[]): T[] {
  const byId = new Map(stored.map((row) => [row.id, row]));
  return sample.map((row) => byId.get(row.id) ?? row);
}

/**
 * Reads the sample rows from Postgres and fills in any that are missing.
 *
 * These routes are public, so the queries only ever ask for the fixed sample IDs. A row
 * created through `/v1` is never returned here, no matter who created it.
 */
export async function loadDemoData(): Promise<{ data: SampleData; source: DemoSource }> {
  let stored: Awaited<ReturnType<typeof queryStoredRows>>;
  try {
    stored = await withTimeout(queryStoredRows());
  } catch (error) {
    logger.warn({ err: error }, 'demo is serving built-in sample data because Postgres did not answer');
    return { data: sampleData, source: 'sample' };
  }

  const [storedProjects, storedLabels, storedTasks, storedComments, storedTaskLabels] = stored;
  const sampleLabelIds = new Set(ids.labels);
  const labelIdsByTask = new Map<string, string[]>();
  for (const { taskId, labelId } of storedTaskLabels) {
    if (!sampleLabelIds.has(labelId)) continue;
    labelIdsByTask.set(taskId, [...(labelIdsByTask.get(taskId) ?? []), labelId]);
  }

  const found = storedProjects.length + storedLabels.length + storedTasks.length + storedComments.length;
  const expected = ids.projects.length + ids.labels.length + ids.tasks.length + ids.comments.length;

  return {
    data: {
      projects: overlay(sampleData.projects, storedProjects),
      labels: overlay(sampleData.labels, storedLabels),
      tasks: overlay(
        sampleData.tasks,
        storedTasks.map((row) => ({ ...row, labelIds: labelIdsByTask.get(row.id) ?? [] })),
      ),
      comments: overlay(sampleData.comments, storedComments),
    },
    source: found === 0 ? 'sample' : found === expected ? 'postgres' : 'mixed',
  };
}
