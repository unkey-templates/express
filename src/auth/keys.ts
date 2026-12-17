import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import type { ApiKeyRole } from '../db/schema.js';

export const DEMO_API_KEY_ID = '00000000-0000-4000-8000-000000000001';
export const DEMO_API_KEY_PREFIX = 'ptk_4f8c1a2b';
export const DEMO_API_KEY = 'ptk_4f8c1a2b_c0ffee0123456789abcdef0123456789abcdef0123456789';

const KEY_PATTERN = /^ptk_[a-f0-9]{8}_[a-f0-9]{48}$/;
const DUMMY_HASH = '0'.repeat(64);

export function hashApiKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

export function extractPrefix(key: string): string | null {
  if (!KEY_PATTERN.test(key)) return null;
  return key.slice(0, DEMO_API_KEY_PREFIX.length);
}

export function hashesEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function generateApiKey(role: ApiKeyRole = 'reader'): {
  key: string;
  prefix: string;
  keyHash: string;
  role: ApiKeyRole;
} {
  const prefix = `ptk_${randomBytes(4).toString('hex')}`;
  const key = `${prefix}_${randomBytes(24).toString('hex')}`;
  return { key, prefix, keyHash: hashApiKey(key), role };
}

export function dummyKeyHash(): string {
  return DUMMY_HASH;
}
