import { apiKeyRoles, projectStatuses, taskPriorities, taskStatuses } from '../db/schema.js';
import { z } from '../openapi/zod.js';

const dateTime = z.string().openapi({ format: 'date-time', example: '2026-12-17T16:00:00.000Z' });

export const problemFieldSchema = z
  .object({
    path: z.string(),
    message: z.string(),
  })
  .openapi('ProblemFieldError');

export const problemSchema = z
  .object({
    type: z.string().openapi({ example: 'https://unkey.com/problems/not-found' }),
    title: z.string(),
    status: z.number().int(),
    detail: z.string(),
    instance: z.string(),
    requestId: z.string(),
    errors: z.array(problemFieldSchema),
  })
  .openapi('Problem');

export const apiInfoSchema = z
  .object({
    name: z.string(),
    version: z.string(),
    docs: z.string(),
    openapi: z.string(),
    health: z.string(),
    region: z.string(),
    deploymentId: z.string().nullable(),
  })
  .openapi('ApiInfo');

export const healthSchema = z
  .object({
    status: z.literal('ok'),
    database: z.literal('up'),
  })
  .openapi('Health');

const limitField = z.coerce.number().int().min(1).max(100).default(20).openapi({
  description: 'Page size. Defaults to 20. Maximum is 100.',
});

const cursorField = z.string().min(1).optional().openapi({
  description: 'Opaque cursor returned as nextCursor. Omit for the first page.',
});

const searchField = z.string().trim().min(1).max(200).optional().openapi({
  description: 'Case-insensitive search.',
});

export const projectSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    description: z.string().nullable(),
    status: z.enum(projectStatuses),
    createdAt: dateTime,
    updatedAt: dateTime,
  })
  .openapi('Project');

export const projectListSchema = z
  .object({
    data: z.array(projectSchema),
    nextCursor: z.string().nullable(),
    hasMore: z.boolean(),
  })
  .openapi('ProjectList');

export const projectListQuerySchema = z
  .object({
    cursor: cursorField,
    limit: limitField,
    status: z.enum(projectStatuses).optional(),
    q: searchField,
  })
  .openapi('ProjectListQuery');

export const createProjectSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(5000).nullable().optional(),
    status: z.enum(projectStatuses).optional(),
  })
  .strict()
  .openapi('CreateProject');

export const updateProjectSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(5000).nullable().optional(),
    status: z.enum(projectStatuses).optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((item) => item !== undefined), {
    message: 'At least one field is required',
  })
  .openapi('UpdateProject');

export const projectIdParams = z
  .object({
    projectId: z.uuid(),
  })
  .openapi('ProjectIdParams');

export const labelSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    color: z.string(),
    createdAt: dateTime,
  })
  .openapi('Label');

export const labelListSchema = z
  .object({
    data: z.array(labelSchema),
    nextCursor: z.string().nullable(),
    hasMore: z.boolean(),
  })
  .openapi('LabelList');

export const labelListQuerySchema = z
  .object({
    cursor: cursorField,
    limit: limitField,
    q: searchField,
  })
  .openapi('LabelListQuery');

export const createLabelSchema = z
  .object({
    name: z.string().trim().min(1).max(40),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a hex value like #2563eb'),
  })
  .strict()
  .openapi('CreateLabel');

export const updateLabelSchema = z
  .object({
    name: z.string().trim().min(1).max(40).optional(),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a hex value like #2563eb')
      .optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((item) => item !== undefined), {
    message: 'At least one field is required',
  })
  .openapi('UpdateLabel');

export const labelIdParams = z.object({ labelId: z.uuid() }).openapi('LabelIdParams');

export const taskSchema = z
  .object({
    id: z.uuid(),
    projectId: z.uuid(),
    title: z.string(),
    description: z.string().nullable(),
    status: z.enum(taskStatuses),
    priority: z.enum(taskPriorities),
    labels: z.array(labelSchema),
    createdAt: dateTime,
    updatedAt: dateTime,
  })
  .openapi('Task');

export const taskListSchema = z
  .object({
    data: z.array(taskSchema),
    nextCursor: z.string().nullable(),
    hasMore: z.boolean(),
  })
  .openapi('TaskList');

export const taskListQuerySchema = z
  .object({
    cursor: cursorField,
    limit: limitField,
    status: z.enum(taskStatuses).optional(),
    priority: z.enum(taskPriorities).optional(),
    label: z.uuid().optional().openapi({ description: 'Filter to tasks that have this label id.' }),
    q: searchField,
  })
  .openapi('TaskListQuery');

export const createTaskSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().max(5000).nullable().optional(),
    status: z.enum(taskStatuses).optional(),
    priority: z.enum(taskPriorities).optional(),
    labelIds: z.array(z.uuid()).max(20).optional(),
  })
  .strict()
  .openapi('CreateTask');

export const updateTaskSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(5000).nullable().optional(),
    status: z.enum(taskStatuses).optional(),
    priority: z.enum(taskPriorities).optional(),
    labelIds: z.array(z.uuid()).max(20).optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((item) => item !== undefined), {
    message: 'At least one field is required',
  })
  .openapi('UpdateTask');

export const taskIdParams = z.object({ taskId: z.uuid() }).openapi('TaskIdParams');

export const commentSchema = z
  .object({
    id: z.uuid(),
    taskId: z.uuid(),
    body: z.string(),
    authorName: z.string(),
    createdAt: dateTime,
    updatedAt: dateTime,
  })
  .openapi('Comment');

export const commentListSchema = z
  .object({
    data: z.array(commentSchema),
    nextCursor: z.string().nullable(),
    hasMore: z.boolean(),
  })
  .openapi('CommentList');

export const commentListQuerySchema = z
  .object({
    cursor: cursorField,
    limit: limitField,
    q: searchField,
  })
  .openapi('CommentListQuery');

export const createCommentSchema = z
  .object({
    body: z.string().trim().min(1).max(5000),
    authorName: z.string().trim().min(1).max(80),
  })
  .strict()
  .openapi('CreateComment');

export const updateCommentSchema = z
  .object({
    body: z.string().trim().min(1).max(5000).optional(),
    authorName: z.string().trim().min(1).max(80).optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((item) => item !== undefined), {
    message: 'At least one field is required',
  })
  .openapi('UpdateComment');

export const commentParams = z
  .object({
    taskId: z.uuid(),
    commentId: z.uuid(),
  })
  .openapi('CommentParams');

export const apiKeySchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    prefix: z.string(),
    role: z.enum(apiKeyRoles),
    createdAt: dateTime,
    revokedAt: dateTime.nullable(),
  })
  .openapi('ApiKey');

export const apiKeyListSchema = z
  .object({
    data: z.array(apiKeySchema),
    nextCursor: z.string().nullable(),
    hasMore: z.boolean(),
  })
  .openapi('ApiKeyList');

export const createdApiKeySchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    prefix: z.string(),
    role: z.enum(apiKeyRoles),
    createdAt: dateTime,
    revokedAt: dateTime.nullable(),
    key: z.string().openapi({
      description: 'Full API key. This is the only response that includes it.',
    }),
  })
  .openapi('CreatedApiKey');

export const createApiKeySchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    role: z.enum(apiKeyRoles).optional(),
  })
  .strict()
  .openapi('CreateApiKey');

export const apiKeyIdParams = z.object({ keyId: z.uuid() }).openapi('ApiKeyIdParams');

export const listQuerySchema = z
  .object({
    cursor: cursorField,
    limit: limitField,
  })
  .openapi('ListQuery');

export function nullableText(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}
