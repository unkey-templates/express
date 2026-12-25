import SwaggerParser from '@apidevtools/swagger-parser';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app.js';
import { db } from '../src/db/client.js';
import { seed } from '../src/db/seed.js';
import { sampleData } from '../src/demo/sample-data.js';

const app = createApp();

function principalHeader(permissions: string[], subject = 'user_123'): string {
  return JSON.stringify({
    version: 'v1',
    subject,
    type: 'API_KEY',
    identity: { externalId: subject, meta: {} },
    source: {
      key: {
        keyId: 'key_test',
        keySpaceId: 'ks_test',
        name: 'Test key',
        expiresAt: 0,
        credits: 41,
        meta: {},
        roles: ['editor'],
        permissions,
      },
    },
  });
}

function auth(permissions: string[] = ['tasks.read', 'tasks.write']): { 'X-Unkey-Principal': string } {
  return { 'X-Unkey-Principal': principalHeader(permissions) };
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
  it('serves the demo page to browsers and to clients with no preference', async () => {
    const browser = await request(app)
      .get('/')
      .set('Accept', 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8')
      .expect(200);
    expect(browser.headers['content-type']).toMatch(/text\/html/);
    expect(browser.headers.vary).toMatch(/Accept/);
    expect(browser.text).toContain('href="/docs"');
    expect(browser.text).toContain('href="/openapi.json"');

    for (const accept of ['*/*', 'image/png']) {
      const response = await request(app).get('/').set('Accept', accept).expect(200);
      expect(response.headers['content-type'], accept).toMatch(/text\/html/);
    }

    // Every asset the page links to has to resolve.
    const assets = [...browser.text.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)].map((match) => match[1] ?? '');
    expect(assets).toContain('/assets/app.js');
    for (const asset of assets) await request(app).get(asset).expect(200);
  });

  it('describes the API as JSON without runtime metadata', async () => {
    const response = await request(app).get('/').set('Accept', 'application/json').expect(200);
    expect(response.body).toEqual({
      version: expect.any(String) as string,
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

  it('stays healthy and reports the database down when postgres fails', async () => {
    const execute = vi.spyOn(db, 'execute').mockRejectedValueOnce(new Error('connection refused'));
    try {
      const response = await request(app).get('/healthz').expect(200);
      expect(response.body).toEqual({ status: 'ok', database: 'down' });
    } finally {
      execute.mockRestore();
    }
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
      '/demo/projects',
      '/demo/projects/{projectId}/tasks',
      '/demo/tasks/{taskId}',
      '/demo/tasks/{taskId}/comments',
      '/demo/labels',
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

describe('principal', () => {
  it('rejects a missing or malformed X-Unkey-Principal header', async () => {
    const missing = await request(app).get('/v1/projects');
    expectProblem(missing, 401);
    expect(missing.body.detail).toMatch(/missing/i);

    const malformed = await request(app).get('/v1/projects').set('X-Unkey-Principal', '{');
    expectProblem(malformed, 401);

    const incomplete = await request(app).get('/v1/projects').set('X-Unkey-Principal', JSON.stringify({ version: 'v1' }));
    expectProblem(incomplete, 401);
  });

  it('allows reads with tasks.read and rejects writes', async () => {
    const project = await request(app)
      .post('/v1/projects')
      .set(auth())
      .send({ name: 'Readable' })
      .expect(201);

    await request(app).get('/v1/projects').set(auth(['tasks.read'])).expect(200);
    await request(app).get(`/v1/projects/${project.body.id}`).set(auth(['tasks.read'])).expect(200);
    await request(app).get(`/v1/projects/${project.body.id}/tasks`).set(auth(['tasks.read'])).expect(200);
    await request(app).get('/v1/labels').set(auth(['tasks.read'])).expect(200);

    const deniedPost = await request(app).post('/v1/projects').set(auth(['tasks.read'])).send({ name: 'Nope' });
    expectProblem(deniedPost, 403);
    const deniedPatch = await request(app)
      .patch(`/v1/projects/${project.body.id}`)
      .set(auth(['tasks.read']))
      .send({ name: 'Nope' });
    expectProblem(deniedPatch, 403);
    const deniedDelete = await request(app).delete(`/v1/projects/${project.body.id}`).set(auth(['tasks.read']));
    expectProblem(deniedDelete, 403);
  });

  it('treats an omitted permissions list as no permissions', async () => {
    const response = await request(app)
      .get('/v1/projects')
      .set(
        'X-Unkey-Principal',
        JSON.stringify({
          version: 'v1',
          subject: 'user_123',
          type: 'API_KEY',
          source: { key: { keyId: 'key_test', keySpaceId: 'ks_test' } },
        }),
      );
    expectProblem(response, 403);
  });

  it('matches the gateway path prefix exactly', async () => {
    // The gateway's Key Auth policy matches the literal prefix /v1/, so a route that
    // only differs in case must not resolve to a /v1 handler.
    await request(app).get('/V1/projects').set(auth()).expect(404);
    await request(app).get('/v1/PROJECTS').set(auth()).expect(404);
    await request(app).get('/v1/projects').set(auth()).expect(200);
  });

  it('keeps per-caller responses out of shared caches', async () => {
    const authenticated = await request(app).get('/v1/projects').set(auth()).expect(200);
    expect(authenticated.headers['cache-control']).toBe('no-store');

    const unauthenticated = await request(app).get('/v1/projects');
    expect(unauthenticated.headers['cache-control']).toBe('no-store');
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

  it('rejects a body that is not JSON with 415', async () => {
    const wrongType = await request(app)
      .post('/v1/projects')
      .set(auth())
      .set('Content-Type', 'text/plain')
      .send('{"name":"Alpha"}');
    expectProblem(wrongType, 415);
    expect(wrongType.body.detail).toMatch(/application\/json/);

    // A write with no body at all is a validation problem, not a media type problem.
    const noBody = await request(app).post('/v1/projects').set(auth());
    expectProblem(noBody, 422);

    // A charset parameter is still JSON.
    const withCharset = await request(app)
      .post('/v1/projects')
      .set(auth())
      .set('Content-Type', 'application/json; charset=utf-8')
      .send('{"name":"Alpha"}');
    expect(withCharset.status).toBe(201);
  });

  it('rejects a body larger than the limit with 413', async () => {
    const tooLarge = await request(app)
      .post('/v1/projects')
      .set(auth())
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ name: 'a'.repeat(200_000) }));
    expectProblem(tooLarge, 413);
  });

  it('rejects unknown label ids with 422', async () => {
    const project = await request(app).post('/v1/projects').set(auth()).send({ name: 'Labels' }).expect(201);

    const created = await request(app)
      .post(`/v1/projects/${project.body.id}/tasks`)
      .set(auth())
      .send({ title: 'Task', labelIds: ['11111111-1111-4111-8111-111111111111'] });
    expectProblem(created, 422);
    expect(created.body.errors.some((error: { path: string }) => error.path.includes('labelIds'))).toBe(true);

    // The task must not have been created by the failed request.
    const tasks = await request(app).get(`/v1/projects/${project.body.id}/tasks`).set(auth()).expect(200);
    expect(tasks.body.data).toEqual([]);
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

    const defaultAuthor = await request(app)
      .post(`/v1/tasks/${task.body.id}/comments`)
      .set(auth())
      .send({ body: 'From the principal' })
      .expect(201);
    expect(defaultAuthor.body.authorName).toBe('user_123');

    const edited = await request(app)
      .patch(`/v1/tasks/${task.body.id}/comments/${comment.body.id}`)
      .set(auth())
      .send({ body: 'Looks great' })
      .expect(200);
    expect(edited.body.body).toBe('Looks great');

    const comments = await request(app).get(`/v1/tasks/${task.body.id}/comments`).set(auth()).expect(200);
    expect(comments.body.data).toHaveLength(2);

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

  it('rejects renaming a label onto a name that is taken', async () => {
    const backend = await request(app)
      .post('/v1/labels')
      .set(auth())
      .send({ name: 'backend', color: '#2563eb' })
      .expect(201);
    const docs = await request(app)
      .post('/v1/labels')
      .set(auth())
      .send({ name: 'docs', color: '#16a34a' })
      .expect(201);

    const clash = await request(app)
      .patch(`/v1/labels/${docs.body.id}`)
      .set(auth())
      .send({ name: 'BACKEND' });
    expectProblem(clash, 409);

    // Renaming a label to its own name, in another case, is not a clash.
    await request(app).patch(`/v1/labels/${backend.body.id}`).set(auth()).send({ name: 'Backend' }).expect(200);
  });

  it('scopes comments to their task', async () => {
    const project = await request(app).post('/v1/projects').set(auth()).send({ name: 'Scoping' }).expect(201);
    const first = await request(app)
      .post(`/v1/projects/${project.body.id}/tasks`)
      .set(auth())
      .send({ title: 'First' })
      .expect(201);
    const second = await request(app)
      .post(`/v1/projects/${project.body.id}/tasks`)
      .set(auth())
      .send({ title: 'Second' })
      .expect(201);

    const comment = await request(app)
      .post(`/v1/tasks/${first.body.id}/comments`)
      .set(auth())
      .send({ body: 'On the first task' })
      .expect(201);

    // The same comment id under a different task is not found.
    const crossTask = await request(app)
      .patch(`/v1/tasks/${second.body.id}/comments/${comment.body.id}`)
      .set(auth())
      .send({ body: 'Moved' });
    expectProblem(crossTask, 404);

    const crossDelete = await request(app)
      .delete(`/v1/tasks/${second.body.id}/comments/${comment.body.id}`)
      .set(auth());
    expectProblem(crossDelete, 404);

    const unknownTask = await request(app)
      .get('/v1/tasks/11111111-1111-4111-8111-111111111111/comments')
      .set(auth());
    expectProblem(unknownTask, 404);
  });

  it('seeds sample data idempotently', async () => {
    await seed();
    await seed();
    const projects = await request(app).get('/v1/projects').set(auth()).expect(200);
    expect(projects.body.data).toHaveLength(sampleData.projects.length);
    expect(projects.body.data[0].name).toBe('Launch checklist');

    const labels = await request(app).get('/v1/labels').set(auth()).expect(200);
    expect(labels.body.data).toHaveLength(sampleData.labels.length);
  });

  it('seeds next to a label that already uses a sample name', async () => {
    await request(app).post('/v1/labels').set(auth()).send({ name: 'Backend', color: '#112233' }).expect(201);
    await seed();
    const labels = await request(app).get('/v1/labels').set(auth()).expect(200);
    expect(labels.body.data).toHaveLength(sampleData.labels.length);
  });
});
