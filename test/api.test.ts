import SwaggerParser from '@apidevtools/swagger-parser';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { DEMO_API_KEY, DEMO_API_KEY_PREFIX, extractPrefix } from '../src/auth/keys.js';
import { createApp } from '../src/app.js';
import { seed } from '../src/db/seed.js';

const app = createApp();

function auth(key = DEMO_API_KEY): { Authorization: string } {
  return { Authorization: `Bearer ${key}` };
}

function expectProblem(response: request.Response, status: number): void {
  expect(response.status).toBe(status);
  expect(response.headers['content-type']).toMatch(/application\/problem\+json/);
  expect(response.body).toMatchObject({
    type: expect.stringContaining('https://unkey.com/problems/') as string,
    title: expect.any(String) as string,
    status,
    detail: expect.any(String) as string,
    instance: expect.any(String) as string,
    requestId: expect.any(String) as string,
    errors: expect.any(Array) as unknown[],
  });
}

describe('meta', () => {
  it('describes the API', async () => {
    const response = await request(app).get('/').expect(200);
    expect(response.body).toMatchObject({
      name: 'Projects & Tasks API',
      docs: '/docs',
      openapi: '/openapi.json',
      health: '/healthz',
    });
    expect(response.headers['x-request-id']).toBeTruthy();
  });

  it('reports postgres health and echoes the request id', async () => {
    const response = await request(app).get('/healthz').set('X-Request-Id', 'req_health_1').expect(200);
    expect(response.body).toEqual({ status: 'ok', database: 'up' });
    expect(response.headers['x-request-id']).toBe('req_health_1');
  });

  it('serves a valid OpenAPI 3.1 document', async () => {
    const response = await request(app).get('/openapi.json').expect(200);
    expect(response.headers['content-type']).toMatch(/application\/json/);
    expect(response.body.openapi).toBe('3.1.0');
    expect(response.body.components.securitySchemes.bearerAuth).toMatchObject({
      type: 'http',
      scheme: 'bearer',
    });

    for (const path of [
      '/',
      '/healthz',
      '/v1/auth/keys',
      '/v1/auth/keys/{keyId}',
      '/v1/projects',
      '/v1/projects/{projectId}',
      '/v1/projects/{projectId}/tasks',
      '/v1/tasks/{taskId}',
      '/v1/tasks/{taskId}/comments',
      '/v1/tasks/{taskId}/comments/{commentId}',
      '/v1/labels',
      '/v1/labels/{labelId}',
    ]) {
      expect(response.body.paths, path).toHaveProperty(path);
    }

    await SwaggerParser.validate(response.body);
  });

  it('serves interactive docs', async () => {
    const response = await request(app).get('/docs').expect(200);
    expect(response.headers['content-type']).toMatch(/text\/html/);
    expect(response.text).toContain('createApiReference');
    expect(response.text).toContain('/openapi.json');
  });

  it('returns problem+json for unknown routes', async () => {
    const response = await request(app).get('/missing').set('X-Request-Id', 'req_missing');
    expectProblem(response, 404);
    expect(response.body.requestId).toBe('req_missing');
  });
});

describe('auth', () => {
  it('rejects missing and invalid keys', async () => {
    const missing = await request(app).get('/v1/projects');
    expectProblem(missing, 401);

    const bad = await request(app).get('/v1/projects').set(auth('ptk_00000000_' + 'ab'.repeat(24)));
    expectProblem(bad, 401);

    const scheme = await request(app).get('/v1/projects').set('Authorization', 'Token nope');
    expectProblem(scheme, 401);
  });

  it('accepts the seeded demo key and can issue a reader key', async () => {
    expect(extractPrefix(DEMO_API_KEY)).toBe(DEMO_API_KEY_PREFIX);

    await request(app).get('/v1/projects').set(auth()).expect(200);

    const created = await request(app)
      .post('/v1/auth/keys')
      .set(auth())
      .send({ name: 'Read only', role: 'reader' })
      .expect(201);

    expect(created.body.key).toMatch(/^ptk_[a-f0-9]{8}_[a-f0-9]{48}$/);
    expect(created.body.role).toBe('reader');
    expect(created.body.prefix.length).toBeGreaterThan(0);

    const listed = await request(app).get('/v1/auth/keys').set(auth()).expect(200);
    expect(listed.text).not.toContain(created.body.key);
    expect(listed.body.data.some((row: { id: string }) => row.id === created.body.id)).toBe(true);

    const reader = created.body.key as string;
    await request(app).get('/v1/projects').set(auth(reader)).expect(200);
    const denied = await request(app).post('/v1/projects').set(auth(reader)).send({ name: 'Nope' });
    expectProblem(denied, 403);
    const deniedKeys = await request(app).get('/v1/auth/keys').set(auth(reader));
    expectProblem(deniedKeys, 403);

    await request(app).delete(`/v1/auth/keys/${created.body.id}`).set(auth()).expect(204);
    const revoked = await request(app).get('/v1/projects').set(auth(reader));
    expectProblem(revoked, 401);
  });
});

describe('validation', () => {
  it('returns problem+json for invalid JSON, query, and body', async () => {
    const malformed = await request(app)
      .post('/v1/projects')
      .set(auth())
      .set('Content-Type', 'application/json')
      .send('{');
    expectProblem(malformed, 400);

    const query = await request(app).get('/v1/projects').query({ limit: 0 }).set(auth());
    expectProblem(query, 422);
    expect(query.body.errors.some((error: { path: string }) => error.path.includes('limit'))).toBe(true);

    const body = await request(app).post('/v1/projects').set(auth()).send({});
    expectProblem(body, 422);
    expect(body.body.errors.some((error: { path: string }) => error.path.includes('name'))).toBe(true);

    const params = await request(app).get('/v1/projects/not-a-uuid').set(auth());
    expectProblem(params, 422);

    const cursor = await request(app).get('/v1/projects').query({ cursor: 'not-a-cursor' }).set(auth());
    expectProblem(cursor, 400);

    const status = await request(app).get('/v1/projects').query({ status: 'nope' }).set(auth());
    expectProblem(status, 422);
  });
});

describe('projects, tasks, labels, and comments', () => {
  it('runs CRUD and cascades deletes', async () => {
    const created = await request(app)
      .post('/v1/projects')
      .set(auth())
      .send({ name: 'Alpha Launch', description: 'First project', status: 'active' })
      .expect(201);
    const projectId = created.body.id as string;

    const fetched = await request(app).get(`/v1/projects/${projectId}`).set(auth()).expect(200);
    expect(fetched.body.name).toBe('Alpha Launch');

    const updated = await request(app)
      .patch(`/v1/projects/${projectId}`)
      .set(auth())
      .send({ description: 'Renamed details', status: 'archived' })
      .expect(200);
    expect(updated.body.status).toBe('archived');
    expect(updated.body.description).toBe('Renamed details');

    const label = await request(app)
      .post('/v1/labels')
      .set(auth())
      .send({ name: 'Backend', color: '#2563eb' })
      .expect(201);

    const duplicate = await request(app).post('/v1/labels').set(auth()).send({ name: 'backend', color: '#000000' });
    expectProblem(duplicate, 409);

    const task = await request(app)
      .post(`/v1/projects/${projectId}/tasks`)
      .set(auth())
      .send({
        title: 'Ship the API',
        description: 'Include docs',
        status: 'todo',
        priority: 'high',
        labelIds: [label.body.id],
      })
      .expect(201);
    expect(task.body.labels).toEqual([
      expect.objectContaining({ id: label.body.id, name: 'Backend', color: '#2563eb' }),
    ]);

    const comment = await request(app)
      .post(`/v1/tasks/${task.body.id}/comments`)
      .set(auth())
      .send({ body: 'Looks good', authorName: 'Ada' })
      .expect(201);

    const edited = await request(app)
      .patch(`/v1/tasks/${task.body.id}/comments/${comment.body.id}`)
      .set(auth())
      .send({ body: 'Looks great' })
      .expect(200);
    expect(edited.body.body).toBe('Looks great');

    const comments = await request(app).get(`/v1/tasks/${task.body.id}/comments`).set(auth()).expect(200);
    expect(comments.body.data).toHaveLength(1);

    await request(app).delete(`/v1/tasks/${task.body.id}/comments/${comment.body.id}`).set(auth()).expect(204);
    const missingComment = await request(app).delete(`/v1/tasks/${task.body.id}/comments/${comment.body.id}`).set(auth());
    expectProblem(missingComment, 404);

    const patchedTask = await request(app)
      .patch(`/v1/tasks/${task.body.id}`)
      .set(auth())
      .send({ status: 'done', priority: 'low', labelIds: [] })
      .expect(200);
    expect(patchedTask.body.status).toBe('done');
    expect(patchedTask.body.labels).toEqual([]);

    await request(app).delete(`/v1/labels/${label.body.id}`).set(auth()).expect(204);
    await request(app).delete(`/v1/projects/${projectId}`).set(auth()).expect(204);

    const missingProject = await request(app).get(`/v1/projects/${projectId}`).set(auth());
    expectProblem(missingProject, 404);
    const missingTask = await request(app).get(`/v1/tasks/${task.body.id}`).set(auth());
    expectProblem(missingTask, 404);
  });

  it('paginates with cursors and filters projects and tasks', async () => {
    const names = ['Alpha', 'Bravo', 'Charlie'];
    for (const name of names) {
      await request(app).post('/v1/projects').set(auth()).send({ name, description: `${name} notes` }).expect(201);
    }

    const seen = new Set<string>();
    let cursor: string | undefined;
    let pages = 0;
    let sawMore = false;
    do {
      const response = await request(app)
        .get('/v1/projects')
        .query({ limit: 2, ...(cursor ? { cursor } : {}) })
        .set(auth())
        .expect(200);
      expect(response.body.data.length).toBeGreaterThan(0);
      expect(response.body.data.length).toBeLessThanOrEqual(2);
      expect(response.body.hasMore).toBe(Boolean(response.body.nextCursor));
      if (response.body.hasMore) sawMore = true;
      for (const row of response.body.data as { id: string }[]) {
        expect(seen.has(row.id)).toBe(false);
        seen.add(row.id);
      }
      cursor = response.body.nextCursor ?? undefined;
      pages += 1;
    } while (cursor && pages < 5);

    expect(sawMore).toBe(true);
    expect(seen.size).toBe(3);
    expect(pages).toBe(2);

    const search = await request(app).get('/v1/projects').query({ q: 'alpha' }).set(auth()).expect(200);
    expect(search.body.data.map((row: { name: string }) => row.name)).toEqual(['Alpha']);

    const archived = await request(app)
      .patch(`/v1/projects/${search.body.data[0].id}`)
      .set(auth())
      .send({ status: 'archived' })
      .expect(200);
    const filtered = await request(app).get('/v1/projects').query({ status: 'archived' }).set(auth()).expect(200);
    expect(filtered.body.data.map((row: { id: string }) => row.id)).toEqual([archived.body.id]);

    const project = filtered.body.data[0] as { id: string };
    const backend = await request(app).post('/v1/labels').set(auth()).send({ name: 'backend', color: '#112233' }).expect(201);
    const docs = await request(app).post('/v1/labels').set(auth()).send({ name: 'docs', color: '#445566' }).expect(201);

    await request(app)
      .post(`/v1/projects/${project.id}/tasks`)
      .set(auth())
      .send({ title: 'Alpha spec', status: 'todo', priority: 'low', labelIds: [docs.body.id] })
      .expect(201);
    await request(app)
      .post(`/v1/projects/${project.id}/tasks`)
      .set(auth())
      .send({ title: 'Beta migration', status: 'in_progress', priority: 'high', labelIds: [backend.body.id] })
      .expect(201);
    await request(app)
      .post(`/v1/projects/${project.id}/tasks`)
      .set(auth())
      .send({ title: 'Alpha notes', status: 'done', priority: 'urgent' })
      .expect(201);

    const byQuery = await request(app)
      .get(`/v1/projects/${project.id}/tasks`)
      .query({ q: 'ALPHA' })
      .set(auth())
      .expect(200);
    expect(byQuery.body.data).toHaveLength(2);

    const byStatus = await request(app)
      .get(`/v1/projects/${project.id}/tasks`)
      .query({ q: 'alpha', status: 'todo' })
      .set(auth())
      .expect(200);
    expect(byStatus.body.data.map((row: { title: string }) => row.title)).toEqual(['Alpha spec']);

    const byPriority = await request(app)
      .get(`/v1/projects/${project.id}/tasks`)
      .query({ priority: 'high' })
      .set(auth())
      .expect(200);
    expect(byPriority.body.data.map((row: { title: string }) => row.title)).toEqual(['Beta migration']);

    const byLabel = await request(app)
      .get(`/v1/projects/${project.id}/tasks`)
      .query({ label: backend.body.id })
      .set(auth())
      .expect(200);
    expect(byLabel.body.data.map((row: { title: string }) => row.title)).toEqual(['Beta migration']);

    const missing = await request(app).get(`/v1/projects/${project.id}/tasks`).set(auth());
    expect(missing.body.data.length).toBe(3);
  });

  it('seeds sample data idempotently', async () => {
    await seed();
    await seed();
    const projects = await request(app).get('/v1/projects').set(auth()).expect(200);
    expect(projects.body.data).toHaveLength(1);
    expect(projects.body.data[0].name).toBe('Launch checklist');

    const labels = await request(app).get('/v1/labels').set(auth()).expect(200);
    expect(labels.body.data).toHaveLength(2);
  });
});
