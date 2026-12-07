// Fail-closed check that a Play production build is wired to the production Supabase project.
// Inputs come from the environment: PRODUCTION_PROJECT_REF, EXPO_PUBLIC_SUPABASE_URL, EXPO_PUBLIC_SUPABASE_ANON_KEY.
// Output never contains the URL or key; only a pass/fail line and the production ref id.
import { pathToFileURL } from 'node:url';

export const DEMO_PROJECT_REF = 'nipzptvvtfkusjxigsey';
const PROJECT_REF_PATTERN = /^[a-z0-9]{20}$/;

function decodeJwtPayload(token) {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

// Returns { ok: true } or { ok: false, reason } with a reason that never includes secret values.
export function checkProductionBackend({ productionRef, supabaseUrl, anonKey }) {
  const ref = (productionRef ?? '').trim();
  if (!ref) return { ok: false, reason: 'PRODUCTION_PROJECT_REF repository variable is empty' };
  if (ref === DEMO_PROJECT_REF || !PROJECT_REF_PATTERN.test(ref)) {
    return { ok: false, reason: 'PRODUCTION_PROJECT_REF is not a valid production project ref' };
  }

  const url = (supabaseUrl ?? '').replace(/\/+$/, '');
  if (!url) {
    return { ok: false, reason: 'EXPO_PUBLIC_SUPABASE_URL is empty' };
  }
  if (url.includes(DEMO_PROJECT_REF)) {
    return { ok: false, reason: 'EXPO_PUBLIC_SUPABASE_URL points at the DEMO project (refused)' };
  }
  if (url !== `https://${ref}.supabase.co`) {
    return {
      ok: false,
      reason:
        'EXPO_PUBLIC_SUPABASE_URL must be set as a production ENVIRONMENT secret pointing at the production project',
    };
  }

  const key = anonKey ?? '';
  if (!key) return { ok: false, reason: 'EXPO_PUBLIC_SUPABASE_ANON_KEY is empty' };
  if (key.startsWith('sb_secret_')) {
    return { ok: false, reason: 'EXPO_PUBLIC_SUPABASE_ANON_KEY is a secret key; only publishable/anon keys are allowed' };
  }
  if (key.startsWith('sb_publishable_')) {
    return { ok: true, note: 'publishable key accepted; its project ref cannot be checked' };
  }
  const payload = decodeJwtPayload(key);
  if (!payload) {
    return { ok: false, reason: 'EXPO_PUBLIC_SUPABASE_ANON_KEY is neither a publishable key nor a valid JWT' };
  }
  if (payload.ref !== ref) {
    return { ok: false, reason: 'EXPO_PUBLIC_SUPABASE_ANON_KEY belongs to a different project than PRODUCTION_PROJECT_REF' };
  }
  if (payload.role !== 'anon') {
    return { ok: false, reason: 'EXPO_PUBLIC_SUPABASE_ANON_KEY role must be "anon"' };
  }
  return { ok: true };
}

function runCli(env) {
  const result = checkProductionBackend({
    productionRef: env.PRODUCTION_PROJECT_REF,
    supabaseUrl: env.EXPO_PUBLIC_SUPABASE_URL,
    anonKey: env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!result.ok) {
    console.log(`::error::Production backend check FAILED: ${result.reason}`);
    return 1;
  }
  if (result.note) console.log(`Note: ${result.note}`);
  console.log(`PASS: production backend check (project ref ${env.PRODUCTION_PROJECT_REF.trim()})`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = runCli(process.env);
}
