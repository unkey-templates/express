import { and, eq } from 'drizzle-orm';

import { notFound } from '../http/errors.js';
import { db } from './client.js';
import { comments, labels, projects, tasks, type CommentRow, type LabelRow, type ProjectRow, type TaskRow } from './schema.js';

export async function requireProject(id: string): Promise<ProjectRow> {
  const rows = await db.select().from(projects).where(eq(projects.id, id)).limit(1);
  const row = rows[0];
  if (!row) throw notFound('Project not found');
  return row;
}

export async function requireTask(id: string): Promise<TaskRow> {
  const rows = await db.select().from(tasks).where(eq(tasks.id, id)).limit(1);
  const row = rows[0];
  if (!row) throw notFound('Task not found');
  return row;
}

export async function requireLabel(id: string): Promise<LabelRow> {
  const rows = await db.select().from(labels).where(eq(labels.id, id)).limit(1);
  const row = rows[0];
  if (!row) throw notFound('Label not found');
  return row;
}

export async function requireComment(taskId: string, commentId: string): Promise<CommentRow> {
  const rows = await db
    .select()
    .from(comments)
    .where(and(eq(comments.id, commentId), eq(comments.taskId, taskId)))
    .limit(1);
  const row = rows[0];
  if (!row) throw notFound('Comment not found');
  return row;
}
