import { desc, sql } from 'drizzle-orm';
import {
  index,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

export const apiKeyRoles = ['admin', 'reader'] as const;
export const projectStatuses = ['active', 'archived'] as const;
export const taskStatuses = ['todo', 'in_progress', 'done'] as const;
export const taskPriorities = ['low', 'medium', 'high', 'urgent'] as const;

export type ApiKeyRole = (typeof apiKeyRoles)[number];
export type ProjectStatus = (typeof projectStatuses)[number];
export type TaskStatus = (typeof taskStatuses)[number];
export type TaskPriority = (typeof taskPriorities)[number];

export const apiKeyRoleEnum = pgEnum('api_key_role', apiKeyRoles);
export const projectStatusEnum = pgEnum('project_status', projectStatuses);
export const taskStatusEnum = pgEnum('task_status', taskStatuses);
export const taskPriorityEnum = pgEnum('task_priority', taskPriorities);

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
};

export const apiKeys = pgTable(
  'api_keys',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    prefix: text('prefix').notNull(),
    keyHash: text('key_hash').notNull(),
    role: apiKeyRoleEnum('role').notNull().default('admin'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'date' }),
  },
  (table) => [uniqueIndex('api_keys_prefix_unique').on(table.prefix)],
);

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    description: text('description'),
    status: projectStatusEnum('status').notNull().default('active'),
    ...timestamps,
  },
  (table) => [index('projects_list_idx').on(desc(table.createdAt), desc(table.id))],
);

export const labels = pgTable(
  'labels',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    color: text('color').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('labels_name_lower_unique').on(sql`lower(${table.name})`),
    index('labels_list_idx').on(desc(table.createdAt), desc(table.id)),
  ],
);

export const tasks = pgTable(
  'tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description'),
    status: taskStatusEnum('status').notNull().default('todo'),
    priority: taskPriorityEnum('priority').notNull().default('medium'),
    ...timestamps,
  },
  (table) => [
    index('tasks_project_list_idx').on(table.projectId, desc(table.createdAt), desc(table.id)),
    index('tasks_project_status_idx').on(table.projectId, table.status),
    index('tasks_project_priority_idx').on(table.projectId, table.priority),
  ],
);

export const taskLabels = pgTable(
  'task_labels',
  {
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    labelId: uuid('label_id')
      .notNull()
      .references(() => labels.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.taskId, table.labelId] })],
);

export const comments = pgTable(
  'comments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    authorName: text('author_name').notNull(),
    ...timestamps,
  },
  (table) => [index('comments_task_list_idx').on(table.taskId, desc(table.createdAt), desc(table.id))],
);

export type ApiKeyRow = typeof apiKeys.$inferSelect;
export type ProjectRow = typeof projects.$inferSelect;
export type LabelRow = typeof labels.$inferSelect;
export type TaskRow = typeof tasks.$inferSelect;
export type CommentRow = typeof comments.$inferSelect;
