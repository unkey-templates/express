import type { Request, RequestHandler } from 'express';

import { forbidden, unauthorized } from '../http/errors.js';

export const TASKS_READ = 'tasks.read';
export const TASKS_WRITE = 'tasks.write';

export type GatewayPrincipal = {
  subject: string;
  keyId: string;
  keySpaceId: string;
  keyName: string | null;
  roles: string[];
  permissions: string[];
};

type PrincipalKey = {
  keyId?: unknown;
  keySpaceId?: unknown;
  name?: unknown;
  roles?: unknown;
  permissions?: unknown;
};

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

export function parsePrincipal(header: string): GatewayPrincipal {
  let parsed: unknown;
  try {
    parsed = JSON.parse(header);
  } catch {
    throw unauthorized('X-Unkey-Principal is malformed');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw unauthorized('X-Unkey-Principal is malformed');
  }

  const body = parsed as { version?: unknown; subject?: unknown; source?: { key?: PrincipalKey } };
  const key = body.source?.key;
  if (body.version !== 'v1' || typeof body.subject !== 'string' || body.subject.length === 0) {
    throw unauthorized('X-Unkey-Principal is malformed');
  }
  if (!key || typeof key.keyId !== 'string' || key.keyId.length === 0 || typeof key.keySpaceId !== 'string' || key.keySpaceId.length === 0) {
    throw unauthorized('X-Unkey-Principal is malformed');
  }

  const roles = key.roles === undefined ? [] : key.roles;
  const permissions = key.permissions === undefined ? [] : key.permissions;
  if (!isStringArray(roles) || !isStringArray(permissions)) {
    throw unauthorized('X-Unkey-Principal is malformed');
  }
  if (key.name !== undefined && typeof key.name !== 'string') {
    throw unauthorized('X-Unkey-Principal is malformed');
  }

  return {
    subject: body.subject,
    keyId: key.keyId,
    keySpaceId: key.keySpaceId,
    keyName: typeof key.name === 'string' && key.name.length > 0 ? key.name : null,
    roles,
    permissions,
  };
}

export function requirePrincipal(req: Request, _res: unknown, next: (error?: unknown) => void): void {
  try {
    const header = req.headers['x-unkey-principal'];
    if (header === undefined) {
      next(unauthorized('X-Unkey-Principal is missing'));
      return;
    }
    if (typeof header !== 'string' || header.length === 0) {
      next(unauthorized('X-Unkey-Principal is malformed'));
      return;
    }
    req.principal = parsePrincipal(header);
    next();
  } catch (error) {
    next(error);
  }
}

export function requirePermission(permission: string): RequestHandler {
  return (req, _res, next) => {
    if (!req.principal) {
      next(unauthorized('X-Unkey-Principal is missing'));
      return;
    }
    if (!req.principal.permissions.includes(permission)) {
      next(forbidden(`Missing permission ${permission}`));
      return;
    }
    next();
  };
}

export function commentAuthor(req: Request, explicit?: string): string {
  const provided = explicit?.trim();
  if (provided) return provided;
  const principal = req.principal;
  if (!principal) throw unauthorized('X-Unkey-Principal is missing');
  return (principal.subject || principal.keyName || principal.keyId).slice(0, 80);
}
