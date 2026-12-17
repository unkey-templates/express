import { eq, inArray } from 'drizzle-orm';

import { db } from '../db/client.js';
import { labels, taskLabels, type CommentRow, type LabelRow, type ProjectRow, type TaskRow } from '../db/schema.js';
import type { z } from '../openapi/zod.js';
import type { apiKeySchema, commentSchema, labelSchema, projectSchema, taskSchema } from './schemas.js';

type ProjectJson = z.infer<typeof projectSchema>;
type LabelJson = z.infer<typeof labelSchema>;
type TaskJson = z.infer<typeof taskSchema>;
type CommentJson = z.infer<typeof commentSchema>;
type ApiKeyJson = z.infer<typeof apiKeySchema>;

function iso(value: Date): string {
  return value.toISOString();
}

export function presentProject(row: ProjectRow): ProjectJson {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    status: row.status,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export function presentLabel(row: Pick<LabelRow, 'id' | 'name' | 'color' | 'createdAt'>): LabelJson {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    createdAt: iso(row.createdAt),
  };
}

export function presentComment(row: CommentRow): CommentJson {
  return {
    id: row.id,
    taskId: row.taskId,
    body: row.body,
    authorName: row.authorName,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export function presentTask(row: TaskRow, taskLabelList: LabelJson[]): TaskJson {
  return {
    id: row.id,
    projectId: row.projectId,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    labels: [...taskLabelList].sort((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id)),
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export function presentApiKey(row: {
  id: string;
  name: string;
  prefix: string;
  role: ApiKeyJson['role'];
  createdAt: Date;
  revokedAt: Date | null;
}): ApiKeyJson {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    role: row.role,
    createdAt: iso(row.createdAt),
    revokedAt: row.revokedAt ? iso(row.revokedAt) : null,
  };
}

export async function labelsForTasks(taskIds: string[]): Promise<Map<string, LabelJson[]>> {
  const grouped = new Map<string, LabelJson[]>();
  if (taskIds.length === 0) return grouped;

  const rows = await db
    .select({
      taskId: taskLabels.taskId,
      id: labels.id,
      name: labels.name,
      color: labels.color,
      createdAt: labels.createdAt,
    })
    .from(taskLabels)
    .innerJoin(labels, eq(taskLabels.labelId, labels.id))
    .where(inArray(taskLabels.taskId, taskIds));

  for (const row of rows) {
    const current = grouped.get(row.taskId) ?? [];
    current.push(presentLabel(row));
    grouped.set(row.taskId, current);
  }

  return grouped;
}

export async function presentTaskRow(row: TaskRow): Promise<TaskJson> {
  const grouped = await labelsForTasks([row.id]);
  return presentTask(row, grouped.get(row.id) ?? []);
}
