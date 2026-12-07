import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkProductionBackend, DEMO_PROJECT_REF } from './check-prod-app-backend.mjs';

const PROD = 'abcdefghijklmnopqrst';
const OTHER = 'zyxwvutsrqponmlkjihg';
const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const jwt = (payload) => `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(payload)}.fakesignature`;
const good = { productionRef: PROD, supabaseUrl: `https://${PROD}.supabase.co`, anonKey: jwt({ ref: PROD, role: 'anon' }) };
const run = (overrides) => checkProductionBackend({ ...good, ...overrides });

test('accepts a production URL with a matching anon JWT', () => {
  assert.deepEqual(run({}), { ok: true });
});

test('accepts a trailing slash on the URL and a publishable key', () => {
  assert.equal(run({ supabaseUrl: `https://${PROD}.supabase.co/`, anonKey: 'sb_publishable_fake' }).ok, true);
});

test('refuses an empty or malformed production ref', () => {
  assert.equal(run({ productionRef: '' }).ok, false);
  assert.equal(run({ productionRef: 'short' }).ok, false);
});

test('refuses the demo project in every position', () => {
  assert.equal(run({ productionRef: DEMO_PROJECT_REF }).ok, false);
  assert.equal(run({ supabaseUrl: `https://${DEMO_PROJECT_REF}.supabase.co` }).ok, false);
});

test('refuses a URL for a different project than the production ref', () => {
  const result = run({ supabaseUrl: `https://${OTHER}.supabase.co` });
  assert.equal(result.ok, false);
  assert.match(result.reason, /production ENVIRONMENT secret/);
});

test('refuses a JWT whose ref or role does not match', () => {
  assert.equal(run({ anonKey: jwt({ ref: OTHER, role: 'anon' }) }).ok, false);
  assert.equal(run({ anonKey: jwt({ ref: PROD, role: 'service_role' }) }).ok, false);
});

test('refuses secret keys and malformed keys', () => {
  assert.equal(run({ anonKey: 'sb_secret_fake' }).ok, false);
  assert.equal(run({ anonKey: 'not-a-jwt' }).ok, false);
  assert.equal(run({ anonKey: 'a.b.c' }).ok, false);
});

test('never includes the URL or key in failure reasons', () => {
  const secretKey = 'sb_secret_should_not_appear';
  const result = run({ supabaseUrl: `https://${OTHER}.supabase.co`, anonKey: secretKey });
  assert.equal(result.reason.includes(OTHER), false);
  assert.equal(result.reason.includes(secretKey), false);
});
