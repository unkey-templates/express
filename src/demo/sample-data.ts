import type { CommentRow, LabelRow, ProjectRow, TaskRow } from '../db/schema.js';

/**
 * The sample workspace. `npm run db:seed` writes it to Postgres, and the public `/demo`
 * routes serve it. IDs are fixed so both sides agree on which rows are sample rows.
 */

export type SampleTask = TaskRow & { labelIds: string[] };

export type SampleData = {
  projects: ProjectRow[];
  labels: LabelRow[];
  tasks: SampleTask[];
  comments: CommentRow[];
};

function sampleId(suffix: number): string {
  return `00000000-0000-4000-8000-${String(suffix).padStart(12, '0')}`;
}

const LAUNCH = sampleId(10);
const BILLING = sampleId(11);
const MOBILE = sampleId(12);
const DOCS_SITE = sampleId(13);

const LABEL_IDS = {
  backend: sampleId(20),
  docs: sampleId(21),
  bug: sampleId(22),
  design: sampleId(23),
  security: sampleId(24),
  performance: sampleId(25),
} as const;

type LabelName = keyof typeof LABEL_IDS;

function project(
  id: string,
  name: string,
  description: string,
  createdAt: string,
  status: ProjectRow['status'] = 'active',
): ProjectRow {
  return { id, name, description, status, createdAt: new Date(createdAt), updatedAt: new Date(createdAt) };
}

function label(name: LabelName, color: string): LabelRow {
  return { id: LABEL_IDS[name], name, color, createdAt: new Date('2026-11-02T09:00:00.000Z') };
}

function task(
  suffix: number,
  projectId: string,
  status: TaskRow['status'],
  priority: TaskRow['priority'],
  title: string,
  description: string,
  labels: LabelName[],
  createdAt: string,
): SampleTask {
  return {
    id: sampleId(suffix),
    projectId,
    title,
    description,
    status,
    priority,
    labelIds: labels.map((name) => LABEL_IDS[name]),
    createdAt: new Date(createdAt),
    updatedAt: new Date(createdAt),
  };
}

function comment(suffix: number, taskSuffix: number, authorName: string, body: string, createdAt: string): CommentRow {
  return {
    id: sampleId(suffix),
    taskId: sampleId(taskSuffix),
    authorName,
    body,
    createdAt: new Date(createdAt),
    updatedAt: new Date(createdAt),
  };
}

export const sampleData: SampleData = {
  projects: [
    project(LAUNCH, 'Launch checklist', 'Everything between feature complete and the public launch.', '2026-12-07T09:00:00.000Z'),
    project(BILLING, 'Billing migration', 'Move invoices and usage records to the new ledger.', '2026-11-23T10:30:00.000Z'),
    project(MOBILE, 'Mobile app', 'Offline support and push notifications for iOS and Android.', '2026-11-16T14:15:00.000Z'),
    project(DOCS_SITE, 'Docs refresh', 'Rewrite the quickstart and retire the old guides.', '2026-11-03T08:45:00.000Z', 'archived'),
  ],
  labels: [
    label('backend', '#2563eb'),
    label('docs', '#16a34a'),
    label('bug', '#dc2626'),
    label('design', '#c026d3'),
    label('security', '#d97706'),
    label('performance', '#0891b2'),
  ],
  tasks: [
    task(30, LAUNCH, 'in_progress', 'high', 'Write the OpenAPI spec', 'Generated from the Zod schemas that validate requests, so the docs cannot drift from the code.', ['docs'], '2026-12-17T15:20:00.000Z'),
    task(31, LAUNCH, 'todo', 'medium', 'Ship the API', 'Listen on PORT, check /healthz, and promote the preview deployment.', ['backend'], '2026-12-17T14:05:00.000Z'),
    task(32, LAUNCH, 'in_progress', 'urgent', 'Fix duplicate tasks after a client retry', 'A client that times out and retries can create the same task twice. Accept an idempotency key on POST and return the first result.', ['bug', 'backend'], '2026-12-18T10:40:00.000Z'),
    task(33, LAUNCH, 'in_progress', 'medium', 'Tune the task list index', 'Filtering by status on a 200k row project falls back to a sequential scan.', ['performance', 'backend'], '2026-12-16T11:10:00.000Z'),
    task(34, LAUNCH, 'todo', 'high', 'Review key permissions before launch', 'Confirm read-only keys get a 403 on every write route.', ['security'], '2026-12-16T09:30:00.000Z'),
    task(35, LAUNCH, 'todo', 'low', 'Design the empty project state', 'New workspaces open on a blank list. Show how to create the first task.', ['design'], '2026-12-15T16:45:00.000Z'),
    task(36, LAUNCH, 'done', 'high', 'Return problem+json for every error', 'One error shape for validation, auth, and not found responses.', ['backend'], '2026-12-11T13:00:00.000Z'),
    task(37, LAUNCH, 'done', 'medium', 'Add cursor pagination to all lists', 'Stable paging while new rows arrive.', ['backend', 'performance'], '2026-12-10T10:20:00.000Z'),
    task(38, LAUNCH, 'done', 'medium', 'Publish the quickstart', 'First request in under five minutes.', ['docs'], '2026-12-09T15:35:00.000Z'),

    task(39, BILLING, 'in_progress', 'urgent', 'Backfill 2025 invoices', 'Copy invoices in monthly batches and compare totals after each one.', ['backend'], '2026-12-15T09:15:00.000Z'),
    task(40, BILLING, 'in_progress', 'high', 'Reconcile usage totals with the old ledger', 'Three accounts differ by a rounding cent. Find where the rounding happens.', ['bug'], '2026-12-14T13:25:00.000Z'),
    task(41, BILLING, 'todo', 'high', 'Rotate the payment webhook secret', 'Accept both secrets for 24 hours, then drop the old one.', ['security'], '2026-12-12T10:00:00.000Z'),
    task(42, BILLING, 'todo', 'medium', 'Redesign the invoice PDF', 'Group line items by project and show the billing period at the top.', ['design'], '2026-12-08T11:50:00.000Z'),
    task(43, BILLING, 'done', 'high', 'Dual write to both ledgers', 'Every new invoice lands in both systems until cutover.', ['backend'], '2026-12-01T09:40:00.000Z'),
    task(44, BILLING, 'done', 'low', 'Document the rollback plan', 'Who decides, how long it takes, and which flag to flip.', ['docs'], '2026-11-27T14:30:00.000Z'),

    task(45, MOBILE, 'in_progress', 'high', 'Queue edits while offline', 'Store writes locally and replay them in order when the connection returns.', ['backend'], '2026-12-13T12:10:00.000Z'),
    task(46, MOBILE, 'in_progress', 'medium', 'Cut cold start below one second', 'Load the last opened project from cache before the first request.', ['performance'], '2026-12-11T09:05:00.000Z'),
    task(47, MOBILE, 'todo', 'urgent', 'Fix crash when opening a deleted task', 'A push notification can link to a task that no longer exists.', ['bug'], '2026-12-10T17:20:00.000Z'),
    task(48, MOBILE, 'todo', 'low', 'Draw the notification settings screen', 'Per project toggles with one switch to pause everything.', ['design'], '2026-12-04T15:00:00.000Z'),
    task(49, MOBILE, 'done', 'high', 'Store tokens in the system keychain', 'Remove the plain text fallback on Android.', ['security'], '2026-11-25T10:45:00.000Z'),

    task(50, DOCS_SITE, 'done', 'high', 'Rewrite the quickstart', 'One path, one language, copy and paste ready.', ['docs'], '2026-11-12T09:30:00.000Z'),
    task(51, DOCS_SITE, 'done', 'medium', 'Redirect the old guides', 'Permanent redirects for the twelve pages that still get traffic.', ['docs'], '2026-11-10T13:15:00.000Z'),
    task(52, DOCS_SITE, 'done', 'low', 'Redraw the architecture diagram', 'Match the names used in the API reference.', ['design', 'docs'], '2026-11-06T16:00:00.000Z'),
  ],
  comments: [
    comment(40, 30, 'Priya', 'The spec is served at /openapi.json and rendered at /docs.', '2026-12-17T16:00:00.000Z'),
    comment(61, 30, 'Tomas', 'Can we add response examples for the 422 errors? They are the ones people ask about.', '2026-12-18T09:12:00.000Z'),
    comment(62, 32, 'Mina', 'Reproduced it by dropping the connection after the insert commits. The retry creates a second row every time.', '2026-12-18T11:05:00.000Z'),
    comment(63, 32, 'Tomas', 'A unique index on the idempotency key covers the race. Draft is up for review.', '2026-12-18T14:32:00.000Z'),
    comment(64, 33, 'Priya', 'The composite index on project and status brings it from 340 ms to 4 ms.', '2026-12-16T15:48:00.000Z'),
    comment(65, 34, 'Jonas', 'I will run the full route list with a read-only key on Thursday.', '2026-12-16T10:20:00.000Z'),
    comment(66, 36, 'Mina', 'Clients can now switch on the type field.', '2026-12-12T08:55:00.000Z'),
    comment(67, 39, 'Jonas', 'January through August match to the cent. September is running now.', '2026-12-17T08:10:00.000Z'),
    comment(68, 40, 'Priya', 'The old ledger rounds per line and the new one rounds the total.', '2026-12-15T10:42:00.000Z'),
    comment(69, 41, 'Mina', 'Scheduled for Monday morning so support is online.', '2026-12-12T16:18:00.000Z'),
    comment(70, 45, 'Tomas', 'Conflicts keep the server version for now and tell the user.', '2026-12-14T09:36:00.000Z'),
    comment(71, 47, 'Jonas', 'Most reports are on Android 16. The 404 is not handled in the link router.', '2026-12-11T07:50:00.000Z'),
    comment(72, 51, 'Priya', 'All twelve redirects are live and return 301.', '2026-11-11T11:25:00.000Z'),
  ],
};
