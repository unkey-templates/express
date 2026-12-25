import request from 'supertest';
import { eq } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { labels, projects, tasks } from '../src/db/schema.js';
import { seed } from '../src/db/seed.js';
import { sampleData } from '../src/demo/sample-data.js';

const app = createApp();

const project = sampleData.projects[0]!;
const projectTasks = sampleData.tasks.filter((row) => row.projectId === project.id);
const task = projectTasks[0]!;

const principal = JSON.stringify({
  version: 'v1',
  subject: 'user_123',
  source: { key: { keyId: 'key_test', keySpaceId: 'ks_test', permissions: ['tasks.read', 'tasks.write'] } },
});

type Named = { id: string; title: string; status: string; priority: string; labels: { id: string }[] };

describe('demo', () => {
  it('serves sample data without a key when the database is empty', async () => {
    const list = await request(app).get('/demo/projects').expect(200);
    expect(list.headers['x-demo-source']).toBe('sample');
    expect(list.body).toMatchObject({ nextCursor: null, hasMore: false });
    expect(list.body.data).toHaveLength(sampleData.projects.length);

    const labelList = await request(app).get('/demo/labels').expect(200);
    expect(labelList.body.data).toHaveLength(sampleData.labels.length);

    const comments = await request(app).get(`/demo/tasks/${task.id}/comments`).expect(200);
    expect(comments.body.data.length).toBeGreaterThan(0);
  });

  it('returns the same bodies as /v1 once the sample rows are in Postgres', async () => {
    await seed();
    for (const path of [
      '/projects?limit=2',
      '/projects?status=archived',
      `/projects/${project.id}/tasks`,
      `/projects/${project.id}/tasks?status=done&limit=1`,
      `/projects/${project.id}/tasks?priority=high&q=SPEC`,
      `/projects/${project.id}/tasks?label=${sampleData.labels[0]!.id}`,
      `/tasks/${task.id}`,
      `/tasks/${task.id}/comments`,
      '/labels?q=doc',
      '/labels?limit=4',
    ]) {
      const demo = await request(app).get(`/demo${path}`).expect(200);
      const real = await request(app).get(`/v1${path}`).set('X-Unkey-Principal', principal).expect(200);
      expect(demo.headers['x-demo-source'], path).toBe('postgres');
      expect(demo.body, path).toEqual(real.body);
    }
  });

  it('pages through tasks with a cursor', async () => {
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await request(app)
        .get(`/demo/projects/${project.id}/tasks`)
        .query({ limit: 4, ...(cursor ? { cursor } : {}) })
        .expect(200);
      seen.push(...(page.body.data as Named[]).map((row) => row.id));
      cursor = page.body.nextCursor ?? undefined;
    } while (cursor && seen.length <= projectTasks.length);
    expect(seen).toHaveLength(projectTasks.length);
    expect(new Set(seen).size).toBe(projectTasks.length);
  });

  it('shows edits to a sample row and fills in the rows Postgres is missing', async () => {
    await db.insert(projects).values(project);
    const { labelIds: _labelIds, ...row } = task;
    await db.insert(tasks).values(row);
    await db.update(tasks).set({ title: 'Edited in Postgres' }).where(eq(tasks.id, task.id));

    const response = await request(app).get(`/demo/projects/${project.id}/tasks`).expect(200);
    expect(response.headers['x-demo-source']).toBe('mixed');
    expect(response.body.data).toHaveLength(projectTasks.length);
    expect((response.body.data as Named[]).find((item) => item.id === task.id)?.title).toBe('Edited in Postgres');
  });

  it('never returns rows that are not sample rows', async () => {
    await seed();
    const [secret] = await db.insert(projects).values({ name: 'Private project' }).returning();
    const [inSample] = await db.insert(tasks).values({ projectId: project.id, title: 'Private task' }).returning();
    await db.insert(labels).values({ name: 'private', color: '#000000' });

    const bodies = await Promise.all(
      ['/demo/projects', '/demo/labels', `/demo/projects/${project.id}/tasks`].map((path) => request(app).get(path).expect(200)),
    );
    for (const response of bodies) expect(response.text).not.toMatch(/private/i);

    await request(app).get(`/demo/projects/${secret!.id}/tasks`).expect(404);
    await request(app).get(`/demo/tasks/${inSample!.id}`).expect(404);
    await request(app).get(`/demo/tasks/${inSample!.id}/comments`).expect(404);
  });

  it('falls back to sample data when Postgres is down', async () => {
    const select = vi.spyOn(db, 'select').mockImplementation(() => {
      throw new Error('connection refused');
    });
    try {
      const response = await request(app).get('/demo/projects').expect(200);
      expect(response.headers['x-demo-source']).toBe('sample');
      expect(response.body.data).toHaveLength(sampleData.projects.length);
    } finally {
      select.mockRestore();
    }
  });

  it('validates input like /v1 and has no write routes', async () => {
    await request(app).get('/demo/projects').query({ limit: 0 }).expect(422);
    await request(app).get('/demo/projects').query({ cursor: 'nope' }).expect(400);
    await request(app).get('/demo/tasks/not-a-uuid').expect(422);

    await request(app).post('/demo/projects').send({ name: 'Nope' }).expect(404);
    await request(app).patch(`/demo/tasks/${task.id}`).send({ title: 'Nope' }).expect(404);
    await request(app).delete(`/demo/tasks/${task.id}`).expect(404);

    const write = await request(app).post(`/v1/projects/${project.id}/tasks`).send({ title: 'No key' });
    expect(write.status).toBe(401);
    expect(await db.select().from(tasks)).toHaveLength(0);
  });
});
