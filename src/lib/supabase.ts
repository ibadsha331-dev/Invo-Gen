import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Normalize a Supabase project URL so either the base project URL
 * (`https://<ref>.supabase.co`) or a REST endpoint URL
 * (`https://<ref>.supabase.co/rest/v1/`) resolves to the base URL.
 */
export function normalizeSupabaseUrl(rawUrl?: string): string {
  if (!rawUrl) return '';
  return rawUrl
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/rest\/v1$/i, '');
}

export function isValidSupabaseUrl(url?: string): boolean {
  if (!url) return false;
  if (url === 'https://your-project-ref.supabase.co') return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const rawSupabaseUrl = import.meta.env?.VITE_SUPABASE_URL;
const rawSupabaseKey =
  import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env?.VITE_SUPABASE_ANON_KEY ||
  '';

export const supabaseUrl = normalizeSupabaseUrl(rawSupabaseUrl);
export const supabasePublishableKey = rawSupabaseKey.trim();

export const isSupabaseConfigured = Boolean(
  isValidSupabaseUrl(supabaseUrl) &&
    supabasePublishableKey &&
    supabasePublishableKey !== 'MY_SUPABASE_PUBLISHABLE_KEY'
);

export const supabase: SupabaseClient | null = (() => {
  if (!isSupabaseConfigured) return null;
  try {
    return createClient(supabaseUrl, supabasePublishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  } catch {
    return null;
  }
})();

export function getSupabaseClient(): SupabaseClient {
  if (supabase) return supabase;
  throw new Error(
    'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in your environment.'
  );
}

export function formatSupabaseError(err: unknown, fallback = 'Database request failed.'): string {
  if (!err) return fallback;
  const obj = err as { code?: string; message?: string; details?: string; hint?: string };
  const msg = obj?.message || (err instanceof Error ? err.message : String(err));
  const code = obj?.code;

  if (code === 'PGRST205') {
    return 'Database tables are not initialized yet. Apply the SQL migrations in Supabase SQL Editor first.';
  }
  if (code === '42501') {
    return 'Permission denied by Row Level Security policy.';
  }
  if (code === '23505') {
    if (msg.includes('invoices_owner_number_uidx')) {
      return 'An invoice or quote with this number already exists.';
    }
    return 'A duplicate record already exists.';
  }
  if (code === '23503') {
    return 'Referenced client, invoice, or record does not exist or belongs to another account.';
  }
  if (msg.toLowerCase().includes('unsupported provider')) {
    return 'Google sign-in is not enabled yet in your Supabase Authentication Providers settings.';
  }
  if (msg.toLowerCase().includes('email not confirmed')) {
    return 'Please verify your email address from the confirmation link sent to your inbox before signing in.';
  }
  return msg || fallback;
}

export interface SupabaseConnectionResult {
  ok: boolean;
  authReachable: boolean;
  restReachable: boolean;
  schemaInitialized: boolean;
  message: string;
}

/**
 * Verifies connectivity to Supabase Auth and PostgREST API using the
 * configured project URL and publishable key without mutating any data.
 */
export async function testSupabaseConnection(): Promise<SupabaseConnectionResult> {
  if (!isSupabaseConfigured || !supabase) {
    return {
      ok: false,
      authReachable: false,
      restReachable: false,
      schemaInitialized: false,
      message: 'Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY.',
    };
  }

  let authReachable = false;
  let restReachable = false;
  let schemaInitialized = false;

  try {
    const [{ error: sessionError }, authRes, postgrestRes] = await Promise.all([
      supabase.auth.getSession(),
      fetch(`${supabaseUrl}/auth/v1/settings`, {
        method: 'GET',
        headers: { apikey: supabasePublishableKey },
      }),
      supabase.from('business_profiles').select('owner_id').limit(1),
    ]);

    authReachable = !sessionError && authRes.ok;

    // PGRST205 means PostgREST accepted the publishable key and responded,
    // and the table simply hasn't been created in public schema yet.
    const errCode = postgrestRes.error?.code;
    if (!postgrestRes.error) {
      restReachable = true;
      schemaInitialized = true;
    } else if (errCode === 'PGRST205') {
      restReachable = true;
      schemaInitialized = false;
    } else if (postgrestRes.status > 0 && postgrestRes.status !== 401) {
      restReachable = true;
      // 401/403/42501 after table creation means table exists and anon access is blocked by RLS.
      if (errCode === '42501') {
        schemaInitialized = true;
      }
    } else if (postgrestRes.status === 401 && errCode === '42501') {
      restReachable = true;
      schemaInitialized = true;
    }

    const ok = authReachable && restReachable;
    return {
      ok,
      authReachable,
      restReachable,
      schemaInitialized,
      message: ok
        ? schemaInitialized
          ? 'Connected to Supabase Auth and PostgreSQL REST API.'
          : 'Connected to Supabase Auth and REST API (database tables not yet created).'
        : `Supabase connection check failed (auth=${authReachable}, rest=${restReachable}).`,
    };
  } catch (err) {
    return {
      ok: false,
      authReachable,
      restReachable,
      schemaInitialized,
      message: err instanceof Error ? err.message : 'Unable to reach Supabase.',
    };
  }
}
