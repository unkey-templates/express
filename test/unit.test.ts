import express, { type Request, type Response } from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { parsePrincipal } from '../src/auth/middleware.js';
import { errorHandler, ProblemError } from '../src/http/errors.js';

describe('config', () => {
  const originals = { ...process.env };

  afterEach(() => {
    process.env = { ...originals };
    vi.resetModules();
  });

  async function freshConfig() {
    vi.resetModules();
    const module = await import('../src/config.js');
    return module;
  }

  it('treats a blank optional variable as unset', async () => {
    // Hosts and CI hand over `KEY=` for "no value". That has to fall through to the
    // default instead of failing the whole boot.
    process.env.DATABASE_UNPOOLED_URL = '';
    process.env.CORS_ORIGIN = '   ';
    process.env.PORT = '';
    process.env.UNKEY_DEPLOYMENT_ID = '';

    const { loadConfig } = await freshConfig();
    const config = loadConfig();
    expect(config.DATABASE_UNPOOLED_URL).toBeUndefined();
    expect(config.CORS_ORIGIN).toBe('*');
    expect(config.PORT).toBe(8080);
    expect(config.UNKEY_DEPLOYMENT_ID).toBeUndefined();
  });

  it('refuses to start without a database url', async () => {
    delete process.env.DATABASE_URL;
    const { loadConfig } = await freshConfig();
    expect(() => loadConfig()).toThrow(/DATABASE_URL/);
  });

  it('rejects a port that is not a port', async () => {
    process.env.PORT = 'eighty-eighty';
    const { loadConfig } = await freshConfig();
    expect(() => loadConfig()).toThrow(/PORT/);
  });

  it('falls back to the pooled url for migrations', async () => {
    process.env.DATABASE_URL = 'postgres://pooled/db';
    process.env.DATABASE_UNPOOLED_URL = '';
    const { migrationDatabaseUrl } = await freshConfig();
    expect(migrationDatabaseUrl()).toBe('postgres://pooled/db');

    process.env.DATABASE_UNPOOLED_URL = 'postgres://direct/db';
    expect(migrationDatabaseUrl()).toBe('postgres://direct/db');
  });
});

describe('principal parsing', () => {
  it('reads the fields the gateway sends', () => {
    const principal = parsePrincipal(
      JSON.stringify({
        version: 'v1',
        subject: 'user_123',
        type: 'API_KEY',
        identity: { externalId: 'user_123', meta: { plan: 'pro' } },
        source: {
          key: {
            keyId: 'key_2ZSM3h',
            keySpaceId: 'ks_1234abcd',
            name: 'production laptop',
            credits: 41,
            roles: ['editor'],
            permissions: ['tasks.read'],
          },
        },
      }),
    );
    expect(principal).toEqual({
      subject: 'user_123',
      keyId: 'key_2ZSM3h',
      keySpaceId: 'ks_1234abcd',
      keyName: 'production laptop',
      roles: ['editor'],
      permissions: ['tasks.read'],
    });
  });

  it('defaults roles and permissions, which the gateway omits when empty', () => {
    const principal = parsePrincipal(
      JSON.stringify({
        version: 'v1',
        subject: 'user_123',
        source: { key: { keyId: 'key_1', keySpaceId: 'ks_1' } },
      }),
    );
    expect(principal.roles).toEqual([]);
    expect(principal.permissions).toEqual([]);
    expect(principal.keyName).toBeNull();
  });

  it.each([
    ['not json', '{'],
    ['not an object', '"hello"'],
    ['an unknown version', JSON.stringify({ version: 'v2', subject: 'u', source: { key: { keyId: 'k', keySpaceId: 'ks' } } })],
    ['no subject', JSON.stringify({ version: 'v1', source: { key: { keyId: 'k', keySpaceId: 'ks' } } })],
    ['no key', JSON.stringify({ version: 'v1', subject: 'u' })],
    ['no key space', JSON.stringify({ version: 'v1', subject: 'u', source: { key: { keyId: 'k' } } })],
    [
      'permissions that are not strings',
      JSON.stringify({ version: 'v1', subject: 'u', source: { key: { keyId: 'k', keySpaceId: 'ks', permissions: [1] } } }),
    ],
  ])('rejects a header with %s', (_label, header) => {
    expect(() => parsePrincipal(header)).toThrow(ProblemError);
    try {
      parsePrincipal(header);
    } catch (error) {
      expect((error as ProblemError).status).toBe(401);
    }
  });
});

describe('error handler', () => {
  it('hands the error back to express once the response has started', () => {
    // Writing a problem body here would throw ERR_HTTP_HEADERS_SENT from inside the
    // error handler. Express has to take the error back so it can close the socket.
    const next = vi.fn();
    const error = new Error('boom');
    const req = { originalUrl: '/split', headers: {}, id: 'req_split' } as unknown as Request;
    const res = {
      headersSent: true,
      setHeader: () => expect.unreachable('must not touch headers'),
      status: () => expect.unreachable('must not touch the status'),
      json: () => expect.unreachable('must not write a body'),
    } as unknown as Response;

    expect(() => {
      errorHandler(error, req, res, next);
    }).not.toThrow();
    expect(next).toHaveBeenCalledWith(error);
  });

  it('answers a problem body when nothing has been written yet', async () => {
    const app = express();
    app.get('/fail', () => {
      throw new ProblemError(409, 'Already there');
    });
    app.use(errorHandler);

    const response = await request(app).get('/fail');
    expect(response.status).toBe(409);
    expect(response.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(response.body).toMatchObject({
      type: 'https://unkey.com/problems/conflict',
      title: 'Conflict',
      status: 409,
      detail: 'Already there',
    });
  });
});
